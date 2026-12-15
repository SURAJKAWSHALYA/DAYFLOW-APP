import { BadRequestException, BadGatewayException } from '@nestjs/common';
import {
  IntegrationProviderAdapter,
  IntegrationProviderKey,
  IntegrationProviderMetadata,
  IntegrationScopeOption,
  OAuthTokenResponse,
  ProviderHealthCheckResult,
  ProviderSyncResult,
} from './integration-provider.adapter';

function isNonPlaceholder(value: string | undefined): boolean {
  if (!value) return false;
  const trimmed = value.trim();
  if (trimmed.length < 8) return false;
  const lower = trimmed.toLowerCase();
  return (
    !lower.startsWith('your-') &&
    !lower.includes('placeholder') &&
    !lower.includes('replace-me') &&
    !lower.includes('example')
  );
}

abstract class BaseOAuthPkceAdapter implements IntegrationProviderAdapter {
  abstract readonly provider: IntegrationProviderKey;
  protected abstract readonly name: string;
  protected abstract readonly vendor: string;
  protected abstract readonly category: 'EMAIL' | 'CALENDAR';
  protected abstract readonly description: string;
  protected abstract readonly clientIdEnvKey: string;
  protected abstract readonly clientSecretEnvKey: string;
  protected abstract readonly redirectEnvKey: string;
  protected abstract readonly authorizationEndpoint: string;
  protected abstract readonly tokenEndpoint: string;
  protected abstract readonly revocationEndpoint?: string;
  protected abstract readonly scopeOptions: IntegrationScopeOption[];
  protected abstract readonly extraAuthParams?: Record<string, string>;

  protected getCredentials(env: Record<string, string | undefined> = process.env) {
    const clientId = env[this.clientIdEnvKey]?.trim();
    const clientSecret = env[this.clientSecretEnvKey]?.trim();
    return { clientId, clientSecret };
  }

  getMissingConfigKeys(env: Record<string, string | undefined> = process.env): string[] {
    const { clientId, clientSecret } = this.getCredentials(env);
    const missing: string[] = [];
    if (!isNonPlaceholder(clientId)) missing.push(this.clientIdEnvKey);
    if (!isNonPlaceholder(clientSecret)) missing.push(this.clientSecretEnvKey);
    return missing;
  }

  isConfigured(env: Record<string, string | undefined> = process.env): boolean {
    return this.getMissingConfigKeys(env).length === 0;
  }

  getDefaultRedirectUri(env: Record<string, string | undefined> = process.env): string {
    return (
      env[this.redirectEnvKey]?.trim() ||
      env.INTEGRATION_OAUTH_REDIRECT_URI?.trim() ||
      'http://localhost:4000/api/v1/integrations/oauth/callback'
    );
  }

  getMetadata(env: Record<string, string | undefined> = process.env): IntegrationProviderMetadata {
    const missingConfigKeys = this.getMissingConfigKeys(env);
    const minScopes = this.scopeOptions.filter((s) => s.required).map((s) => s.scope);
    const optionalScopes = this.scopeOptions.filter((s) => !s.required).map((s) => s.scope);
    return {
      provider: this.provider,
      name: this.name,
      vendor: this.vendor,
      category: this.category,
      protocol: 'OAUTH2_PKCE',
      description: this.description,
      availability: 'SUPPORTED',
      configured: missingConfigKeys.length === 0,
      missingConfigKeys,
      minScopes,
      optionalScopes,
      scopeOptions: this.scopeOptions,
    };
  }

  buildAuthorizationUrl(params: {
    state: string;
    codeChallenge: string;
    redirectUri: string;
    scopes: string[];
    env?: Record<string, string | undefined>;
  }): string {
    const env = params.env ?? process.env;
    const { clientId } = this.getCredentials(env);
    if (!this.isConfigured(env) || !clientId) {
      throw new BadRequestException(
        `${this.provider} is not configured. Missing: ${this.getMissingConfigKeys(env).join(', ')}`,
      );
    }

    const url = new URL(this.authorizationEndpoint);
    url.searchParams.set('client_id', clientId);
    url.searchParams.set('redirect_uri', params.redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', params.scopes.join(' '));
    url.searchParams.set('state', params.state);
    url.searchParams.set('code_challenge', params.codeChallenge);
    url.searchParams.set('code_challenge_method', 'S256');
    if (this.extraAuthParams) {
      for (const [k, v] of Object.entries(this.extraAuthParams)) {
        url.searchParams.set(k, v);
      }
    }
    return url.toString();
  }

  async exchangeCodeForTokens(params: {
    code: string;
    codeVerifier: string;
    redirectUri: string;
    env?: Record<string, string | undefined>;
  }): Promise<OAuthTokenResponse> {
    const env = params.env ?? process.env;
    const { clientId, clientSecret } = this.getCredentials(env);
    if (!this.isConfigured(env) || !clientId || !clientSecret) {
      throw new BadRequestException(`${this.provider} credentials are not configured`);
    }

    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code: params.code,
      redirect_uri: params.redirectUri,
      client_id: clientId,
      client_secret: clientSecret,
      code_verifier: params.codeVerifier,
    });

    const resp = await fetch(this.tokenEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      signal: AbortSignal.timeout(12000),
    });

    if (!resp.ok) {
      throw new BadGatewayException(
        `${this.provider} OAuth token exchange failed with status ${resp.status}`,
      );
    }

    const payload = (await resp.json()) as {
      access_token?: string;
      refresh_token?: string;
      token_type?: string;
      expires_in?: number;
      scope?: string;
    };
    if (!payload.access_token) {
      throw new BadGatewayException(`${this.provider} did not return an access token`);
    }

    return {
      accessToken: payload.access_token,
      refreshToken: payload.refresh_token,
      tokenType: payload.token_type || 'Bearer',
      expiresInSeconds: Number(payload.expires_in) || 3600,
      scopes: payload.scope ? payload.scope.split(/\s+/).filter(Boolean) : [],
    };
  }

  async refreshAccessToken(params: {
    refreshToken: string;
    env?: Record<string, string | undefined>;
  }): Promise<OAuthTokenResponse> {
    const env = params.env ?? process.env;
    const { clientId, clientSecret } = this.getCredentials(env);
    if (!this.isConfigured(env) || !clientId || !clientSecret) {
      throw new BadRequestException(`${this.provider} credentials are not configured`);
    }

    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: params.refreshToken,
      client_id: clientId,
      client_secret: clientSecret,
    });

    const resp = await fetch(this.tokenEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      signal: AbortSignal.timeout(12000),
    });

    if (!resp.ok) {
      throw new BadGatewayException(
        `${this.provider} token refresh failed with status ${resp.status}`,
      );
    }

    const payload = (await resp.json()) as {
      access_token?: string;
      refresh_token?: string;
      token_type?: string;
      expires_in?: number;
      scope?: string;
    };
    if (!payload.access_token) {
      throw new BadGatewayException(`${this.provider} refresh did not return an access token`);
    }

    return {
      accessToken: payload.access_token,
      refreshToken: payload.refresh_token,
      tokenType: payload.token_type || 'Bearer',
      expiresInSeconds: Number(payload.expires_in) || 3600,
      scopes: payload.scope ? payload.scope.split(/\s+/).filter(Boolean) : [],
    };
  }

  async revokeToken(params: { token: string }): Promise<boolean> {
    if (!this.revocationEndpoint) return false;
    try {
      const resp = await fetch(this.revocationEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: params.token }).toString(),
        signal: AbortSignal.timeout(8000),
      });
      return resp.ok;
    } catch {
      return false;
    }
  }

  abstract checkHealth(params: { accessToken: string }): Promise<ProviderHealthCheckResult>;
  abstract syncMetadata(params: {
    accessToken: string;
    settings?: Record<string, unknown> | null;
  }): Promise<ProviderSyncResult>;
}

export class GmailProviderAdapter extends BaseOAuthPkceAdapter {
  readonly provider = 'GMAIL' as const;
  protected readonly name = 'Gmail / Google Workspace';
  protected readonly vendor = 'Google';
  protected readonly category = 'EMAIL' as const;
  protected readonly description =
    'Read-only inbox triage and task extraction via Google OAuth 2.0 + PKCE (never stores email passwords).';
  protected readonly clientIdEnvKey = 'GOOGLE_CLIENT_ID';
  protected readonly clientSecretEnvKey = 'GOOGLE_CLIENT_SECRET';
  protected readonly redirectEnvKey = 'GOOGLE_REDIRECT_URI';
  protected readonly authorizationEndpoint = 'https://accounts.google.com/o/oauth2/v2/auth';
  protected readonly tokenEndpoint = 'https://oauth2.googleapis.com/token';
  protected readonly revocationEndpoint = 'https://oauth2.googleapis.com/revoke';
  protected readonly extraAuthParams = {
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
  };
  protected readonly scopeOptions: IntegrationScopeOption[] = [
    {
      scope: 'https://www.googleapis.com/auth/gmail.readonly',
      label: 'Read Email Messages',
      description: 'Minimum required scope to read inbox messages and threads.',
      required: true,
    },
    {
      scope: 'https://www.googleapis.com/auth/userinfo.email',
      label: 'Connected Account Email',
      description: 'Displays the connected Google email address in DAYFLOW.',
      required: true,
    },
    {
      scope: 'https://www.googleapis.com/auth/gmail.labels',
      label: 'Read & Organize Labels (Optional)',
      description: 'Allows reading and applying labels when triaging messages.',
      required: false,
    },
  ];

  async checkHealth(params: { accessToken: string }): Promise<ProviderHealthCheckResult> {
    const resp = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', {
      headers: { Authorization: `Bearer ${params.accessToken}` },
      signal: AbortSignal.timeout(10000),
    });
    if (!resp.ok) {
      return {
        healthy: false,
        details: { statusCode: resp.status },
        errorMessage: `Gmail API health check returned HTTP ${resp.status}`,
      };
    }
    const profile = (await resp.json()) as { emailAddress?: string; messagesTotal?: number };
    return {
      healthy: true,
      accountEmail: profile.emailAddress,
      externalAccountId: profile.emailAddress,
      details: { messagesTotal: profile.messagesTotal ?? 0 },
    };
  }

  async syncMetadata(params: { accessToken: string }): Promise<ProviderSyncResult> {
    const resp = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=10', {
      headers: { Authorization: `Bearer ${params.accessToken}` },
      signal: AbortSignal.timeout(10000),
    });
    if (!resp.ok) {
      throw new BadGatewayException(`Gmail sync probe failed (${resp.status})`);
    }
    const data = (await resp.json()) as { messages?: Array<{ id: string }> };
    return {
      itemsProcessed: data.messages?.length ?? 0,
      details: { recentMessageCount: data.messages?.length ?? 0 },
    };
  }
}

export class GoogleCalendarProviderAdapter extends BaseOAuthPkceAdapter {
  readonly provider = 'GOOGLE_CALENDAR' as const;
  protected readonly name = 'Google Calendar';
  protected readonly vendor = 'Google';
  protected readonly category = 'CALENDAR' as const;
  protected readonly description =
    'Sync external events and detect conflicts alongside your DAYFLOW schedule using minimum-scope OAuth 2.0 + PKCE.';
  protected readonly clientIdEnvKey = 'GOOGLE_CLIENT_ID';
  protected readonly clientSecretEnvKey = 'GOOGLE_CLIENT_SECRET';
  protected readonly redirectEnvKey = 'GOOGLE_REDIRECT_URI';
  protected readonly authorizationEndpoint = 'https://accounts.google.com/o/oauth2/v2/auth';
  protected readonly tokenEndpoint = 'https://oauth2.googleapis.com/token';
  protected readonly revocationEndpoint = 'https://oauth2.googleapis.com/revoke';
  protected readonly extraAuthParams = {
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
  };
  protected readonly scopeOptions: IntegrationScopeOption[] = [
    {
      scope: 'https://www.googleapis.com/auth/calendar.readonly',
      label: 'Read Calendar Events',
      description: 'Minimum required scope to read calendars and busy blocks.',
      required: true,
    },
    {
      scope: 'https://www.googleapis.com/auth/userinfo.email',
      label: 'Connected Account Email',
      description: 'Displays the connected Google account email.',
      required: true,
    },
    {
      scope: 'https://www.googleapis.com/auth/calendar.events',
      label: 'Two-Way Calendar Write (Optional)',
      description: 'Allows pushing confirmed DAYFLOW blocks to Google Calendar when enabled.',
      required: false,
    },
  ];

  async checkHealth(params: { accessToken: string }): Promise<ProviderHealthCheckResult> {
    const resp = await fetch(
      'https://www.googleapis.com/calendar/v3/users/me/calendarList?maxResults=5',
      {
        headers: { Authorization: `Bearer ${params.accessToken}` },
        signal: AbortSignal.timeout(10000),
      },
    );
    if (!resp.ok) {
      return {
        healthy: false,
        details: { statusCode: resp.status },
        errorMessage: `Google Calendar health check returned HTTP ${resp.status}`,
      };
    }
    const list = (await resp.json()) as {
      items?: Array<{ id: string; summary?: string; primary?: boolean }>;
    };
    const primary = list.items?.find((c) => c.primary) ?? list.items?.[0];
    return {
      healthy: true,
      accountEmail: primary?.id?.includes('@') ? primary.id : undefined,
      externalAccountId: primary?.id,
      details: { calendarCount: list.items?.length ?? 0 },
    };
  }

  async syncMetadata(params: { accessToken: string }): Promise<ProviderSyncResult> {
    const nowIso = new Date().toISOString();
    const nextWeekIso = new Date(Date.now() + 7 * 86400_000).toISOString();
    const url = `https://www.googleapis.com/calendar/v3/calendars/primary/events?timeMin=${encodeURIComponent(
      nowIso,
    )}&timeMax=${encodeURIComponent(nextWeekIso)}&singleEvents=true&maxResults=25`;
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${params.accessToken}` },
      signal: AbortSignal.timeout(10000),
    });
    if (!resp.ok) {
      throw new BadGatewayException(`Google Calendar sync failed (${resp.status})`);
    }
    const data = (await resp.json()) as { items?: Array<{ id: string }> };
    return {
      itemsProcessed: data.items?.length ?? 0,
      details: { windowDays: 7 },
    };
  }
}

export class MicrosoftOutlookProviderAdapter extends BaseOAuthPkceAdapter {
  readonly provider = 'MICROSOFT_OUTLOOK' as const;
  protected readonly name = 'Microsoft Outlook';
  protected readonly vendor = 'Microsoft 365';
  protected readonly category = 'EMAIL' as const;
  protected readonly description =
    'Read-only Outlook mail integration via Microsoft identity platform OAuth 2.0 + PKCE.';
  protected readonly clientIdEnvKey = 'MICROSOFT_CLIENT_ID';
  protected readonly clientSecretEnvKey = 'MICROSOFT_CLIENT_SECRET';
  protected readonly redirectEnvKey = 'MICROSOFT_REDIRECT_URI';
  protected readonly authorizationEndpoint =
    'https://login.microsoftonline.com/common/oauth2/v2.0/authorize';
  protected readonly tokenEndpoint =
    'https://login.microsoftonline.com/common/oauth2/v2.0/token';
  protected readonly revocationEndpoint = undefined;
  protected readonly extraAuthParams = { response_mode: 'query' };
  protected readonly scopeOptions: IntegrationScopeOption[] = [
    {
      scope: 'offline_access',
      label: 'Offline Refresh Access',
      description: 'Allows background token refresh without storing passwords.',
      required: true,
    },
    {
      scope: 'https://graph.microsoft.com/Mail.Read',
      label: 'Read Outlook Mail',
      description: 'Minimum required scope to read inbox messages.',
      required: true,
    },
    {
      scope: 'https://graph.microsoft.com/User.Read',
      label: 'Basic Profile Email',
      description: 'Displays the connected Microsoft email address.',
      required: true,
    },
  ];

  async checkHealth(params: { accessToken: string }): Promise<ProviderHealthCheckResult> {
    const resp = await fetch('https://graph.microsoft.com/v1.0/me?$select=id,mail,userPrincipalName', {
      headers: { Authorization: `Bearer ${params.accessToken}` },
      signal: AbortSignal.timeout(10000),
    });
    if (!resp.ok) {
      return {
        healthy: false,
        details: { statusCode: resp.status },
        errorMessage: `Microsoft Graph health check returned HTTP ${resp.status}`,
      };
    }
    const me = (await resp.json()) as { id?: string; mail?: string; userPrincipalName?: string };
    return {
      healthy: true,
      accountEmail: me.mail || me.userPrincipalName,
      externalAccountId: me.id,
      details: { graphConnected: true },
    };
  }

  async syncMetadata(params: { accessToken: string }): Promise<ProviderSyncResult> {
    const resp = await fetch('https://graph.microsoft.com/v1.0/me/messages?$top=10&$select=id', {
      headers: { Authorization: `Bearer ${params.accessToken}` },
      signal: AbortSignal.timeout(10000),
    });
    if (!resp.ok) {
      throw new BadGatewayException(`Microsoft Outlook sync failed (${resp.status})`);
    }
    const data = (await resp.json()) as { value?: Array<{ id: string }> };
    return {
      itemsProcessed: data.value?.length ?? 0,
      details: { recentMessageCount: data.value?.length ?? 0 },
    };
  }
}

export class MicrosoftCalendarProviderAdapter extends BaseOAuthPkceAdapter {
  readonly provider = 'MICROSOFT_CALENDAR' as const;
  protected readonly name = 'Microsoft 365 Calendar';
  protected readonly vendor = 'Microsoft 365';
  protected readonly category = 'CALENDAR' as const;
  protected readonly description =
    'Sync Microsoft 365 calendars and avoid scheduling conflicts via Microsoft Graph OAuth 2.0 + PKCE.';
  protected readonly clientIdEnvKey = 'MICROSOFT_CLIENT_ID';
  protected readonly clientSecretEnvKey = 'MICROSOFT_CLIENT_SECRET';
  protected readonly redirectEnvKey = 'MICROSOFT_REDIRECT_URI';
  protected readonly authorizationEndpoint =
    'https://login.microsoftonline.com/common/oauth2/v2.0/authorize';
  protected readonly tokenEndpoint =
    'https://login.microsoftonline.com/common/oauth2/v2.0/token';
  protected readonly revocationEndpoint = undefined;
  protected readonly extraAuthParams = { response_mode: 'query' };
  protected readonly scopeOptions: IntegrationScopeOption[] = [
    {
      scope: 'offline_access',
      label: 'Offline Refresh Access',
      description: 'Allows seamless token refresh without re-authenticating.',
      required: true,
    },
    {
      scope: 'https://graph.microsoft.com/Calendars.Read',
      label: 'Read Microsoft 365 Calendars',
      description: 'Minimum required scope to read events and free/busy slots.',
      required: true,
    },
    {
      scope: 'https://graph.microsoft.com/User.Read',
      label: 'Basic Profile Email',
      description: 'Displays the connected Microsoft 365 account.',
      required: true,
    },
    {
      scope: 'https://graph.microsoft.com/Calendars.ReadWrite',
      label: 'Two-Way Calendar Write (Optional)',
      description: 'Allows pushing confirmed DAYFLOW blocks to Microsoft 365 Calendar.',
      required: false,
    },
  ];

  async checkHealth(params: { accessToken: string }): Promise<ProviderHealthCheckResult> {
    const resp = await fetch('https://graph.microsoft.com/v1.0/me/calendars?$top=5&$select=id,name', {
      headers: { Authorization: `Bearer ${params.accessToken}` },
      signal: AbortSignal.timeout(10000),
    });
    if (!resp.ok) {
      return {
        healthy: false,
        details: { statusCode: resp.status },
        errorMessage: `Microsoft Calendar health check returned HTTP ${resp.status}`,
      };
    }
    const list = (await resp.json()) as { value?: Array<{ id: string; name: string }> };
    return {
      healthy: true,
      externalAccountId: list.value?.[0]?.id,
      details: { calendarCount: list.value?.length ?? 0 },
    };
  }

  async syncMetadata(params: { accessToken: string }): Promise<ProviderSyncResult> {
    const nowIso = new Date().toISOString();
    const nextWeekIso = new Date(Date.now() + 7 * 86400_000).toISOString();
    const graphUrl = `https://graph.microsoft.com/v1.0/me/calendarView?startDateTime=${encodeURIComponent(
      nowIso,
    )}&endDateTime=${encodeURIComponent(nextWeekIso)}&$top=25&$select=id`;
    const resp = await fetch(graphUrl, {
      headers: { Authorization: `Bearer ${params.accessToken}` },
      signal: AbortSignal.timeout(10000),
    });
    if (!resp.ok) {
      throw new BadGatewayException(`Microsoft Calendar sync failed (${resp.status})`);
    }
    const data = (await resp.json()) as { value?: Array<{ id: string }> };
    return {
      itemsProcessed: data.value?.length ?? 0,
      details: { windowDays: 7 },
    };
  }
}
