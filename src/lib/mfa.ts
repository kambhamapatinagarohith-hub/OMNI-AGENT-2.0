import crypto from 'node:crypto';

/**
 * RFC 6238 TOTP (Time-based One-Time Password) & Recovery Code Engine.
 * Implemented strictly with Node built-in `crypto` (zero third-party dependencies).
 */

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const TOTP_STEP_SECONDS = 30;
const TOTP_DIGITS = 6;

export interface HashedRecoveryCode {
  salt: string;
  hash: string;
  usedAt?: string;
}

export function encodeBase32(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';

  for (let i = 0; i < buffer.length; i += 1) {
    value = (value << 8) | buffer[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }

  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function decodeBase32(input: string): Buffer {
  const cleaned = input.toUpperCase().replace(/[\s\-=]/g, '');
  if (!cleaned) {
    throw new Error('Invalid Base32 TOTP secret.');
  }

  let bits = 0;
  let value = 0;
  const bytes: number[] = [];

  for (let i = 0; i < cleaned.length; i += 1) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
    if (idx < 0) {
      throw new Error(`Invalid Base32 character "${cleaned[i]}".`);
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }

  return Buffer.from(bytes);
}

/**
 * Generates a 160-bit (20-byte) cryptographically secure Base32 TOTP secret.
 */
export function generateTotpSecret(byteLength = 20): string {
  const bytes = crypto.randomBytes(Math.max(16, Math.min(32, byteLength)));
  return encodeBase32(bytes);
}

/**
 * Builds a standards-compliant otpauth:// URI compatible with Google Authenticator,
 * Microsoft Authenticator, Authy, 1Password, and Apple Passwords.
 */
export function buildOtpAuthUri(params: {
  email: string;
  secret: string;
  issuer?: string;
}): string {
  const issuer = (params.issuer ?? 'OMNI AGENT 2.0').trim();
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(params.email.trim().toLowerCase())}`;
  const query = new URLSearchParams({
    secret: params.secret.replace(/\s+/g, '').toUpperCase(),
    issuer,
    algorithm: 'SHA1',
    digits: String(TOTP_DIGITS),
    period: String(TOTP_STEP_SECONDS),
  });
  return `otpauth://totp/${label}?${query.toString()}`;
}

/**
 * Generates a 6-digit RFC 6238 TOTP code for the given Base32 secret and timestamp.
 */
export function generateTotpCode(
  secret: string,
  timeMs = Date.now(),
  stepOffset = 0
): string {
  const key = decodeBase32(secret);
  const counter = Math.floor(timeMs / 1000 / TOTP_STEP_SECONDS) + stepOffset;
  const counterBuf = Buffer.alloc(8);
  const bigCounter = BigInt(Math.max(0, counter));
  counterBuf.writeBigUInt64BE(bigCounter, 0);

  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  const otp = binary % 10 ** TOTP_DIGITS;
  return String(otp).padStart(TOTP_DIGITS, '0');
}

/**
 * Constant-time TOTP verification supporting ±`windowSteps` clock drift tolerance.
 */
export function verifyTotpCode(
  secret: string,
  rawCode: string,
  options?: { windowSteps?: number; timeMs?: number }
): boolean {
  const normalized = String(rawCode ?? '').replace(/[\s-]/g, '');
  if (!/^\d{6}$/.test(normalized)) {
    return false;
  }

  const windowSteps = Math.max(0, Math.min(2, options?.windowSteps ?? 1));
  const timeMs = options?.timeMs ?? Date.now();
  const candidateBuf = Buffer.from(normalized, 'utf8');

  let matched = false;
  for (let offset = -windowSteps; offset <= windowSteps; offset += 1) {
    try {
      const expected = generateTotpCode(secret, timeMs, offset);
      const expectedBuf = Buffer.from(expected, 'utf8');
      if (
        expectedBuf.length === candidateBuf.length &&
        crypto.timingSafeEqual(expectedBuf, candidateBuf)
      ) {
        matched = true;
      }
    } catch {
      return false;
    }
  }
  return matched;
}

/**
 * Generates human-readable single-use recovery codes (e.g., ABCD-EF12).
 * Plaintext codes must be returned to the user ONCE on enrollment and never stored raw.
 */
export function generateRecoveryCodes(count = 8): string[] {
  const safeCount = Math.max(4, Math.min(16, Math.round(count)));
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // omits confusing 0/O/1/I
  const codes: string[] = [];
  for (let i = 0; i < safeCount; i += 1) {
    const bytes = crypto.randomBytes(8);
    let raw = '';
    for (let j = 0; j < 8; j += 1) {
      raw += alphabet[bytes[j] % alphabet.length];
    }
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4, 8)}`);
  }
  return codes;
}

export function normalizeRecoveryCode(code: string): string {
  return String(code ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

export function hashRecoveryCode(code: string): HashedRecoveryCode {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto
    .createHmac('sha256', Buffer.from(salt, 'hex'))
    .update(normalizeRecoveryCode(code))
    .digest('hex');
  return { salt, hash };
}

export function verifyRecoveryCodeHash(
  rawCode: string,
  entry: HashedRecoveryCode
): boolean {
  if (!entry || entry.usedAt) return false;
  const normalized = normalizeRecoveryCode(rawCode);
  if (normalized.length < 6) return false;
  try {
    const derived = Buffer.from(
      crypto
        .createHmac('sha256', Buffer.from(entry.salt, 'hex'))
        .update(normalized)
        .digest('hex'),
      'hex'
    );
    const expected = Buffer.from(entry.hash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}
