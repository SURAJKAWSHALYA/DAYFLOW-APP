import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { AuthenticatedUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { NotificationsService } from './notifications.service';

export class PushSubscriptionKeysDto {
  @IsString()
  @MinLength(1)
  @MaxLength(512)
  p256dh!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(512)
  auth!: string;
}

export class PushSubscriptionDto {
  @IsUrl({ require_tld: false, protocols: ['https', 'http'] })
  @MaxLength(2048)
  endpoint!: string;

  @ValidateNested()
  @Type(() => PushSubscriptionKeysDto)
  keys!: PushSubscriptionKeysDto;
}

export class SnoozeNotificationDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(5)
  @Max(180)
  minutes?: number;
}

@ApiTags('Notifications')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get()
  @ApiOperation({ summary: 'List notifications and unread count' })
  findAll(@CurrentUser() user: AuthenticatedUser) {
    return this.notificationsService.findAll(user.userId);
  }

  @Get('vapid-public-key')
  @ApiOperation({ summary: 'Get VAPID public key for Web Push subscription' })
  getVapidPublicKey() {
    return this.notificationsService.getVapidPublicKey();
  }

  @Post('push-subscribe')
  @ApiOperation({ summary: 'Register browser Web Push subscription' })
  pushSubscribe(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: PushSubscriptionDto,
    @Headers('user-agent') userAgent?: string,
  ) {
    return this.notificationsService.registerPushSubscription(user.userId, {
      ...dto,
      userAgent,
    });
  }

  @Patch(':id/read')
  @ApiOperation({ summary: 'Mark notification as read' })
  markRead(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.notificationsService.markRead(user.userId, id);
  }

  @Patch(':id/dismiss')
  @ApiOperation({ summary: 'Dismiss notification' })
  dismiss(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.notificationsService.dismiss(user.userId, id);
  }

  @Post(':id/snooze')
  @ApiOperation({ summary: 'Snooze a notification for N minutes (default 15)' })
  snooze(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SnoozeNotificationDto,
  ) {
    return this.notificationsService.snooze(user.userId, id, dto.minutes ?? 15);
  }
}
