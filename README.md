# OM ENGINEERING — website, CMS and enquiry CRM

A self-hosted full-stack website for OM ENGINEERING. This implementation uses **Node.js + Express + SQLite** and local file storage. It does **not** use Supabase or another hosted backend-as-a-service.

## What is in this project

- Responsive public website: Home, About, product catalogue, product detail pages, manufacturing gallery, videos, contact, catalogue, privacy and terms.
- Dynamic product catalogue with search, category filters, sorting, pagination, product SEO, technical specs, image galleries, YouTube embeds, brochure links and related products.
- Separate `/admindhruv` console with first-admin setup, required password + Google Authenticator-compatible TOTP sign-in, optional email recovery that requires re-enrolling TOTP, optional additional passkey enrollment, dashboard, product/category CRUD, gallery/video/content/FAQ/testimonial management, logo uploads, settings and enquiry CRM.
- Local SQLite database, SQLite-backed sessions, public media uploads and private enquiry attachments.
- CSV product import preview/validation and export; enquiry CSV export.
- Enquiry IDs, CRM status tracking, internal notes, customer contact links and optional SMTP notification email.
- Generated print-friendly PDF catalogue, or an administrator-uploaded PDF.
- WhatsApp click-to-chat, click-to-call, email links, configurable Google Maps/review/profile URLs, optional GA4 after visitor consent, sitemap and robots.txt.
- Initial product categories are seeded. No products, ratings, customer reviews, specifications, company history or certifications are invented.

## Run locally

Requirements: Node.js 20+ and npm.

```bash
cd om-engineering
npm install
cp .env.example .env
```

Set strong, private `SESSION_SECRET` and `ADMIN_SETUP_TOKEN` values in the deployment environment (or `.env` locally). If `ADMIN_SETUP_TOKEN` is blank on a fresh install, the server generates a random 48-character token and prints it to its startup log. That generated value changes if the app restarts before the first admin is created. The token is not time-expiring; setup is locked by the first admin record. Never commit `.env` or setup secrets to GitHub.

```bash
npm start
```

Open `http://localhost:3000` for the public website and `http://localhost:3000/admindhruv` for the admin console. On first run, enter the one-time setup token, create the administrator account with a unique password of at least 12 characters, and enroll an authenticator app by scanning the QR code and confirming a current six-digit code. Later sign-ins require both password and TOTP. The setup endpoint closes automatically after the first admin is created. Passkeys can be enrolled as an additional credential from Admin → Settings & files → Security; they never replace the required password or TOTP.

Database and uploads are stored under `data/` and `uploads/` by default. Keep those directories on persistent storage. `DB_PATH` can point the SQLite database to a different durable path.

## Configuration still needed for a real launch

The app works without third-party credentials, but these business-owned details must be supplied/verified before production:

1. **SMTP credentials** — set `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, and `SMTP_FROM` in the server environment to send enquiry notifications to `business.omengineering@gmail.com` and enable optional admin email recovery. Without SMTP, enquiries are saved in the CRM but no notification email or email recovery is available. Recovery never bypasses TOTP; it requires a new authenticator enrollment. Prefer an email provider or app password; never commit SMTP secrets.
2. **Real company photographs and product data** — replace `public/assets/machine-hero.jpg` with an approved OM ENGINEERING photograph and upload actual product photos/specs/brochures through Admin. The current hero image is an AI-generated illustrative placeholder and is clearly marked as such. No sample product is published.
3. **Google Business Profile and Google Review URLs** — set these in Admin → Settings & files. No rating or customer review is fabricated. Public Google review data is not fetched unless an approved Google API is configured; currently the site uses the direct review link and permission-confirmed manually managed testimonials.
4. **Google Maps pin/embed** — the default map query uses the supplied business address. Verify the correct pin and replace the Maps directions/embed URLs in Admin.
5. **GA4 Measurement ID** — optional. Add it in Admin → Settings & files → Google & social. Analytics is only loaded after a visitor accepts the analytics consent notice.
6. **Domain and HTTPS** — configure your domain, `SITE_URL`, TLS at the hosting proxy and a restrictive production frame policy. This workspace preview permits framing; production reverse-proxy headers should be set for your own domain.
7. **Optional social / YouTube links, business hours, logo and favicon** — set these in Admin. Leave unverified fields blank rather than guessing.

## Admin guide

See [`docs/ADMIN_GUIDE.md`](docs/ADMIN_GUIDE.md) for adding products, uploading imagery, publishing videos/gallery albums, importing CSVs and following enquiries.

## Database and deployment

- Schema and relationships: [`docs/DATABASE.md`](docs/DATABASE.md)
- Self-hosting, environment variables, SMTP, HTTPS, backups and production checklist: [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md)

## Validation performed

Earlier isolated integration runs checked public pages, products, CRM, content, CSV, uploads and PDF output. The current security revision also passed syntax checks, a legacy-admin SQLite migration test, an RFC TOTP vector and AES-GCM secret round trip, mandatory password-plus-TOTP setup/login, TOTP replay rejection, protected admin/CSRF checks (including HTTPS preview cookie handling), YouTube URL validation and embedding APIs, logo upload/public rendering, passkey option/invalid-assertion checks, and email recovery with a local mock SMTP server (including enforced TOTP re-enrollment). `npm audit --omit=dev` reports zero vulnerabilities.

Not verified: end-to-end passkey creation with a real browser/authenticator (no browser runner is available here), delivery through the real SMTP provider, the real Google Business/Review profile, a confirmed Google Maps pin, production domain/TLS, and the business's own product imagery/video. Do not treat these as activated until configured and tested.
