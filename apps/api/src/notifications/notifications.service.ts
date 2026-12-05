import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import {
  NotificationStatus as PrismaNotifStatus,
  PushDeliveryStatus as PrismaPushStatus,
} from '@prisma/client';
import * as webpush from 'web-push';
import { NotificationType } from '@dayflow/shared';
import {
  isWithinQuietHours,
  toLocalDateString,
  toLocalTimeString,
} from '../common/domain/timezone.util';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);
  private readonly pushConfigured: boolean;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
  ) {
    const publicKey = this.configService.get<string>('VAPID_PUBLIC_KEY');
    const privateKey = this.configService.get<string>('VAPID_PRIVATE_KEY');
    const subject =
      this.configService.get<string>('VAPID_SUBJECT') || 'mailto:admin@dayflow.local';

    if (publicKey && privateKey) {
      webpush.setVapidDetails(subject, publicKey, privateKey);
      this.pushConfigured = true;
    } else {
      this.pushConfigured = false;
    }
  }

  getVapidPublicKey() {
    return {
      configured: this.pushConfigured,
      publicKey: this.configService.get<string>('VAPID_PUBLIC_KEY') || null,
    };
  }

  async findAll(userId: string) {
    const [items, unreadCount] = await Promise.all([
      this.prisma.notification.findMany({
        where: { userId, status: { not: PrismaNotifStatus.DISMISSED } },
        orderBy: { scheduledAt: 'desc' },
        take: 50,
      }),
      this.prisma.notification.count({
        where: { userId, status: PrismaNotifStatus.SENT, readAt: null },
      }),
    ]);

    return { items, unreadCount };
  }

  async markRead(userId: string, id: string) {
    const notif = await this.prisma.notification.findFirst({ where: { id, userId } });
    if (!notif) throw new NotFoundException('Notification not found');

    return this.prisma.notification.update({
      where: { id },
      data: { status: PrismaNotifStatus.READ, readAt: new Date() },
    });
  }

  async dismiss(userId: string, id: string) {
    const notif = await this.prisma.notification.findFirst({ where: { id, userId } });
    if (!notif) throw new NotFoundException('Notification not found');

    return this.prisma.notification.update({
      where: { id },
      data: { status: PrismaNotifStatus.DISMISSED },
    });
  }

  async registerPushSubscription(
    userId: string,
    sub: { endpoint: string; keys: { p256dh: string; auth: string }; userAgent?: string },
  ) {
    return this.prisma.pushSubscription.upsert({
      where: { endpoint: sub.endpoint },
      create: {
        userId,
        endpoint: sub.endpoint,
        p256dh: sub.keys.p256dh,
        auth: sub.keys.auth,
        userAgent: sub.userAgent,
      },
      update: {
        userId,
        p256dh: sub.keys.p256dh,
        auth: sub.keys.auth,
        userAgent: sub.userAgent,
      },
    });
  }

  /**
   * Idempotently creates and dispatches a notification using dedupeKey.
   */
  async createIdempotentNotification(params: {
    userId: string;
    taskId?: string;
    title: string;
    body: string;
    notificationType: NotificationType;
    dedupeKey: string;
    scheduledAt: Date;
    timezone: string;
  }) {
    const existing = await this.prisma.notification.findUnique({
      where: { dedupeKey: params.dedupeKey },
    });
    if (existing) {
      return existing; // Idempotent: never duplicate
    }

    const prefs = await this.prisma.notificationPreference.findUnique({
      where: { userId: params.userId },
    });
    const localTime = toLocalTimeString(new Date(), params.timezone);
    const inQuietHours = isWithinQuietHours(
      localTime,
      prefs?.quietHoursStart,
      prefs?.quietHoursEnd,
    );

    if (inQuietHours && params.notificationType !== NotificationType.TASK_REMINDER) {
      return this.prisma.notification.create({
        data: {
          userId: params.userId,
          taskId: params.taskId,
          title: params.title,
          body: params.body,
          notificationType: params.notificationType,
          dedupeKey: params.dedupeKey,
          scheduledAt: params.scheduledAt,
          status: PrismaNotifStatus.PENDING,
          pushStatus: PrismaPushStatus.SKIPPED,
        },
      });
    }

    let pushStatus: PrismaPushStatus = PrismaPushStatus.NOT_APPLICABLE;
    if (this.pushConfigured) {
      const subs = await this.prisma.pushSubscription.findMany({
        where: { userId: params.userId },
      });
      if (subs.length === 0) {
        pushStatus = PrismaPushStatus.SKIPPED;
      } else {
        let deliveredAny = false;
        for (const s of subs) {
          try {
            await webpush.sendNotification(
              {
                endpoint: s.endpoint,
                keys: { p256dh: s.p256dh, auth: s.auth },
              },
              JSON.stringify({ title: params.title, body: params.body }),
            );
            deliveredAny = true;
          } catch (err) {
            this.logger.warn(`Web Push failed for subscription ${s.id}: ${String(err)}`);
          }
        }
        pushStatus = deliveredAny
          ? PrismaPushStatus.DELIVERED
          : PrismaPushStatus.FAILED;
      }
    }

    return this.prisma.notification.create({
      data: {
        userId: params.userId,
        taskId: params.taskId,
        title: params.title,
        body: params.body,
        notificationType: params.notificationType,
        dedupeKey: params.dedupeKey,
        scheduledAt: params.scheduledAt,
        sentAt: new Date(),
        status: PrismaNotifStatus.SENT,
        pushStatus,
      },
    });
  }

  /**
   * Runs every minute to check due task reminders and 9 PM daily planning triggers.
   */
  @Cron(CronExpression.EVERY_MINUTE)
  async processScheduledNotifications(): Promise<void> {
    if (process.env.SKIP_DB_CONNECT === 'true') return;

    const now = new Date();
    // 1. Due task reminders
    const dueReminders = await this.prisma.taskReminder.findMany({
      where: {
        enabled: true,
        sentAt: null,
        remindAt: { lte: now },
      },
      include: {
        task: {
          include: {
            user: { select: { id: true, timezone: true } },
          },
        },
      },
      take: 50,
    });

    for (const rem of dueReminders) {
      await this.createIdempotentNotification({
        userId: rem.task.userId,
        taskId: rem.taskId,
        title: `Task Reminder: ${rem.task.title}`,
        body: rem.task.dueAt
          ? `Due at ${rem.task.dueAt.toISOString()}`
          : 'Scheduled task reminder',
        notificationType: NotificationType.TASK_REMINDER,
        dedupeKey: `task_reminder:${rem.id}:${rem.remindAt.toISOString()}`,
        scheduledAt: rem.remindAt,
        timezone: rem.task.user.timezone,
      });

      await this.prisma.taskReminder.update({
        where: { id: rem.id },
        data: { sentAt: now },
      });
    }

    // 2. Daily Planning 9:00 PM & Morning Summary triggers
    const users = await this.prisma.user.findMany({
      include: { notificationPreferences: true },
    });

    for (const u of users) {
      const prefs = u.notificationPreferences;
      if (!prefs) continue;

      const localDate = toLocalDateString(now, u.timezone);
      const localTime = toLocalTimeString(now, u.timezone);

      if (prefs.dailyPlanningEnabled && localTime === prefs.planningTime) {
        await this.createIdempotentNotification({
          userId: u.id,
          title: '9:00 PM Daily Planning',
          body: 'Time to review today and plan tomorrow realistically.',
          notificationType: NotificationType.DAILY_PLANNING,
          dedupeKey: `daily_plan:${u.id}:${localDate}`,
          scheduledAt: now,
          timezone: u.timezone,
        });
      }

      if (prefs.morningSummaryEnabled && localTime === prefs.morningSummaryTime) {
        await this.createIdempotentNotification({
          userId: u.id,
          title: 'Good Morning — Today’s Plan',
          body: 'Review your scheduled priorities and focus target for today.',
          notificationType: NotificationType.MORNING_SUMMARY,
          dedupeKey: `morning_summary:${u.id}:${localDate}`,
          scheduledAt: now,
          timezone: u.timezone,
        });
      }
    }
  }
}
