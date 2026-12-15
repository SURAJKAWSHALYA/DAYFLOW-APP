import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import {
  decryptSecret,
  encryptSecret,
  generatePkcePair,
  resolveEncryptionKey,
} from './common/crypto/token-crypto.util';
import { IntegrationsService } from './integrations/integrations.service';

describe('Phase 11 — Smart Integration Center & Credential Security', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('AES-256-GCM Encryption & PKCE', () => {
    it('encrypts and decrypts secrets cleanly and requires INTEGRATION_ENCRYPTION_KEY in production', () => {
      expect(() =>
        resolveEncryptionKey({ NODE_ENV: 'production', INTEGRATION_ENCRYPTION_KEY: '' }),
      ).toThrow(/INTEGRATION_ENCRYPTION_KEY/);

      const key = resolveEncryptionKey({
        NODE_ENV: 'production',
        INTEGRATION_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      });
      const encrypted = encryptSecret('super-secret-oauth-refresh-token', key);
      expect(encrypted.startsWith('v1:')).toBe(true);
      expect(encrypted).not.toContain('super-secret-oauth-refresh-token');
      expect(decryptSecret(encrypted, key)).toBe('super-secret-oauth-refresh-token');
    });

    it('generates valid S256 PKCE code verifier and challenge pair', () => {
      const pair = generatePkcePair();
      expect(pair.method).toBe('S256');
      const expectedChallenge = crypto
        .createHash('sha256')
        .update(pair.codeVerifier, 'ascii')
        .digest('base64url');
      expect(pair.codeChallenge).toBe(expectedChallenge);
    });
  });

  describe('IntegrationsService', () => {
    function createConfiguredMockConfig(overrides: Record<string, string> = {}) {
      const map: Record<string, string> = {
        NODE_ENV: 'test',
        JWT_ACCESS_SECRET: 'test-jwt-secret-material',
        GOOGLE_CLIENT_ID: '12345678-google-client.apps.googleusercontent.com',
        GOOGLE_CLIENT_SECRET: 'google-secret-value-12345',
        MICROSOFT_CLIENT_ID: '',
        MICROSOFT_CLIENT_SECRET: '',
        CORS_ORIGIN: 'http://localhost:3000',
        ...overrides,
      };
      return {
        get: jest.fn((k: string) => map[k]),
      } as unknown as ConfigService;
    }

    it('blocks OAuth start when credentials are missing and rejects unauthorized scopes', async () => {
      const prisma = {
        integrationOAuthState: { create: jest.fn() },
      } as any;
      const service = new IntegrationsService(prisma, createConfiguredMockConfig());

      // Unconfigured Microsoft Outlook must fail
      await expect(service.beginAuthorization('u1', 'MICROSOFT_OUTLOOK', {})).rejects.toThrow(
        BadRequestException,
      );

      // Arbitrary/excessive scope for configured Gmail must fail
      await expect(
        service.beginAuthorization('u1', 'GMAIL', {
          scopes: ['https://mail.google.com/'],
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('creates PKCE authorization URL, encrypts tokens on callback, never leaks tokens, and supports refresh/revoke', async () => {
      let storedOAuthState: any = null;
      let storedConn: any = null;

      const prisma = {
        integrationConnection: {
          findMany: jest.fn().mockResolvedValue([]),
          findUnique: jest.fn().mockImplementation(() => Promise.resolve(storedConn)),
          findUniqueOrThrow: jest.fn().mockImplementation(() => Promise.resolve(storedConn)),
          upsert: jest.fn().mockImplementation(({ create, update }) => {
            storedConn = {
              id: 'conn-1',
              createdAt: new Date(),
              updatedAt: new Date(),
              lastSyncAt: null,
              ...create,
              ...update,
            };
            return Promise.resolve(storedConn);
          }),
          update: jest.fn().mockImplementation(({ data }) => {
            storedConn = { ...storedConn, ...data, updatedAt: new Date() };
            return Promise.resolve(storedConn);
          }),
        },
        integrationOAuthState: {
          create: jest.fn().mockImplementation(({ data }) => {
            storedOAuthState = { id: 'state-1', consumedAt: null, ...data };
            return Promise.resolve(storedOAuthState);
          }),
          findFirst: jest.fn().mockImplementation(({ where }) => {
            if (storedOAuthState && storedOAuthState.stateHash === where.stateHash) {
              return Promise.resolve(storedOAuthState);
            }
            return Promise.resolve(null);
          }),
          update: jest.fn().mockImplementation(({ data }) => {
            storedOAuthState = { ...storedOAuthState, ...data };
            return Promise.resolve(storedOAuthState);
          }),
        },
        integrationSyncLog: {
          create: jest.fn().mockResolvedValue({ id: 'log-1' }),
        },
      } as any;

      const service = new IntegrationsService(prisma, createConfiguredMockConfig());

      const auth = await service.beginAuthorization('user-1', 'GMAIL', {});
      const parsedUrl = new URL(auth.authorizationUrl);
      expect(parsedUrl.searchParams.get('code_challenge_method')).toBe('S256');
      expect(parsedUrl.searchParams.get('code_challenge')).toBeTruthy();
      const rawState = parsedUrl.searchParams.get('state')!;
      expect(rawState).toBeTruthy();

      // Mock token exchange + Gmail profile health check
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            access_token: 'plaintext-google-access-token',
            refresh_token: 'plaintext-google-refresh-token',
            token_type: 'Bearer',
            expires_in: 3600,
            scope: 'https://www.googleapis.com/auth/gmail.readonly',
          }),
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ emailAddress: 'alex.morgan@gmail.com', messagesTotal: 42 }),
        } as Response);

      const connected = await service.completeOAuthCallback('user-1', 'GMAIL', 'auth-code-123', rawState);
      expect(connected.status).toBe('CONNECTED');
      expect(connected.accountEmail).toBe('alex.morgan@gmail.com');
      expect(connected.hasRefreshToken).toBe(true);
      // Verify sensitive tokens NEVER appear in serialized response
      const serialized = JSON.stringify(connected);
      expect(serialized).not.toContain('plaintext-google-access-token');
      expect(serialized).not.toContain('plaintext-google-refresh-token');
      expect(serialized).not.toContain('encryptedAccessToken');
      // Verify stored ciphertext in DB is encrypted
      expect(storedConn.encryptedAccessToken.startsWith('v1:')).toBe(true);
      expect(storedConn.encryptedRefreshToken.startsWith('v1:')).toBe(true);

      // Reusing same state fails
      await expect(
        service.completeOAuthCallback('user-1', 'GMAIL', 'auth-code-123', rawState),
      ).rejects.toThrow(/already been consumed/i);

      // Token refresh rotates access token cleanly
      jest.spyOn(global, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          access_token: 'rotated-google-access-token',
          token_type: 'Bearer',
          expires_in: 3600,
        }),
      } as Response);
      const refreshed = await service.refreshConnectionToken('user-1', 'GMAIL');
      expect(refreshed.status).toBe('CONNECTED');
      expect(JSON.stringify(refreshed)).not.toContain('rotated-google-access-token');

      // Revoke calls provider revoke and wipes encrypted tokens
      jest.spyOn(global, 'fetch').mockResolvedValueOnce({ ok: true } as Response);
      const revoked = await service.revokePermissions('user-1', 'GMAIL');
      expect(revoked.status).toBe('REVOKED');
      expect(revoked.hasRefreshToken).toBe(false);
      expect(storedConn.encryptedAccessToken).toBeNull();
      expect(storedConn.encryptedRefreshToken).toBeNull();
    });
  });
});
