# Database documentation

## Storage engine

SQLite via `better-sqlite3`, configured with foreign keys, WAL mode and a 5-second busy timeout. Default file: `data/om-engineering.sqlite`. Set `DB_PATH` to a durable path if needed. Dates are stored as ISO-8601 UTC text.

## Tables

- **admins** — unique case-insensitive administrator email, salted scrypt password hash, AES-256-GCM encrypted current/pending TOTP seeds, enabled flag, last accepted TOTP counter, and login timestamps; no public read access.
- **admin_passkeys** — administrator-owned WebAuthn credential IDs, public keys, signature counters, transports and labels. Private/public key information is never exposed through public APIs.
- **sessions** — server-side express-session records with expiration; the browser stores only the HttpOnly session identifier cookie and pending MFA state.
- **categories** — unique name and slug, description, ordering and timestamps.
- **products** — category FK, unique slug, descriptions, media paths, JSON feature/application arrays, featured flag, draft/published/archived status, SEO fields and timestamps.
- **product_images** — product FK with cascade delete, image path, caption, alt text and order.
- **product_specifications** — product FK with cascade delete and flexible label/value rows.
- **gallery_albums** — unique slug, description, status and order.
- **gallery_images** — album FK with cascade delete and file/caption/alt/order fields.
- **videos** — YouTube URL and validated video ID, title, description, category, featured/status/order fields.
- **enquiries** — customer data, optional product FK, requirement, private attachment path, workflow status/source and timestamps.
- **enquiry_notes** — private notes with enquiry cascade delete and optional admin FK.
- **website_settings** — one JSON settings document (row id 1) for editable site copy, contacts, links, branding and catalogue file.
- **faq_items** — editable Q&A with status and order.
- **testimonials** — customer text and source, permission-confirmed flag, and status. No ratings are stored or invented.
- **analytics_events** — whitelisted, low-detail website events and optional product FK; no names, email addresses or phone numbers.

## Security behavior

SQLite does not use Supabase Row Level Security. Access is enforced in the Express API: published content is exposed through read-only public routes; every admin mutation and customer-data read requires an authenticated session and a CSRF token. Enquiry attachments are kept outside the public static directory. Product/gallery media is public by design once linked to published content.

Database access uses prepared statements. Passwords use Node.js scrypt with a per-password salt. Every protected admin route requires a password-authenticated, TOTP-verified session; legacy password-only sessions are rejected. TOTP secrets are encrypted at rest with AES-256-GCM using a key derived from the stable `SESSION_SECRET`; rotating that secret requires re-enrolling authenticators. TOTP replay is limited by a stored counter. Optional email recovery codes are HMAC-digested in the session, short-lived, rate-limited and only lead to a required new TOTP enrollment. Passkey credentials are stored for optional enrollment/management, but do not replace password or TOTP. Setup/login/recovery and enquiry endpoints have rate limits. Uploaded images/PDFs have size/MIME and file-signature checks. Existing administrator tables are migrated with missing TOTP columns at startup.

## Backup

Back up the database and uploads together. For a live database, use SQLite's online backup API or `sqlite3` `.backup`; do not copy only the main database file while WAL writes are active. Keep encrypted, off-host backups and periodically test restoration.
