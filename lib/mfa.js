import crypto from 'node:crypto';

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function generateTotpSecret(bytes = 20) {
  const buffer = crypto.randomBytes(bytes);
  let result = '';
  let accumulator = 0;
  let bits = 0;
  for (const byte of buffer) {
    accumulator = (accumulator << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      result += BASE32[(accumulator >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) result += BASE32[(accumulator << (5 - bits)) & 31];
  return result;
}

export function decodeBase32(value) {
  const text = String(value || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let accumulator = 0;
  let bits = 0;
  const output = [];
  for (const char of text) {
    const index = BASE32.indexOf(char);
    if (index < 0) continue;
    accumulator = (accumulator << 5) | index;
    bits += 5;
    if (bits >= 8) {
      output.push((accumulator >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(output);
}

export function totpForCounter(secret, counter, digits = 6) {
  const key = decodeBase32(secret);
  const counterBytes = Buffer.alloc(8);
  counterBytes.writeBigUInt64BE(BigInt(counter));
  const digest = crypto.createHmac('sha1', key).update(counterBytes).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary = ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);
  return String(binary % (10 ** digits)).padStart(digits, '0');
}

export function verifyTotp(secret, token, options = {}) {
  const code = String(token || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(code)) return null;
  const stepSeconds = options.stepSeconds || 30;
  const window = Number.isInteger(options.window) ? options.window : 1;
  const currentCounter = Math.floor((options.nowMs ?? Date.now()) / 1000 / stepSeconds);
  const expected = Buffer.from(code);
  for (let delta = -window; delta <= window; delta += 1) {
    const counter = currentCounter + delta;
    if (counter < 0) continue;
    const actual = Buffer.from(totpForCounter(secret, counter));
    if (actual.length === expected.length && crypto.timingSafeEqual(actual, expected)) return counter;
  }
  return null;
}

function encryptionKey(sessionSecret) {
  return Buffer.from(crypto.hkdfSync(
    'sha256',
    Buffer.from(String(sessionSecret)),
    Buffer.from('om-engineering-mfa-v1'),
    Buffer.from('totp-secret-encryption'),
    32
  ));
}

export function encryptTotpSecret(secret, sessionSecret) {
  const key = encryptionKey(sessionSecret);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(String(secret), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv, tag, ciphertext].map((part) => part.toString('base64url')).join('.');
}

export function decryptTotpSecret(stored, sessionSecret) {
  const [ivEncoded, tagEncoded, cipherEncoded] = String(stored || '').split('.');
  if (!ivEncoded || !tagEncoded || !cipherEncoded) throw new Error('Stored authenticator secret is invalid.');
  const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(sessionSecret), Buffer.from(ivEncoded, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagEncoded, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(cipherEncoded, 'base64url')),
    decipher.final()
  ]).toString('utf8');
}

export function authCodeDigest(code, sessionSecret, context = '') {
  return crypto.createHmac('sha256', String(sessionSecret)).update(`${context}|${String(code)}`).digest('hex');
}
