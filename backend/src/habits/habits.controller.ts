import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { CheckInHabitDto, CreateHabitDto, ListHabitsQueryDto, UpdateHabitDto } from './habits.dto';
import { HabitsService } from './habits.service';

@ApiTags('Habits')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('habits')
export class HabitsController {
  constructor(private readonly habitsService: HabitsService) {}

  @Get()
  @ApiOperation({ summary: 'List habits with streaks and consistency rates' })
  findAll(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListHabitsQueryDto,
  ) {
    return this.habitsService.findAll(
      user.userId,
      user.timezone,
      query.includeArchived === true,
    );
  }

  @Post()
  @ApiOperation({ summary: 'Create a recurring habit' })
  create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateHabitDto) {
    return this.habitsService.create(user.userId, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Edit or archive a habit' })
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateHabitDto,
  ) {
    return this.habitsService.update(user.userId, id, dto);
  }

  @Post(':id/check-in')
  @ApiOperation({ summary: 'Idempotent daily habit check-in' })
  checkIn(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CheckInHabitDto,
  ) {
    return this.habitsService.checkIn(user.userId, id, user.timezone, dto);
  }

  @Get(':id/history')
  @ApiOperation({ summary: 'Get habit calendar history and streaks' })
  getHistory(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.habitsService.getHistory(user.userId, id, user.timezone);
  }
}
