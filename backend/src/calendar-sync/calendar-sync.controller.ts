import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AuthenticatedUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import {
  CalendarSyncRangeQueryDto,
  CreateExternalEventDto,
  ResolveCalendarConflictDto,
  ToggleCalendarSyncDto,
  UpdateExternalEventDto,
} from './calendar-sync.dto';
import { CalendarSyncService } from './calendar-sync.service';

@ApiTags('External Calendar Sync')
@Controller('calendar-sync')
export class CalendarSyncController {
  constructor(private readonly calendarSyncService: CalendarSyncService) {}

  @Get('overview')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get connected external calendars, synced events, conflicts, proposals & history' })
  getOverview(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: Partial<CalendarSyncRangeQueryDto>,
  ) {
    return this.calendarSyncService.getOverview(user.userId, query.start, query.end);
  }

  @Post('sync/:provider')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Discover calendars and run incremental external calendar sync' })
  syncProvider(
    @CurrentUser() user: AuthenticatedUser,
    @Param('provider') provider: string,
  ) {
    return this.calendarSyncService.syncProviderCalendars(user.userId, provider);
  }

  @Patch('calendars/:cursorId')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Enable or disable sync for a specific external calendar' })
  toggleCalendar(
    @CurrentUser() user: AuthenticatedUser,
    @Param('cursorId', new ParseUUIDPipe()) cursorId: string,
    @Body() dto: ToggleCalendarSyncDto,
  ) {
    return this.calendarSyncService.toggleCalendarEnabled(user.userId, cursorId, dto.syncEnabled);
  }

  @Post('events')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Create or propose creating an external calendar event (respects permissions)' })
  createExternalEvent(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateExternalEventDto,
  ) {
    return this.calendarSyncService.createExternalEvent(user.userId, dto);
  }

  @Patch('events/:eventId')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Propose updating an external calendar event (requires approval)' })
  proposeUpdateEvent(
    @CurrentUser() user: AuthenticatedUser,
    @Param('eventId', new ParseUUIDPipe()) eventId: string,
    @Body() dto: UpdateExternalEventDto,
  ) {
    return this.calendarSyncService.proposeUpdateExternalEvent(user.userId, eventId, dto);
  }

  @Delete('events/:eventId')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Propose deleting an external calendar event (requires approval)' })
  proposeDeleteEvent(
    @CurrentUser() user: AuthenticatedUser,
    @Param('eventId', new ParseUUIDPipe()) eventId: string,
  ) {
    return this.calendarSyncService.proposeDeleteExternalEvent(user.userId, eventId);
  }

  @Post('events/:eventId/resolve-conflict')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Resolve overlap or modification conflict for an external calendar event' })
  resolveConflict(
    @CurrentUser() user: AuthenticatedUser,
    @Param('eventId', new ParseUUIDPipe()) eventId: string,
    @Body() dto: ResolveCalendarConflictDto,
  ) {
    return this.calendarSyncService.resolveConflict(user.userId, eventId, dto);
  }

  @Post('proposals/:id/approve')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Approve and execute an outbound external calendar sync proposal' })
  approveProposal(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.calendarSyncService.approveProposal(user.userId, id);
  }

  @Post('proposals/:id/reject')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Reject/cancel a pending external calendar sync proposal' })
  rejectProposal(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.calendarSyncService.rejectProposal(user.userId, id);
  }

  @Post('webhooks/google')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'Google Calendar push notification webhook receiver' })
  googleWebhook(
    @Headers('x-dayflow-webhook-token') webhookToken: string | undefined,
    @Headers('x-goog-channel-id') channelId: string | undefined,
  ) {
    return this.calendarSyncService.handleWebhook({
      provider: 'GOOGLE_CALENDAR',
      webhookToken,
      channelId,
    });
  }

  @Post('webhooks/outlook')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'Microsoft 365 Calendar change notification webhook receiver' })
  outlookWebhook(
    @Headers('x-dayflow-webhook-token') webhookToken: string | undefined,
    @Body() body: { subscriptionId?: string; clientState?: string },
  ) {
    return this.calendarSyncService.handleWebhook({
      provider: 'MICROSOFT_CALENDAR',
      webhookToken: webhookToken || body?.clientState,
      channelId: body?.subscriptionId,
    });
  }
}
