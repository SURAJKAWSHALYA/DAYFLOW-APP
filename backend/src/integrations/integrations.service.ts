import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IntegrationConnection, Prisma } from '@prisma/client';
import * as crypto from 'crypto';
import {
  decryptSecret,
  encryptSecret,
  generatePkcePair,
  hashOAuthState,
  resolveEncryptionKey,
} from '../common/crypto/token-crypto.util';
import { PrismaService } from '../prisma/prisma.service';
import {
  FUTURE_INTEGRATION_CATALOG,
  IntegrationProviderAdapter,
  IntegrationProviderKey,
  IntegrationProviderMetadata,
} from './adapters/integration-provider.adapter';
import {
  GmailProviderAdapter,
  GoogleCalendarProviderAdapter,
  MicrosoftCalendarProviderAdapter,
  MicrosoftOutlookProviderAdapter,
} from './adapters/oauth-providers.adapter';
import {
  AuthorizeIntegrationDto,
  UpdateIntegrationPermissionsDto,
  UpdateIntegrationSettingsDto,
} from './integrations.dto';

export interface SanitizedIntegrationConnection {
  id: string;
  provider: string;
  category: string;
  status: string;
  accountEmail: string | null;
  externalAccountId: string | null;
  hasRefreshToken: boolean;
  tokenExpiresAt: string | null;
  grantedScopes: string[];
  requestedScopes: string[];
  settings: Record<string, unknown>;
  healthStatus: string;
  lastHealthCheckAt: string | null;
  lastSyncAt: string | null;
  lastError: string | null;
  updatedAt: string;
}

const DEFAULT_SETTINGS = {
  syncEnabled: true,
  syncIntervalMinutes: 30,
  syncDirection: 'READ_ONLY',
  autoCreateTasksFromEmails: false,
  conflictPolicy: 'ASK',
};

@Injectable()
export class IntegrationsService {
  private readonly logger = new Logger(IntegrationsService.name);
  private readonly adapters = new Map<IntegrationProviderKey, IntegrationProviderAdapter>();

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly configService?: ConfigService,
  ) {
    this.registerAdapter(new GmailProviderAdapter());
    this.registerAdapter(new GoogleCalendarProviderAdapter());
    this.registerAdapter(new MicrosoftOutlookProviderAdapter());
    this.registerAdapter(new MicrosoftCalendarProviderAdapter());
  }

  registerAdapter(adapter: IntegrationProviderAdapter) {
    this.adapters.set(adapter.provider, adapter);
  }

  private getEnvMap(): Record<string, string | undefined> {
    return {
      NODE_ENV: this.configService?.get<string>('NODE_ENV') ?? process.env.NODE_ENV,
      JWT_ACCESS_SECRET:
        this.configService?.get<string>('JWT_ACCESS_SECRET') ?? process.env.JWT_ACCESS_SECRET,
      INTEGRATION_ENCRYPTION_KEY:
        this.configService?.get<string>('INTEGRATION_ENCRYPTION_KEY') ??
        process.env.INTEGRATION_ENCRYPTION_KEY,
      INTEGRATION_OAUTH_REDIRECT_URI:
        this.configService?.get<string>('INTEGRATION_OAUTH_REDIRECT_URI') ??
        process.env.INTEGRATION_OAUTH_REDIRECT_URI,
      GOOGLE_CLIENT_ID:
        this.configService?.get<string>('GOOGLE_CLIENT_ID') ?? process.env.GOOGLE_CLIENT_ID,
      GOOGLE_CLIENT_SECRET:
        this.configService?.get<string>('GOOGLE_CLIENT_SECRET') ?? process.env.GOOGLE_CLIENT_SECRET,
      GOOGLE_REDIRECT_URI:
        this.configService?.get<string>('GOOGLE_REDIRECT_URI') ?? process.env.GOOGLE_REDIRECT_URI,
      MICROSOFT_CLIENT_ID:
        this.configService?.get<string>('MICROSOFT_CLIENT_ID') ?? process.env.MICROSOFT_CLIENT_ID,
      MICROSOFT_CLIENT_SECRET:
        this.configService?.get<string>('MICROSOFT_CLIENT_SECRET') ??
        process.env.MICROSOFT_CLIENT_SECRET,
      MICROSOFT_REDIRECT_URI:
        this.configService?.get<string>('MICROSOFT_REDIRECT_URI') ??
        process.env.MICROSOFT_REDIRECT_URI,
      CORS_ORIGIN: this.configService?.get<string>('CORS_ORIGIN') ?? process.env.CORS_ORIGIN,
    };
  }

  private getAdapter(providerRaw: string): IntegrationProviderAdapter {
    const normalized = providerRaw.trim().toUpperCase() as IntegrationProviderKey;
    const adapter = this.adapters.get(normalized);
    if (!adapter) {
      throw new BadRequestException(`Unsupported integration provider: ${providerRaw}`);
    }
    return adapter;
  }

  private sanitizeConnection(conn: IntegrationConnection): SanitizedIntegrationConnection {
    return {
      id: conn.id,
      provider: conn.provider,
      category: conn.category,
      status: conn.status,
      accountEmail: conn.accountEmail,
      externalAccountId: conn.externalAccountId,
      hasRefreshToken: Boolean(conn.encryptedRefreshToken),
      tokenExpiresAt: conn.tokenExpiresAt ? conn.tokenExpiresAt.toISOString() : null,
      grantedScopes: conn.grantedScopes ?? [],
      requestedScopes: conn.requestedScopes ?? [],
      settings: {
        ...DEFAULT_SETTINGS,
        ...((conn.settingsJson as Record<string, unknown> | null) ?? {}),
      },
      healthStatus: conn.healthStatus,
      lastHealthCheckAt: conn.lastHealthCheckAt ? conn.lastHealthCheckAt.toISOString() : null,
      lastSyncAt: conn.lastSyncAt ? conn.lastSyncAt.toISOString() : null,
      lastError: conn.lastError,
      updatedAt: conn.updatedAt.toISOString(),
    };
  }

  private validateRequestedScopes(
    meta: IntegrationProviderMetadata,
    requested?: string[],
  ): string[] {
    const allowed = new Set([...meta.minScopes, ...meta.optionalScopes]);
    const finalSet = new Set<string>(meta.minScopes);

    if (requested) {
      for (const scope of requested) {
        if (!allowed.has(scope)) {
          throw new BadRequestException(
            `Scope "${scope}" is not permitted for ${meta.provider}`,
          );
        }
        finalSet.add(scope);
      }
    }
    return Array.from(finalSet);
  }

  private validateRedirectUri(adapter: IntegrationProviderAdapter, candidate?: string): string {
    const env = this.getEnvMap();
    const defaultUri = adapter.getDefaultRedirectUri(env);
    if (!candidate) return defaultUri;

    let parsed: URL;
    try {
      parsed = new URL(candidate);
    } catch {
      throw new BadRequestException('Invalid redirectUri');
    }

    const allowedOrigins = (env.CORS_ORIGIN || 'http://localhost:3000')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const defaultOrigin = new URL(defaultUri).origin;

    if (
      parsed.origin !== defaultOrigin &&
      !allowedOrigins.includes(parsed.origin)
    ) {
      throw new BadRequestException('redirectUri origin is not in allowed origins');
    }
    return parsed.toString();
  }

  async listIntegrations(userId: string) {
    const env = this.getEnvMap();
    const connections = await this.prisma.integrationConnection.findMany({
      where: { userId },
    });
    const byProvider = new Map(connections.map((c) => [c.provider, c]));

    const supported = Array.from(this.adapters.values()).map((adapter) => {
      const meta = adapter.getMetadata(env);
      const existing = byProvider.get(meta.provider);
      return {
        ...meta,
        connection: existing ? this.sanitizeConnection(existing) : null,
      };
    });

    return {
      integrations: supported,
      planned: FUTURE_INTEGRATION_CATALOG,
    };
  }

  async getSyncHistory(userId: string, provider?: string) {
    return this.prisma.integrationSyncLog.findMany({
      where: {
        userId,
        ...(provider ? { provider: provider.trim().toUpperCase() } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  async beginAuthorization(
    userId: string,
    providerRaw: string,
    dto: AuthorizeIntegrationDto,
  ) {
    const adapter = this.getAdapter(providerRaw);
    const env = this.getEnvMap();
    const meta = adapter.getMetadata(env);

    if (!adapter.isConfigured(env)) {
      throw new BadRequestException(
        `${meta.name} cannot be enabled until backend OAuth credentials (${meta.missingConfigKeys.join(
          ', ',
        )}) are configured and verified.`,
      );
    }

    const scopes = this.validateRequestedScopes(meta, dto.scopes);
    const redirectUri = this.validateRedirectUri(adapter, dto.redirectUri);
    const { codeVerifier, codeChallenge } = generatePkcePair();
    const rawState = crypto.randomBytes(24).toString('base64url');
    const stateHash = hashOAuthState(rawState);
    const encKey = resolveEncryptionKey(env);
    const encryptedCodeVerifier = encryptSecret(codeVerifier, encKey);
    const expiresAt = new Date(Date.now() + 10 * 60_000);

    await this.prisma.integrationOAuthState.create({
      data: {
        userId,
        provider: meta.provider,
        stateHash,
        encryptedCodeVerifier,
        redirectUri,
        requestedScopes: scopes,
        expiresAt,
      },
    });

    const authorizationUrl = adapter.buildAuthorizationUrl({
      state: rawState,
      codeChallenge,
      redirectUri,
      scopes,
      env,
    });

    return {
      provider: meta.provider,
      authorizationUrl,
      scopes,
      expiresAt: expiresAt.toISOString(),
    };
  }

  async completeBrowserOAuthCallback(code: string, rawState: string) {
    if (!code || !rawState) {
      throw new BadRequestException('Missing code or state parameter');
    }
    const stateHash = hashOAuthState(rawState);
    const oauthState = await this.prisma.integrationOAuthState.findUnique({
      where: { stateHash },
    });
    if (!oauthState) {
      throw new BadRequestException('Invalid OAuth state');
    }
    return this.finishOAuthExchange(oauthState.userId, oauthState.provider, {
      code,
      state: rawState,
    });
  }

  async completeOAuthCallback(
    userId: string,
    providerRaw: string,
    code: string,
    rawState: string,
  ) {
    const adapter = this.getAdapter(providerRaw);
    return this.finishOAuthExchange(userId, adapter.provider, { code, state: rawState });
  }

  private async finishOAuthExchange(
    userId: string,
    provider: string,
    params: { code: string; state: string },
  ) {
    const startedAt = Date.now();
    const adapter = this.getAdapter(provider);
    const env = this.getEnvMap();
    if (!adapter.isConfigured(env)) {
      throw new BadRequestException(`${adapter.provider} credentials are not configured`);
    }

    const stateHash = hashOAuthState(params.state);
    const oauthState = await this.prisma.integrationOAuthState.findFirst({
      where: { stateHash, userId, provider: adapter.provider },
    });
    if (!oauthState) {
      throw new BadRequestException('OAuth state not found or does not belong to current user');
    }
    if (oauthState.consumedAt) {
      throw new BadRequestException('OAuth state has already been consumed');
    }
    if (oauthState.expiresAt < new Date()) {
      throw new BadRequestException('OAuth authorization request has expired');
    }

    // Mark state single-use immediately inside transaction
    await this.prisma.integrationOAuthState.update({
      where: { id: oauthState.id },
      data: { consumedAt: new Date() },
    });

    const encKey = resolveEncryptionKey(env);
    const codeVerifier = decryptSecret(oauthState.encryptedCodeVerifier, encKey);

    const tokens = await adapter.exchangeCodeForTokens({
      code: params.code,
      codeVerifier,
      redirectUri: oauthState.redirectUri,
      env,
    });

    let accountEmail = tokens.accountEmail ?? null;
    let externalAccountId = tokens.externalAccountId ?? null;
    let healthStatus = 'UNKNOWN';

    try {
      const health = await adapter.checkHealth({ accessToken: tokens.accessToken });
      healthStatus = health.healthy ? 'HEALTHY' : 'DEGRADED';
      accountEmail = health.accountEmail ?? accountEmail;
      externalAccountId = health.externalAccountId ?? externalAccountId;
    } catch {
      healthStatus = 'DEGRADED';
    }

    const encryptedAccessToken = encryptSecret(tokens.accessToken, encKey);
    const encryptedRefreshToken = tokens.refreshToken
      ? encryptSecret(tokens.refreshToken, encKey)
      : undefined;
    const tokenExpiresAt = new Date(Date.now() + tokens.expiresInSeconds * 1000);
    const meta = adapter.getMetadata(env);
    const grantedScopes =
      tokens.scopes.length > 0 ? tokens.scopes : oauthState.requestedScopes;

    const conn = await this.prisma.integrationConnection.upsert({
      where: {
        userId_provider: { userId, provider: adapter.provider },
      },
      update: {
        category: meta.category,
        status: 'CONNECTED',
        accountEmail,
        externalAccountId,
        encryptedAccessToken,
        ...(encryptedRefreshToken ? { encryptedRefreshToken } : {}),
        tokenType: tokens.tokenType,
        tokenExpiresAt,
        grantedScopes,
        requestedScopes: oauthState.requestedScopes,
        healthStatus,
        lastHealthCheckAt: new Date(),
        lastError: null,
      },
      create: {
        userId,
        provider: adapter.provider,
        category: meta.category,
        status: 'CONNECTED',
        accountEmail,
        externalAccountId,
        encryptedAccessToken,
        encryptedRefreshToken,
        tokenType: tokens.tokenType,
        tokenExpiresAt,
        grantedScopes,
        requestedScopes: oauthState.requestedScopes,
        settingsJson: DEFAULT_SETTINGS as Prisma.InputJsonValue,
        healthStatus,
        lastHealthCheckAt: new Date(),
      },
    });

    await this.prisma.integrationSyncLog.create({
      data: {
        connectionId: conn.id,
        userId,
        provider: adapter.provider,
        action: 'CONNECT',
        status: 'SUCCESS',
        durationMs: Math.max(0, Date.now() - startedAt),
        detailsJson: { grantedScopes, healthStatus },
      },
    });

    return this.sanitizeConnection(conn);
  }

  private async getOwnedConnection(userId: string, providerRaw: string) {
    const adapter = this.getAdapter(providerRaw);
    const conn = await this.prisma.integrationConnection.findUnique({
      where: { userId_provider: { userId, provider: adapter.provider } },
    });
    if (!conn) {
      throw new NotFoundException(`No ${adapter.provider} connection found for current user`);
    }
    return { adapter, conn };
  }

  async refreshConnectionToken(userId: string, providerRaw: string) {
    const startedAt = Date.now();
    const { adapter, conn } = await this.getOwnedConnection(userId, providerRaw);
    const env = this.getEnvMap();
    if (!adapter.isConfigured(env)) {
      throw new BadRequestException(`${adapter.provider} credentials are not configured`);
    }
    if (!conn.encryptedRefreshToken) {
      throw new BadRequestException(
        'No refresh token stored for this connection; please re-authorize via OAuth.',
      );
    }

    const encKey = resolveEncryptionKey(env);
    try {
      const refreshToken = decryptSecret(conn.encryptedRefreshToken, encKey);
      const refreshed = await adapter.refreshAccessToken({ refreshToken, env });

      const updated = await this.prisma.integrationConnection.update({
        where: { id: conn.id },
        data: {
          status: 'CONNECTED',
          encryptedAccessToken: encryptSecret(refreshed.accessToken, encKey),
          ...(refreshed.refreshToken
            ? { encryptedRefreshToken: encryptSecret(refreshed.refreshToken, encKey) }
            : {}),
          tokenType: refreshed.tokenType,
          tokenExpiresAt: new Date(Date.now() + refreshed.expiresInSeconds * 1000),
          ...(refreshed.scopes.length > 0 ? { grantedScopes: refreshed.scopes } : {}),
          lastError: null,
          healthStatus: 'HEALTHY',
        },
      });

      await this.prisma.integrationSyncLog.create({
        data: {
          connectionId: conn.id,
          userId,
          provider: adapter.provider,
          action: 'TOKEN_REFRESH',
          status: 'SUCCESS',
          durationMs: Math.max(0, Date.now() - startedAt),
        },
      });

      return this.sanitizeConnection(updated);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Token refresh failed';
      await this.prisma.integrationConnection.update({
        where: { id: conn.id },
        data: {
          status: 'EXPIRED',
          healthStatus: 'ERROR',
          lastError: msg,
        },
      });
      await this.prisma.integrationSyncLog.create({
        data: {
          connectionId: conn.id,
          userId,
          provider: adapter.provider,
          action: 'TOKEN_REFRESH',
          status: 'FAILED',
          durationMs: Math.max(0, Date.now() - startedAt),
          errorMessage: msg,
        },
      });
      throw err;
    }
  }

  private async resolveValidAccessToken(userId: string, providerRaw: string): Promise<string> {
    const { conn } = await this.getOwnedConnection(userId, providerRaw);
    if (conn.status === 'DISCONNECTED' || conn.status === 'REVOKED') {
      throw new BadRequestException(`${conn.provider} integration is ${conn.status.toLowerCase()}`);
    }
    if (!conn.encryptedAccessToken) {
      throw new BadRequestException('No access token stored; reconnect integration');
    }

    const expiresSoon =
      conn.tokenExpiresAt && conn.tokenExpiresAt.getTime() <= Date.now() + 60_000;

    if (expiresSoon && conn.encryptedRefreshToken) {
      await this.refreshConnectionToken(userId, conn.provider);
      const refreshed = await this.prisma.integrationConnection.findUniqueOrThrow({
        where: { id: conn.id },
      });
      return decryptSecret(refreshed.encryptedAccessToken!, resolveEncryptionKey(this.getEnvMap()));
    }

    return decryptSecret(conn.encryptedAccessToken, resolveEncryptionKey(this.getEnvMap()));
  }

  /**
   * Internal service-to-service helper for EmailIntelligenceService.
   * Never exposed directly over HTTP.
   */
  async getAuthorizedProviderContext(userId: string, providerRaw: string) {
    const { conn } = await this.getOwnedConnection(userId, providerRaw);
    const accessToken = await this.resolveValidAccessToken(userId, conn.provider);
    return {
      connectionId: conn.id,
      provider: conn.provider,
      accountEmail: conn.accountEmail,
      accessToken,
      grantedScopes: conn.grantedScopes ?? [],
      settings: (conn.settingsJson as Record<string, unknown> | null) ?? DEFAULT_SETTINGS,
    };
  }

  async markConnectionSyncOutcome(params: {
    connectionId: string;
    userId: string;
    provider: string;
    success: boolean;
    itemsProcessed: number;
    durationMs: number;
    details?: Record<string, unknown>;
    errorMessage?: string;
  }) {
    await this.prisma.integrationConnection.update({
      where: { id: params.connectionId },
      data: params.success
        ? {
            status: 'CONNECTED',
            healthStatus: 'HEALTHY',
            lastSyncAt: new Date(),
            lastError: null,
          }
        : {
            status: 'ERROR',
            healthStatus: 'ERROR',
            lastError: params.errorMessage ?? 'Email sync failed',
          },
    });
    await this.prisma.integrationSyncLog.create({
      data: {
        connectionId: params.connectionId,
        userId: params.userId,
        provider: params.provider,
        action: 'SYNC',
        status: params.success ? 'SUCCESS' : 'FAILED',
        itemsProcessed: params.itemsProcessed,
        durationMs: params.durationMs,
        detailsJson: (params.details ?? null) as Prisma.InputJsonValue,
        errorMessage: params.errorMessage,
      },
    });
  }

  async checkHealth(userId: string, providerRaw: string) {
    const startedAt = Date.now();
    const { adapter, conn } = await this.getOwnedConnection(userId, providerRaw);

    try {
      const accessToken = await this.resolveValidAccessToken(userId, providerRaw);
      const result = await adapter.checkHealth({ accessToken });

      const updated = await this.prisma.integrationConnection.update({
        where: { id: conn.id },
        data: {
          status: result.healthy ? 'CONNECTED' : 'ERROR',
          healthStatus: result.healthy ? 'HEALTHY' : 'ERROR',
          accountEmail: result.accountEmail ?? conn.accountEmail,
          externalAccountId: result.externalAccountId ?? conn.externalAccountId,
          lastHealthCheckAt: new Date(),
          lastError: result.healthy ? null : (result.errorMessage ?? 'Health check failed'),
        },
      });

      await this.prisma.integrationSyncLog.create({
        data: {
          connectionId: conn.id,
          userId,
          provider: adapter.provider,
          action: 'HEALTH_CHECK',
          status: result.healthy ? 'SUCCESS' : 'FAILED',
          durationMs: Math.max(0, Date.now() - startedAt),
          detailsJson: result.details as Prisma.InputJsonValue,
          errorMessage: result.errorMessage,
        },
      });

      return this.sanitizeConnection(updated);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Health check failed';
      const updated = await this.prisma.integrationConnection.update({
        where: { id: conn.id },
        data: {
          status: 'ERROR',
          healthStatus: 'ERROR',
          lastHealthCheckAt: new Date(),
          lastError: msg,
        },
      });
      await this.prisma.integrationSyncLog.create({
        data: {
          connectionId: conn.id,
          userId,
          provider: adapter.provider,
          action: 'HEALTH_CHECK',
          status: 'FAILED',
          durationMs: Math.max(0, Date.now() - startedAt),
          errorMessage: msg,
        },
      });
      return this.sanitizeConnection(updated);
    }
  }

  async syncNow(userId: string, providerRaw: string) {
    const startedAt = Date.now();
    const { adapter, conn } = await this.getOwnedConnection(userId, providerRaw);

    try {
      const accessToken = await this.resolveValidAccessToken(userId, providerRaw);
      const syncResult = await adapter.syncMetadata({
        accessToken,
        settings: (conn.settingsJson as Record<string, unknown> | null) ?? null,
      });

      const updated = await this.prisma.integrationConnection.update({
        where: { id: conn.id },
        data: {
          status: 'CONNECTED',
          healthStatus: 'HEALTHY',
          lastSyncAt: new Date(),
          lastError: null,
        },
      });

      await this.prisma.integrationSyncLog.create({
        data: {
          connectionId: conn.id,
          userId,
          provider: adapter.provider,
          action: 'SYNC',
          status: 'SUCCESS',
          itemsProcessed: syncResult.itemsProcessed,
          durationMs: Math.max(0, Date.now() - startedAt),
          detailsJson: syncResult.details as Prisma.InputJsonValue,
        },
      });

      return this.sanitizeConnection(updated);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sync failed';
      await this.prisma.integrationConnection.update({
        where: { id: conn.id },
        data: {
          status: 'ERROR',
          healthStatus: 'ERROR',
          lastError: msg,
        },
      });
      await this.prisma.integrationSyncLog.create({
        data: {
          connectionId: conn.id,
          userId,
          provider: adapter.provider,
          action: 'SYNC',
          status: 'FAILED',
          durationMs: Math.max(0, Date.now() - startedAt),
          errorMessage: msg,
        },
      });
      throw err;
    }
  }

  async recoverConnection(userId: string, providerRaw: string) {
    const { conn } = await this.getOwnedConnection(userId, providerRaw);
    if (conn.encryptedRefreshToken) {
      await this.refreshConnectionToken(userId, providerRaw);
    }
    return this.checkHealth(userId, providerRaw);
  }

  async updateSettings(
    userId: string,
    providerRaw: string,
    dto: UpdateIntegrationSettingsDto,
  ) {
    const { conn } = await this.getOwnedConnection(userId, providerRaw);
    const nextSettings = {
      ...DEFAULT_SETTINGS,
      ...((conn.settingsJson as Record<string, unknown> | null) ?? {}),
      ...(dto.syncEnabled !== undefined ? { syncEnabled: dto.syncEnabled } : {}),
      ...(dto.syncIntervalMinutes !== undefined
        ? { syncIntervalMinutes: dto.syncIntervalMinutes }
        : {}),
      ...(dto.syncDirection !== undefined ? { syncDirection: dto.syncDirection } : {}),
      ...(dto.autoCreateTasksFromEmails !== undefined
        ? { autoCreateTasksFromEmails: dto.autoCreateTasksFromEmails }
        : {}),
      ...(dto.conflictPolicy !== undefined ? { conflictPolicy: dto.conflictPolicy } : {}),
    };

    const updated = await this.prisma.integrationConnection.update({
      where: { id: conn.id },
      data: {
        settingsJson: nextSettings as Prisma.InputJsonValue,
      },
    });
    return this.sanitizeConnection(updated);
  }

  async updatePermissions(
    userId: string,
    providerRaw: string,
    dto: UpdateIntegrationPermissionsDto,
  ) {
    const { adapter, conn } = await this.getOwnedConnection(userId, providerRaw);
    const meta = adapter.getMetadata(this.getEnvMap());
    const validatedScopes = this.validateRequestedScopes(meta, dto.scopes);

    const updated = await this.prisma.integrationConnection.update({
      where: { id: conn.id },
      data: {
        requestedScopes: validatedScopes,
      },
    });

    const grantedSet = new Set(conn.grantedScopes);
    const requiresReauth = validatedScopes.some((s) => !grantedSet.has(s));

    return {
      connection: this.sanitizeConnection(updated),
      requiresReauth,
    };
  }

  async revokePermissions(userId: string, providerRaw: string) {
    const startedAt = Date.now();
    const { adapter, conn } = await this.getOwnedConnection(userId, providerRaw);
    const env = this.getEnvMap();
    const encKey = resolveEncryptionKey(env);
    let remoteRevoked = false;

    if (adapter.revokeToken) {
      const tokenEncrypted = conn.encryptedRefreshToken || conn.encryptedAccessToken;
      if (tokenEncrypted) {
        try {
          const plaintext = decryptSecret(tokenEncrypted, encKey);
          remoteRevoked = await adapter.revokeToken({ token: plaintext });
        } catch (err) {
          this.logger.warn(`Best-effort revocation warning for ${adapter.provider}: ${String(err)}`);
        }
      }
    }

    const updated = await this.prisma.integrationConnection.update({
      where: { id: conn.id },
      data: {
        status: 'REVOKED',
        healthStatus: 'UNKNOWN',
        encryptedAccessToken: null,
        encryptedRefreshToken: null,
        tokenExpiresAt: null,
        grantedScopes: [],
        lastError: null,
      },
    });

    await this.prisma.integrationSyncLog.create({
      data: {
        connectionId: conn.id,
        userId,
        provider: adapter.provider,
        action: 'REVOKE',
        status: 'SUCCESS',
        durationMs: Math.max(0, Date.now() - startedAt),
        detailsJson: { remoteRevoked },
      },
    });

    return this.sanitizeConnection(updated);
  }

  async disconnect(userId: string, providerRaw: string) {
    const startedAt = Date.now();
    const { adapter, conn } = await this.getOwnedConnection(userId, providerRaw);
    const env = this.getEnvMap();
    const encKey = resolveEncryptionKey(env);

    if (adapter.revokeToken) {
      const tokenEncrypted = conn.encryptedRefreshToken || conn.encryptedAccessToken;
      if (tokenEncrypted) {
        try {
          const plaintext = decryptSecret(tokenEncrypted, encKey);
          await adapter.revokeToken({ token: plaintext });
        } catch {
          // Best-effort disconnect
        }
      }
    }

    const updated = await this.prisma.integrationConnection.update({
      where: { id: conn.id },
      data: {
        status: 'DISCONNECTED',
        healthStatus: 'UNKNOWN',
        accountEmail: null,
        externalAccountId: null,
        encryptedAccessToken: null,
        encryptedRefreshToken: null,
        tokenExpiresAt: null,
        grantedScopes: [],
        requestedScopes: [],
        lastError: null,
      },
    });

    await this.prisma.integrationSyncLog.create({
      data: {
        connectionId: conn.id,
        userId,
        provider: adapter.provider,
        action: 'DISCONNECT',
        status: 'SUCCESS',
        durationMs: Math.max(0, Date.now() - startedAt),
      },
    });

    return this.sanitizeConnection(updated);
  }

  getFrontendCallbackRedirectUrl(params: { provider?: string; error?: string }): string {
    const env = this.getEnvMap();
    const baseFrontend = (env.CORS_ORIGIN || 'http://localhost:3000')
      .split(',')[0]
      .trim()
      .replace(/\/$/, '');
    const url = new URL(`${baseFrontend}/integrations`);
    if (params.provider) url.searchParams.set('connected', params.provider);
    if (params.error) url.searchParams.set('oauth_error', params.error);
    return url.toString();
  }
}
