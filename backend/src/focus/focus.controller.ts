import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import {
  CompleteFocusSessionDto,
  CreateManualTimeLogDto,
  StartFocusSessionDto,
} from './focus.dto';
import { FocusService } from './focus.service';

@ApiTags('Focus & Time Tracking')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('focus')
export class FocusController {
  constructor(private readonly focusService: FocusService) {}

  @Get('sessions')
  @ApiOperation({ summary: 'Get focus session history and daily target progress' })
  getOverview(@CurrentUser() user: AuthenticatedUser) {
    return this.focusService.getOverview(user.userId, user.timezone);
  }

  @Post('sessions/start')
  @ApiOperation({ summary: 'Start a Pomodoro, Deep Work, or Custom focus session' })
  startSession(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: StartFocusSessionDto,
  ) {
    return this.focusService.startSession(user.userId, dto);
  }

  @Post('sessions/:id/complete')
  @ApiOperation({ summary: 'Complete a focus session and log task time' })
  completeSession(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CompleteFocusSessionDto,
  ) {
    return this.focusService.completeSession(user.userId, id, dto);
  }

  @Post('sessions/:id/interrupt')
  @ApiOperation({ summary: 'Interrupt a focus session and record distractions' })
  interruptSession(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CompleteFocusSessionDto,
  ) {
    return this.focusService.interruptSession(user.userId, id, dto);
  }

  @Post('time-logs')
  @ApiOperation({ summary: 'Record a manual time log for a task' })
  createManualTimeLog(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateManualTimeLogDto,
  ) {
    return this.focusService.createManualTimeLog(user.userId, dto);
  }
}
