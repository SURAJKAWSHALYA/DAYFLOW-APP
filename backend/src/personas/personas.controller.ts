import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthenticatedUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { PersonaMode } from '../shared';
import { CreateAttendanceDto, UpdatePersonaModeDto } from './personas.dto';
import { PersonasService } from './personas.service';

@ApiTags('personas')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('personas')
export class PersonasController {
  constructor(private readonly personasService: PersonasService) {}

  @Get('config')
  getConfig(@CurrentUser() user: AuthenticatedUser) {
    return this.personasService.getConfig(user.userId);
  }

  @Patch('mode')
  @HttpCode(HttpStatus.OK)
  updateMode(@CurrentUser() user: AuthenticatedUser, @Body() dto: UpdatePersonaModeDto) {
    return this.personasService.updateMode(user.userId, dto);
  }

  @Get('overview')
  getOverview(
    @CurrentUser() user: AuthenticatedUser,
    @Query('persona') persona?: string,
    @Query('space') space?: string,
  ) {
    const validPersona = Object.values(PersonaMode).includes(persona as PersonaMode)
      ? (persona as PersonaMode)
      : undefined;
    const validSpace =
      space === 'ALL' || space === 'PERSONAL' || space === 'PROFESSIONAL'
        ? space
        : undefined;
    return this.personasService.getOverview(user.userId, user.timezone, validPersona, validSpace);
  }

  @Get('attendance')
  listAttendance(@CurrentUser() user: AuthenticatedUser) {
    return this.personasService.listAttendance(user.userId);
  }

  @Post('attendance')
  recordAttendance(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateAttendanceDto) {
    return this.personasService.recordAttendance(user.userId, dto);
  }

  @Delete('attendance/:id')
  deleteAttendance(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.personasService.deleteAttendance(user.userId, id);
  }
}
