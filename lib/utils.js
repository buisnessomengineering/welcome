import { randomUUID, timingSafeEqual, scrypt as scryptCallback, randomBytes } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback);

export const statuses = ['New', 'Contacted', 'Quotation Sent', 'Follow-up', 'Converted', 'Closed'];
export const contentStatuses = ['draft', 'published', 'archived'];

export function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
}

export function safeJson(value) {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
}

export function limitString(value, max = 5000) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, max);
}

export function toBoolean(value) {
  return value === true || value === 1 || value === '1' || value === 'true' || value === 'on';
}

export function parseArray(value, maxItems = 60) {
  if (Array.isArray(value)) return value.slice(0, maxItems);
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed.slice(0, maxItems) : [];
    } catch {
      return value.split(/\r?\n/).map((entry) => entry.trim()).filter(Boolean).slice(0, maxItems);
    }
  }
  return [];
}

export function safeExternalUrl(value, fallback = '') {
  const candidate = limitString(value, 2000);
  if (!candidate) return fallback;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.toString();
  } catch { /* return safe fallback */ }
  return fallback;
}

export function csvCell(value) {
  let text = value == null ? '' : String(value);
  if (/^[\s]*[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export function csvRow(values) {
  return values.map(csvCell).join(',');
}

export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const derived = await scrypt(password, salt, 64);
  return `${salt}:${Buffer.from(derived).toString('hex')}`;
}

export async function verifyPassword(password, stored) {
  if (typeof stored !== 'string' || !stored.includes(':')) return false;
  const [salt, expectedHex] = stored.split(':');
  try {
    const actual = Buffer.from(await scrypt(password, salt, 64));
    const expected = Buffer.from(expectedHex, 'hex');
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export function safeTokenMatch(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function enquiryId() {
  const date = new Date();
  const ymd = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}`;
  return `OM-${ymd}-${randomUUID().slice(0, 8).toUpperCase()}`;
}

export function normalizePhone(value) {
  return limitString(value, 40).replace(/[^+\d()\s.-]/g, '').replace(/\s+/g, ' ').trim();
}

export function validEmail(value) {
  return !value || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export function youtubeId(value) {
  const input = limitString(value, 2000);
  const iframeSrc = input.match(/<iframe\b[^>]*\bsrc=["']([^"']+)["']/i)?.[1];
  const candidate = iframeSrc || input;
  try {
    const url = new URL(candidate);
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    if (host === 'youtu.be') return url.pathname.split('/').filter(Boolean)[0] || '';
    const allowedHost = host === 'youtube.com' || host.endsWith('.youtube.com') || host === 'youtube-nocookie.com' || host.endsWith('.youtube-nocookie.com');
    if (allowedHost) {
      if (url.pathname === '/watch') return url.searchParams.get('v') || '';
      const parts = url.pathname.split('/').filter(Boolean);
      if (['embed', 'shorts', 'live'].includes(parts[0])) return parts[1] || '';
    }
  } catch { /* malformed URLs are not embeddable */ }
  return '';
}

export function uploadPathToLocal(publicUploadsDir, publicPath) {
  if (typeof publicPath !== 'string' || !publicPath.startsWith('/media/')) return null;
  const name = publicPath.slice('/media/'.length);
  if (!name || name !== name.split(/[\\/]/).pop()) return null;
  return `${publicUploadsDir}/${name}`;
}
