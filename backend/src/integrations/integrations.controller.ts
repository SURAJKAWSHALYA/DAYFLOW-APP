import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Response } from 'express';
import { AuthenticatedUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import {
  AuthorizeIntegrationDto,
  CompleteOAuthCallbackDto,
  UpdateIntegrationPermissionsDto,
  UpdateIntegrationSettingsDto,
} from './integrations.dto';
import { IntegrationsService } from './integrations.service';

@ApiTags('Integrations')
@Controller('integrations')
export class IntegrationsController {
  constructor(private readonly integrationsService: IntegrationsService) {}

  @Get()
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'List supported & planned integrations with sanitized connection statuses' })
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.integrationsService.listIntegrations(user.userId);
  }

  @Get('sync-history')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get sync, health-check, refresh, and revocation logs for current user' })
  getSyncHistory(
    @CurrentUser() user: AuthenticatedUser,
    @Query('provider') provider?: string,
  ) {
    return this.integrationsService.getSyncHistory(user.userId, provider);
  }

  @Get('oauth/callback')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @ApiOperation({ summary: 'Browser OAuth 2.0 + PKCE callback handler (verifies CSRF state)' })
  async browserCallback(
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Query('error') oauthError: string | undefined,
    @Res() res: Response,
  ) {
    if (oauthError) {
      return res.redirect(
        this.integrationsService.getFrontendCallbackRedirectUrl({ error: oauthError }),
      );
    }
    try {
      const conn = await this.integrationsService.completeBrowserOAuthCallback(
        code ?? '',
        state ?? '',
      );
      return res.redirect(
        this.integrationsService.getFrontendCallbackRedirectUrl({ provider: conn.provider }),
      );
    } catch (err) {
      return res.redirect(
        this.integrationsService.getFrontendCallbackRedirectUrl({
          error: err instanceof Error ? err.message : 'OAuth connection failed',
        }),
      );
    }
  }

  @Post(':provider/authorize')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Generate OAuth 2.0 + PKCE authorization URL for verified provider' })
  authorize(
    @CurrentUser() user: AuthenticatedUser,
    @Param('provider') provider: string,
    @Body() dto: AuthorizeIntegrationDto,
  ) {
    return this.integrationsService.beginAuthorization(user.userId, provider, dto);
  }

  @Post(':provider/callback')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Complete OAuth 2.0 + PKCE exchange for authenticated user' })
  completeCallback(
    @CurrentUser() user: AuthenticatedUser,
    @Param('provider') provider: string,
    @Body() dto: CompleteOAuthCallbackDto,
  ) {
    return this.integrationsService.completeOAuthCallback(
      user.userId,
      provider,
      dto.code,
      dto.state,
    );
  }

  @Post(':provider/refresh')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Refresh and rotate encrypted OAuth tokens for connected provider' })
  refresh(@CurrentUser() user: AuthenticatedUser, @Param('provider') provider: string) {
    return this.integrationsService.refreshConnectionToken(user.userId, provider);
  }

  @Post(':provider/health')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Run connection health check against connected provider API' })
  health(@CurrentUser() user: AuthenticatedUser, @Param('provider') provider: string) {
    return this.integrationsService.checkHealth(user.userId, provider);
  }

  @Post(':provider/sync')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Run metadata sync and log result for connected provider' })
  sync(@CurrentUser() user: AuthenticatedUser, @Param('provider') provider: string) {
    return this.integrationsService.syncNow(user.userId, provider);
  }

  @Post(':provider/recover')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Recover an EXPIRED or ERROR connection via token refresh + health check' })
  recover(@CurrentUser() user: AuthenticatedUser, @Param('provider') provider: string) {
    return this.integrationsService.recoverConnection(user.userId, provider);
  }

  @Patch(':provider/settings')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Update integration-specific sync settings' })
  updateSettings(
    @CurrentUser() user: AuthenticatedUser,
    @Param('provider') provider: string,
    @Body() dto: UpdateIntegrationSettingsDto,
  ) {
    return this.integrationsService.updateSettings(user.userId, provider, dto);
  }

  @Patch(':provider/permissions')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Update requested permission scopes (minimum scopes enforced)' })
  updatePermissions(
    @CurrentUser() user: AuthenticatedUser,
    @Param('provider') provider: string,
    @Body() dto: UpdateIntegrationPermissionsDto,
  ) {
    return this.integrationsService.updatePermissions(user.userId, provider, dto);
  }

  @Post(':provider/revoke')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Revoke OAuth permissions and wipe encrypted tokens' })
  revoke(@CurrentUser() user: AuthenticatedUser, @Param('provider') provider: string) {
    return this.integrationsService.revokePermissions(user.userId, provider);
  }

  @Delete(':provider')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Disconnect integration and delete stored credentials' })
  disconnect(@CurrentUser() user: AuthenticatedUser, @Param('provider') provider: string) {
    return this.integrationsService.disconnect(user.userId, provider);
  }
}
