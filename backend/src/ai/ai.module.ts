import { Module } from '@nestjs/common';
import { AnalyticsModule } from '../analytics/analytics.module';
import { DashboardModule } from '../dashboard/dashboard.module';
import { FocusModule } from '../focus/focus.module';
import { GoalsModule } from '../goals/goals.module';
import { HabitsModule } from '../habits/habits.module';
import { NotesModule } from '../notes/notes.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { PlanningModule } from '../planning/planning.module';
import { ProjectsModule } from '../projects/projects.module';
import { SchedulesModule } from '../schedules/schedules.module';
import { TasksModule } from '../tasks/tasks.module';
import { AiProviderService } from './ai-provider.service';
import { AiToolsService } from './ai-tools.service';
import { AiController } from './ai.controller';
import { AiService } from './ai.service';

@Module({
  imports: [
    TasksModule,
    SchedulesModule,
    ProjectsModule,
    GoalsModule,
    NotesModule,
    HabitsModule,
    FocusModule,
    NotificationsModule,
    PlanningModule,
    AnalyticsModule,
    DashboardModule,
  ],
  controllers: [AiController],
  providers: [AiService, AiToolsService, AiProviderService],
  exports: [AiService],
})
export class AiModule {}
