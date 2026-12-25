# OM ENGINEERING Admin Guide

## Sign in and first-time setup

1. Start the server and visit `/admindhruv`.
2. On a new database, use the exact `ADMIN_SETUP_TOKEN` configured in the server environment. If it is unset, the app generates a random 48-character token and prints it to the startup log. This generated token changes after a server restart until setup succeeds, so configure a stable secret before deploying.
3. Enter the setup token, choose an administrator email and create a password of at least 12 characters. The token is not time-expiring: it is called one-time because the first saved admin account locks the setup endpoint. The “Security token expired” message is a separate CSRF/session error, not a message about this setup token.
4. Scan the displayed QR code with Google Authenticator or another compatible TOTP app. Enter the current six-digit code to finish enrollment; the dashboard remains locked until this succeeds.
5. For later sessions, sign in with both the administrator password and the current authenticator code. The authenticator code is required on every sign-in.

Keep the password, authenticator device/secret, setup token, browser session and exported enquiry CSVs private. Keep `SESSION_SECRET` stable across restarts; changing it makes stored encrypted authenticator secrets unreadable and invalidates sessions. Back up the database and secret configuration securely together.

## Sign-in recovery and passkeys

- **Authenticator TOTP is compulsory** alongside the password. A code is six digits and changes every 30 seconds; an already-used time-step is rejected.
- If the authenticator is lost, select **I lost access to my authenticator** after password verification. If SMTP is configured, the admin email receives a short-lived recovery code. Verifying it starts a new authenticator enrollment; email OTP alone never opens the dashboard.
- Email recovery cannot be used until `SMTP_HOST`, `SMTP_PORT` and `SMTP_FROM` are configured and mail delivery is tested. With SMTP unset, use the authenticator or restore access through the server/database operator.
- Optional passkeys can be enrolled under **Settings & files → Security** on a supported browser and HTTPS origin (localhost is allowed for development). On later sign-ins, an enrolled passkey can provide an optional extra verification step, but the password and TOTP code are still required; the passkey never replaces either factor.
- The security screen also lets an authenticated admin replace the authenticator after confirming the current password.

## Dashboard

The overview shows product totals, published/draft counts, new enquiries, latest records and simple enquiry/product-view summaries. Product-view counts are collected by this site without customer names or contact data. SMTP state is shown so you can tell whether email notifications are configured.

## Products

1. Open **Products → Add product**.
2. Enter a product name and choose a category. Add only verified information; leave unknown model/specification fields blank.
3. Add a slug, or leave the slug field empty to derive one from the product name. Slugs must be unique.
4. Add a short and full description, verified technical specifications, features/applications, a YouTube URL and/or a PDF brochure if available.
5. Upload a main product photograph and optional additional images. Accepted image formats: JPG, PNG and WebP. Each image is limited to 12 MB.
6. Add SEO title/description and useful image alt text.
7. Select **Draft** to save privately or **Published** to show the product on the public catalogue. Mark a product as featured to show it on the home page.
8. Use **Preview** to check the public URL. Published products get their own `/products/<slug>` URL automatically.

Editing a product updates its public detail page and listing. **Copy** makes a new draft; review the text and slug before publishing. Deleting a product removes its record and removes uploaded media only when no other record uses that file.

## Categories

Create and edit categories in **Categories**. The initial six categories are editable. A category with products cannot be deleted until those products are moved/deleted. Public category links and product counts are generated from saved records.

## CSV product import/export

- Download the CSV template from the Products page.
- Include the required `name` and existing `category` values. Optional columns are `model`, `shortDescription`, `description`, `slug`, `featured`, `status`, `videoUrl`, `seoTitle`, and `seoDescription`.
- Use **Import CSV** to preview validation errors before importing. Existing product slugs are never overwritten. Imported records contain no images/specifications; add those in the product editor afterward.
- Product and enquiry exports are CSV files. Enquiry exports contain personal information, so store them securely.

## Gallery

Create an album, add a description and select a status. Upload JPG/PNG/WebP workshop, machine, assembly, dispatch or installation photographs. Add captions/alt text and adjust the numeric sort order. Only **Published** albums and their photos appear on the public Gallery page. The initial public gallery uses a clearly marked illustrative placeholder until real images are uploaded.

## Videos

Add a video title and a YouTube watch, short, share or embed URL, category, description and status. The server validates and normalizes the video ID; arbitrary sites and invalid URLs are rejected. Only published videos appear publicly. Embeds use `youtube-nocookie.com`, load lazily and do not autoplay. Set a YouTube channel URL in Settings if you want a channel link.

## Website content

Use **Website content** to change home/About copy, tagline, company statement, manufacturing focus, vision/mission, factual “Why Choose Us” points, footer copy and legal page text. Content is stored in SQLite. Keep business claims accurate and update legal text with appropriate professional review.

## FAQs and testimonials

- FAQs can be drafted, published or archived.
- Testimonials must be genuine. The editor requires confirmation of customer permission before saving. Only published, permission-confirmed testimonials appear on the website.
- There are no fabricated Google reviews, star ratings or customer names. Set the actual Google review link under Settings when available.

## Enquiries / CRM

The **Enquiries & CRM** screen supports search, status/product/date filters, CSV export and a private detail view. Available statuses are New, Contacted, Quotation Sent, Follow-up, Converted and Closed. Update status as work progresses, add internal notes, and use the direct WhatsApp/email links to reply. Optional attachments are stored privately and can only be downloaded by a signed-in admin. Deleting an enquiry requires confirmation and permanently removes its attachment.

## Settings and files

- Set contact details, WhatsApp number, address, GSTIN and business hours.
- Configure Google Business Profile, review, directions/map, YouTube and social links.
- Add a GA4 measurement ID if used. The site will not load GA until the visitor accepts analytics.
- Upload/replace the public-site logo, favicon and an approved homepage hero photograph in **Settings & files → Logo & catalogue**. New logo uploads update the header/footer branding across the public site. The current hero is a clearly labelled illustrative placeholder until replaced. Uploading a ready-made catalogue PDF replaces the generated PDF; choose **Use generated catalogue** to switch back to the automatically generated PDF.
- A Google Maps embed is an external iframe and may not render in the restricted in-app file preview; test it in the deployed browser.

## Email notifications

Customer enquiries are saved first. If SMTP is configured, the server attempts to send an email to `business.omengineering@gmail.com`; a delivery failure does not delete the enquiry. The same SMTP configuration enables optional admin email recovery, which only permits a new TOTP enrollment and is not a normal sign-in factor. Check server logs and the CRM for enquiry delivery. SMTP is configured by the server operator in environment variables, not in browser code.
