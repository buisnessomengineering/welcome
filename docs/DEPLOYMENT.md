# Self-hosting and production checklist

This project is a regular Node/Express application with a local SQLite database and local uploads. It is **not** a static site and it does not depend on a hosted BaaS. Deploy on a Node-capable VPS or managed host with a durable disk/volume. Avoid ephemeral/serverless filesystems unless the database and uploads are mounted on persistent storage. SQLite is appropriate for a small single-instance business site; for multi-instance or high write concurrency, plan a migration to a server database and shared object storage.

## Environment variables

Copy `.env.example` to `.env` for local use. For production, use the host's private secret manager/environment settings instead of committing a `.env` file.

- `NODE_ENV=production`
- `PORT` — port provided by the host/reverse proxy.
- `SESSION_SECRET` — long random secret; required in production. Keep it stable across restarts: it protects sessions and derives the encryption key for stored TOTP seeds. Rotating it invalidates sessions and makes stored TOTP seeds unreadable, requiring authenticator re-enrollment.
- `ADMIN_SETUP_TOKEN` — separate one-time token for first admin setup. After setup, remove/rotate it; the setup API remains locked once an admin exists.
- `DB_PATH` — optional durable SQLite file path. Default is `data/om-engineering.sqlite`.
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` — optional notification transport. Enquiry notifications and email-based admin recovery are inactive until configured and tested; recovery requires a new authenticator enrollment and is not a normal sign-in factor.
- `GA_MEASUREMENT_ID` — optional. The admin can also configure GA4 in the CMS; analytics loads only after visitor consent.
- `SITE_URL` — set to the final canonical `https://` domain for generated catalogue references.

## Recommended deployment steps

1. Provision Node.js 20+ and a persistent writable volume.
2. Install dependencies with `npm ci` after committing the generated lockfile.
3. Set the environment variables above. Do not store credentials in frontend JavaScript or public files.
4. Start with `npm start` under a process manager such as systemd, PM2 or the host's managed Node runner. Bind the reverse proxy to the app's internal port; the app listens on `0.0.0.0`.
5. Configure HTTPS/TLS, redirect HTTP to HTTPS, set a stable host name, and ensure cookies are secure. Configure a production clickjacking/frame policy at your reverse proxy for your own site; the workspace preview requires framing and the application intentionally leaves that header unset.
6. Create the first admin using the setup token, enroll a Google Authenticator-compatible app and verify a current six-digit code. Confirm that protected admin APIs are inaccessible before TOTP verification and that the setup route is locked afterward. Store credentials and recovery procedure safely.
7. Configure SMTP and send a real test enquiry. Verify both the admin email and saved CRM record. If using email recovery, separately test that recovery only permits new TOTP enrollment and never opens the dashboard by itself.
8. Upload real approved logo, favicon, workshop photos, product images, verified product specifications and brochures. Replace the AI-generated hero placeholder.
9. Confirm the business's Google Maps pin and set the official Business Profile/review links. Verify YouTube/social URLs and contact details.
10. Add GA4 only if needed and test consent behavior. Register the domain in Google Search Console, submit `/sitemap.xml`, and monitor indexing/Core Web Vitals.
11. Configure a firewall, SSH/key management, OS security updates, log rotation, monitored disk space and encrypted off-host backups of the SQLite DB, uploads and required secret configuration (especially the stable `SESSION_SECRET`).
12. Run a production smoke test: public pages, mobile menu, enquiry workflow, SMTP delivery, product publish/unpublish, uploads, private attachment download, CSV export and PDF catalogue.

## Persistent data and backups

Default data locations are `data/om-engineering.sqlite`, `uploads/public/` and `uploads/private/`. All three need persistent storage. Back up the database consistently (SQLite online backup/`.backup`) and back up both upload directories. Protect private upload backups as customer data. Keep retention and restore procedures documented.

## Reverse proxy and security notes

- The application uses Helmet, a Content Security Policy, `HttpOnly` session cookies, CSRF tokens, SQLite-backed sessions, scrypt passwords, required password + TOTP sign-in, TOTP replay protection, rate limits and file-signature checks. Production cookies are `Secure`/`SameSite=Strict`; development uses `Lax` for HTTP localhost and `Secure`/`SameSite=None`/`Partitioned` for HTTPS previews embedded in another site. Optional passkeys are additional credentials and do not replace either required factor.
- Production cookies require a correctly configured HTTPS proxy. The app trusts one proxy hop; adjust this if your production network has a different topology.
- The preview requires the public pages to be frameable, so X-Frame-Options/frame-ancestors is not set by the app. Add an appropriate production frame policy at your own domain/reverse proxy.
- Keep private enquiry attachments outside the web root, as implemented. Do not mount `uploads/private/` as a static path.
- The app does not scan uploads for malware. Use a host-side antivirus/scanning process if customers upload files in a production environment.
- SMTP, Google, YouTube, GA4, DNS, TLS and hosting credentials belong in the server/owner's account and are not included in this project.
