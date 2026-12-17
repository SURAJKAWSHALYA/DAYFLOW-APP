import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import {
  ApplyGoalIntelligenceDto,
  CreateGoalDto,
  CreateMilestoneDto,
  RejectGoalRecommendationDto,
  UpdateGoalDto,
  UpdateMilestoneDto,
} from './goals.dto';
import { GoalsService } from './goals.service';

@ApiTags('Goals & Milestones')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller()
export class GoalsController {
  constructor(private readonly goalsService: GoalsService) {}

  @Get('goals')
  @ApiOperation({ summary: 'List all goals with milestones and progress' })
  findAll(@CurrentUser() user: AuthenticatedUser) {
    return this.goalsService.findAll(user.userId);
  }

  @Get('goals/intelligence')
  @ApiOperation({ summary: 'Get AI milestone breakdown, task suggestions, timeline adjustments & weekly summary' })
  getIntelligence(@CurrentUser() user: AuthenticatedUser) {
    return this.goalsService.getIntelligence(user.userId, user.timezone);
  }

  @Post('goals/intelligence/apply')
  @ApiOperation({ summary: 'Apply (optionally modified) goal AI recommendation' })
  applyIntelligence(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ApplyGoalIntelligenceDto,
  ) {
    return this.goalsService.applyRecommendation(user.userId, user.timezone, dto);
  }

  @Post('goals/intelligence/reject')
  @ApiOperation({ summary: 'Reject/dismiss a goal AI recommendation' })
  rejectIntelligence(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: RejectGoalRecommendationDto,
  ) {
    return this.goalsService.rejectRecommendation(user.userId, user.timezone, dto);
  }

  @Post('goals')
  @ApiOperation({ summary: 'Create a goal' })
  create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateGoalDto) {
    return this.goalsService.create(user.userId, dto);
  }

  @Patch('goals/:id')
  @ApiOperation({ summary: 'Update a goal' })
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateGoalDto,
  ) {
    return this.goalsService.update(user.userId, id, dto);
  }

  @Delete('goals/:id')
  @ApiOperation({ summary: 'Delete a goal' })
  remove(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.goalsService.remove(user.userId, id);
  }

  @Post('goals/:id/milestones')
  @ApiOperation({ summary: 'Add milestone to a goal' })
  addMilestone(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateMilestoneDto,
  ) {
    return this.goalsService.addMilestone(user.userId, id, dto);
  }

  @Patch('milestones/:id')
  @ApiOperation({ summary: 'Update or toggle milestone completion' })
  updateMilestone(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateMilestoneDto,
  ) {
    return this.goalsService.updateMilestone(user.userId, id, dto);
  }
}
