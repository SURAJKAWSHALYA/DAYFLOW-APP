export type IntegrationProviderKey =
  | 'GMAIL'
  | 'GOOGLE_CALENDAR'
  | 'MICROSOFT_OUTLOOK'
  | 'MICROSOFT_CALENDAR';

export type IntegrationCategory = 'EMAIL' | 'CALENDAR' | 'CLOUD_DOCS' | 'COMMUNICATION';

export interface IntegrationScopeOption {
  scope: string;
  label: string;
  description: string;
  required: boolean;
}

export interface IntegrationProviderMetadata {
  provider: IntegrationProviderKey | string;
  name: string;
  vendor: string;
  category: IntegrationCategory;
  protocol: 'OAUTH2_PKCE' | 'IMAP_SMTP' | 'CALDAV' | 'WEBHOOK_OAUTH';
  description: string;
  availability: 'SUPPORTED' | 'PLANNED';
  configured: boolean;
  missingConfigKeys: string[];
  minScopes: string[];
  optionalScopes: string[];
  scopeOptions: IntegrationScopeOption[];
}

export interface OAuthTokenResponse {
  accessToken: string;
  refreshToken?: string;
  tokenType: string;
  expiresInSeconds: number;
  scopes: string[];
  accountEmail?: string;
  externalAccountId?: string;
}

export interface ProviderHealthCheckResult {
  healthy: boolean;
  accountEmail?: string;
  externalAccountId?: string;
  details: Record<string, unknown>;
  errorMessage?: string;
}

export interface ProviderSyncResult {
  itemsProcessed: number;
  details: Record<string, unknown>;
}

export interface IntegrationProviderAdapter {
  readonly provider: IntegrationProviderKey;
  getMetadata(env?: Record<string, string | undefined>): IntegrationProviderMetadata;
  isConfigured(env?: Record<string, string | undefined>): boolean;
  getDefaultRedirectUri(env?: Record<string, string | undefined>): string;
  buildAuthorizationUrl(params: {
    state: string;
    codeChallenge: string;
    redirectUri: string;
    scopes: string[];
    env?: Record<string, string | undefined>;
  }): string;
  exchangeCodeForTokens(params: {
    code: string;
    codeVerifier: string;
    redirectUri: string;
    env?: Record<string, string | undefined>;
  }): Promise<OAuthTokenResponse>;
  refreshAccessToken(params: {
    refreshToken: string;
    env?: Record<string, string | undefined>;
  }): Promise<OAuthTokenResponse>;
  checkHealth(params: {
    accessToken: string;
  }): Promise<ProviderHealthCheckResult>;
  syncMetadata(params: {
    accessToken: string;
    settings?: Record<string, unknown> | null;
  }): Promise<ProviderSyncResult>;
  revokeToken?(params: {
    token: string;
    env?: Record<string, string | undefined>;
  }): Promise<boolean>;
}

export const FUTURE_INTEGRATION_CATALOG: IntegrationProviderMetadata[] = [
  {
    provider: 'IMAP_EMAIL',
    name: 'Generic Email (IMAP / OAuth)',
    vendor: 'Standard Mail Protocols',
    category: 'EMAIL',
    protocol: 'IMAP_SMTP',
    description: 'Extensible adapter slot for standards-based IMAP/SMTP mail providers without storing plaintext passwords.',
    availability: 'PLANNED',
    configured: false,
    missingConfigKeys: [],
    minScopes: [],
    optionalScopes: [],
    scopeOptions: [],
  },
  {
    provider: 'CALDAV_CALENDAR',
    name: 'Apple / CalDAV Calendar',
    vendor: 'CalDAV Standard',
    category: 'CALENDAR',
    protocol: 'CALDAV',
    description: 'Extensible adapter slot for iCloud, Fastmail, and Nextcloud CalDAV calendars.',
    availability: 'PLANNED',
    configured: false,
    missingConfigKeys: [],
    minScopes: [],
    optionalScopes: [],
    scopeOptions: [],
  },
  {
    provider: 'CLOUD_DOCUMENTS',
    name: 'Cloud Document Providers',
    vendor: 'Drive / OneDrive / Notion',
    category: 'CLOUD_DOCS',
    protocol: 'OAUTH2_PKCE',
    description: 'Extensible adapter slot for read-only study materials and project documentation attachments.',
    availability: 'PLANNED',
    configured: false,
    missingConfigKeys: [],
    minScopes: [],
    optionalScopes: [],
    scopeOptions: [],
  },
  {
    provider: 'COMMUNICATION_SERVICES',
    name: 'Communication Services',
    vendor: 'Slack / Teams',
    category: 'COMMUNICATION',
    protocol: 'WEBHOOK_OAUTH',
    description: 'Extensible adapter slot for digest notifications and focus status presence.',
    availability: 'PLANNED',
    configured: false,
    missingConfigKeys: [],
    minScopes: [],
    optionalScopes: [],
    scopeOptions: [],
  },
];
