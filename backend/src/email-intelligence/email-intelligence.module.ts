import { Module } from '@nestjs/common';
import { IntegrationsModule } from '../integrations/integrations.module';
import { SchedulesModule } from '../schedules/schedules.module';
import { TasksModule } from '../tasks/tasks.module';
import { EmailIntelligenceController } from './email-intelligence.controller';
import { EmailIntelligenceService } from './email-intelligence.service';

@Module({
  imports: [IntegrationsModule, TasksModule, SchedulesModule],
  controllers: [EmailIntelligenceController],
  providers: [EmailIntelligenceService],
  exports: [EmailIntelligenceService],
})
export class EmailIntelligenceModule {}
