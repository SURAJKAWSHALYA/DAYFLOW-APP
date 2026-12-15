import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { ProactiveFeedbackDto, UpdateProactivePrefsDto } from './proactive.dto';
import { ProactiveService } from './proactive.service';

@ApiTags('Proactive AI Intelligence')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('proactive')
export class ProactiveController {
  constructor(private readonly proactiveService: ProactiveService) {}

  @Get('briefing')
  @ApiOperation({ summary: 'Get proactive daily briefing, free windows, recommendations, history & usefulness' })
  getBriefing(@CurrentUser() user: AuthenticatedUser) {
    return this.proactiveService.getBriefing(user.userId, user.timezone, true);
  }

  @Post('recommendations/:id/feedback')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Submit explicit helpful/not-helpful/dismissed feedback for a recommendation' })
  submitFeedback(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ProactiveFeedbackDto,
  ) {
    return this.proactiveService.submitFeedback(user.userId, id, dto);
  }

  @Post('recommendations/:id/apply')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Approve and execute a proactive scheduling recommendation' })
  applyRecommendation(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.proactiveService.applyRecommendation(user.userId, id);
  }

  @Patch('preferences')
  @ApiOperation({ summary: 'Update proactive AI preferences and opt-in low-risk automation rules' })
  updatePreferences(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateProactivePrefsDto,
  ) {
    return this.proactiveService.updatePreferences(user.userId, dto);
  }
}
