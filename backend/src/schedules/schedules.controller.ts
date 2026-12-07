import {
  Body,
  Controller,
  Delete,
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
import { CreateScheduleDto, ScheduleRangeQueryDto, UpdateScheduleDto } from './schedules.dto';
import { SchedulesService } from './schedules.service';

@ApiTags('Schedules')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('schedules')
export class SchedulesController {
  constructor(private readonly schedulesService: SchedulesService) {}

  @Get()
  @ApiOperation({ summary: 'Get scheduled time blocks and deadlines in a date range' })
  getRange(@CurrentUser() user: AuthenticatedUser, @Query() query: ScheduleRangeQueryDto) {
    return this.schedulesService.getRange(user.userId, query);
  }

  @Post()
  @ApiOperation({ summary: 'Schedule a task time block (or recurring series) with conflict detection' })
  create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateScheduleDto) {
    return this.schedulesService.create(user.userId, dto, user.timezone);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Reschedule or update a time block' })
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateScheduleDto,
  ) {
    return this.schedulesService.update(user.userId, id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a time block' })
  remove(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.schedulesService.remove(user.userId, id);
  }
}
