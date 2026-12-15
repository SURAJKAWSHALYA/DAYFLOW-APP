import {
  Body,
  Controller,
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
  ApproveEmailCommitmentDto,
  ListEmailsQueryDto,
  UpdateEmailAutomationPrefsDto,
} from './email-intelligence.dto';
import { EmailIntelligenceService } from './email-intelligence.service';

@ApiTags('Email Intelligence')
@Controller('email-intelligence')
export class EmailIntelligenceController {
  constructor(private readonly emailService: EmailIntelligenceService) {}

  @Get('dashboard')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get Email Intelligence dashboard, processed history, commitments, and prefs' })
  getDashboard(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListEmailsQueryDto,
  ) {
    return this.emailService.getDashboard(user.userId, query);
  }

  @Post('sync/:provider')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Run incremental email sync using stored cursor for GMAIL or MICROSOFT_OUTLOOK' })
  syncInbox(
    @CurrentUser() user: AuthenticatedUser,
    @Param('provider') provider: string,
  ) {
    return this.emailService.syncProviderInbox(user.userId, provider);
  }

  @Post('commitments/:id/approve')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Approve and materialize an extracted commitment into a task or calendar event' })
  approveCommitment(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ApproveEmailCommitmentDto,
  ) {
    return this.emailService.approveCommitment(user.userId, id, dto);
  }

  @Post('commitments/:id/reject')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Reject/dismiss a detected email commitment' })
  rejectCommitment(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.emailService.rejectCommitment(user.userId, id);
  }

  @Patch('automation/:provider')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Update hybrid automation & trusted auto-schedule preferences for email provider' })
  updateAutomationPrefs(
    @CurrentUser() user: AuthenticatedUser,
    @Param('provider') provider: string,
    @Body() dto: UpdateEmailAutomationPrefsDto,
  ) {
    return this.emailService.updateAutomationPrefs(user.userId, provider, dto);
  }

  @Post('webhooks/gmail')
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'Gmail push notification receiver (verified by INTEGRATION_WEBHOOK_SECRET)' })
  gmailWebhook(
    @Headers('x-dayflow-webhook-token') webhookToken: string | undefined,
    @Body() body: { emailAddress?: string },
  ) {
    return this.emailService.handlePushWebhook({
      provider: 'GMAIL',
      webhookToken,
      accountEmailOrResourceId: body?.emailAddress,
    });
  }

  @Post('webhooks/outlook')
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'Microsoft Graph email change notification receiver' })
  outlookWebhook(
    @Headers('x-dayflow-webhook-token') webhookToken: string | undefined,
    @Body() body: { subscriptionId?: string; clientState?: string },
  ) {
    return this.emailService.handlePushWebhook({
      provider: 'MICROSOFT_OUTLOOK',
      webhookToken: webhookToken || body?.clientState,
      accountEmailOrResourceId: body?.subscriptionId,
    });
  }
}
