import { Module } from '@nestjs/common';
import { AnalyticsModule } from '../analytics/analytics.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { SchedulesModule } from '../schedules/schedules.module';
import { ProactiveController } from './proactive.controller';
import { ProactiveService } from './proactive.service';

@Module({
  imports: [AnalyticsModule, NotificationsModule, SchedulesModule],
  controllers: [ProactiveController],
  providers: [ProactiveService],
  exports: [ProactiveService],
})
export class ProactiveModule {}
