import * as crypto from 'crypto';

const VERSION_PREFIX = 'v1';
const IV_LENGTH = 12;

/**
 * Resolves a 32-byte AES-256 key from environment configuration.
 * - Requires INTEGRATION_ENCRYPTION_KEY in production.
 * - Supports 64-char hex, base64-encoded 32 bytes, or passphrase (hashed with SHA-256).
 */
export function resolveEncryptionKey(env: Record<string, string | undefined> = process.env): Buffer {
  const configured = env.INTEGRATION_ENCRYPTION_KEY?.trim();
  if (configured) {
    if (/^[0-9a-fA-F]{64}$/.test(configured)) {
      return Buffer.from(configured, 'hex');
    }
    try {
      const b64 = Buffer.from(configured, 'base64');
      if (b64.length === 32) {
        return b64;
      }
    } catch {
      // Fall through to deterministic SHA-256 derivation
    }
    return crypto.createHash('sha256').update(configured, 'utf8').digest();
  }

  const nodeEnv = (env.NODE_ENV ?? 'development').toLowerCase();
  if (nodeEnv === 'production') {
    throw new Error('INTEGRATION_ENCRYPTION_KEY must be configured in production');
  }

  const devSeed = env.JWT_ACCESS_SECRET?.trim() || 'dayflow-dev-integration-key-material';
  return crypto
    .createHash('sha256')
    .update(`dayflow-integration-aes256:${devSeed}`, 'utf8')
    .digest();
}

export function encryptSecret(
  plaintext: string,
  key: Buffer = resolveEncryptionKey(),
): string {
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return [
    VERSION_PREFIX,
    iv.toString('base64'),
    authTag.toString('base64'),
    ciphertext.toString('base64'),
  ].join(':');
}

export function decryptSecret(
  payload: string,
  key: Buffer = resolveEncryptionKey(),
): string {
  const parts = payload.split(':');
  if (parts.length !== 4 || parts[0] !== VERSION_PREFIX) {
    throw new Error('Invalid encrypted credential envelope');
  }
  const iv = Buffer.from(parts[1], 'base64');
  const authTag = Buffer.from(parts[2], 'base64');
  const ciphertext = Buffer.from(parts[3], 'base64');

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

export function generatePkcePair(): {
  codeVerifier: string;
  codeChallenge: string;
  method: 'S256';
} {
  const codeVerifier = crypto.randomBytes(32).toString('base64url');
  const codeChallenge = crypto
    .createHash('sha256')
    .update(codeVerifier, 'ascii')
    .digest('base64url');
  return { codeVerifier, codeChallenge, method: 'S256' };
}

export function hashOAuthState(state: string): string {
  return crypto.createHash('sha256').update(state, 'utf8').digest('hex');
}
