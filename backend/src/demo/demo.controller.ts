import { Controller, Get, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AuthenticatedUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { DemoService } from './demo.service';

@ApiTags('Demo')
@Controller('demo')
export class DemoController {
  constructor(private readonly demoService: DemoService) {}

  @Get('status')
  @ApiOperation({ summary: 'Get Demo Mode availability and isolated demo dataset status' })
  getStatus() {
    return this.demoService.getStatus();
  }

  @Get('me-status')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get Demo Mode status for authenticated user' })
  getAuthenticatedStatus(@CurrentUser() user: AuthenticatedUser) {
    return this.demoService.getStatus(user.email);
  }

  @Post('login')
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Development-only sign in to isolated Demo Workspace (Alex Morgan)' })
  loginDemo() {
    return this.demoService.loginDemo();
  }

  @Post('seed')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Idempotently seed isolated demo workspace data' })
  seedDemo() {
    return this.demoService.seedDemoData();
  }

  @Post('reset')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Delete only isolated demo user records' })
  resetDemo() {
    return this.demoService.resetDemoData();
  }

  @Post('regenerate')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Reset and regenerate isolated demo workspace data' })
  regenerateDemo() {
    return this.demoService.regenerateDemoData();
  }
}
