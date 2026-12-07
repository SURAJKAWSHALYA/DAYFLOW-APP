import { ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import {
  NotificationStatus as PrismaNotifStatus,
  PushDeliveryStatus as PrismaPushStatus,
} from '@prisma/client';
import * as webpush from 'web-push';
import { DEFAULT_TIMEZONE, NotificationType } from '../shared';
import {
  isWithinQuietHours,
  isWithinScheduleWindow,
  toLocalDateString,
  toLocalTimeString,
} from '../common/domain/timezone.util';
import { isValidIanaTimeZone } from '../common/validators/is-iana-timezone.validator';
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

  async snooze(userId: string, id: string, minutes = 15) {
    const notif = await this.prisma.notification.findFirst({ where: { id, userId } });
    if (!notif) throw new NotFoundException('Notification not found');

    const safeMinutes = Math.min(180, Math.max(5, minutes));
    return this.prisma.notification.update({
      where: { id },
      data: {
        status: PrismaNotifStatus.PENDING,
        scheduledAt: new Date(Date.now() + safeMinutes * 60 * 1000),
        readAt: null,
      },
    });
  }

  async registerPushSubscription(
    userId: string,
    sub: { endpoint: string; keys: { p256dh: string; auth: string }; userAgent?: string },
  ) {
    const existing = await this.prisma.pushSubscription.findUnique({
      where: { endpoint: sub.endpoint },
      select: { id: true, userId: true },
    });
    if (existing && existing.userId !== userId) {
      throw new ForbiddenException('Push subscription endpoint belongs to another account');
    }

    if (existing) {
      return this.prisma.pushSubscription.update({
        where: { id: existing.id },
        data: {
          p256dh: sub.keys.p256dh,
          auth: sub.keys.auth,
          userAgent: sub.userAgent,
        },
      });
    }

    return this.prisma.pushSubscription.create({
      data: {
        userId,
        endpoint: sub.endpoint,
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
    const safeTz = isValidIanaTimeZone(params.timezone) ? params.timezone : DEFAULT_TIMEZONE;
    const localTime = toLocalTimeString(new Date(), safeTz);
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
            const statusCode = (err as { statusCode?: number })?.statusCode;
            if (statusCode === 404 || statusCode === 410) {
              await this.prisma.pushSubscription
                .delete({ where: { id: s.id } })
                .catch(() => undefined);
            }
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
        OR: [{ snoozedUntil: null }, { snoozedUntil: { lte: now } }],
        task: { deletedAt: null },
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
      try {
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
      } catch (err) {
        this.logger.error(`Failed processing reminder ${rem.id}: ${String(err)}`);
      }
    }

    // 2. Daily Planning 9:00 PM & Morning Summary triggers
    const users = await this.prisma.user.findMany({
      where: {
        notificationPreferences: {
          is: {
            OR: [{ dailyPlanningEnabled: true }, { morningSummaryEnabled: true }],
          },
        },
      },
      include: { notificationPreferences: true },
    });

    for (const u of users) {
      try {
        const prefs = u.notificationPreferences;
        if (!prefs) continue;

        const safeTz = isValidIanaTimeZone(u.timezone) ? u.timezone : DEFAULT_TIMEZONE;
        const localDate = toLocalDateString(now, safeTz);
        const localTime = toLocalTimeString(now, safeTz);

        if (
          prefs.dailyPlanningEnabled &&
          isWithinScheduleWindow(localTime, prefs.planningTime, 180)
        ) {
          await this.createIdempotentNotification({
            userId: u.id,
            title: '9:00 PM Daily Planning',
            body: 'Time to review today and plan tomorrow realistically.',
            notificationType: NotificationType.DAILY_PLANNING,
            dedupeKey: `daily_plan:${u.id}:${localDate}`,
            scheduledAt: now,
            timezone: safeTz,
          });
        }

        if (
          prefs.morningSummaryEnabled &&
          isWithinScheduleWindow(localTime, prefs.morningSummaryTime, 120)
        ) {
          await this.createIdempotentNotification({
            userId: u.id,
            title: 'Good Morning — Today’s Plan',
            body: 'Review your scheduled priorities and focus target for today.',
            notificationType: NotificationType.MORNING_SUMMARY,
            dedupeKey: `morning_summary:${u.id}:${localDate}`,
            scheduledAt: now,
            timezone: safeTz,
          });
        }
      } catch (err) {
        this.logger.error(`Failed processing scheduled notifications for user ${u.id}: ${String(err)}`);
      }
    }

    // 3. Deliver deferred quiet-hours or snoozed PENDING notifications whose scheduledAt <= now
    const pendingDue = await this.prisma.notification.findMany({
      where: {
        status: PrismaNotifStatus.PENDING,
        scheduledAt: { lte: now },
      },
      include: {
        user: {
          select: {
            id: true,
            timezone: true,
            notificationPreferences: true,
          },
        },
      },
      take: 50,
    });

    for (const pending of pendingDue) {
      try {
        const safeTz = isValidIanaTimeZone(pending.user.timezone)
          ? pending.user.timezone
          : DEFAULT_TIMEZONE;
        const localTime = toLocalTimeString(now, safeTz);
        const prefs = pending.user.notificationPreferences;
        const inQuiet = isWithinQuietHours(
          localTime,
          prefs?.quietHoursStart,
          prefs?.quietHoursEnd,
        );
        if (inQuiet && pending.notificationType !== NotificationType.TASK_REMINDER) {
          continue;
        }

        let pushStatus: PrismaPushStatus = PrismaPushStatus.NOT_APPLICABLE;
        if (this.pushConfigured) {
          const subs = await this.prisma.pushSubscription.findMany({
            where: { userId: pending.userId },
          });
          if (subs.length === 0) {
            pushStatus = PrismaPushStatus.SKIPPED;
          } else {
            let deliveredAny = false;
            for (const s of subs) {
              try {
                await webpush.sendNotification(
                  { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
                  JSON.stringify({ title: pending.title, body: pending.body }),
                );
                deliveredAny = true;
              } catch (err) {
                const statusCode = (err as { statusCode?: number })?.statusCode;
                if (statusCode === 404 || statusCode === 410) {
                  await this.prisma.pushSubscription
                    .delete({ where: { id: s.id } })
                    .catch(() => undefined);
                }
              }
            }
            pushStatus = deliveredAny ? PrismaPushStatus.DELIVERED : PrismaPushStatus.FAILED;
          }
        }

        await this.prisma.notification.update({
          where: { id: pending.id },
          data: {
            status: PrismaNotifStatus.SENT,
            sentAt: now,
            pushStatus,
          },
        });
      } catch (err) {
        this.logger.error(`Failed delivering pending notification ${pending.id}: ${String(err)}`);
      }
    }
  }
}
