import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express from 'express';
import session from 'express-session';
import helmet from 'helmet';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import { parse as parseCsv } from 'csv-parse/sync';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse } from '@simplewebauthn/server';
import {
  db, ROOT, PUBLIC_UPLOADS_DIR, PRIVATE_UPLOADS_DIR, getSettings, saveSettings, now, slugify
} from './lib/db.js';
import { SQLiteSessionStore } from './lib/session-store.js';
import {
  escapeHtml, safeJson, limitString, toBoolean, parseArray, csvRow,
  hashPassword, verifyPassword, safeTokenMatch, enquiryId, normalizePhone, validEmail, youtubeId,
  uploadPathToLocal, statuses, contentStatuses
} from './lib/utils.js';
import { emailConfigured, sendAdminLoginCode, sendEnquiryNotification } from './lib/mailer.js';
import { generateTotpSecret, encryptTotpSecret, decryptTotpSecret, verifyTotp, authCodeDigest } from './lib/mfa.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(ROOT, 'public');
const INDEX_FILE = path.join(PUBLIC_DIR, 'index.html');
const app = express();
const prod = process.env.NODE_ENV === 'production';
const port = Number(process.env.PORT || 3000);
const SESSION_SECRET = process.env.SESSION_SECRET?.trim() || crypto.randomBytes(48).toString('hex');
const hasAdmin = () => Boolean(db.prepare('SELECT id FROM admins LIMIT 1').get());
const setupToken = process.env.ADMIN_SETUP_TOKEN?.trim() || crypto.randomBytes(24).toString('hex');

if (!process.env.SESSION_SECRET) {
  console.warn('[security] SESSION_SECRET is unset. A temporary secret was generated; set a stable secret in .env before production.');
}
if (!process.env.ADMIN_SETUP_TOKEN && !hasAdmin()) {
  console.warn(`[setup] One-time first-admin setup token: ${setupToken}`);
  console.warn('[setup] Enter this token on /admindhruv, then create your administrator account. Set ADMIN_SETUP_TOKEN in production.');
}
if (prod && !process.env.SESSION_SECRET) {
  console.error('[security] Refusing production startup without SESSION_SECRET.');
  process.exit(1);
}

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use((req, _res, next) => { req.cspNonce = crypto.randomBytes(18).toString('base64'); next(); });
app.use(helmet({
  // The in-app website preview is displayed in a sandboxed frame. Set a restrictive frame policy at the reverse proxy if this is deployed outside that preview.
  frameguard: false,
  hsts: prod ? { maxAge: 31536000, includeSubDomains: true, preload: false } : false,
  contentSecurityPolicy: false,
  crossOriginEmbedderPolicy: false
}));
app.use((req, res, next) => {
  const nonce = req.cspNonce;
  res.setHeader('Content-Security-Policy', [
    `default-src 'self'`, `base-uri 'self'`, `object-src 'none'`,
    `script-src 'self' 'nonce-${nonce}' https://www.googletagmanager.com`, `script-src-attr 'none'`,
    `style-src 'self' 'unsafe-inline'`, `img-src 'self' data: blob: https:`, `font-src 'self' data:`,
    `connect-src 'self' https://www.google-analytics.com https://analytics.google.com https://region1.google-analytics.com https://www.googletagmanager.com`,
    `frame-src 'self' https://www.youtube-nocookie.com https://www.youtube.com https://maps.google.com https://www.google.com`,
    `form-action 'self' https://wa.me https://www.google.com`
  ].join('; '));
  next();
});
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: false, limit: '2mb' }));
function sessionCookieAttributes(req) {
  const secure = prod || req.secure === true;
  return {
    httpOnly: true,
    secure,
    sameSite: prod ? 'strict' : (secure ? 'none' : 'lax'),
    // HTTPS workspace previews can be embedded as a third-party frame. Partitioned cookies let supported browsers keep this app's session isolated to that preview while preserving normal top-level localhost behavior.
    partitioned: !prod && secure
  };
}
app.use(session({
  name: 'omeng.sid',
  secret: SESSION_SECRET,
  store: new SQLiteSessionStore(db),
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: (req) => ({ ...sessionCookieAttributes(req), maxAge: 8 * 60 * 60 * 1000 })
}));

const asyncRoute = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 8, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Too many sign-in attempts. Please wait and try again.' } });
const mfaLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 12, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Too many authenticator, recovery or passkey attempts. Please wait and try again.' } });
const enquiryLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 6, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Too many enquiries from this connection. Please try again later.' } });
const eventLimiter = rateLimit({ windowMs: 60 * 1000, limit: 45, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Please slow down.' } });

const MIME_EXTENSIONS = {
  'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'application/pdf': '.pdf'
};
function createUploader(directory, kind, maxBytes = 12 * 1024 * 1024) {
  const allowed = kind === 'pdf' ? new Set(['application/pdf'])
    : kind === 'enquiry' ? new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
      : new Set(['image/jpeg', 'image/png', 'image/webp']);
  const storage = multer.diskStorage({
    destination: (_req, _file, callback) => callback(null, directory),
    filename: (_req, file, callback) => callback(null, `${crypto.randomUUID()}${MIME_EXTENSIONS[file.mimetype] || '.bin'}`)
  });
  return multer({
    storage,
    limits: { fileSize: maxBytes, files: 16, fields: 80, parts: 100 },
    fileFilter: (_req, file, callback) => allowed.has(file.mimetype)
      ? callback(null, true)
      : callback(new Error('Unsupported file type. Use JPG, PNG, WebP or PDF as appropriate.'))
  });
}
const imageUpload = createUploader(PUBLIC_UPLOADS_DIR, 'image', 12 * 1024 * 1024);
const pdfUpload = createUploader(PUBLIC_UPLOADS_DIR, 'pdf', 25 * 1024 * 1024);
const enquiryUpload = createUploader(PRIVATE_UPLOADS_DIR, 'enquiry', 8 * 1024 * 1024);

async function validateFileSignature(file) {
  const handle = await fs.promises.open(file.path, 'r');
  try {
    const buffer = Buffer.alloc(16);
    const { bytesRead } = await handle.read(buffer, 0, 16, 0);
    const head = buffer.subarray(0, bytesRead);
    if (file.mimetype === 'image/jpeg') return head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
    if (file.mimetype === 'image/png') return head.length >= 8 && head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    if (file.mimetype === 'image/webp') return head.length >= 12 && head.toString('ascii', 0, 4) === 'RIFF' && head.toString('ascii', 8, 12) === 'WEBP';
    if (file.mimetype === 'application/pdf') return head.toString('ascii', 0, 5) === '%PDF-';
    return false;
  } finally {
    await handle.close();
  }
}
async function verifyUploaded(files, res) {
  for (const file of files.filter(Boolean)) {
    let valid = false;
    try { valid = await validateFileSignature(file); } catch { valid = false; }
    if (!valid) {
      await Promise.all(files.filter(Boolean).map((item) => fs.promises.unlink(item.path).catch(() => {})));
      res.status(400).json({ error: 'The uploaded file did not match its declared file type.' });
      return false;
    }
  }
  return true;
}
const mediaNamePattern = /^[0-9a-f-]{36}\.(jpg|png|webp|pdf)$/i;
app.get('/media/:filename', (req, res, next) => {
  const filename = String(req.params.filename || '');
  if (!mediaNamePattern.test(filename)) return res.status(404).end();
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
  res.sendFile(path.join(PUBLIC_UPLOADS_DIR, filename), (error) => error && next(error));
});
app.use('/assets', express.static(path.join(PUBLIC_DIR, 'assets'), { maxAge: prod ? '7d' : 0, fallthrough: false }));
app.use('/css', express.static(path.join(PUBLIC_DIR, 'css'), { maxAge: prod ? '7d' : 0, fallthrough: false }));
app.use('/js', express.static(path.join(PUBLIC_DIR, 'js'), { maxAge: prod ? '7d' : 0, fallthrough: false }));
app.use('/templates', express.static(path.join(PUBLIC_DIR, 'templates'), { maxAge: 0, fallthrough: false }));

function adminOnly(req, res, next) {
  if (!isMfaAuthenticated(req)) {
    return res.status(401).json({ error: 'Password and authenticator verification are required. Please sign in again.' });
  }
  const admin = db.prepare('SELECT id, email FROM admins WHERE id = ?').get(req.session.adminId);
  if (!admin) {
    req.session.destroy(() => {});
    return res.status(401).json({ error: 'Your administrator session is no longer valid. Please sign in again.' });
  }
  req.admin = admin;
  next();
}
function requireCsrf(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const token = req.get('x-csrf-token');
  if (!safeTokenMatch(token, req.session?.csrfToken)) return res.status(403).json({ error: 'Security token expired. Refresh the dashboard and try again.' });
  next();
}
function newCsrf(req) {
  req.session.csrfToken = crypto.randomBytes(32).toString('hex');
  return req.session.csrfToken;
}
function regenerateSession(req) {
  return new Promise((resolve, reject) => req.session.regenerate((error) => error ? reject(error) : resolve()));
}
function saveSession(req) {
  return new Promise((resolve, reject) => req.session.save((error) => error ? reject(error) : resolve()));
}
function rpIdForRequest(req) {
  return new URL(publicOrigin(req)).hostname;
}
function pendingAdmin(req) {
  if (!req.session?.pendingAdminId || !Number.isFinite(req.session.pendingAuthAt) || Date.now() - req.session.pendingAuthAt > 15 * 60 * 1000) return null;
  return db.prepare('SELECT * FROM admins WHERE id = ?').get(req.session.pendingAdminId) || null;
}
function isMfaAuthenticated(req) {
  return Boolean(req.session?.adminId && Number.isFinite(req.session.mfaVerifiedAt) && Date.now() - req.session.mfaVerifiedAt <= 8 * 60 * 60 * 1000);
}
async function beginPendingLogin(req, admin, step) {
  await regenerateSession(req);
  req.session.pendingAdminId = admin.id;
  req.session.pendingAdminEmail = admin.email;
  req.session.pendingAuthAt = Date.now();
  req.session.pendingMfaStep = step;
  const csrfToken = newCsrf(req);
  await saveSession(req);
  return csrfToken;
}
async function finishAdminLogin(req, admin) {
  await regenerateSession(req);
  req.session.adminId = admin.id;
  req.session.adminEmail = admin.email;
  req.session.mfaVerifiedAt = Date.now();
  const csrfToken = newCsrf(req);
  db.prepare('UPDATE admins SET last_login_at = ? WHERE id = ?').run(now(), admin.id);
  await saveSession(req);
  return csrfToken;
}
function pendingMfaMethods(admin) {
  return {
    totp: Boolean(admin.totp_enabled),
    emailOtp: emailConfigured,
    passkey: Boolean(db.prepare('SELECT id FROM admin_passkeys WHERE admin_id = ? LIMIT 1').get(admin.id))
  };
}
function totpProvisioningUri(admin, secret) {
  const issuer = getSettings().companyName || 'OM ENGINEERING';
  const label = encodeURIComponent(`${issuer}:${admin.email}`);
  return `otpauth://totp/${label}?secret=${encodeURIComponent(secret)}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}
function normalizeYouTubeVideoUrl(value) {
  const id = youtubeId(value);
  return /^[A-Za-z0-9_-]{11}$/.test(id) ? `https://www.youtube.com/watch?v=${id}` : '';
}
function errorMessage(error) {
  return error instanceof Error ? error.message : 'The request could not be completed.';
}
async function createTotpEnrollment(admin) {
  const secret = generateTotpSecret();
  const encrypted = encryptTotpSecret(secret, SESSION_SECRET);
  db.prepare('UPDATE admins SET totp_pending_secret_enc = ? WHERE id = ?').run(encrypted, admin.id);
  const otpauthUri = totpProvisioningUri(admin, secret);
  const qrDataUrl = await QRCode.toDataURL(otpauthUri, { errorCorrectionLevel: 'M', margin: 2, width: 240 });
  return { secret, otpauthUri, qrDataUrl };
}
async function getTotpEnrollment(admin) {
  if (!admin?.totp_pending_secret_enc) return null;
  const secret = decryptTotpSecret(admin.totp_pending_secret_enc, SESSION_SECRET);
  const otpauthUri = totpProvisioningUri(admin, secret);
  const qrDataUrl = await QRCode.toDataURL(otpauthUri, { errorCorrectionLevel: 'M', margin: 2, width: 240 });
  return { secret, otpauthUri, qrDataUrl };
}
function parseJson(value, fallback = []) {
  try { return JSON.parse(value || ''); } catch { return fallback; }
}
function mapProductRow(row, includeImages = false) {
  if (!row) return null;
  const product = {
    id: row.id,
    categoryId: row.category_id,
    category: row.category_name || '',
    categorySlug: row.category_slug || '',
    name: row.name,
    slug: row.slug,
    model: row.model || '',
    shortDescription: row.short_description || '',
    description: row.description || '',
    mainImage: row.main_image || '',
    videoUrl: row.video_url || '',
    videoId: youtubeId(row.video_url || ''),
    brochurePath: row.brochure_path || '',
    features: parseJson(row.features_json, []),
    applications: parseJson(row.applications_json, []),
    featured: Boolean(row.featured),
    status: row.status,
    seoTitle: row.seo_title || '',
    seoDescription: row.seo_description || '',
    imageAlt: row.image_alt || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
  if (includeImages) {
    product.images = db.prepare('SELECT id, file_path AS path, caption, alt_text AS altText, sort_order AS sortOrder FROM product_images WHERE product_id = ? ORDER BY sort_order, created_at').all(row.id);
    product.specifications = db.prepare('SELECT id, label, value, sort_order AS sortOrder FROM product_specifications WHERE product_id = ? ORDER BY sort_order, rowid').all(row.id);
  }
  return product;
}
function productJoinSql(where = '') {
  return `SELECT p.*, c.name AS category_name, c.slug AS category_slug FROM products p LEFT JOIN categories c ON c.id = p.category_id ${where}`;
}
function getProductById(id, full = true) {
  const row = db.prepare(`${productJoinSql('WHERE p.id = ?')} LIMIT 1`).get(id);
  return mapProductRow(row, full);
}
function getPublicProductBySlug(slug) {
  const row = db.prepare(`${productJoinSql("WHERE p.slug = ? AND p.status = 'published'")} LIMIT 1`).get(slug);
  const product = mapProductRow(row, true);
  if (!product) return null;
  product.related = db.prepare(`${productJoinSql("WHERE p.category_id = ? AND p.id != ? AND p.status = 'published' ORDER BY p.featured DESC, p.updated_at DESC LIMIT 4")}`)
    .all(product.categoryId, product.id).map((item) => mapProductRow(item));
  return product;
}
function getAllAdminProducts() {
  return db.prepare(`${productJoinSql('ORDER BY p.updated_at DESC')}`).all().map((row) => mapProductRow(row, true));
}
function publicProductList(options = {}) {
  const page = Math.max(1, Number(options.page) || 1);
  const limit = Math.max(1, Math.min(48, Number(options.limit) || 12));
  const query = limitString(options.q, 120);
  const category = limitString(options.category, 100);
  const filters = ["p.status = 'published'"];
  const params = [];
  if (query) {
    const like = `%${query.replace(/[\\%_]/g, '\\$&')}%`;
    filters.push("(p.name LIKE ? ESCAPE '\\' OR p.model LIKE ? ESCAPE '\\' OR c.name LIKE ? ESCAPE '\\' OR p.short_description LIKE ? ESCAPE '\\')");
    params.push(like, like, like, like);
  }
  if (category) {
    filters.push('(c.slug = ? OR c.id = ?)');
    params.push(category, category);
  }
  const orderBy = ({ name_asc: 'p.name COLLATE NOCASE ASC', name_desc: 'p.name COLLATE NOCASE DESC', oldest: 'p.created_at ASC', newest: 'p.featured DESC, p.created_at DESC' })[options.sort] || 'p.featured DESC, p.name COLLATE NOCASE ASC';
  const where = `WHERE ${filters.join(' AND ')}`;
  const total = db.prepare(`SELECT COUNT(*) AS count FROM products p LEFT JOIN categories c ON c.id = p.category_id ${where}`).get(...params).count;
  const products = db.prepare(`${productJoinSql(`${where} ORDER BY ${orderBy} LIMIT ? OFFSET ?`)}`)
    .all(...params, limit, (page - 1) * limit).map((row) => mapProductRow(row));
  return { products, total, page, pages: Math.max(1, Math.ceil(total / limit)), limit };
}
function getCategoryByNameOrSlug(value) {
  const normalized = limitString(value, 160);
  if (!normalized) return null;
  return db.prepare('SELECT * FROM categories WHERE id = ? OR slug = ? OR name = ? COLLATE NOCASE LIMIT 1').get(normalized, slugify(normalized), normalized) || null;
}
function serializeAlbum(row, full = false) {
  if (!row) return null;
  const album = { id: row.id, title: row.title, slug: row.slug, description: row.description || '', status: row.status, sortOrder: row.sort_order, createdAt: row.created_at, updatedAt: row.updated_at };
  if (full) album.images = db.prepare('SELECT id, file_path AS path, caption, alt_text AS altText, sort_order AS sortOrder FROM gallery_images WHERE album_id = ? ORDER BY sort_order, created_at').all(row.id);
  return album;
}
function serializeVideo(row) {
  return row ? { id: row.id, title: row.title, description: row.description || '', url: row.url, youtubeId: row.youtube_id, category: row.category || '', featured: Boolean(row.featured), status: row.status, sortOrder: row.sort_order, createdAt: row.created_at, updatedAt: row.updated_at } : null;
}
function serializeEnquiry(row, withNotes = false) {
  if (!row) return null;
  const result = {
    id: row.id, name: row.name, company: row.company || '', phone: row.phone, email: row.email || '', productId: row.product_id,
    interestedMachine: row.interested_machine || '', details: row.details, hasAttachment: Boolean(row.attachment_path), status: row.status,
    source: row.source, createdAt: row.created_at, updatedAt: row.updated_at, productName: row.product_name || ''
  };
  if (withNotes) result.notes = db.prepare('SELECT n.id, n.note, n.created_at AS createdAt, a.email AS adminEmail FROM enquiry_notes n LEFT JOIN admins a ON a.id = n.admin_id WHERE n.enquiry_id = ? ORDER BY n.created_at DESC').all(row.id);
  return result;
}
function safeUploadPath(file) { return `/media/${path.basename(file.filename)}`; }
function safePrivatePath(file) { return path.basename(file.filename); }
function publicOrigin(req) {
  try {
    const configured = new URL(process.env.SITE_URL || '');
    if (configured.protocol === 'https:' || configured.protocol === 'http:') return configured.origin;
  } catch { /* fall back to the request host for preview and local development */ }
  return `${req.protocol}://${req.get('host')}`;
}
function websiteSchema(settings, origin) {
  const sameAs = [settings.googleBusinessUrl, settings.youtubeChannelUrl, settings.instagramUrl, settings.facebookUrl, settings.linkedinUrl].filter((url) => /^https:\/\//i.test(url || ''));
  return {
    '@context': 'https://schema.org',
    '@type': 'LocalBusiness',
    name: settings.companyName || 'OM ENGINEERING',
    url: origin,
    telephone: settings.phone || '+91 7000867606',
    email: settings.email || 'business.omengineering@gmail.com',
    description: settings.homepageDescription || 'Industrial machinery manufacturer in Indore, Madhya Pradesh.',
    address: {
      '@type': 'PostalAddress',
      streetAddress: '9/17/1 SDA X Compound, Lasudiya Mori, AB Road',
      addressLocality: 'Indore',
      postalCode: '453771',
      addressRegion: 'Madhya Pradesh',
      addressCountry: 'IN'
    },
    sameAs
  };
}
function renderDocument(req, { title = 'OM ENGINEERING | Precision Engineering. Reliable Machinery.', description = '', canonicalPath = req.path, image = getSettings().heroImage || '/assets/machine-hero.jpg', jsonLd = null, body = '' } = {}) {
  const origin = publicOrigin(req);
  const html = fs.readFileSync(INDEX_FILE, 'utf8');
  const ld = jsonLd ? (Array.isArray(jsonLd) ? jsonLd : [jsonLd]) : [websiteSchema(getSettings(), origin)];
  return html
    .replaceAll('%%TITLE%%', escapeHtml(title))
    .replaceAll('%%DESCRIPTION%%', escapeHtml(description || getSettings().homepageDescription))
    .replaceAll('%%CANONICAL%%', escapeHtml(`${origin}${canonicalPath}`))
    .replaceAll('%%OG_IMAGE%%', escapeHtml(image.startsWith('http') ? image : `${origin}${image}`))
    .replace('%%JSON_LD%%', `<script type="application/ld+json" nonce="${escapeHtml(req.cspNonce || '')}">${safeJson(ld.length === 1 ? ld[0] : ld)}</script>`)
    .replace('%%INITIAL_BODY%%', body);
}
function renderSsrProduct(product) {
  const specs = product.specifications.length
    ? `<section class="ssr-section"><h2>Technical specifications</h2><table>${product.specifications.map((spec) => `<tr><th>${escapeHtml(spec.label)}</th><td>${escapeHtml(spec.value)}</td></tr>`).join('')}</table></section>` : '';
  const image = product.mainImage ? `<img src="${escapeHtml(product.mainImage)}" alt="${escapeHtml(product.imageAlt || product.name)}" width="840" height="600">` : `<div class="ssr-image-placeholder">Product photograph to be added</div>`;
  return `<main class="ssr-product"><nav aria-label="Breadcrumb"><a href="/">Home</a> / <a href="/products">Products</a> / <span>${escapeHtml(product.name)}</span></nav><div class="ssr-product-grid"><div>${image}</div><div><p class="eyebrow">${escapeHtml(product.category || 'Industrial Machinery')}</p><h1>${escapeHtml(product.name)}</h1>${product.model ? `<p class="ssr-model">Model: ${escapeHtml(product.model)}</p>` : ''}<p>${escapeHtml(product.shortDescription || product.description)}</p><a class="ssr-cta" href="/contact?product=${encodeURIComponent(product.slug)}#enquiry">Request a Quote</a></div></div><section class="ssr-section"><h2>Product information</h2><p>${escapeHtml(product.description || product.shortDescription)}</p></section>${specs}</main>`;
}
function makeContentPage(req, routeInfo) {
  return resSendDocument(req, routeInfo);
}
function resSendDocument(req, routeInfo) {
  return renderDocument(req, routeInfo);
}

// Public read APIs — only published business content is exposed.
app.get('/api/public/bootstrap', (_req, res) => {
  const settings = getSettings();
  const categories = db.prepare(`SELECT c.id, c.name, c.slug, c.description, c.sort_order AS sortOrder,
    (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id AND p.status = 'published') AS productCount
    FROM categories c ORDER BY c.sort_order, c.name`).all();
  const featured = db.prepare(`${productJoinSql("WHERE p.status = 'published' AND p.featured = 1 ORDER BY p.updated_at DESC LIMIT 6")}`).all().map((row) => mapProductRow(row));
  const albums = db.prepare("SELECT * FROM gallery_albums WHERE status = 'published' ORDER BY sort_order, created_at DESC LIMIT 6").all().map((row) => serializeAlbum(row, true));
  const videos = db.prepare("SELECT * FROM videos WHERE status = 'published' ORDER BY featured DESC, sort_order, created_at DESC LIMIT 4").all().map(serializeVideo);
  const faqs = db.prepare("SELECT id, question, answer FROM faq_items WHERE status = 'published' ORDER BY sort_order, created_at").all();
  const testimonials = db.prepare("SELECT id, customer_name AS customerName, company_name AS companyName, quote, source FROM testimonials WHERE status = 'published' AND permission_confirmed = 1 ORDER BY created_at DESC").all();
  res.json({ settings, categories, featured, albums, videos, faqs, testimonials });
});
app.get('/api/public/products', (req, res) => res.json(publicProductList(req.query)));
app.get('/api/public/products/:slug', (req, res) => {
  const product = getPublicProductBySlug(req.params.slug);
  if (!product) return res.status(404).json({ error: 'Product not found.' });
  res.json(product);
});
app.get('/api/public/gallery', (_req, res) => {
  const albums = db.prepare("SELECT * FROM gallery_albums WHERE status = 'published' ORDER BY sort_order, created_at DESC").all().map((row) => serializeAlbum(row, true));
  res.json({ albums });
});
app.get('/api/public/videos', (_req, res) => {
  const videos = db.prepare("SELECT * FROM videos WHERE status = 'published' ORDER BY featured DESC, sort_order, created_at DESC").all().map(serializeVideo);
  res.json({ videos, channelUrl: getSettings().youtubeChannelUrl || '' });
});
app.get('/api/public/faqs', (_req, res) => res.json({ faqs: db.prepare("SELECT id, question, answer FROM faq_items WHERE status = 'published' ORDER BY sort_order, created_at").all() }));
app.get('/api/public/search', (req, res) => {
  const result = publicProductList({ ...req.query, limit: 8 });
  res.json({ products: result.products, total: result.total });
});

// Public enquiry intake. Attachments are private; only admins can retrieve them.
app.post('/api/public/enquiries', enquiryLimiter, enquiryUpload.single('attachment'), asyncRoute(async (req, res) => {
  const file = req.file;
  if (file && !(await verifyUploaded([file], res))) return;
  const removeAttachment = async () => { if (file) await fs.promises.unlink(file.path).catch(() => {}); };
  if (limitString(req.body.website, 200)) {
    await removeAttachment();
    return res.status(201).json({ ok: true, message: 'Thank you. Your enquiry has been received.' });
  }
  const name = limitString(req.body.name, 120);
  const company = limitString(req.body.company, 160);
  const phone = normalizePhone(req.body.phone);
  const email = limitString(req.body.email, 200).toLowerCase();
  const details = limitString(req.body.details, 5000);
  const productIdRaw = limitString(req.body.productId, 80);
  const interestedMachine = limitString(req.body.interestedMachine, 180);
  if (name.length < 2 || phone.replace(/\D/g, '').length < 7 || !details || !validEmail(email)) {
    await removeAttachment();
    return res.status(400).json({ error: 'Please provide your name, a valid phone number, a valid email (if supplied), and your requirement details.' });
  }
  let product = null;
  if (productIdRaw) {
    product = db.prepare("SELECT id, name FROM products WHERE id = ? AND status = 'published'").get(productIdRaw);
    if (!product) {
      await removeAttachment();
      return res.status(400).json({ error: 'The selected product is no longer available. Please choose another option.' });
    }
  }
  const id = enquiryId();
  const timestamp = now();
  const attachmentPath = file ? safePrivatePath(file) : '';
  const enquiry = { id, name, company, phone, email, interested_machine: product?.name || interestedMachine, details };
  db.prepare(`INSERT INTO enquiries (id, name, company, phone, email, product_id, interested_machine, details, attachment_path, status, source, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'New', 'Website', ?, ?)`)
    .run(id, name, company, phone, email, product?.id || null, product?.name || interestedMachine, details, attachmentPath, timestamp, timestamp);
  try {
    const emailResult = await sendEnquiryNotification(enquiry, product?.name || '', getSettings().email);
    if (emailResult.sent) console.info(`[email] Notification sent for enquiry ${id}.`);
    else console.info(`[email] SMTP not configured; enquiry ${id} was saved without email notification.`);
  } catch (error) {
    console.error(`[email] Could not send notification for enquiry ${id}:`, error.message);
  }
  res.status(201).json({ ok: true, id, message: 'Thank you. Your enquiry has been received.' });
}));
app.post('/api/public/events', eventLimiter, (req, res) => {
  const allowed = new Set(['product_view', 'product_enquiry', 'whatsapp_click', 'phone_click', 'email_click', 'catalogue_download', 'form_submission', 'google_maps_click', 'google_review_click']);
  const eventType = limitString(req.body.eventType, 40);
  if (!allowed.has(eventType)) return res.status(400).json({ error: 'Unsupported event.' });
  const productId = limitString(req.body.productId, 80);
  const existing = productId ? db.prepare('SELECT id FROM products WHERE id = ?').get(productId) : null;
  db.prepare('INSERT INTO analytics_events (id, event_type, product_id, page_path, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(crypto.randomUUID(), eventType, existing?.id || null, limitString(req.body.pagePath, 250), now());
  res.status(204).end();
});

// First-run setup and admin sign-in. Every successful password check remains pending until TOTP is verified.
app.get('/api/admin/status', (req, res) => {
  const csrfToken = req.session?.csrfToken || newCsrf(req);
  const pending = pendingAdmin(req);
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    configured: hasAdmin(),
    authenticated: isMfaAuthenticated(req),
    email: req.session?.adminEmail || '',
    csrfToken,
    pending: Boolean(pending),
    pendingStep: pending ? req.session.pendingMfaStep : '',
    pendingEmail: pending?.email || '',
    emailRecoveryAvailable: Boolean(pending && req.session.pendingMfaStep === 'totp' && emailConfigured)
  });
});
app.post('/api/admin/setup', loginLimiter, requireCsrf, asyncRoute(async (req, res) => {
  if (hasAdmin()) return res.status(409).json({ error: 'Administrator setup is already complete. Sign in instead.' });
  if (!safeTokenMatch(limitString(req.body.setupToken, 200), setupToken)) return res.status(403).json({ error: 'The setup token is incorrect. Copy the one-time token from the server log.' });
  const email = limitString(req.body.email, 200).toLowerCase();
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Enter a valid administrator email address.' });
  if (password.length < 12 || password.length > 200) return res.status(400).json({ error: 'Use a password between 12 and 200 characters.' });
  const id = crypto.randomUUID();
  const timestamp = now();
  try {
    db.prepare('INSERT INTO admins (id, email, password_hash, created_at) VALUES (?, ?, ?, ?)').run(id, email, await hashPassword(password), timestamp);
  } catch (error) {
    if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') return res.status(409).json({ error: 'That administrator email is already registered.' });
    throw error;
  }
  const admin = db.prepare('SELECT * FROM admins WHERE id = ?').get(id);
  const csrfToken = await beginPendingLogin(req, admin, 'enroll');
  const enrollment = await createTotpEnrollment(admin);
  res.setHeader('Cache-Control', 'no-store');
  res.status(201).json({ ok: true, requiresTotpSetup: true, email, csrfToken, enrollment });
}));
app.post('/api/admin/login', loginLimiter, requireCsrf, asyncRoute(async (req, res) => {
  const email = limitString(req.body.email, 200).toLowerCase();
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  const admin = db.prepare('SELECT * FROM admins WHERE email = ? COLLATE NOCASE').get(email);
  if (!admin || !(await verifyPassword(password, admin.password_hash))) return res.status(401).json({ error: 'Email or password is incorrect.' });
  db.prepare('UPDATE admins SET last_login_at = ? WHERE id = ?').run(now(), admin.id);
  if (!admin.totp_enabled || !admin.totp_secret_enc) {
    const csrfToken = await beginPendingLogin(req, admin, 'enroll');
    const enrollment = await createTotpEnrollment(admin);
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ requiresTotpSetup: true, email: admin.email, csrfToken, enrollment });
  }
  const csrfToken = await beginPendingLogin(req, admin, 'totp');
  res.setHeader('Cache-Control', 'no-store');
  res.json({ requiresTotp: true, email: admin.email, csrfToken, methods: pendingMfaMethods(admin) });
}));
app.get('/api/admin/auth/totp/enrollment', asyncRoute(async (req, res) => {
  const pending = pendingAdmin(req);
  const admin = pending && req.session.pendingMfaStep === 'enroll'
    ? pending
    : isMfaAuthenticated(req) ? db.prepare('SELECT * FROM admins WHERE id = ?').get(req.session.adminId) : null;
  if (!admin) return res.status(401).json({ error: 'Start administrator sign-in again.' });
  const enrollment = await getTotpEnrollment(admin);
  if (!enrollment) return res.status(404).json({ error: 'No authenticator enrollment is waiting for confirmation.' });
  res.setHeader('Cache-Control', 'no-store');
  res.json({ enrollment });
}));
app.post('/api/admin/auth/totp/enroll/start', mfaLimiter, requireCsrf, asyncRoute(async (req, res) => {
  const authenticated = isMfaAuthenticated(req);
  const admin = authenticated
    ? db.prepare('SELECT * FROM admins WHERE id = ?').get(req.session.adminId)
    : pendingAdmin(req);
  if (!admin || (!authenticated && req.session.pendingMfaStep !== 'enroll')) return res.status(401).json({ error: 'Start administrator sign-in again.' });
  if (authenticated && !(await verifyPassword(typeof req.body.currentPassword === 'string' ? req.body.currentPassword : '', admin.password_hash))) {
    return res.status(403).json({ error: 'Current password is incorrect.' });
  }
  const enrollment = await createTotpEnrollment(admin);
  await saveSession(req);
  res.setHeader('Cache-Control', 'no-store');
  res.json({ enrollment });
}));
app.post('/api/admin/auth/totp/enroll/verify', mfaLimiter, requireCsrf, asyncRoute(async (req, res) => {
  const authenticated = isMfaAuthenticated(req);
  const pending = pendingAdmin(req);
  const admin = authenticated ? db.prepare('SELECT * FROM admins WHERE id = ?').get(req.session.adminId) : pending;
  if (!admin || (!authenticated && req.session.pendingMfaStep !== 'enroll')) return res.status(401).json({ error: 'Start administrator sign-in again.' });
  if (!admin.totp_pending_secret_enc) return res.status(400).json({ error: 'Start a new authenticator enrollment first.' });
  let secret;
  try { secret = decryptTotpSecret(admin.totp_pending_secret_enc, SESSION_SECRET); }
  catch { return res.status(500).json({ error: 'The pending authenticator secret could not be read. Start enrollment again.' }); }
  const counter = verifyTotp(secret, req.body.code);
  if (counter === null) return res.status(400).json({ error: 'That authenticator code is incorrect or expired. Try the latest six-digit code.' });
  db.prepare('UPDATE admins SET totp_secret_enc = totp_pending_secret_enc, totp_pending_secret_enc = ?, totp_enabled = 1, totp_last_counter = ? WHERE id = ?')
    .run('', counter, admin.id);
  if (authenticated) return res.json({ ok: true, totpEnabled: true });
  const csrfToken = await finishAdminLogin(req, admin);
  res.json({ ok: true, email: admin.email, csrfToken });
}));
app.post('/api/admin/auth/totp/verify', mfaLimiter, requireCsrf, asyncRoute(async (req, res) => {
  const admin = pendingAdmin(req);
  if (!admin || req.session.pendingMfaStep !== 'totp') return res.status(401).json({ error: 'Your pending sign-in expired. Enter your password again.' });
  if (!admin.totp_enabled || !admin.totp_secret_enc) return res.status(400).json({ error: 'Authenticator setup is required before sign-in.' });
  let secret;
  try { secret = decryptTotpSecret(admin.totp_secret_enc, SESSION_SECRET); }
  catch { return res.status(500).json({ error: 'The authenticator secret could not be read. Contact the site operator.' }); }
  const counter = verifyTotp(secret, req.body.code);
  if (counter === null) return res.status(400).json({ error: 'That authenticator code is incorrect or expired. Try the latest six-digit code.' });
  const updated = db.prepare('UPDATE admins SET totp_last_counter = ? WHERE id = ? AND totp_enabled = 1 AND totp_last_counter < ?').run(counter, admin.id, counter);
  if (updated.changes !== 1) return res.status(400).json({ error: 'That authenticator code has already been used. Wait for a new code and try again.' });
  const optionalPasskeyVerified = Number.isFinite(req.session.pendingPasskeyVerifiedAt);
  const csrfToken = await finishAdminLogin(req, admin);
  res.json({ ok: true, email: admin.email, csrfToken, optionalPasskeyVerified });
}));
app.post('/api/admin/auth/email-recovery/request', mfaLimiter, requireCsrf, asyncRoute(async (req, res) => {
  const admin = pendingAdmin(req);
  if (!admin || req.session.pendingMfaStep !== 'totp') return res.status(401).json({ error: 'Your pending sign-in expired. Enter your password again.' });
  if (!emailConfigured) return res.status(503).json({ error: 'Email recovery is unavailable because SMTP is not configured.' });
  const sentAt = Number(req.session.pendingEmailSentAt || 0);
  if (sentAt && Date.now() - sentAt < 60_000) return res.status(429).json({ error: 'Wait one minute before requesting another recovery code.' });
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  req.session.pendingEmailCodeDigest = authCodeDigest(code, SESSION_SECRET, admin.id);
  req.session.pendingEmailCodeExpiresAt = Date.now() + 10 * 60 * 1000;
  req.session.pendingEmailSentAt = Date.now();
  req.session.pendingEmailAttempts = 0;
  await saveSession(req);
  try {
    const result = await sendAdminLoginCode(admin.email, code);
    if (!result.sent) {
      delete req.session.pendingEmailCodeDigest;
      return res.status(503).json({ error: 'Email recovery is unavailable because SMTP is not configured.' });
    }
  } catch (error) {
    delete req.session.pendingEmailCodeDigest;
    console.error('[email] Could not send admin recovery code:', errorMessage(error));
    return res.status(502).json({ error: 'The recovery email could not be sent. Check SMTP configuration or use your authenticator app.' });
  }
  res.json({ ok: true, email: admin.email, message: 'A recovery code was sent. It expires in 10 minutes.' });
}));
app.post('/api/admin/auth/email-recovery/verify', mfaLimiter, requireCsrf, asyncRoute(async (req, res) => {
  const admin = pendingAdmin(req);
  if (!admin || req.session.pendingMfaStep !== 'totp') return res.status(401).json({ error: 'Your pending sign-in expired. Enter your password again.' });
  const supplied = limitString(req.body.code, 12);
  const digest = req.session.pendingEmailCodeDigest;
  const expiresAt = Number(req.session.pendingEmailCodeExpiresAt || 0);
  if (!digest || Date.now() > expiresAt) return res.status(400).json({ error: 'Request a fresh email recovery code first.' });
  const matches = safeTokenMatch(digest, authCodeDigest(supplied, SESSION_SECRET, admin.id));
  if (!matches) {
    req.session.pendingEmailAttempts = Number(req.session.pendingEmailAttempts || 0) + 1;
    if (req.session.pendingEmailAttempts >= 5) {
      delete req.session.pendingEmailCodeDigest;
      return res.status(429).json({ error: 'Too many incorrect recovery attempts. Request a new email code.' });
    }
    return res.status(400).json({ error: 'The email recovery code is incorrect.' });
  }
  delete req.session.pendingEmailCodeDigest;
  delete req.session.pendingEmailCodeExpiresAt;
  delete req.session.pendingEmailAttempts;
  req.session.pendingMfaStep = 'enroll';
  req.session.pendingEmailRecovered = true;
  const enrollment = await createTotpEnrollment(admin);
  await saveSession(req);
  res.setHeader('Cache-Control', 'no-store');
  res.json({ ok: true, email: admin.email, csrfToken: req.session.csrfToken, enrollment, message: 'Set up a new authenticator to finish recovery.' });
}));
app.post('/api/admin/auth/passkey/options', mfaLimiter, requireCsrf, asyncRoute(async (req, res) => {
  const admin = pendingAdmin(req);
  if (!admin || req.session.pendingMfaStep !== 'totp') return res.status(401).json({ error: 'Your pending sign-in expired. Enter your password again.' });
  const passkeys = db.prepare('SELECT credential_id, transports_json FROM admin_passkeys WHERE admin_id = ?').all(admin.id);
  if (!passkeys.length) return res.status(404).json({ error: 'No passkeys are enrolled for this administrator.' });
  const options = await generateAuthenticationOptions({
    rpID: rpIdForRequest(req),
    allowCredentials: passkeys.map((item) => ({ id: item.credential_id, transports: parseJson(item.transports_json, []) })),
    userVerification: 'required',
    timeout: 60_000
  });
  req.session.passkeyAuthChallenge = options.challenge;
  req.session.passkeyAuthExpiresAt = Date.now() + 5 * 60 * 1000;
  await saveSession(req);
  res.setHeader('Cache-Control', 'no-store');
  res.json({ options });
}));
app.post('/api/admin/auth/passkey/verify', mfaLimiter, requireCsrf, asyncRoute(async (req, res) => {
  const admin = pendingAdmin(req);
  if (!admin || req.session.pendingMfaStep !== 'totp') return res.status(401).json({ error: 'Your pending sign-in expired. Enter your password again.' });
  const challenge = req.session.passkeyAuthChallenge;
  const expiresAt = Number(req.session.passkeyAuthExpiresAt || 0);
  const credential = req.body.credential;
  delete req.session.passkeyAuthChallenge;
  delete req.session.passkeyAuthExpiresAt;
  await saveSession(req);
  if (!challenge || Date.now() > expiresAt || !credential || typeof credential !== 'object') return res.status(400).json({ error: 'Passkey check expired. Start another check.' });
  const stored = db.prepare('SELECT * FROM admin_passkeys WHERE admin_id = ? AND credential_id = ?').get(admin.id, String(credential.id || ''));
  if (!stored) return res.status(400).json({ error: 'That passkey is not enrolled for this administrator.' });
  let verification;
  try {
    verification = await verifyAuthenticationResponse({
      response: credential,
      expectedChallenge: challenge,
      expectedOrigin: publicOrigin(req),
      expectedRPID: rpIdForRequest(req),
      credential: {
        id: stored.credential_id,
        publicKey: Buffer.from(stored.public_key, 'base64url'),
        counter: Number(stored.counter) || 0,
        transports: parseJson(stored.transports_json, [])
      },
      requireUserVerification: true
    });
  } catch (error) {
    return res.status(400).json({ error: `Passkey check could not be verified: ${errorMessage(error)}` });
  }
  if (!verification.verified) return res.status(400).json({ error: 'The passkey did not verify. Try again or use your authenticator code.' });
  const newCounter = Number(verification.authenticationInfo.newCounter) || 0;
  const updated = db.prepare('UPDATE admin_passkeys SET counter = ?, last_used_at = ? WHERE id = ? AND admin_id = ? AND counter = ?')
    .run(newCounter, now(), stored.id, admin.id, stored.counter);
  if (updated.changes !== 1) return res.status(409).json({ error: 'Passkey state changed during verification. Try again.' });
  req.session.pendingPasskeyVerifiedAt = Date.now();
  await saveSession(req);
  res.json({ ok: true, message: 'Optional passkey check passed. Your password and authenticator code are still required.' });
}));
app.post('/api/admin/logout', adminOnly, requireCsrf, (req, res) => {
  req.session.destroy((error) => {
    if (error) return res.status(500).json({ error: 'Could not sign out.' });
    res.clearCookie('omeng.sid', sessionCookieAttributes(req));
    res.json({ ok: true });
  });
});
app.use('/api/admin', adminOnly, requireCsrf);

app.get('/api/admin/security', (req, res) => {
  const admin = db.prepare('SELECT totp_enabled FROM admins WHERE id = ?').get(req.admin.id);
  const passkeys = db.prepare('SELECT id, label, created_at, last_used_at FROM admin_passkeys WHERE admin_id = ? ORDER BY created_at DESC')
    .all(req.admin.id).map((item) => ({ id: item.id, label: item.label, createdAt: item.created_at, lastUsedAt: item.last_used_at }));
  res.json({ totpEnabled: Boolean(admin?.totp_enabled), emailRecoveryAvailable: emailConfigured, passkeys });
});
app.post('/api/admin/passkeys/registration/options', asyncRoute(async (req, res) => {
  const existing = db.prepare('SELECT credential_id, transports_json FROM admin_passkeys WHERE admin_id = ?').all(req.admin.id);
  const options = await generateRegistrationOptions({
    rpName: getSettings().companyName || 'OM ENGINEERING',
    rpID: rpIdForRequest(req),
    userID: Buffer.from(req.admin.id, 'utf8'),
    userName: req.admin.email,
    userDisplayName: req.admin.email,
    timeout: 60_000,
    attestationType: 'none',
    authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
    excludeCredentials: existing.map((item) => ({ id: item.credential_id, transports: parseJson(item.transports_json, []) }))
  });
  req.session.passkeyRegistrationChallenge = options.challenge;
  req.session.passkeyRegistrationExpiresAt = Date.now() + 5 * 60 * 1000;
  await saveSession(req);
  res.json({ options });
}));
app.post('/api/admin/passkeys/registration/verify', asyncRoute(async (req, res) => {
  const challenge = req.session.passkeyRegistrationChallenge;
  const expiresAt = Number(req.session.passkeyRegistrationExpiresAt || 0);
  delete req.session.passkeyRegistrationChallenge;
  delete req.session.passkeyRegistrationExpiresAt;
  await saveSession(req);
  if (!challenge || Date.now() > expiresAt || !req.body.credential || typeof req.body.credential !== 'object') {
    return res.status(400).json({ error: 'Passkey registration expired. Start enrollment again.' });
  }
  let verification;
  try {
    verification = await verifyRegistrationResponse({
      response: req.body.credential,
      expectedChallenge: challenge,
      expectedOrigin: publicOrigin(req),
      expectedRPID: rpIdForRequest(req),
      requireUserVerification: true
    });
  } catch (error) {
    return res.status(400).json({ error: `Passkey registration could not be verified: ${errorMessage(error)}` });
  }
  if (!verification.verified || !verification.registrationInfo?.credential) return res.status(400).json({ error: 'The authenticator did not verify. Try another passkey.' });
  const credential = verification.registrationInfo.credential;
  const label = limitString(req.body.label, 80) || 'Passkey';
  try {
    db.prepare('INSERT INTO admin_passkeys (id, admin_id, credential_id, public_key, counter, transports_json, label, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(crypto.randomUUID(), req.admin.id, credential.id, Buffer.from(credential.publicKey).toString('base64url'), Number(credential.counter) || 0,
        JSON.stringify(Array.isArray(credential.transports) ? credential.transports : []), label, now());
  } catch (error) {
    if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') return res.status(409).json({ error: 'This passkey is already enrolled for an administrator account.' });
    throw error;
  }
  res.status(201).json({ ok: true, label });
}));
app.delete('/api/admin/passkeys/:id', (req, res) => {
  const result = db.prepare('DELETE FROM admin_passkeys WHERE id = ? AND admin_id = ?').run(req.params.id, req.admin.id);
  if (result.changes !== 1) return res.status(404).json({ error: 'Passkey not found.' });
  res.json({ ok: true });
});

// Dashboard and product/category management.
app.get('/api/admin/dashboard', (_req, res) => {
  const counts = {
    products: db.prepare('SELECT COUNT(*) AS n FROM products').get().n,
    published: db.prepare("SELECT COUNT(*) AS n FROM products WHERE status = 'published'").get().n,
    drafts: db.prepare("SELECT COUNT(*) AS n FROM products WHERE status = 'draft'").get().n,
    enquiries: db.prepare('SELECT COUNT(*) AS n FROM enquiries').get().n,
    newEnquiries: db.prepare("SELECT COUNT(*) AS n FROM enquiries WHERE status = 'New'").get().n,
    contacted: db.prepare("SELECT COUNT(*) AS n FROM enquiries WHERE status = 'Contacted'").get().n
  };
  const recentProducts = db.prepare(`${productJoinSql('ORDER BY p.created_at DESC LIMIT 5')}`).all().map((row) => mapProductRow(row));
  const recentEnquiries = db.prepare(`SELECT e.*, p.name AS product_name FROM enquiries e LEFT JOIN products p ON p.id = e.product_id ORDER BY e.created_at DESC LIMIT 7`).all().map((row) => serializeEnquiry(row));
  const enquiriesByStatus = db.prepare('SELECT status, COUNT(*) AS count FROM enquiries GROUP BY status').all();
  const productViews = db.prepare(`SELECT p.id, p.name, p.slug, COUNT(a.id) AS views FROM products p LEFT JOIN analytics_events a ON a.product_id = p.id AND a.event_type = 'product_view' WHERE p.status = 'published' GROUP BY p.id ORDER BY views DESC LIMIT 5`).all();
  res.json({ counts, recentProducts, recentEnquiries, enquiriesByStatus, productViews, emailConfigured });
});
app.get('/api/admin/categories', (_req, res) => res.json({ categories: db.prepare('SELECT * FROM categories ORDER BY sort_order, name').all() }));
app.post('/api/admin/categories', (req, res) => {
  const name = limitString(req.body.name, 140);
  const description = limitString(req.body.description, 1000);
  if (name.length < 2) return res.status(400).json({ error: 'Category name is required.' });
  let slug = slugify(req.body.slug || name);
  if (db.prepare('SELECT id FROM categories WHERE slug = ?').get(slug)) slug += `-${crypto.randomUUID().slice(0, 6)}`;
  const id = crypto.randomUUID();
  const timestamp = now();
  try {
    db.prepare('INSERT INTO categories (id, name, slug, description, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, name, slug, description, Number(req.body.sortOrder) || 0, timestamp, timestamp);
  } catch (error) {
    if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') return res.status(409).json({ error: 'A category with this name or URL already exists.' });
    throw error;
  }
  res.status(201).json({ category: db.prepare('SELECT * FROM categories WHERE id = ?').get(id) });
});
app.put('/api/admin/categories/:id', (req, res) => {
  const current = db.prepare('SELECT * FROM categories WHERE id = ?').get(req.params.id);
  if (!current) return res.status(404).json({ error: 'Category not found.' });
  const name = limitString(req.body.name, 140);
  const slug = slugify(req.body.slug || name);
  if (name.length < 2) return res.status(400).json({ error: 'Category name is required.' });
  try {
    db.prepare('UPDATE categories SET name = ?, slug = ?, description = ?, sort_order = ?, updated_at = ? WHERE id = ?')
      .run(name, slug, limitString(req.body.description, 1000), Number(req.body.sortOrder) || 0, now(), current.id);
  } catch (error) {
    if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') return res.status(409).json({ error: 'A category with this name or URL already exists.' });
    throw error;
  }
  res.json({ category: db.prepare('SELECT * FROM categories WHERE id = ?').get(current.id) });
});
app.delete('/api/admin/categories/:id', (req, res) => {
  const category = db.prepare('SELECT id, name FROM categories WHERE id = ?').get(req.params.id);
  if (!category) return res.status(404).json({ error: 'Category not found.' });
  const count = db.prepare('SELECT COUNT(*) AS n FROM products WHERE category_id = ?').get(category.id).n;
  if (count) return res.status(409).json({ error: `Move or delete the ${count} product(s) in this category before deleting it.` });
  db.prepare('DELETE FROM categories WHERE id = ?').run(category.id);
  res.json({ ok: true });
});
app.get('/api/admin/products', (_req, res) => res.json({ products: getAllAdminProducts() }));
app.post('/api/admin/products', (req, res) => {
  const name = limitString(req.body.name, 180);
  if (name.length < 2) return res.status(400).json({ error: 'Product name is required.' });
  const categoryId = limitString(req.body.categoryId, 80) || null;
  if (categoryId && !db.prepare('SELECT id FROM categories WHERE id = ?').get(categoryId)) return res.status(400).json({ error: 'Choose a valid category.' });
  const slug = slugify(req.body.slug || name);
  const rawVideoUrl = limitString(req.body.videoUrl, 2000);
  const videoUrl = rawVideoUrl ? normalizeYouTubeVideoUrl(rawVideoUrl) : '';
  if (rawVideoUrl && !videoUrl) return res.status(400).json({ error: 'Enter a valid YouTube watch, short, share or embed URL.' });
  const status = contentStatuses.includes(req.body.status) ? req.body.status : 'draft';
  const features = parseArray(req.body.features).map((item) => limitString(String(item), 300)).filter(Boolean);
  const applications = parseArray(req.body.applications).map((item) => limitString(String(item), 300)).filter(Boolean);
  const specifications = parseArray(req.body.specifications, 100).map((item) => ({ label: limitString(String(item?.label || ''), 120), value: limitString(String(item?.value || ''), 300) })).filter((item) => item.label && item.value);
  const id = crypto.randomUUID();
  const timestamp = now();
  try {
    db.transaction(() => {
      db.prepare(`INSERT INTO products (id, category_id, name, slug, model, short_description, description, main_image, video_url, brochure_path, features_json, applications_json, featured, status, seo_title, seo_description, image_alt, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(id, categoryId, name, slug, limitString(req.body.model, 100), limitString(req.body.shortDescription, 500), limitString(req.body.description, 12000), '', videoUrl, '', JSON.stringify(features), JSON.stringify(applications), toBoolean(req.body.featured) ? 1 : 0, status, limitString(req.body.seoTitle, 200), limitString(req.body.seoDescription, 320), limitString(req.body.imageAlt, 240), timestamp, timestamp);
      const insertSpec = db.prepare('INSERT INTO product_specifications (id, product_id, label, value, sort_order) VALUES (?, ?, ?, ?, ?)');
      specifications.forEach((spec, index) => insertSpec.run(crypto.randomUUID(), id, spec.label, spec.value, index));
    })();
  } catch (error) {
    if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') return res.status(409).json({ error: 'That product URL already exists. Choose a different slug.' });
    throw error;
  }
  res.status(201).json({ product: getProductById(id, true) });
});
app.put('/api/admin/products/:id', (req, res) => {
  const current = getProductById(req.params.id, true);
  if (!current) return res.status(404).json({ error: 'Product not found.' });
  const name = limitString(req.body.name, 180);
  if (name.length < 2) return res.status(400).json({ error: 'Product name is required.' });
  const categoryId = limitString(req.body.categoryId, 80) || null;
  if (categoryId && !db.prepare('SELECT id FROM categories WHERE id = ?').get(categoryId)) return res.status(400).json({ error: 'Choose a valid category.' });
  const slug = slugify(req.body.slug || name);
  const rawVideoUrl = limitString(req.body.videoUrl, 2000);
  const videoUrl = rawVideoUrl ? normalizeYouTubeVideoUrl(rawVideoUrl) : '';
  if (rawVideoUrl && !videoUrl) return res.status(400).json({ error: 'Enter a valid YouTube watch, short, share or embed URL.' });
  const status = contentStatuses.includes(req.body.status) ? req.body.status : 'draft';
  const features = parseArray(req.body.features).map((item) => limitString(String(item), 300)).filter(Boolean);
  const applications = parseArray(req.body.applications).map((item) => limitString(String(item), 300)).filter(Boolean);
  const specifications = parseArray(req.body.specifications, 100).map((item) => ({ label: limitString(String(item?.label || ''), 120), value: limitString(String(item?.value || ''), 300) })).filter((item) => item.label && item.value);
  try {
    db.transaction(() => {
      db.prepare(`UPDATE products SET category_id = ?, name = ?, slug = ?, model = ?, short_description = ?, description = ?, video_url = ?, features_json = ?, applications_json = ?, featured = ?, status = ?, seo_title = ?, seo_description = ?, image_alt = ?, updated_at = ? WHERE id = ?`)
        .run(categoryId, name, slug, limitString(req.body.model, 100), limitString(req.body.shortDescription, 500), limitString(req.body.description, 12000), videoUrl, JSON.stringify(features), JSON.stringify(applications), toBoolean(req.body.featured) ? 1 : 0, status, limitString(req.body.seoTitle, 200), limitString(req.body.seoDescription, 320), limitString(req.body.imageAlt, 240), now(), current.id);
      db.prepare('DELETE FROM product_specifications WHERE product_id = ?').run(current.id);
      const insertSpec = db.prepare('INSERT INTO product_specifications (id, product_id, label, value, sort_order) VALUES (?, ?, ?, ?, ?)');
      specifications.forEach((spec, index) => insertSpec.run(crypto.randomUUID(), current.id, spec.label, spec.value, index));
    })();
  } catch (error) {
    if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') return res.status(409).json({ error: 'That product URL already exists. Choose a different slug.' });
    throw error;
  }
  res.json({ product: getProductById(current.id, true) });
});
app.post('/api/admin/products/:id/duplicate', (req, res) => {
  const source = getProductById(req.params.id, true);
  if (!source) return res.status(404).json({ error: 'Product not found.' });
  let slug = `${source.slug}-copy`;
  let count = 2;
  while (db.prepare('SELECT id FROM products WHERE slug = ?').get(slug)) slug = `${source.slug}-copy-${count++}`;
  const id = crypto.randomUUID();
  const timestamp = now();
  db.transaction(() => {
    db.prepare(`INSERT INTO products (id, category_id, name, slug, model, short_description, description, main_image, video_url, brochure_path, features_json, applications_json, featured, status, seo_title, seo_description, image_alt, created_at, updated_at)
      SELECT ?, category_id, name || ' (Copy)', ?, model, short_description, description, main_image, video_url, brochure_path, features_json, applications_json, 0, 'draft', '', '', image_alt, ?, ? FROM products WHERE id = ?`)
      .run(id, slug, timestamp, timestamp, source.id);
    const copyImage = db.prepare('INSERT INTO product_images (id, product_id, file_path, caption, alt_text, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
    source.images.forEach((image, index) => copyImage.run(crypto.randomUUID(), id, image.path, image.caption || '', image.altText || '', index, timestamp));
    const copySpec = db.prepare('INSERT INTO product_specifications (id, product_id, label, value, sort_order) VALUES (?, ?, ?, ?, ?)');
    source.specifications.forEach((spec, index) => copySpec.run(crypto.randomUUID(), id, spec.label, spec.value, index));
  })();
  res.status(201).json({ product: getProductById(id, true) });
});

async function removeIfUnreferenced(publicPath) {
  const local = uploadPathToLocal(PUBLIC_UPLOADS_DIR, publicPath);
  if (!local) return;
  const used = db.prepare(`SELECT
    (SELECT COUNT(*) FROM products WHERE main_image = ? OR brochure_path = ?) +
    (SELECT COUNT(*) FROM product_images WHERE file_path = ?) +
    (SELECT COUNT(*) FROM gallery_images WHERE file_path = ?) AS n`).get(publicPath, publicPath, publicPath, publicPath).n;
  const settings = getSettings();
  if (settings.cataloguePdf === publicPath || settings.logoPath === publicPath || settings.faviconPath === publicPath || settings.heroImage === publicPath) return;
  if (!used) await fs.promises.unlink(local).catch(() => {});
}
app.post('/api/admin/products/:id/main-image', imageUpload.single('image'), asyncRoute(async (req, res) => {
  const product = db.prepare('SELECT id, main_image FROM products WHERE id = ?').get(req.params.id);
  if (!product) { if (req.file) await fs.promises.unlink(req.file.path).catch(() => {}); return res.status(404).json({ error: 'Product not found.' }); }
  if (req.file && !(await verifyUploaded([req.file], res))) return;
  if (!req.file) return res.status(400).json({ error: 'Choose an image to upload.' });
  const newPath = safeUploadPath(req.file);
  db.prepare('UPDATE products SET main_image = ?, updated_at = ? WHERE id = ?').run(newPath, now(), product.id);
  if (product.main_image && product.main_image !== newPath) await removeIfUnreferenced(product.main_image);
  res.json({ path: newPath });
}));
app.delete('/api/admin/products/:id/main-image', asyncRoute(async (req, res) => {
  const product = db.prepare('SELECT id, main_image FROM products WHERE id = ?').get(req.params.id);
  if (!product) return res.status(404).json({ error: 'Product not found.' });
  db.prepare("UPDATE products SET main_image = '', updated_at = ? WHERE id = ?").run(now(), product.id);
  if (product.main_image) await removeIfUnreferenced(product.main_image);
  res.json({ ok: true });
}));
app.post('/api/admin/products/:id/images', imageUpload.array('images', 16), asyncRoute(async (req, res) => {
  const product = db.prepare('SELECT id FROM products WHERE id = ?').get(req.params.id);
  if (!product) { await Promise.all((req.files || []).map((file) => fs.promises.unlink(file.path).catch(() => {}))); return res.status(404).json({ error: 'Product not found.' }); }
  if (req.files?.length && !(await verifyUploaded(req.files, res))) return;
  const insert = db.prepare('INSERT INTO product_images (id, product_id, file_path, caption, alt_text, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
  const existingCount = db.prepare('SELECT COUNT(*) AS n FROM product_images WHERE product_id = ?').get(product.id).n;
  const timestamp = now();
  (req.files || []).forEach((file, index) => insert.run(crypto.randomUUID(), product.id, safeUploadPath(file), '', '', existingCount + index, timestamp));
  res.status(201).json({ images: db.prepare('SELECT id, file_path AS path, caption, alt_text AS altText, sort_order AS sortOrder FROM product_images WHERE product_id = ? ORDER BY sort_order').all(product.id) });
}));
app.put('/api/admin/product-images/:imageId', (req, res) => {
  const caption = limitString(req.body.caption, 300);
  const altText = limitString(req.body.altText, 240);
  const image = db.prepare('SELECT id FROM product_images WHERE id = ?').get(req.params.imageId);
  if (!image) return res.status(404).json({ error: 'Product image not found.' });
  db.prepare('UPDATE product_images SET caption = ?, alt_text = ?, sort_order = ? WHERE id = ?').run(caption, altText, Number(req.body.sortOrder) || 0, image.id);
  res.json({ ok: true });
});
app.delete('/api/admin/product-images/:imageId', asyncRoute(async (req, res) => {
  const image = db.prepare('SELECT id, file_path FROM product_images WHERE id = ?').get(req.params.imageId);
  if (!image) return res.status(404).json({ error: 'Product image not found.' });
  db.prepare('DELETE FROM product_images WHERE id = ?').run(image.id);
  await removeIfUnreferenced(image.file_path);
  res.json({ ok: true });
}));
app.post('/api/admin/products/:id/brochure', pdfUpload.single('brochure'), asyncRoute(async (req, res) => {
  const product = db.prepare('SELECT id, brochure_path FROM products WHERE id = ?').get(req.params.id);
  if (!product) { if (req.file) await fs.promises.unlink(req.file.path).catch(() => {}); return res.status(404).json({ error: 'Product not found.' }); }
  if (req.file && !(await verifyUploaded([req.file], res))) return;
  if (!req.file) return res.status(400).json({ error: 'Choose a PDF brochure.' });
  const newPath = safeUploadPath(req.file);
  db.prepare('UPDATE products SET brochure_path = ?, updated_at = ? WHERE id = ?').run(newPath, now(), product.id);
  if (product.brochure_path) await removeIfUnreferenced(product.brochure_path);
  res.json({ path: newPath });
}));
app.delete('/api/admin/products/:id', asyncRoute(async (req, res) => {
  const product = getProductById(req.params.id, true);
  if (!product) return res.status(404).json({ error: 'Product not found.' });
  const paths = [product.mainImage, product.brochurePath, ...product.images.map((image) => image.path)];
  db.prepare('DELETE FROM products WHERE id = ?').run(product.id);
  for (const item of new Set(paths.filter(Boolean))) await removeIfUnreferenced(item);
  res.json({ ok: true });
}));
app.get('/api/admin/products/export.csv', (_req, res) => {
  const rows = getAllAdminProducts();
  const header = ['name', 'category', 'model', 'shortDescription', 'description', 'slug', 'featured', 'status', 'videoUrl', 'seoTitle', 'seoDescription'];
  const content = [csvRow(header), ...rows.map((product) => csvRow([product.name, product.category, product.model, product.shortDescription, product.description, product.slug, product.featured, product.status, product.videoUrl, product.seoTitle, product.seoDescription]))].join('\r\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="om-engineering-products.csv"');
  res.send(`\uFEFF${content}`);
});
app.post('/api/admin/products/import/preview', (req, res) => {
  const csv = typeof req.body.csv === 'string' ? req.body.csv : '';
  if (!csv || csv.length > 2 * 1024 * 1024) return res.status(400).json({ error: 'Upload a CSV under 2 MB.' });
  let records;
  try { records = parseCsv(csv, { columns: true, skip_empty_lines: true, bom: true, trim: true, relax_quotes: true }); }
  catch { return res.status(400).json({ error: 'CSV could not be parsed. Use the downloadable template.' }); }
  const categories = db.prepare('SELECT id, name, slug FROM categories').all();
  const seen = new Set();
  const validRows = [];
  const errors = [];
  records.slice(0, 1000).forEach((record, index) => {
    const rowNumber = index + 2;
    const name = limitString(record.name, 180);
    const categoryValue = limitString(record.category, 160);
    const category = categories.find((item) => item.id === categoryValue || item.slug === slugify(categoryValue) || item.name.toLowerCase() === categoryValue.toLowerCase());
    const slug = slugify(record.slug || name);
    const rawVideoUrl = limitString(record.videoUrl, 2000);
    const videoUrl = rawVideoUrl ? normalizeYouTubeVideoUrl(rawVideoUrl) : '';
    const issues = [];
    if (name.length < 2) issues.push('name is required');
    if (rawVideoUrl && !videoUrl) issues.push('videoUrl must be a valid YouTube link');
    if (!category) issues.push('category must match an existing category');
    if (seen.has(slug)) issues.push('duplicate slug in this CSV');
    if (db.prepare('SELECT id FROM products WHERE slug = ?').get(slug)) issues.push('slug already exists; existing products are not overwritten');
    if (record.status && !contentStatuses.includes(record.status.toLowerCase())) issues.push('status must be draft, published or archived');
    if (issues.length) errors.push({ row: rowNumber, name, issues });
    else {
      seen.add(slug);
      validRows.push({ name, categoryId: category.id, model: limitString(record.model, 100), shortDescription: limitString(record.shortDescription, 500), description: limitString(record.description, 12000), slug, featured: toBoolean(record.featured), status: contentStatuses.includes(String(record.status || '').toLowerCase()) ? String(record.status).toLowerCase() : 'draft', videoUrl, seoTitle: limitString(record.seoTitle, 200), seoDescription: limitString(record.seoDescription, 320) });
    }
  });
  res.json({ total: records.length, validRows, errors, note: 'Existing product slugs are never overwritten. Imported records are saved without images or technical specifications; edit those in the dashboard.' });
});
app.post('/api/admin/products/import/commit', (req, res) => {
  if (req.body.confirm !== true) return res.status(400).json({ error: 'Confirm the import before saving.' });
  const rows = Array.isArray(req.body.rows) ? req.body.rows.slice(0, 1000) : [];
  if (!rows.length) return res.status(400).json({ error: 'There are no valid rows to import.' });
  const results = { imported: 0, skipped: [] };
  const insert = db.prepare(`INSERT INTO products (id, category_id, name, slug, model, short_description, description, video_url, features_json, applications_json, featured, status, seo_title, seo_description, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, '[]', '[]', ?, ?, ?, ?, ?, ?)`);
  const transaction = db.transaction((list) => {
    for (const item of list) {
      const name = limitString(item.name, 180);
      const slug = slugify(item.slug || name);
      const rawVideoUrl = limitString(item.videoUrl, 2000);
      const videoUrl = rawVideoUrl ? normalizeYouTubeVideoUrl(rawVideoUrl) : '';
      if (name.length < 2 || (rawVideoUrl && !videoUrl) || !db.prepare('SELECT id FROM categories WHERE id = ?').get(item.categoryId) || db.prepare('SELECT id FROM products WHERE slug = ?').get(slug)) {
        results.skipped.push({ name, reason: 'Required data is invalid or URL already exists.' });
        continue;
      }
      const stamp = now();
      insert.run(crypto.randomUUID(), item.categoryId, name, slug, limitString(item.model, 100), limitString(item.shortDescription, 500), limitString(item.description, 12000), videoUrl, toBoolean(item.featured) ? 1 : 0, contentStatuses.includes(item.status) ? item.status : 'draft', limitString(item.seoTitle, 200), limitString(item.seoDescription, 320), stamp, stamp);
      results.imported += 1;
    }
  });
  transaction(rows);
  res.json(results);
});

// Videos and manufacturing gallery.
app.get('/api/admin/videos', (_req, res) => res.json({ videos: db.prepare('SELECT * FROM videos ORDER BY sort_order, created_at DESC').all().map(serializeVideo) }));
app.post('/api/admin/videos', (req, res) => {
  const title = limitString(req.body.title, 180);
  const url = normalizeYouTubeVideoUrl(req.body.url);
  const idFromUrl = youtubeId(url);
  if (title.length < 2 || !idFromUrl || !/^[A-Za-z0-9_-]{11}$/.test(idFromUrl)) return res.status(400).json({ error: 'Enter a video title and a valid YouTube URL.' });
  const id = crypto.randomUUID();
  const stamp = now();
  db.prepare('INSERT INTO videos (id, title, description, url, youtube_id, category, featured, status, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, title, limitString(req.body.description, 1500), url, idFromUrl, limitString(req.body.category, 100), toBoolean(req.body.featured) ? 1 : 0, contentStatuses.includes(req.body.status) ? req.body.status : 'draft', Number(req.body.sortOrder) || 0, stamp, stamp);
  res.status(201).json({ video: serializeVideo(db.prepare('SELECT * FROM videos WHERE id = ?').get(id)) });
});
app.put('/api/admin/videos/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM videos WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Video not found.' });
  const title = limitString(req.body.title, 180);
  const url = normalizeYouTubeVideoUrl(req.body.url);
  const idFromUrl = youtubeId(url);
  if (title.length < 2 || !idFromUrl || !/^[A-Za-z0-9_-]{11}$/.test(idFromUrl)) return res.status(400).json({ error: 'Enter a video title and a valid YouTube URL.' });
  db.prepare('UPDATE videos SET title = ?, description = ?, url = ?, youtube_id = ?, category = ?, featured = ?, status = ?, sort_order = ?, updated_at = ? WHERE id = ?')
    .run(title, limitString(req.body.description, 1500), url, idFromUrl, limitString(req.body.category, 100), toBoolean(req.body.featured) ? 1 : 0, contentStatuses.includes(req.body.status) ? req.body.status : 'draft', Number(req.body.sortOrder) || 0, now(), existing.id);
  res.json({ video: serializeVideo(db.prepare('SELECT * FROM videos WHERE id = ?').get(existing.id)) });
});
app.delete('/api/admin/videos/:id', (req, res) => {
  db.prepare('DELETE FROM videos WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});
app.get('/api/admin/albums', (_req, res) => res.json({ albums: db.prepare('SELECT * FROM gallery_albums ORDER BY sort_order, created_at DESC').all().map((row) => serializeAlbum(row, true)) }));
app.post('/api/admin/albums', (req, res) => {
  const title = limitString(req.body.title, 180);
  if (title.length < 2) return res.status(400).json({ error: 'Album title is required.' });
  let slug = slugify(req.body.slug || title);
  if (db.prepare('SELECT id FROM gallery_albums WHERE slug = ?').get(slug)) slug += `-${crypto.randomUUID().slice(0, 6)}`;
  const id = crypto.randomUUID();
  const stamp = now();
  db.prepare('INSERT INTO gallery_albums (id, title, slug, description, status, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, title, slug, limitString(req.body.description, 1500), contentStatuses.includes(req.body.status) ? req.body.status : 'draft', Number(req.body.sortOrder) || 0, stamp, stamp);
  res.status(201).json({ album: serializeAlbum(db.prepare('SELECT * FROM gallery_albums WHERE id = ?').get(id), true) });
});
app.put('/api/admin/albums/:id', (req, res) => {
  const current = db.prepare('SELECT * FROM gallery_albums WHERE id = ?').get(req.params.id);
  if (!current) return res.status(404).json({ error: 'Album not found.' });
  const title = limitString(req.body.title, 180);
  const slug = slugify(req.body.slug || title);
  if (title.length < 2) return res.status(400).json({ error: 'Album title is required.' });
  try {
    db.prepare('UPDATE gallery_albums SET title = ?, slug = ?, description = ?, status = ?, sort_order = ?, updated_at = ? WHERE id = ?')
      .run(title, slug, limitString(req.body.description, 1500), contentStatuses.includes(req.body.status) ? req.body.status : 'draft', Number(req.body.sortOrder) || 0, now(), current.id);
  } catch (error) {
    if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') return res.status(409).json({ error: 'That album URL already exists.' });
    throw error;
  }
  res.json({ album: serializeAlbum(db.prepare('SELECT * FROM gallery_albums WHERE id = ?').get(current.id), true) });
});
app.delete('/api/admin/albums/:id', asyncRoute(async (req, res) => {
  const album = db.prepare('SELECT id FROM gallery_albums WHERE id = ?').get(req.params.id);
  if (!album) return res.status(404).json({ error: 'Album not found.' });
  const paths = db.prepare('SELECT file_path FROM gallery_images WHERE album_id = ?').all(album.id).map((row) => row.file_path);
  db.prepare('DELETE FROM gallery_albums WHERE id = ?').run(album.id);
  for (const item of paths) await removeIfUnreferenced(item);
  res.json({ ok: true });
}));
app.post('/api/admin/albums/:id/images', imageUpload.array('images', 16), asyncRoute(async (req, res) => {
  const album = db.prepare('SELECT id FROM gallery_albums WHERE id = ?').get(req.params.id);
  if (!album) { await Promise.all((req.files || []).map((file) => fs.promises.unlink(file.path).catch(() => {}))); return res.status(404).json({ error: 'Album not found.' }); }
  if (req.files?.length && !(await verifyUploaded(req.files, res))) return;
  const insert = db.prepare('INSERT INTO gallery_images (id, album_id, file_path, caption, alt_text, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
  const currentCount = db.prepare('SELECT COUNT(*) AS n FROM gallery_images WHERE album_id = ?').get(album.id).n;
  const stamp = now();
  (req.files || []).forEach((file, index) => insert.run(crypto.randomUUID(), album.id, safeUploadPath(file), '', '', currentCount + index, stamp));
  res.status(201).json({ album: serializeAlbum(db.prepare('SELECT * FROM gallery_albums WHERE id = ?').get(album.id), true) });
}));
app.put('/api/admin/gallery-images/:id', (req, res) => {
  const image = db.prepare('SELECT id FROM gallery_images WHERE id = ?').get(req.params.id);
  if (!image) return res.status(404).json({ error: 'Gallery image not found.' });
  db.prepare('UPDATE gallery_images SET caption = ?, alt_text = ?, sort_order = ? WHERE id = ?').run(limitString(req.body.caption, 300), limitString(req.body.altText, 240), Number(req.body.sortOrder) || 0, image.id);
  res.json({ ok: true });
});
app.delete('/api/admin/gallery-images/:id', asyncRoute(async (req, res) => {
  const image = db.prepare('SELECT id, file_path FROM gallery_images WHERE id = ?').get(req.params.id);
  if (!image) return res.status(404).json({ error: 'Gallery image not found.' });
  db.prepare('DELETE FROM gallery_images WHERE id = ?').run(image.id);
  await removeIfUnreferenced(image.file_path);
  res.json({ ok: true });
}));

// Website content, settings, FAQs and permitted genuine testimonials.
app.get('/api/admin/settings', (_req, res) => res.json({ settings: getSettings() }));
app.put('/api/admin/settings', (req, res) => {
  const input = req.body.settings && typeof req.body.settings === 'object' ? req.body.settings : req.body;
  const current = getSettings();
  const allowed = new Set(Object.keys(current));
  const next = {};
  for (const [key, value] of Object.entries(input || {})) {
    if (!allowed.has(key)) continue;
    if (key === 'whyChooseUs') next[key] = Array.isArray(value) ? value.map((item) => limitString(String(item), 300)).filter(Boolean).slice(0, 12) : parseArray(value, 12).map((item) => limitString(String(item), 300)).filter(Boolean);
    else if (['businessHours', 'aboutIntro', 'aboutOverview', 'homepageTitle', 'homepageDescription', 'whatWeManufacture', 'manufacturingCapabilities', 'vision', 'mission', 'privacyPolicy', 'termsConditions', 'footerText'].includes(key)) next[key] = limitString(String(value ?? ''), key.includes('Policy') || key.includes('Conditions') ? 12000 : 5000);
    else next[key] = limitString(String(value ?? ''), 2000);
  }
  const saved = saveSettings(next);
  res.json({ settings: saved });
});
app.post('/api/admin/settings/branding', imageUpload.fields([{ name: 'logo', maxCount: 1 }, { name: 'favicon', maxCount: 1 }, { name: 'heroImage', maxCount: 1 }]), asyncRoute(async (req, res) => { 
  const files = Object.values(req.files || {}).flat();
  if (files.length && !(await verifyUploaded(files, res))) return;
  const current = getSettings();
  const update = {};
  if (req.files?.logo?.[0]) update.logoPath = safeUploadPath(req.files.logo[0]);
  if (req.files?.favicon?.[0]) update.faviconPath = safeUploadPath(req.files.favicon[0]);
  if (req.files?.heroImage?.[0]) update.heroImage = safeUploadPath(req.files.heroImage[0]);
  const saved = saveSettings(update);
  for (const key of ['logoPath', 'faviconPath', 'heroImage']) if (current[key] && update[key] && current[key] !== update[key]) await removeIfUnreferenced(current[key]);
  res.json({ settings: saved });
}));
app.post('/api/admin/password', asyncRoute(async (req, res) => {
  const currentPassword = typeof req.body.currentPassword === 'string' ? req.body.currentPassword : '';
  const newPassword = typeof req.body.newPassword === 'string' ? req.body.newPassword : '';
  const admin = db.prepare('SELECT id, email, password_hash FROM admins WHERE id = ?').get(req.admin.id);
  if (!admin || !(await verifyPassword(currentPassword, admin.password_hash))) return res.status(403).json({ error: 'Current password is incorrect.' });
  if (newPassword.length < 12 || newPassword.length > 200) return res.status(400).json({ error: 'Use a new password between 12 and 200 characters.' });
  db.prepare('UPDATE admins SET password_hash = ? WHERE id = ?').run(await hashPassword(newPassword), admin.id);
  db.prepare('DELETE FROM sessions WHERE sid != ?').run(req.sessionID);
  await regenerateSession(req);
  req.session.adminId = admin.id;
  req.session.adminEmail = admin.email;
  req.session.mfaVerifiedAt = Date.now();
  const csrfToken = newCsrf(req);
  await saveSession(req);
  res.json({ ok: true, csrfToken });
}));
app.post('/api/admin/settings/catalogue', pdfUpload.single('catalogue'), asyncRoute(async (req, res) => {
  if (req.file && !(await verifyUploaded([req.file], res))) return;
  if (!req.file) return res.status(400).json({ error: 'Choose a PDF catalogue.' });
  const current = getSettings();
  const cataloguePdf = safeUploadPath(req.file);
  const settings = saveSettings({ cataloguePdf });
  if (current.cataloguePdf) await removeIfUnreferenced(current.cataloguePdf);
  res.json({ cataloguePdf: settings.cataloguePdf });
}));
app.delete('/api/admin/settings/catalogue', asyncRoute(async (_req, res) => {
  const current = getSettings();
  saveSettings({ cataloguePdf: '' });
  if (current.cataloguePdf) await removeIfUnreferenced(current.cataloguePdf);
  res.json({ ok: true });
}));
app.get('/api/admin/faqs', (_req, res) => res.json({ faqs: db.prepare('SELECT * FROM faq_items ORDER BY sort_order, created_at DESC').all() }));
app.post('/api/admin/faqs', (req, res) => {
  const question = limitString(req.body.question, 300);
  const answer = limitString(req.body.answer, 2500);
  if (!question || !answer) return res.status(400).json({ error: 'Enter both the question and answer.' });
  const id = crypto.randomUUID();
  const stamp = now();
  db.prepare('INSERT INTO faq_items (id, question, answer, sort_order, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(id, question, answer, Number(req.body.sortOrder) || 0, contentStatuses.includes(req.body.status) ? req.body.status : 'draft', stamp, stamp);
  res.status(201).json({ faq: db.prepare('SELECT * FROM faq_items WHERE id = ?').get(id) });
});
app.put('/api/admin/faqs/:id', (req, res) => {
  const faq = db.prepare('SELECT id FROM faq_items WHERE id = ?').get(req.params.id);
  if (!faq) return res.status(404).json({ error: 'FAQ not found.' });
  const question = limitString(req.body.question, 300);
  const answer = limitString(req.body.answer, 2500);
  if (!question || !answer) return res.status(400).json({ error: 'Enter both the question and answer.' });
  db.prepare('UPDATE faq_items SET question = ?, answer = ?, sort_order = ?, status = ?, updated_at = ? WHERE id = ?')
    .run(question, answer, Number(req.body.sortOrder) || 0, contentStatuses.includes(req.body.status) ? req.body.status : 'draft', now(), faq.id);
  res.json({ ok: true });
});
app.delete('/api/admin/faqs/:id', (req, res) => { db.prepare('DELETE FROM faq_items WHERE id = ?').run(req.params.id); res.json({ ok: true }); });
app.get('/api/admin/testimonials', (_req, res) => res.json({ testimonials: db.prepare('SELECT * FROM testimonials ORDER BY created_at DESC').all() }));
app.post('/api/admin/testimonials', (req, res) => {
  const customerName = limitString(req.body.customerName, 120);
  const quote = limitString(req.body.quote, 1500);
  if (!customerName || !quote) return res.status(400).json({ error: 'Enter a customer name and testimonial.' });
  if (!toBoolean(req.body.permissionConfirmed)) return res.status(400).json({ error: 'Confirm that the customer gave permission before publishing a testimonial.' });
  const id = crypto.randomUUID();
  const stamp = now();
  db.prepare('INSERT INTO testimonials (id, customer_name, company_name, quote, source, status, permission_confirmed, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)')
    .run(id, customerName, limitString(req.body.companyName, 160), quote, limitString(req.body.source || 'Customer permission', 120), contentStatuses.includes(req.body.status) ? req.body.status : 'draft', stamp, stamp);
  res.status(201).json({ testimonial: db.prepare('SELECT * FROM testimonials WHERE id = ?').get(id) });
});
app.put('/api/admin/testimonials/:id', (req, res) => {
  const existing = db.prepare('SELECT id FROM testimonials WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Testimonial not found.' });
  if (!toBoolean(req.body.permissionConfirmed)) return res.status(400).json({ error: 'Confirm that the customer gave permission before publishing a testimonial.' });
  const customerName = limitString(req.body.customerName, 120);
  const quote = limitString(req.body.quote, 1500);
  if (!customerName || !quote) return res.status(400).json({ error: 'Enter a customer name and testimonial.' });
  db.prepare('UPDATE testimonials SET customer_name = ?, company_name = ?, quote = ?, source = ?, status = ?, permission_confirmed = 1, updated_at = ? WHERE id = ?')
    .run(customerName, limitString(req.body.companyName, 160), quote, limitString(req.body.source || 'Customer permission', 120), contentStatuses.includes(req.body.status) ? req.body.status : 'draft', now(), existing.id);
  res.json({ ok: true });
});
app.delete('/api/admin/testimonials/:id', (req, res) => { db.prepare('DELETE FROM testimonials WHERE id = ?').run(req.params.id); res.json({ ok: true }); });

// Enquiry CRM — private customer details are returned only to an authenticated admin.
app.get('/api/admin/enquiries', (req, res) => {
  const filters = [];
  const params = [];
  const q = limitString(req.query.q, 120);
  const status = limitString(req.query.status, 40);
  const productId = limitString(req.query.productId, 80);
  const from = limitString(req.query.from, 20);
  const to = limitString(req.query.to, 20);
  if (q) { filters.push('(e.name LIKE ? OR e.company LIKE ? OR e.phone LIKE ? OR e.email LIKE ? OR e.id LIKE ?)'); params.push(...Array(5).fill(`%${q}%`)); }
  if (statuses.includes(status)) { filters.push('e.status = ?'); params.push(status); }
  if (productId) { filters.push('e.product_id = ?'); params.push(productId); }
  if (/^\d{4}-\d{2}-\d{2}$/.test(from)) { filters.push('date(e.created_at) >= date(?)'); params.push(from); }
  if (/^\d{4}-\d{2}-\d{2}$/.test(to)) { filters.push('date(e.created_at) <= date(?)'); params.push(to); }
  const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
  const enquiries = db.prepare(`SELECT e.*, p.name AS product_name FROM enquiries e LEFT JOIN products p ON p.id = e.product_id ${where} ORDER BY e.created_at DESC LIMIT 500`).all(...params).map((row) => serializeEnquiry(row));
  res.json({ enquiries });
});
app.get('/api/admin/enquiries/export.csv', (_req, res) => {
  const rows = db.prepare('SELECT e.*, p.name AS product_name FROM enquiries e LEFT JOIN products p ON p.id = e.product_id ORDER BY e.created_at DESC').all();
  const header = ['enquiryId', 'name', 'company', 'phone', 'email', 'interestedMachine', 'details', 'status', 'source', 'createdAt'];
  const csv = [csvRow(header), ...rows.map((row) => csvRow([row.id, row.name, row.company, row.phone, row.email, row.product_name || row.interested_machine, row.details, row.status, row.source, row.created_at]))].join('\r\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="om-engineering-enquiries.csv"');
  res.send(`\uFEFF${csv}`);
});
app.get('/api/admin/enquiries/:id', (req, res) => {
  const row = db.prepare('SELECT e.*, p.name AS product_name FROM enquiries e LEFT JOIN products p ON p.id = e.product_id WHERE e.id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Enquiry not found.' });
  res.json({ enquiry: serializeEnquiry(row, true) });
});
app.put('/api/admin/enquiries/:id/status', (req, res) => {
  const status = limitString(req.body.status, 40);
  if (!statuses.includes(status)) return res.status(400).json({ error: 'Choose a valid enquiry status.' });
  const result = db.prepare('UPDATE enquiries SET status = ?, updated_at = ? WHERE id = ?').run(status, now(), req.params.id);
  if (!result.changes) return res.status(404).json({ error: 'Enquiry not found.' });
  res.json({ ok: true });
});
app.post('/api/admin/enquiries/:id/notes', (req, res) => {
  const note = limitString(req.body.note, 4000);
  if (!note) return res.status(400).json({ error: 'Write a note before saving.' });
  if (!db.prepare('SELECT id FROM enquiries WHERE id = ?').get(req.params.id)) return res.status(404).json({ error: 'Enquiry not found.' });
  const id = crypto.randomUUID();
  db.prepare('INSERT INTO enquiry_notes (id, enquiry_id, admin_id, note, created_at) VALUES (?, ?, ?, ?, ?)').run(id, req.params.id, req.admin.id, note, now());
  res.status(201).json({ ok: true });
});
app.get('/api/admin/enquiries/:id/attachment', (req, res) => {
  const row = db.prepare('SELECT attachment_path FROM enquiries WHERE id = ?').get(req.params.id);
  if (!row?.attachment_path) return res.status(404).json({ error: 'No attachment is available.' });
  const filename = path.basename(row.attachment_path);
  if (filename !== row.attachment_path || !/^[0-9a-f-]{36}\.(jpg|png|webp|pdf)$/i.test(filename)) return res.status(404).json({ error: 'Attachment not found.' });
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.download(path.join(PRIVATE_UPLOADS_DIR, filename), `enquiry-${req.params.id}-attachment${path.extname(filename)}`);
});
app.delete('/api/admin/enquiries/:id', asyncRoute(async (req, res) => {
  const row = db.prepare('SELECT attachment_path FROM enquiries WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Enquiry not found.' });
  db.prepare('DELETE FROM enquiries WHERE id = ?').run(req.params.id);
  if (row.attachment_path) await fs.promises.unlink(path.join(PRIVATE_UPLOADS_DIR, path.basename(row.attachment_path))).catch(() => {});
  res.json({ ok: true });
}));

// Auto-generated PDF catalogue, or the ready-made PDF uploaded by an administrator.
function generateCataloguePdf(settings, products, res, websiteUrl) {
  const chunks = [];
  const doc = new PDFDocument({ size: 'A4', margins: { top: 48, right: 48, bottom: 52, left: 48 }, bufferPages: true, info: { Title: `${settings.companyName} Machinery Catalogue`, Author: settings.companyName } });
  doc.on('data', (chunk) => chunks.push(chunk));
  doc.on('error', (error) => { console.error('[catalogue]', error); if (!res.headersSent) res.status(500).end('Could not generate the catalogue.'); });
  doc.on('end', () => {
    const buffer = Buffer.concat(chunks);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="om-engineering-catalogue.pdf"');
    res.setHeader('Content-Length', buffer.length);
    res.send(buffer);
  });
  const logoLocal = uploadPathToLocal(PUBLIC_UPLOADS_DIR, settings.logoPath);
  if (logoLocal && fs.existsSync(logoLocal) && /\.(jpe?g|png)$/i.test(logoLocal)) {
    try { doc.image(logoLocal, 48, 44, { fit: [58, 52] }); } catch { /* invalid/unsupported image: use text mark */ }
  } else {
    doc.roundedRect(48, 46, 48, 44, 6).fill('#163253');
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(16).text('OM', 48, 60, { width: 48, align: 'center' });
  }
  doc.fillColor('#163253').font('Helvetica-Bold').fontSize(23).text(settings.companyName || 'OM ENGINEERING', 118, 50, { width: 425 });
  doc.fillColor('#2457d6').font('Helvetica').fontSize(12).text(settings.tagline || 'Precision Engineering. Reliable Machinery.', 119, 78, { width: 420 });
  doc.y = 111;
  doc.moveDown(0.35).fillColor('#283747').font('Helvetica').fontSize(10.5).text(settings.homepageDescription || '', { width: 500, lineGap: 4 });
  doc.moveDown(0.75).font('Helvetica-Bold').fontSize(12).fillColor('#163253').text('Company information');
  doc.moveDown(0.25).font('Helvetica').fontSize(9.5).fillColor('#283747').text(`${settings.address}\nPhone: ${settings.phone}\nWhatsApp: ${settings.whatsappNumber || settings.phone}\nEmail: ${settings.email}\nGSTIN: ${settings.gstin}\nWebsite: ${websiteUrl}`, { lineGap: 2.5 });
  doc.moveDown(0.8).strokeColor('#dbe3ed').moveTo(48, doc.y).lineTo(547, doc.y).stroke();
  if (!products.length) {
    doc.moveDown(1).font('Helvetica-Bold').fontSize(14).fillColor('#163253').text('Machinery catalogue');
    doc.moveDown(0.35).font('Helvetica').fontSize(10).fillColor('#526477').text('Product listings are being prepared. Contact OM ENGINEERING to discuss BOPP tape, cover roll, coating, slitting and rewinding machinery.');
  }
  let lastCategory = '';
  for (const product of products) {
    const category = product.category || 'Industrial Machinery';
    if (doc.y > 675) doc.addPage();
    if (category !== lastCategory) {
      doc.moveDown(0.65).fillColor('#2457d6').font('Helvetica-Bold').fontSize(11).text(category, { characterSpacing: 0.2 });
      lastCategory = category;
    }
    if (doc.y > 690) doc.addPage();
    doc.moveDown(0.22).fillColor('#122338').font('Helvetica-Bold').fontSize(14).text(product.name);
    if (product.model) doc.moveDown(0.15).font('Helvetica').fontSize(9).fillColor('#526477').text(`Model: ${product.model}`);
    const description = product.shortDescription || product.description || 'Contact OM ENGINEERING for product information.';
    const imageLocal = uploadPathToLocal(PUBLIC_UPLOADS_DIR, product.mainImage);
    const hasPdfImage = imageLocal && fs.existsSync(imageLocal) && /\.(jpe?g|png)$/i.test(imageLocal);
    if (hasPdfImage && doc.y < 620) {
      const imageY = doc.y + 5;
      try {
        doc.image(imageLocal, 48, imageY, { fit: [155, 108], align: 'center', valign: 'center' });
        doc.font('Helvetica').fontSize(9.5).fillColor('#283747').text(description, 220, imageY, { width: 325, lineGap: 3 });
        const descriptionHeight = doc.heightOfString(description, { width: 325, font: 'Helvetica', fontSize: 9.5, lineGap: 3 });
        doc.y = Math.max(imageY + 114, imageY + descriptionHeight + 7);
      } catch {
        doc.moveDown(0.25).font('Helvetica').fontSize(9.5).fillColor('#283747').text(description, { width: 495, lineGap: 3 });
      }
    } else {
      doc.moveDown(0.25).font('Helvetica').fontSize(9.5).fillColor('#283747').text(description, { width: 495, lineGap: 3 });
    }
    if (product.specifications?.length) {
      doc.moveDown(0.25).font('Helvetica-Bold').fontSize(9).fillColor('#163253').text('Available specifications');
      for (const spec of product.specifications.slice(0, 8)) doc.font('Helvetica').fontSize(8.8).fillColor('#283747').text(`${spec.label}: ${spec.value}`, { indent: 8 });
    }
    doc.moveDown(0.3).strokeColor('#dbe3ed').moveTo(48, doc.y).lineTo(547, doc.y).stroke();
  }
  if (doc.y > 660) doc.addPage();
  doc.moveDown(0.8).fillColor('#163253').font('Helvetica-Bold').fontSize(13).text('Contact OM ENGINEERING');
  doc.moveDown(0.3).font('Helvetica').fontSize(9.5).fillColor('#283747').text(`${settings.address}\nCall: ${settings.phone}  |  WhatsApp: ${settings.whatsappNumber || settings.phone}\nEmail: ${settings.email}\nWebsite: ${websiteUrl}`, { lineGap: 3 });
  doc.end();
}
app.get('/catalogue.pdf', (req, res, next) => {
  const settings = getSettings();
  if (settings.cataloguePdf) {
    const local = uploadPathToLocal(PUBLIC_UPLOADS_DIR, settings.cataloguePdf);
    if (local && fs.existsSync(local)) {
      res.setHeader('Cache-Control', 'public, max-age=300');
      return res.sendFile(local, { headers: { 'Content-Type': 'application/pdf' } }, (error) => error && next(error));
    }
  }
  const rows = db.prepare(`${productJoinSql("WHERE p.status = 'published' ORDER BY c.sort_order, p.featured DESC, p.name COLLATE NOCASE")}`).all();
  const products = rows.map((row) => {
    const product = mapProductRow(row, true);
    return product;
  });
  generateCataloguePdf(settings, products, res, publicOrigin(req));
});

// Sitemap, robots, and SEO-aware route rendering.
app.get('/sitemap.xml', (req, res) => {
  const origin = publicOrigin(req);
  const staticRoutes = ['/', '/about', '/products', '/gallery', '/videos', '/contact', '/privacy', '/terms'];
  const productSlugs = db.prepare("SELECT slug, updated_at FROM products WHERE status = 'published'").all();
  const urls = [
    ...staticRoutes.map((route) => `<url><loc>${escapeHtml(origin + route)}</loc></url>`),
    ...productSlugs.map((item) => `<url><loc>${escapeHtml(origin + '/products/' + encodeURIComponent(item.slug))}</loc><lastmod>${new Date(item.updated_at).toISOString().slice(0, 10)}</lastmod></url>`)
  ].join('');
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`);
});
app.get('/robots.txt', (req, res) => res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /admindhruv\nDisallow: /api/\nSitemap: ${publicOrigin(req)}/sitemap.xml\n`));

const publicPageMeta = {
  '/': { title: 'OM ENGINEERING | Precision Engineering. Reliable Machinery.', description: 'Manufacturers & Suppliers of industrial machinery for BOPP tape, cover roll, coating and slitting applications in Indore, Madhya Pradesh.' },
  '/about': { title: 'About OM ENGINEERING | Industrial Machinery Manufacturer in Indore', description: 'Learn about OM ENGINEERING, an Indore-based manufacturer specializing in BOPP tape, cover roll, coating, slitting and rewinding machinery.' },
  '/products': { title: 'Industrial Machinery Catalogue | OM ENGINEERING Indore', description: 'Explore the OM ENGINEERING machinery catalogue for BOPP tape coating, slitting, rewinding, cover roll and industrial coating applications.' },
  '/gallery': { title: 'Manufacturing Gallery | OM ENGINEERING', description: 'View workshop, machinery and manufacturing photographs shared by OM ENGINEERING.' },
  '/videos': { title: 'Machine Demonstrations | OM ENGINEERING', description: 'Watch machine demonstrations and manufacturing videos shared by OM ENGINEERING.' },
  '/contact': { title: 'Contact OM ENGINEERING | Indore, Madhya Pradesh', description: 'Contact OM ENGINEERING in Indore for industrial machinery enquiries, BOPP tape machinery and quotation requests.' },
  '/privacy': { title: 'Privacy Policy | OM ENGINEERING', description: 'Read the OM ENGINEERING website privacy policy.' },
  '/terms': { title: 'Terms and Conditions | OM ENGINEERING', description: 'Read the terms and conditions for using the OM ENGINEERING website.' }
};
app.get('/admindhruv', (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'admin.html')));
app.get('/products/:slug', (req, res, next) => {
  const product = getPublicProductBySlug(req.params.slug);
  if (!product) return next();
  const origin = publicOrigin(req);
  const title = product.seoTitle || `${product.name} | OM ENGINEERING`;
  const description = product.seoDescription || product.shortDescription || product.description || `Learn about ${product.name} from OM ENGINEERING, an industrial machinery manufacturer in Indore.`;
  const image = product.mainImage || '/assets/machine-hero.jpg';
  const jsonLd = [
    websiteSchema(getSettings(), origin),
    {
      '@context': 'https://schema.org', '@type': 'Product', name: product.name, description,
      image: product.mainImage ? [`${origin}${product.mainImage}`] : undefined,
      category: product.category || undefined,
      brand: { '@type': 'Brand', name: 'OM ENGINEERING' },
      url: `${origin}/products/${encodeURIComponent(product.slug)}`
    },
    {
      '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: origin },
        { '@type': 'ListItem', position: 2, name: 'Products', item: `${origin}/products` },
        { '@type': 'ListItem', position: 3, name: product.name, item: `${origin}/products/${encodeURIComponent(product.slug)}` }
      ]
    }
  ];
  res.type('html').send(renderDocument(req, { title, description, canonicalPath: `/products/${encodeURIComponent(product.slug)}`, image, jsonLd, body: renderSsrProduct(product) }));
});
for (const [route, meta] of Object.entries(publicPageMeta)) {
  app.get(route, (req, res) => {
    const jsonLd = [websiteSchema(getSettings(), publicOrigin(req))];
    if (route === '/') {
      const faqs = db.prepare("SELECT question, answer FROM faq_items WHERE status = 'published' ORDER BY sort_order, created_at LIMIT 30").all();
      if (faqs.length) jsonLd.push({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faqs.map((item) => ({ '@type': 'Question', name: item.question, acceptedAnswer: { '@type': 'Answer', text: item.answer } })) });
    }
    if (route === '/videos') {
      const videos = db.prepare("SELECT title, description, youtube_id FROM videos WHERE status = 'published' ORDER BY featured DESC, sort_order, created_at DESC LIMIT 30").all();
      for (const video of videos) jsonLd.push({ '@context': 'https://schema.org', '@type': 'VideoObject', name: video.title, description: video.description || video.title, thumbnailUrl: `https://img.youtube.com/vi/${video.youtube_id}/hqdefault.jpg`, embedUrl: `https://www.youtube-nocookie.com/embed/${video.youtube_id}` });
    }
    res.type('html').send(renderDocument(req, { ...meta, canonicalPath: route, jsonLd }));
  });
}
app.get('/catalogue', (req, res) => res.type('html').send(renderDocument(req, { title: 'Download the Machinery Catalogue | OM ENGINEERING', description: 'Download the OM ENGINEERING machinery catalogue or explore published product information online.', canonicalPath: '/catalogue' })));
app.get('/admindhruv/*', (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'admin.html')));
app.get('*', (req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'API route not found.' });
  res.status(404).type('html').send(renderDocument(req, { title: 'Page not found | OM ENGINEERING', description: 'The requested page could not be found.', canonicalPath: req.path, body: '<main class="ssr-product"><h1>Page not found</h1><p>We could not find that page.</p><a href="/">Return to the home page</a></main>' }));
});

app.use((error, req, res, _next) => {
  const uploaded = Array.isArray(req.files) ? req.files : req.files && typeof req.files === 'object' ? Object.values(req.files).flat() : [];
  const files = [req.file, ...uploaded].filter(Boolean);
  for (const item of files) if (item.path) fs.promises.unlink(item.path).catch(() => {});
  if (error instanceof multer.MulterError) {
    const message = error.code === 'LIMIT_FILE_SIZE' ? 'File is too large. Check the size limit and try again.' : 'The file upload could not be processed.';
    return res.status(400).json({ error: message });
  }
  if (error.message?.startsWith('Unsupported file type')) return res.status(400).json({ error: error.message });
  console.error('[server-error]', error);
  if (res.headersSent) return;
  if (req.path.startsWith('/api/')) return res.status(500).json({ error: 'Something went wrong. Please try again.' });
  res.status(500).type('text').send('Something went wrong. Please try again.');
});

const server = http.createServer(app);
server.listen(port, '0.0.0.0', () => {
  console.info(`[server] OM ENGINEERING website listening on http://0.0.0.0:${port}`);
  console.info(`[storage] SQLite database: ${process.env.DB_PATH || path.join(ROOT, 'data', 'om-engineering.sqlite')}`);
  console.info(`[email] SMTP notifications ${emailConfigured ? 'configured' : 'not configured (enquiries will still be saved)'}${emailConfigured ? '' : '; set SMTP_* variables to activate.'}`);
});

process.on('SIGINT', () => { server.close(() => { db.close(); process.exit(0); }); });
process.on('SIGTERM', () => { server.close(() => { db.close(); process.exit(0); }); });
