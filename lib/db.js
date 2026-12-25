import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(here, '..');
export const DATA_DIR = path.join(ROOT, 'data');
export const UPLOADS_DIR = path.join(ROOT, 'uploads');
export const PUBLIC_UPLOADS_DIR = path.join(UPLOADS_DIR, 'public');
export const PRIVATE_UPLOADS_DIR = path.join(UPLOADS_DIR, 'private');
for (const directory of [DATA_DIR, PUBLIC_UPLOADS_DIR, PRIVATE_UPLOADS_DIR]) {
  fs.mkdirSync(directory, { recursive: true });
}

const configuredPath = process.env.DB_PATH?.trim();
const databasePath = configuredPath || path.join(DATA_DIR, 'om-engineering.sqlite');
fs.mkdirSync(path.dirname(path.resolve(databasePath)), { recursive: true });
export const db = new Database(databasePath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');

const schema = `
CREATE TABLE IF NOT EXISTS admins (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  totp_secret_enc TEXT NOT NULL DEFAULT '',
  totp_pending_secret_enc TEXT NOT NULL DEFAULT '',
  totp_enabled INTEGER NOT NULL DEFAULT 0,
  totp_last_counter INTEGER NOT NULL DEFAULT -1,
  created_at TEXT NOT NULL,
  last_login_at TEXT
);
CREATE TABLE IF NOT EXISTS sessions (
  sid TEXT PRIMARY KEY,
  expires INTEGER NOT NULL,
  data TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires);
CREATE TABLE IF NOT EXISTS admin_passkeys (
  id TEXT PRIMARY KEY,
  admin_id TEXT NOT NULL,
  credential_id TEXT NOT NULL UNIQUE,
  public_key TEXT NOT NULL,
  counter INTEGER NOT NULL DEFAULT 0,
  transports_json TEXT NOT NULL DEFAULT '[]',
  label TEXT NOT NULL DEFAULT 'Passkey',
  created_at TEXT NOT NULL,
  last_used_at TEXT,
  FOREIGN KEY(admin_id) REFERENCES admins(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_admin_passkeys_admin ON admin_passkeys(admin_id, created_at);

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  slug TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  category_id TEXT,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  model TEXT NOT NULL DEFAULT '',
  short_description TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  main_image TEXT NOT NULL DEFAULT '',
  video_url TEXT NOT NULL DEFAULT '',
  brochure_path TEXT NOT NULL DEFAULT '',
  features_json TEXT NOT NULL DEFAULT '[]',
  applications_json TEXT NOT NULL DEFAULT '[]',
  featured INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','archived')),
  seo_title TEXT NOT NULL DEFAULT '',
  seo_description TEXT NOT NULL DEFAULT '',
  image_alt TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY(category_id) REFERENCES categories(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_products_status ON products(status);
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id);
CREATE INDEX IF NOT EXISTS idx_products_featured ON products(featured, status);
CREATE INDEX IF NOT EXISTS idx_products_updated ON products(updated_at);
CREATE TABLE IF NOT EXISTS product_images (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL,
  file_path TEXT NOT NULL,
  caption TEXT NOT NULL DEFAULT '',
  alt_text TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  FOREIGN KEY(product_id) REFERENCES products(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_product_images_product ON product_images(product_id, sort_order);
CREATE TABLE IF NOT EXISTS product_specifications (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL,
  label TEXT NOT NULL,
  value TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY(product_id) REFERENCES products(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_product_specs_product ON product_specifications(product_id, sort_order);

CREATE TABLE IF NOT EXISTS gallery_albums (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','archived')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS gallery_images (
  id TEXT PRIMARY KEY,
  album_id TEXT NOT NULL,
  file_path TEXT NOT NULL,
  caption TEXT NOT NULL DEFAULT '',
  alt_text TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  FOREIGN KEY(album_id) REFERENCES gallery_albums(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_gallery_images_album ON gallery_images(album_id, sort_order);

CREATE TABLE IF NOT EXISTS videos (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL,
  youtube_id TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT '',
  featured INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','archived')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_videos_status ON videos(status, featured);

CREATE TABLE IF NOT EXISTS enquiries (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  company TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  product_id TEXT,
  interested_machine TEXT NOT NULL DEFAULT '',
  details TEXT NOT NULL,
  attachment_path TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'New' CHECK(status IN ('New','Contacted','Quotation Sent','Follow-up','Converted','Closed')),
  source TEXT NOT NULL DEFAULT 'Website',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY(product_id) REFERENCES products(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_enquiries_status ON enquiries(status, created_at);
CREATE INDEX IF NOT EXISTS idx_enquiries_product ON enquiries(product_id);
CREATE INDEX IF NOT EXISTS idx_enquiries_created ON enquiries(created_at);
CREATE TABLE IF NOT EXISTS enquiry_notes (
  id TEXT PRIMARY KEY,
  enquiry_id TEXT NOT NULL,
  admin_id TEXT,
  note TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY(enquiry_id) REFERENCES enquiries(id) ON DELETE CASCADE,
  FOREIGN KEY(admin_id) REFERENCES admins(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_enquiry_notes_enquiry ON enquiry_notes(enquiry_id, created_at);

CREATE TABLE IF NOT EXISTS website_settings (
  id INTEGER PRIMARY KEY CHECK(id = 1),
  data TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS faq_items (
  id TEXT PRIMARY KEY,
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','archived')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS testimonials (
  id TEXT PRIMARY KEY,
  customer_name TEXT NOT NULL,
  company_name TEXT NOT NULL DEFAULT '',
  quote TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'Customer permission',
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','archived')),
  permission_confirmed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS analytics_events (
  id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  product_id TEXT,
  page_path TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  FOREIGN KEY(product_id) REFERENCES products(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_analytics_type_date ON analytics_events(event_type, created_at);
`;
db.exec(schema);
const adminColumns = new Set(db.prepare('PRAGMA table_info(admins)').all().map((column) => column.name));
if (!adminColumns.has('totp_secret_enc')) db.exec("ALTER TABLE admins ADD COLUMN totp_secret_enc TEXT NOT NULL DEFAULT ''");
if (!adminColumns.has('totp_pending_secret_enc')) db.exec("ALTER TABLE admins ADD COLUMN totp_pending_secret_enc TEXT NOT NULL DEFAULT ''");
if (!adminColumns.has('totp_enabled')) db.exec('ALTER TABLE admins ADD COLUMN totp_enabled INTEGER NOT NULL DEFAULT 0');
if (!adminColumns.has('totp_last_counter')) db.exec('ALTER TABLE admins ADD COLUMN totp_last_counter INTEGER NOT NULL DEFAULT -1');

const now = () => new Date().toISOString();
const slugify = (value) => String(value)
  .normalize('NFKD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase()
  .trim()
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '') || 'item';

const defaultSettings = {
  companyName: 'OM ENGINEERING',
  tagline: 'Precision Engineering. Reliable Machinery.',
  brandStatement: 'Manufacturers & Suppliers of Industrial Machinery.',
  homepageTitle: 'Engineering Solutions for Industrial Applications',
  homepageDescription: 'Manufacturers & Suppliers of Industrial Machinery for BOPP Tape, Cover Roll, Coating and Slitting Applications.',
  aboutIntro: 'OM ENGINEERING is an industrial machinery manufacturer based in Indore, Madhya Pradesh, India. The company specializes in machinery for BOPP tape, cover rolls, coating, slitting and rewinding applications.',
  aboutOverview: 'We manufacture industrial machinery for BOPP tape, cover roll, coating, slitting and rewinding applications. Contact OM ENGINEERING with your process requirements to discuss relevant machinery.',
  whatWeManufacture: 'Industrial machinery for BOPP tape, cover rolls, coating, slitting and rewinding applications.',
  manufacturingCapabilities: '',
  vision: '',
  mission: '',
  whyChooseUs: [
    'Industrial machinery manufacturing in Indore, Madhya Pradesh.',
    'Specialization in BOPP tape, cover roll, coating, slitting and rewinding applications.',
    'Speak directly with OM ENGINEERING about your machinery requirements.'
  ],
  phone: '+91 7000867606',
  email: 'business.omengineering@gmail.com',
  whatsappNumber: '+917000867606',
  address: '9/17/1 SDA X Compound, Lasudiya Mori, AB Road, Indore – 453771, Madhya Pradesh, India.',
  gstin: '23BSHPS7890A1ZK',
  businessHours: '',
  googleBusinessUrl: '',
  googleReviewUrl: '',
  mapsUrl: 'https://www.google.com/maps/search/?api=1&query=9%2F17%2F1%20SDA%20X%20Compound%2C%20Lasudiya%20Mori%2C%20AB%20Road%2C%20Indore%20453771%2C%20Madhya%20Pradesh%2C%20India',
  mapEmbedUrl: 'https://maps.google.com/maps?q=9%2F17%2F1%20SDA%20X%20Compound%2C%20Lasudiya%20Mori%2C%20AB%20Road%2C%20Indore%20453771%2C%20Madhya%20Pradesh%2C%20India&output=embed',
  youtubeChannelUrl: '',
  instagramUrl: '',
  facebookUrl: '',
  linkedinUrl: '',
  logoPath: '',
  faviconPath: '',
  heroImage: '',
  cataloguePdf: '',
  footerText: 'Manufacturers & Suppliers of Industrial Machinery.',
  privacyPolicy: 'When you submit an enquiry, OM ENGINEERING receives the contact details and requirement information you choose to provide so the business can respond to your request. Enquiry records are stored on the website operator’s self-hosted system and are available only to authorized administrators. Attachments are limited to supported file types and are not publicly accessible. To request access to or deletion of an enquiry, contact business.omengineering@gmail.com.',
  termsConditions: 'Website product information is provided for general enquiry purposes. Technical specifications, availability, pricing, delivery and any project requirements should be confirmed directly with OM ENGINEERING before a purchase decision. Product information and website content may be updated by the company. Contact business.omengineering@gmail.com for clarification.',
  gaId: process.env.GA_MEASUREMENT_ID || ''
};

const settingsRow = db.prepare('SELECT id FROM website_settings WHERE id = 1').get();
if (!settingsRow) {
  db.prepare('INSERT INTO website_settings (id, data, updated_at) VALUES (1, ?, ?)')
    .run(JSON.stringify(defaultSettings), now());
} else if (process.env.GA_MEASUREMENT_ID) {
  const existing = JSON.parse(db.prepare('SELECT data FROM website_settings WHERE id = 1').get().data);
  if (!existing.gaId) {
    existing.gaId = process.env.GA_MEASUREMENT_ID;
    db.prepare('UPDATE website_settings SET data = ?, updated_at = ? WHERE id = 1')
      .run(JSON.stringify(existing), now());
  }
}

const starterCategories = [
  'BOPP Tape Coating Plants',
  'BOPP Tape Slitting Machines',
  'BOPP Tape Rewinding Machines',
  'Cover Roll Manufacturing Machines',
  'Industrial Coating Machinery',
  'Industrial Slitting Machinery'
];
const addCategory = db.prepare(`INSERT OR IGNORE INTO categories
  (id, name, slug, description, sort_order, created_at, updated_at)
  VALUES (?, ?, ?, '', ?, ?, ?)`);
starterCategories.forEach((name, index) => {
  const timestamp = now();
  addCategory.run(randomUUID(), name, slugify(name), index + 1, timestamp, timestamp);
});

export function getSettings() {
  const row = db.prepare('SELECT data FROM website_settings WHERE id = 1').get();
  let data = {};
  try { data = JSON.parse(row?.data || '{}'); } catch { data = {}; }
  return { ...defaultSettings, ...data };
}

export function saveSettings(next) {
  const safe = { ...getSettings(), ...next };
  db.prepare('INSERT INTO website_settings (id, data, updated_at) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at')
    .run(JSON.stringify(safe), now());
  return safe;
}

export { now, slugify };
