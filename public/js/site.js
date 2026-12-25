const appRoot = document.getElementById('app');
const overlaysRoot = document.getElementById('global-overlays');
const DEFAULT_SETTINGS = {
  companyName: 'OM ENGINEERING',
  tagline: 'Precision Engineering. Reliable Machinery.',
  brandStatement: 'Manufacturers & Suppliers of Industrial Machinery.',
  homepageTitle: 'Engineering Solutions for Industrial Applications',
  homepageDescription: 'Manufacturers & Suppliers of Industrial Machinery for BOPP Tape, Cover Roll, Coating and Slitting Applications.',
  aboutIntro: 'OM ENGINEERING is an industrial machinery manufacturer based in Indore, Madhya Pradesh, India. The company specializes in machinery for BOPP tape, cover rolls, coating, slitting and rewinding applications.',
  aboutOverview: 'We manufacture industrial machinery for BOPP tape, cover roll, coating, slitting and rewinding applications. Contact OM ENGINEERING with your process requirements to discuss relevant machinery.',
  whatWeManufacture: 'Industrial machinery for BOPP tape, cover rolls, coating, slitting and rewinding applications.',
  phone: '+91 7000867606', email: 'business.omengineering@gmail.com', whatsappNumber: '+917000867606',
  address: '9/17/1 SDA X Compound, Lasudiya Mori, AB Road, Indore – 453771, Madhya Pradesh, India.',
  gstin: '23BSHPS7890A1ZK', mapsUrl: 'https://www.google.com/maps/search/?api=1&query=9%2F17%2F1%20SDA%20X%20Compound%2C%20Lasudiya%20Mori%2C%20AB%20Road%2C%20Indore%20453771%2C%20Madhya%20Pradesh%2C%20India',
  mapEmbedUrl: 'https://maps.google.com/maps?q=9%2F17%2F1%20SDA%20X%20Compound%2C%20Lasudiya%20Mori%2C%20AB%20Road%2C%20Indore%20453771%2C%20Madhya%20Pradesh%2C%20India&output=embed',
  whyChooseUs: ['Industrial machinery manufacturing in Indore, Madhya Pradesh.', 'Specialization in BOPP tape, cover roll, coating, slitting and rewinding applications.', 'Speak directly with OM ENGINEERING about your machinery requirements.']
};
let bootstrapData = { settings: DEFAULT_SETTINGS, categories: [], featured: [], albums: [], videos: [], faqs: [], testimonials: [] };
let appReady = false;

const esc = (value = '') => String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const textLines = (value = '') => esc(value).replace(/\r?\n/g, '<br>');
const currentPath = () => window.location.pathname.replace(/\/$/, '') || '/';
const settings = () => ({ ...DEFAULT_SETTINGS, ...(bootstrapData.settings || {}) });
const absolute = (path) => new URL(path, window.location.origin).toString();
const httpUrl = (value) => {
  try { const url = new URL(value); return ['https:', 'http:'].includes(url.protocol) ? url.toString() : ''; } catch { return ''; }
};
const phoneDigits = (value) => String(value || '').replace(/[^\d]/g, '');
const phoneHref = () => `tel:${phoneDigits(settings().phone || DEFAULT_SETTINGS.phone)}`;
const emailHref = () => `mailto:${settings().email || DEFAULT_SETTINGS.email}`;
const whatsappHref = (message = '') => {
  const phone = phoneDigits(settings().whatsappNumber || DEFAULT_SETTINGS.whatsappNumber);
  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
};
const safeYouTubeId = (value) => /^[A-Za-z0-9_-]{11}$/.test(String(value || '')) ? String(value) : '';

async function getJson(url, options = {}) {
  const response = await fetch(url, { ...options, headers: { ...(options.headers || {}) } });
  let data = {};
  try { data = await response.json(); } catch { /* non-JSON response */ }
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}
function track(eventType, productId = '') {
  fetch('/api/public/events', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ eventType, productId, pagePath: currentPath() })
  }).catch(() => {});
  if (typeof window.gtag === 'function') window.gtag('event', eventType, productId ? { product_id: productId } : {});
}
function storageGet(key) { try { return window.localStorage.getItem(key); } catch { return null; } }
function storageSet(key, value) { try { window.localStorage.setItem(key, value); return true; } catch { return false; } }
function applyBranding() {
  const path = settings().faviconPath || '';
  const favicon = document.querySelector('link[rel="icon"]');
  if (favicon && (path.startsWith('/media/') || httpUrl(path))) favicon.href = path;
}
function loadAnalytics() {
  const gaId = settings().gaId;
  if (!gaId || !/^G-[A-Z0-9]+$/.test(gaId) || storageGet('om-analytics-consent') !== 'accepted' || window.omAnalyticsLoaded) return;
  window.omAnalyticsLoaded = true;
  const script = document.createElement('script');
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(gaId)}`;
  document.head.appendChild(script);
  window.dataLayer = window.dataLayer || [];
  window.gtag = function(){ window.dataLayer.push(arguments); };
  window.gtag('js', new Date());
  window.gtag('config', gaId, { anonymize_ip: true });
}
function updateMeta(title, description) {
  document.title = title;
  const meta = document.querySelector('meta[name="description"]');
  if (meta && description) meta.setAttribute('content', description);
  const ogTitle = document.querySelector('meta[property="og:title"]');
  if (ogTitle) ogTitle.setAttribute('content', title);
  const ogDescription = document.querySelector('meta[property="og:description"]');
  if (ogDescription && description) ogDescription.setAttribute('content', description);
}
function icon(name, size = 20) {
  const common = `width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"`;
  const paths = {
    search: '<circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2A19.8 19.8 0 0 1 3.1 5.2 2 2 0 0 1 5.1 3h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L9 10.8a16 16 0 0 0 4.2 4.2l1.3-1.3a2 2 0 0 1 2.1-.5c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/>',
    mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
    pin: '<path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
    machine: '<path d="M3 20h18M5 20V8h14v12M8 8V4h8v4M8 12h2m4 0h2m-8 4h2m4 0h2"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>',
    check: '<path d="m5 12 4 4L19 6"/>',
    external: '<path d="M14 3h7v7M10 14 21 3M19 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h6"/>',
    share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 10.5 6.8-4M8.6 13.5l6.8 4"/>',
    image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/>',
    play: '<path d="m9 6 10 6-10 6z" fill="currentColor" stroke="none"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
    whatsapp: '<path d="M20.5 11.7a8.7 8.7 0 0 1-12.9 7.6L3 20l.8-4.4A8.7 8.7 0 1 1 20.5 11.7Z"/><path d="M8.4 8.2c.3-.6.5-.6.8-.6h.5c.2 0 .4.1.5.4l.8 1.8c.1.2.1.4 0 .6l-.5.7c-.2.2-.2.4 0 .6.5.9 1.2 1.6 2.1 2.1.2.1.4.1.6-.1l.7-.9c.2-.2.4-.3.6-.2l1.8.9c.3.1.4.3.4.5 0 .3-.2 1.1-.7 1.5-.5.5-1.2.7-1.8.6-1.1-.2-2.4-.8-3.8-2-1.6-1.4-2.5-3.1-2.7-4.1-.2-.8 0-1.4.7-1.8Z"/>'
  };
  return `<svg ${common}>${paths[name] || paths.machine}</svg>`;
}
function logoMarkup(settingsValue = settings()) {
  const logo = httpUrl(settingsValue.logoPath) || (String(settingsValue.logoPath || '').startsWith('/media/') ? settingsValue.logoPath : '');
  return `<a class="brand" href="/" aria-label="OM ENGINEERING home"><span class="brand-mark">${logo ? `<img src="${esc(logo)}" alt="OM ENGINEERING logo">` : 'OM'}</span><span class="brand-copy"><span class="brand-name">${esc(settingsValue.companyName || 'OM ENGINEERING')}</span><span class="brand-tagline">${esc(settingsValue.tagline || 'Precision Engineering. Reliable Machinery.')}</span></span></a>`;
}
function navActive(path, target) {
  if (target === '/' && path === '/') return 'active';
  if (target !== '/' && (path === target || path.startsWith(`${target}/`))) return 'active';
  return '';
}
function header(path) {
  const s = settings();
  const nav = [['Home','/'],['About Us','/about'],['Our Products','/products'],['Manufacturing Gallery','/gallery'],['Videos','/videos'],['Contact Us','/contact']];
  return `<header class="site-header"><div class="wrap header-inner">${logoMarkup(s)}<nav class="main-nav" id="primary-nav" aria-label="Main navigation">${nav.map(([label,url])=>`<a class="${navActive(path,url)}" href="${url}">${label}</a>`).join('')}</nav><div class="header-actions"><form class="header-search" action="/products" method="get" role="search"><label class="sr-only" for="global-search">Search machinery</label><input id="global-search" name="q" type="search" placeholder="Search machinery" aria-label="Search machinery"><button type="submit" aria-label="Search">${icon('search',18)}</button></form><a class="btn btn-small" href="/contact#enquiry">Request a Quote</a><button class="menu-toggle" type="button" aria-label="Open navigation menu" aria-expanded="false" aria-controls="primary-nav" data-menu-toggle>${icon('menu',22)}</button></div></div></header>`;
}
function footer() {
  const s = settings();
  const mapUrl = httpUrl(s.mapsUrl) || DEFAULT_SETTINGS.mapsUrl;
  const socials = [['YouTube',s.youtubeChannelUrl],['Instagram',s.instagramUrl],['Facebook',s.facebookUrl],['LinkedIn',s.linkedinUrl]].filter(([,url])=>httpUrl(url));
  const categories = (bootstrapData.categories || []).slice(0,5);
  return `<footer class="site-footer"><div class="wrap"><div class="footer-grid"><div>${logoMarkup(s)}<p class="footer-copy">${esc(s.footerText || s.brandStatement || DEFAULT_SETTINGS.brandStatement)}</p><div class="footer-links">${socials.map(([label,url])=>`<a href="${esc(httpUrl(url))}" target="_blank" rel="noopener noreferrer">${esc(label)} ${icon('external',13)}</a>`).join('')}</div></div><div><h2 class="footer-title">Explore</h2><div class="footer-links"><a href="/about">About Us</a><a href="/products">Our Products</a><a href="/gallery">Manufacturing Gallery</a><a href="/videos">Videos</a><a href="/catalogue">Machinery Catalogue</a></div></div><div><h2 class="footer-title">Product categories</h2><div class="footer-links">${categories.length ? categories.map((category)=>`<a href="/products?category=${encodeURIComponent(category.slug)}">${esc(category.name)}</a>`).join('') : '<a href="/products">Browse machinery</a>'}</div></div><div><h2 class="footer-title">Contact</h2><div class="footer-detail"><a href="${phoneHref()}" data-track="phone_click">${icon('phone',15)} &nbsp;${esc(s.phone)}</a><a href="${emailHref()}" data-track="email_click">${icon('mail',15)} &nbsp;${esc(s.email)}</a><p>${icon('pin',15)} &nbsp;${esc(s.address)}</p><a href="${esc(mapUrl)}" target="_blank" rel="noopener noreferrer" data-track="google_maps_click">Get Directions ${icon('external',13)}</a></div></div></div><div class="footer-bottom"><span>© ${new Date().getFullYear()} ${esc(s.companyName)}. All rights reserved. ${s.gstin ? `GSTIN: ${esc(s.gstin)}` : ''}</span><div class="footer-bottom-links"><a href="/privacy">Privacy Policy</a><a href="/terms">Terms &amp; Conditions</a></div></div></div></footer>`;
}
function globalOverlays() {
  const s = settings();
  const message = `Hello ${s.companyName || 'OM ENGINEERING'}, I would like to enquire about your industrial machinery.`;
  return `<a class="floating-whatsapp" href="${esc(whatsappHref(message))}" target="_blank" rel="noopener noreferrer" aria-label="Chat with OM ENGINEERING on WhatsApp" data-track="whatsapp_click">${icon('whatsapp',27)}</a><button class="back-top" type="button" aria-label="Back to top" data-back-top>↑</button><div class="mobile-contact-bar"><a class="btn btn-outline" href="${phoneHref()}" data-track="phone_click">${icon('phone',17)} Call</a><a class="btn" href="/contact#enquiry">Request a Quote</a></div>`;
}
function beginShell(path, title, description) {
  updateMeta(title, description);
  appRoot.innerHTML = `${header(path)}<main id="main-content"></main>${footer()}`;
  overlaysRoot.innerHTML = globalOverlays();
  const nav = document.querySelector('[data-menu-toggle]');
  nav?.addEventListener('click', () => {
    const panel = document.getElementById('primary-nav');
    const opened = panel.classList.toggle('open');
    nav.setAttribute('aria-expanded', String(opened));
    nav.innerHTML = icon(opened ? 'close' : 'menu',22);
  });
  const backTop = document.querySelector('[data-back-top]');
  backTop?.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
  window.addEventListener('scroll', () => backTop?.classList.toggle('visible', window.scrollY > 420), { passive: true });
  document.addEventListener('click', (event) => {
    const trackEl = event.target.closest('[data-track]');
    if (trackEl) track(trackEl.getAttribute('data-track'), trackEl.getAttribute('data-product-id') || '');
  });
  addCookieNotice();
}
function addCookieNotice() {
  if (!settings().gaId || !/^G-[A-Z0-9]+$/.test(settings().gaId)) return;
  const consent = storageGet('om-analytics-consent');
  if (consent) { if (consent === 'accepted') loadAnalytics(); return; }
  if (!overlaysRoot) return;
  const banner = document.createElement('aside');
  banner.className = 'cookie-banner';
  banner.setAttribute('aria-label', 'Analytics consent');
  banner.innerHTML = `<p>Optional analytics help us understand which machinery information is useful. Analytics loads only if you accept. Essential site functions do not depend on it.</p><div class="cookie-actions"><button type="button" data-consent="declined">Decline</button><button type="button" class="primary" data-consent="accepted">Accept analytics</button></div>`;
  overlaysRoot.appendChild(banner);
  banner.addEventListener('click', (event) => {
    const button = event.target.closest('[data-consent]');
    if (!button) return;
    storageSet('om-analytics-consent', button.dataset.consent);
    banner.remove();
    if (button.dataset.consent === 'accepted') loadAnalytics();
  });
}
function pageHero(eyebrow, title, description, crumb = '') {
  return `<section class="page-hero"><div class="wrap page-intro">${crumb ? `<div class="breadcrumb"><a href="/">Home</a><span>›</span><span>${esc(crumb)}</span></div>` : ''}<p class="eyebrow">${esc(eyebrow)}</p><h1>${esc(title)}</h1><p>${esc(description)}</p></div></section>`;
}
function productPhoto(product, extraClass = '') {
  if (product.mainImage) return `<img class="${extraClass}" src="${esc(product.mainImage)}" alt="${esc(product.imageAlt || product.name)}" loading="lazy">`;
  return `<div class="product-placeholder ${extraClass}" aria-label="Product photograph to be added">${icon('machine',42)}</div>`;
}
function productCard(product) {
  return `<article class="product-card"><a href="/products/${encodeURIComponent(product.slug)}" class="product-image" aria-label="View ${esc(product.name)}">${productPhoto(product)}${product.featured ? '<span class="image-note">Featured</span>' : ''}</a><div class="product-card-body"><p class="product-category">${esc(product.category || 'Industrial Machinery')}</p><h3><a href="/products/${encodeURIComponent(product.slug)}">${esc(product.name)}</a></h3><p class="description">${esc(product.shortDescription || 'Contact OM ENGINEERING for product information.')}</p><div class="product-card-actions"><a class="text-link" href="/products/${encodeURIComponent(product.slug)}">View Details ${icon('arrow',16)}</a><a class="btn btn-small btn-outline" href="/contact?product=${encodeURIComponent(product.slug)}#enquiry">Enquire</a></div></div></article>`;
}
function emptyProducts() {
  return `<div class="empty-state"><h3>Product details are being added</h3><p>Tell us about your BOPP tape, cover roll, coating, slitting or rewinding requirement and OM ENGINEERING will respond directly.</p><a class="btn btn-small" href="/contact#enquiry">Discuss a machinery requirement</a></div>`;
}
function categoryCards(categories = bootstrapData.categories || []) {
  if (!categories.length) return '<div class="empty-state"><h3>Categories will appear here</h3><p>Machinery categories are managed from the admin console.</p></div>';
  return `<div class="category-grid">${categories.map((item)=>`<a class="category-card" href="/products?category=${encodeURIComponent(item.slug)}"><span><h3>${esc(item.name)}</h3><span class="count">${Number(item.productCount) || 0} published ${Number(item.productCount) === 1 ? 'machine' : 'machines'}</span></span><span class="category-arrow">↗</span></a>`).join('')}</div>`;
}
function featureSection() {
  const points = Array.isArray(settings().whyChooseUs) ? settings().whyChooseUs : [];
  const titles = ['Manufacturing focus', 'Application specialization', 'Direct conversation'];
  return `<div class="feature-grid">${points.slice(0,6).map((item,index)=>`<article class="feature-item"><div class="feature-number">0${index+1}</div><h3>${titles[index] || 'OM ENGINEERING'}</h3><p>${esc(item)}</p></article>`).join('')}</div>`;
}
function videoCard(video) {
  const id = safeYouTubeId(video.youtubeId);
  const frame = id ? `<iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}" title="${esc(video.title)}" loading="lazy" allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>` : `<div class="video-placeholder"><span class="play-icon">${icon('play',25)}</span></div>`;
  return `<article class="video-card"><div class="video-frame">${frame}</div><div class="video-info"><h3>${esc(video.title)}</h3><p>${esc(video.description || video.category || 'Machine demonstration')}</p></div></article>`;
}
function homePage() {
  const s = settings();
  const main = document.getElementById('main-content');
  const featured = bootstrapData.featured || [];
  const albums = bootstrapData.albums || [];
  const videos = bootstrapData.videos || [];
  const testimonials = bootstrapData.testimonials || [];
  const galleryImage = albums.flatMap((album)=>album.images || [])[0]?.path || '/assets/machine-hero.jpg';
  const hasRealGallery = albums.some((album)=>(album.images || []).length);
  const heroImage = (String(s.heroImage || '').startsWith('/media/') || httpUrl(s.heroImage)) ? s.heroImage : '/assets/machine-hero.jpg';
  const heroPlaceholder = heroImage === '/assets/machine-hero.jpg';
  const googleReview = httpUrl(s.googleReviewUrl);
  main.innerHTML = `<section class="hero"><div class="hero-grid"><div class="hero-copy"><p class="eyebrow">Industrial machinery manufacturer · Indore, India</p><h1>${esc(s.companyName || 'OM ENGINEERING')}</h1><p class="hero-tagline">${esc(s.tagline || 'Precision Engineering. Reliable Machinery.')}</p><p class="hero-description">${esc(s.homepageDescription || DEFAULT_SETTINGS.homepageDescription)}</p><div class="hero-actions"><a class="btn" href="/products">Explore Our Machinery ${icon('arrow',16)}</a><a class="btn btn-secondary" href="/contact#enquiry">Request a Quote</a></div></div><div class="hero-visual"><span class="hero-index">Machinery · Indore</span><img src="${esc(heroImage)}" alt="${heroPlaceholder?'Illustrative industrial tape coating and slitting machinery placeholder':'OM ENGINEERING machinery photograph'}" fetchpriority="high"><span class="image-note">${heroPlaceholder?'Illustrative placeholder · replace with OM Engineering workshop photo':'OM ENGINEERING photograph'}</span></div></div></section>
    <section class="section"><div class="wrap intro-grid"><div class="intro-label">Engineering for industrial applications</div><div><h2>${esc(s.homepageTitle || 'Engineering Solutions for Industrial Applications')}</h2><p>${esc(s.aboutIntro || DEFAULT_SETTINGS.aboutIntro)}</p><a class="text-link" href="/about">About OM ENGINEERING ${icon('arrow',16)}</a></div></div></section>
    <section class="section section-muted"><div class="wrap"><div class="section-heading"><p class="eyebrow">Machinery catalogue</p><h2>Explore Our Product Categories</h2><p>Browse machinery by application. Product listings and available specifications are maintained by OM ENGINEERING.</p></div>${categoryCards()}</div></section>
    <section class="section"><div class="wrap"><div class="section-heading"><p class="eyebrow">Selected machinery</p><h2>Featured Machinery</h2><p>Published products appear here when they are added to the catalogue.</p></div>${featured.length ? `<div class="product-grid">${featured.map(productCard).join('')}</div>` : emptyProducts()}<div style="margin-top:24px"><a class="text-link" href="/products">View all machinery ${icon('arrow',16)}</a></div></div></section>
    <section class="section section-dark"><div class="wrap"><div class="section-heading"><p class="eyebrow">OM ENGINEERING</p><h2>Why Work With OM ENGINEERING?</h2><p>Learn what the business manufactures and speak directly with the team about your requirements.</p></div>${featureSection()}</div></section>
    <section class="section"><div class="wrap"><div class="section-heading"><p class="eyebrow">From our manufacturing floor</p><h2>Manufacturing Preview</h2><p>Workshop and machinery photographs will be managed through the admin console.</p></div><div class="gallery-preview"><div class="gallery-photo"><img src="${esc(galleryImage)}" alt="${hasRealGallery ? esc(albums[0]?.images?.[0]?.altText || albums[0]?.title || 'OM Engineering gallery photo') : 'Illustrative placeholder for a manufacturing gallery'}" loading="lazy">${!hasRealGallery ? '<span class="placeholder-label">Illustrative placeholder · replace with actual workshop photograph</span>' : ''}</div><div class="gallery-side"><div class="gallery-side-card"><p class="eyebrow">Manufacturing gallery</p><h3>See machinery and workshop updates</h3><p>Explore images published by OM ENGINEERING, with captions and albums organized by the team.</p><a class="text-link" href="/gallery">Explore the gallery ${icon('arrow',16)}</a></div><div class="gallery-side-card"><p class="eyebrow">Product catalogue</p><h3>Download the machinery catalogue</h3><p>Browse published product information or download the current catalogue.</p><a class="text-link" href="/catalogue" data-track="catalogue_download">View catalogue options ${icon('arrow',16)}</a></div></div></div></div></section>
    <section class="section section-muted"><div class="wrap"><div class="section-heading"><p class="eyebrow">Machine demonstrations</p><h2>Videos</h2><p>Machine demonstrations published by OM ENGINEERING will appear here.</p></div>${videos.length ? `<div class="video-grid">${videos.slice(0,3).map(videoCard).join('')}</div><div style="margin-top:24px"><a class="text-link" href="/videos">Explore all videos ${icon('arrow',16)}</a></div>` : `<div class="empty-state"><h3>Videos will appear here</h3><p>Published YouTube demonstrations are managed through the admin console.</p><a class="btn btn-small btn-outline" href="/videos">Visit the Videos page</a></div>`}</div></section>
    <section class="section"><div class="wrap reviews-wrap"><div class="reviews-copy"><p class="eyebrow">Customer feedback</p><h2>What Our Customers Say</h2><p>We only publish genuine feedback with permission. No ratings or reviews are fabricated.</p>${googleReview ? `<a class="btn btn-outline" href="${esc(googleReview)}" target="_blank" rel="noopener noreferrer" data-track="google_review_click">Review Us on Google ${icon('external',15)}</a>` : ''}${httpUrl(s.googleBusinessUrl) ? `<p style="margin-top:10px"><a class="text-link" href="${esc(httpUrl(s.googleBusinessUrl))}" target="_blank" rel="noopener noreferrer">View Google Business Profile ${icon('external',14)}</a></p>` : ''}</div>${testimonials.length ? `<div class="testimonial-grid">${testimonials.slice(0,4).map((item)=>`<article class="testimonial"><blockquote>“${esc(item.quote)}”</blockquote><cite>${esc(item.customerName)}${item.companyName ? `<span>${esc(item.companyName)}</span>` : ''}</cite></article>`).join('')}</div>` : `<div class="review-empty"><span class="review-icon">OM</span><div><h3>Verified feedback only</h3><p>Customer testimonials will be published here when genuine feedback and permission are available.${googleReview ? ' You can also open our Google review page.' : ' The Google review link can be configured in admin settings.'}</p></div></div>`}</div></section>
    <section class="section section-tight"><div class="wrap"><div class="cta-band"><div><p class="eyebrow">Start a conversation</p><h2>Looking for the Right Machinery for Your Business?</h2><p>Share your process requirements with OM ENGINEERING.</p></div><div class="cta-actions"><a class="btn" href="/contact#enquiry">Get a Quote</a><a class="btn btn-outline" href="${esc(whatsappHref(`Hello ${s.companyName}, I would like to discuss industrial machinery for my business.`))}" target="_blank" rel="noopener noreferrer" data-track="whatsapp_click">WhatsApp Us</a><a class="btn btn-light" href="${phoneHref()}" data-track="phone_click">Call Now</a></div></div></div></section>
    ${faqSection(bootstrapData.faqs || [])}`;
}
function faqSection(faqs) {
  if (!faqs.length) return '';
  return `<section class="section section-muted"><div class="wrap"><div class="section-heading"><p class="eyebrow">Helpful information</p><h2>Frequently Asked Questions</h2></div><div class="faq-list">${faqs.map((faq)=>`<details class="faq-item"><summary>${esc(faq.question)}</summary><p>${textLines(faq.answer)}</p></details>`).join('')}</div></div></section>`;
}
function aboutPage() {
  const s = settings();
  const items = Array.isArray(s.whyChooseUs) ? s.whyChooseUs : [];
  const main = document.getElementById('main-content');
  main.innerHTML = `${pageHero('About OM ENGINEERING','Industrial Machinery Manufacturer in Indore',s.aboutIntro || DEFAULT_SETTINGS.aboutIntro,'About Us')}<section class="page-body"><div class="wrap about-layout"><aside class="about-aside"><p class="eyebrow">Business overview</p><h2>${esc(s.brandStatement || DEFAULT_SETTINGS.brandStatement)}</h2><p>${esc(s.aboutOverview || DEFAULT_SETTINGS.aboutOverview)}</p></aside><div class="about-content"><section><h2>Company Introduction</h2><p>${textLines(s.aboutIntro || DEFAULT_SETTINGS.aboutIntro)}</p><p>${textLines(s.aboutOverview || DEFAULT_SETTINGS.aboutOverview)}</p></section><section><h2>What We Manufacture</h2><p>${textLines(s.whatWeManufacture || DEFAULT_SETTINGS.whatWeManufacture)}</p><p>Our stated specialization includes BOPP tape, cover rolls, coating, slitting and rewinding applications.</p></section>${s.manufacturingCapabilities ? `<section><h2>Manufacturing Capabilities</h2><p>${textLines(s.manufacturingCapabilities)}</p></section>` : ''}${s.vision ? `<section><h2>Our Vision</h2><p>${textLines(s.vision)}</p></section>` : ''}${s.mission ? `<section><h2>Our Mission</h2><p>${textLines(s.mission)}</p></section>` : ''}<section><h2>Our Focus</h2><ul>${items.map((item)=>`<li>${esc(item)}</li>`).join('')}</ul></section><section><h2>Workshop &amp; Manufacturing Photographs</h2><p>Published photographs are available in the manufacturing gallery.</p><a class="text-link" href="/gallery">View manufacturing gallery ${icon('arrow',16)}</a></section></div></div></section><section class="section section-muted"><div class="wrap"><div class="cta-band"><div><p class="eyebrow">Contact our team</p><h2>Discuss your machinery requirement</h2><p>Share the application and process details you would like OM ENGINEERING to review.</p></div><div class="cta-actions"><a class="btn" href="/contact#enquiry">Contact Us</a><a class="btn btn-outline" href="${esc(whatsappHref(`Hello ${s.companyName}, I would like to discuss a machinery requirement.`))}" target="_blank" rel="noopener noreferrer" data-track="whatsapp_click">WhatsApp</a></div></div></div></section>`;
}
async function productsPage() {
  const s = settings();
  const main = document.getElementById('main-content');
  const params = new URLSearchParams(location.search);
  const query = params.get('q') || '';
  const category = params.get('category') || '';
  const sort = params.get('sort') || 'name_asc';
  main.innerHTML = `${pageHero('Machinery catalogue','Explore Our Machinery',s.homepageDescription || DEFAULT_SETTINGS.homepageDescription,'Our Products')}<section class="page-body"><div class="wrap"><form class="page-search" id="product-search-form" role="search"><label class="sr-only" for="product-search">Search by machine, model or category</label><input id="product-search" name="q" type="search" placeholder="Search by product name, model or category…" value="${esc(query)}"><button class="btn" type="submit">${icon('search',17)} Search</button></form><div class="catalogue-tools"><div class="filter-row"><select class="filter-select" id="product-category" aria-label="Filter by category"><option value="">All categories</option>${(bootstrapData.categories || []).map((item)=>`<option value="${esc(item.slug)}" ${category===item.slug?'selected':''}>${esc(item.name)}</option>`).join('')}</select><select class="filter-select" id="product-sort" aria-label="Sort products"><option value="name_asc" ${sort==='name_asc'?'selected':''}>Name: A to Z</option><option value="name_desc" ${sort==='name_desc'?'selected':''}>Name: Z to A</option><option value="newest" ${sort==='newest'?'selected':''}>Recently added</option><option value="oldest" ${sort==='oldest'?'selected':''}>Oldest first</option></select></div><span class="results-note" id="product-results-note">Loading catalogue…</span></div><div id="product-results" class="product-grid" aria-live="polite"></div><div id="product-pagination" class="pagination"></div></div></section>`;
  const form = document.getElementById('product-search-form');
  const searchInput = document.getElementById('product-search');
  let page = Math.max(1, Number(params.get('page')) || 1);
  async function load(pageToLoad = 1) {
    page = pageToLoad;
    const current = new URLSearchParams({ q: searchInput.value.trim(), category: document.getElementById('product-category').value, sort: document.getElementById('product-sort').value, page: String(page), limit: '9' });
    history.replaceState({}, '', `/products?${current.toString()}`);
    const target = document.getElementById('product-results');
    target.innerHTML = '<div class="empty-state"><p>Loading products…</p></div>';
    try {
      const data = await getJson(`/api/public/products?${current.toString()}`);
      document.getElementById('product-results-note').textContent = `${data.total} ${data.total === 1 ? 'product' : 'products'}`;
      target.innerHTML = data.products.length ? data.products.map(productCard).join('') : `<div style="grid-column:1/-1">${emptyProducts()}</div>`;
      document.getElementById('product-pagination').innerHTML = data.pages > 1 ? Array.from({length:data.pages},(_,i)=>`<button type="button" class="${i+1===data.page?'active':''}" data-page="${i+1}" aria-label="Page ${i+1}">${i+1}</button>`).join('') : '';
      document.getElementById('product-pagination').querySelectorAll('[data-page]').forEach((button)=>button.addEventListener('click',()=>load(Number(button.dataset.page))));
    } catch (error) { target.innerHTML = `<div class="empty-state"><h3>Catalogue unavailable</h3><p>${esc(error.message)}</p></div>`; }
  }
  form.addEventListener('submit',(event)=>{event.preventDefault();load(1);});
  document.getElementById('product-category').addEventListener('change',()=>load(1));
  document.getElementById('product-sort').addEventListener('change',()=>load(1));
  load(page);
}
async function productPage(slug) {
  let product;
  try { product = await getJson(`/api/public/products/${encodeURIComponent(slug)}`); }
  catch {
    document.getElementById('main-content').innerHTML = `${pageHero('Machinery catalogue','Product not found','This product may have been unpublished or the link may have changed.','Product')}<section class="page-body"><div class="wrap">${emptyProducts()}</div></section>`;
    return;
  }
  updateMeta(product.seoTitle || `${product.name} | OM ENGINEERING`, product.seoDescription || product.shortDescription || product.description || 'Industrial machinery information from OM ENGINEERING.');
  track('product_view', product.id);
  const s = settings();
  const allImages = [product.mainImage, ...(product.images || []).map((item)=>item.path)].filter(Boolean);
  const firstImage = allImages[0];
  const breadcrumb = `<nav class="breadcrumb product-breadcrumb" aria-label="Breadcrumb"><a href="/">Home</a><span>›</span><a href="/products">Products</a>${product.category ? `<span>›</span><a href="/products?category=${encodeURIComponent(product.categorySlug)}">${esc(product.category)}</a>` : ''}<span>›</span><span>${esc(product.name)}</span></nav>`;
  const mainImage = firstImage ? `<img id="product-main-image" src="${esc(firstImage)}" alt="${esc(product.imageAlt || product.name)}" data-lightbox="${esc(firstImage)}">` : productPhoto(product);
  const thumbnails = allImages.length > 1 ? `<div class="product-thumbs">${allImages.map((image,index)=>`<button class="product-thumb ${index===0?'active':''}" type="button" data-product-image="${esc(image)}" aria-label="View product image ${index+1}"><img src="${esc(image)}" alt="" loading="lazy"></button>`).join('')}</div>` : '';
  const specs = product.specifications?.length ? `<section class="content-block"><h2>Technical specifications</h2><table class="spec-table"><tbody>${product.specifications.map((item)=>`<tr><th scope="row">${esc(item.label)}</th><td>${esc(item.value)}</td></tr>`).join('')}</tbody></table></section>` : '';
  const features = product.features?.length ? `<section class="content-block"><h2>Features</h2><ul class="check-list">${product.features.map((item)=>`<li>${esc(item)}</li>`).join('')}</ul></section>` : '';
  const applications = product.applications?.length ? `<section class="content-block"><h2>Applications</h2><ul class="check-list">${product.applications.map((item)=>`<li>${esc(item)}</li>`).join('')}</ul></section>` : '';
  const video = safeYouTubeId((product.videoUrl || '').includes('youtu') ? (() => { try { const url = new URL(product.videoUrl); return url.hostname.includes('youtu.be') ? url.pathname.slice(1) : url.searchParams.get('v') || url.pathname.split('/').filter(Boolean).at(-1); } catch { return ''; } })() : '');
  const videoSection = video ? `<section class="content-block"><h2>Machine demonstration</h2><div class="video-frame"><iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(video)}" title="${esc(product.name)} demonstration" loading="lazy" allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe></div></section>` : '';
  const brochure = product.brochurePath ? `<a class="btn btn-outline" href="${esc(product.brochurePath)}" target="_blank" rel="noopener" download data-track="catalogue_download" data-product-id="${esc(product.id)}">${icon('download',17)} Download brochure</a>` : '';
  const related = product.related?.length ? `<section class="section section-muted"><div class="wrap"><div class="section-heading"><p class="eyebrow">Related machinery</p><h2>You May Also Be Interested In</h2></div><div class="related-grid">${product.related.map(productCard).join('')}</div></div></section>` : '';
  const shareMessage = `OM ENGINEERING product: ${product.name} — ${absolute(location.pathname)}`;
  document.getElementById('main-content').innerHTML = `${breadcrumb}<section class="product-detail-top"><div class="wrap product-detail-grid"><div><div class="product-gallery-main">${mainImage}</div>${thumbnails}</div><div class="product-detail-info"><p class="eyebrow">${esc(product.category || 'Industrial Machinery')}</p><h1>${esc(product.name)}</h1>${product.model ? `<p class="product-model">Model: ${esc(product.model)}</p>` : ''}<p class="lead">${esc(product.shortDescription || 'Contact OM ENGINEERING for information about this machine.')}</p><div class="product-cta-row"><a class="btn" href="/contact?product=${encodeURIComponent(product.slug)}#enquiry" data-product-enquiry="${esc(product.id)}">Request a Quote</a><a class="btn btn-outline" href="${esc(whatsappHref(`Hello ${s.companyName}, I am interested in your ${product.name}. Please share the details and quotation.`))}" target="_blank" rel="noopener noreferrer" data-track="whatsapp_click" data-product-id="${esc(product.id)}">${icon('whatsapp',17)} WhatsApp Enquiry</a></div><div class="product-cta-row"><a class="text-link" href="${phoneHref()}" data-track="phone_click" data-product-id="${esc(product.id)}">${icon('phone',16)} Call Now</a><button class="text-link" type="button" data-share-product>${icon('share',16)} Share product</button>${brochure}</div><p class="product-meta-line">Product details and specifications shown here are those currently published by OM ENGINEERING.</p></div></div></section><section class="section-tight"><div class="wrap product-detail-content"><div><section class="content-block"><h2>Product description</h2><p>${textLines(product.description || product.shortDescription || 'Contact OM ENGINEERING to discuss this machinery and its intended application.')}</p></section>${specs}${features}${applications}${videoSection}</div><aside><div class="side-card"><h3>Discuss this machinery</h3><p>Send your process requirements to OM ENGINEERING for a product enquiry.</p><a class="btn btn-small" href="/contact?product=${encodeURIComponent(product.slug)}#enquiry">Enquire about this product</a></div>${product.category ? `<div class="side-card"><h3>Category</h3><p>${esc(product.category)}</p><a class="text-link" href="/products?category=${encodeURIComponent(product.categorySlug)}">Browse this category ${icon('arrow',15)}</a></div>` : ''}</aside></div></section>${related}`;
  document.getElementById('main-content').querySelectorAll('[data-product-image]').forEach((button)=>button.addEventListener('click',()=>{
    const image = button.dataset.productImage;
    const main = document.getElementById('product-main-image');
    if (main) { main.src = image; main.dataset.lightbox = image; }
    document.querySelectorAll('.product-thumb').forEach((item)=>item.classList.toggle('active',item===button));
  }));
  document.getElementById('main-content').querySelector('[data-product-enquiry]')?.addEventListener('click',()=>track('product_enquiry',product.id));
  document.getElementById('main-content').querySelector('[data-share-product]')?.addEventListener('click',async(event)=>{
    try {
      if (navigator.share) await navigator.share({ title: product.name, text: shareMessage, url: absolute(location.pathname) });
      else { await navigator.clipboard.writeText(absolute(location.pathname)); event.currentTarget.textContent = 'Link copied'; }
    } catch { /* cancelled or clipboard not available */ }
  });
  const mainImg = document.getElementById('product-main-image');
  mainImg?.addEventListener('click',()=>showLightbox(mainImg.dataset.lightbox, product.imageAlt || product.name));
}
function showLightbox(src, alt = '') {
  if (!src) return;
  const box = document.createElement('div');
  box.className = 'lightbox';
  box.setAttribute('role','dialog');
  box.setAttribute('aria-modal','true');
  box.setAttribute('aria-label','Image viewer');
  box.innerHTML = `<button type="button" aria-label="Close image viewer">×</button><img src="${esc(src)}" alt="${esc(alt)}">`;
  document.body.appendChild(box);
  const close = () => box.remove();
  box.querySelector('button').addEventListener('click',close);
  box.addEventListener('click',(event)=>{if(event.target===box)close();});
  document.addEventListener('keydown',function onKey(event){if(event.key==='Escape'){close();document.removeEventListener('keydown',onKey);}});
}
async function galleryPage() {
  const main = document.getElementById('main-content');
  main.innerHTML = `${pageHero('Workshop and machinery','Manufacturing Gallery','Photographs published by OM ENGINEERING, organized by albums and captions.','Manufacturing Gallery')}<section class="page-body"><div class="wrap" id="gallery-content"><div class="empty-state"><p>Loading gallery…</p></div></div></section>`;
  try {
    const { albums } = await getJson('/api/public/gallery');
    const container = document.getElementById('gallery-content');
    if (!albums.length) {
      container.innerHTML = `<div class="gallery-grid"><figure class="gallery-item"><div class="gallery-empty-photo"><img src="/assets/machine-hero.jpg" alt="Illustrative industrial machinery placeholder — not an OM Engineering workshop photograph"><span class="placeholder-label">Illustrative placeholder · replace with actual photo</span></div><figcaption>Industrial machinery illustration · replace with company photograph</figcaption></figure></div><div class="empty-state" style="margin-top:22px"><h3>Company gallery is ready to be managed</h3><p>Upload workshop, machine assembly, finished machine or installation photographs from the admin console.</p></div>`;
      return;
    }
    const filters = ['All', ...albums.map((album)=>album.title)];
    container.innerHTML = `<div class="gallery-filters" role="group" aria-label="Filter gallery albums">${filters.map((filter,index)=>`<button class="filter-chip ${index===0?'active':''}" data-gallery-filter="${index===0?'all':esc(filter)}" type="button">${esc(filter)}</button>`).join('')}</div><div id="gallery-albums">${albums.map((album)=>`<section class="gallery-album" data-album="${esc(album.title)}"><div class="album-heading"><div><h2>${esc(album.title)}</h2><p>${esc(album.description || '')}</p></div></div><div class="gallery-grid">${(album.images || []).map((image)=>`<button class="gallery-item" type="button" data-lightbox="${esc(image.path)}" data-alt="${esc(image.altText || image.caption || album.title)}"><img src="${esc(image.path)}" alt="${esc(image.altText || image.caption || album.title)}" loading="lazy"><span class="gallery-caption">${esc(image.caption || album.title)}</span></button>`).join('')}</div></section>`).join('')}</div>`;
    container.querySelectorAll('[data-gallery-filter]').forEach((button)=>button.addEventListener('click',()=>{
      container.querySelectorAll('[data-gallery-filter]').forEach((item)=>item.classList.toggle('active',item===button));
      container.querySelectorAll('.gallery-album').forEach((album)=>album.hidden=button.dataset.galleryFilter!=='all'&&album.dataset.album!==button.dataset.galleryFilter);
    }));
    container.querySelectorAll('[data-lightbox]').forEach((button)=>button.addEventListener('click',()=>showLightbox(button.dataset.lightbox,button.dataset.alt)));
  } catch (error) { document.getElementById('gallery-content').innerHTML=`<div class="empty-state"><h3>Gallery unavailable</h3><p>${esc(error.message)}</p></div>`; }
}
async function videosPage() {
  const main = document.getElementById('main-content');
  main.innerHTML = `${pageHero('Machine demonstrations','Videos','Machine working demonstrations and other company videos shared by OM ENGINEERING.','Videos')}<section class="page-body"><div class="wrap" id="videos-content"><div class="empty-state"><p>Loading videos…</p></div></div></section>`;
  try {
    const data = await getJson('/api/public/videos');
    const host = document.getElementById('videos-content');
    host.innerHTML = data.videos.length ? `<div class="video-page-grid">${data.videos.map(videoCard).join('')}</div>${httpUrl(data.channelUrl) ? `<div style="margin-top:28px"><a class="btn btn-outline" href="${esc(httpUrl(data.channelUrl))}" target="_blank" rel="noopener noreferrer">Visit OM ENGINEERING on YouTube ${icon('external',15)}</a></div>` : ''}` : `<div class="empty-state"><h3>No videos published yet</h3><p>YouTube videos added in the admin console will appear here. Video playback does not autoplay.</p>${httpUrl(data.channelUrl) ? `<a class="btn btn-outline" href="${esc(httpUrl(data.channelUrl))}" target="_blank" rel="noopener noreferrer">Visit YouTube channel ${icon('external',15)}</a>` : ''}</div>`;
  } catch (error) { document.getElementById('videos-content').innerHTML=`<div class="empty-state"><h3>Videos unavailable</h3><p>${esc(error.message)}</p></div>`; }
}
async function contactPage() {
  const s = settings();
  const mapUrl = httpUrl(s.mapsUrl) || DEFAULT_SETTINGS.mapsUrl;
  const embedUrl = httpUrl(s.mapEmbedUrl);
  const queryProduct = new URLSearchParams(location.search).get('product') || '';
  let products = [];
  try { products = (await getJson('/api/public/products?limit=48&sort=name_asc')).products || []; } catch { /* enquiry remains usable */ }
  const productOptions = products.map((product)=>`<option value="${esc(product.id)}" data-name="${esc(product.name)}" ${queryProduct===product.slug?'selected':''}>${esc(product.name)}</option>`).join('');
  const selectedProduct = products.find((product)=>product.slug===queryProduct);
  document.getElementById('main-content').innerHTML = `${pageHero('Get in touch','Contact OM ENGINEERING','Contact us to discuss industrial machinery for BOPP tape, cover roll, coating, slitting and rewinding applications.','Contact Us')}<section class="page-body"><div class="wrap"><div class="contact-layout"><div class="contact-info"><div class="contact-detail"><strong>Call OM ENGINEERING</strong><a href="${phoneHref()}" data-track="phone_click">${icon('phone',16)} &nbsp;${esc(s.phone)}</a></div><div class="contact-detail"><strong>Email</strong><a href="${emailHref()}" data-track="email_click">${icon('mail',16)} &nbsp;${esc(s.email)}</a></div><div class="contact-detail"><strong>WhatsApp</strong><a href="${esc(whatsappHref('Hello OM ENGINEERING, I would like to discuss industrial machinery.'))}" target="_blank" rel="noopener noreferrer" data-track="whatsapp_click">Message us on WhatsApp ${icon('external',13)}</a></div><div class="contact-detail"><strong>Address</strong><span>${esc(s.address)}</span></div>${s.businessHours ? `<div class="contact-detail"><strong>Business hours</strong><span>${textLines(s.businessHours)}</span></div>` : ''}<div class="contact-detail"><strong>GSTIN</strong><span>${esc(s.gstin || '')}</span></div><a class="btn btn-outline" href="${esc(mapUrl)}" target="_blank" rel="noopener noreferrer" data-track="google_maps_click">Get Directions ${icon('external',15)}</a></div><div class="contact-form-card" id="enquiry"><h2>Request a quotation</h2><p>Share your contact details and machinery requirement. Fields marked * are required.</p><form id="enquiry-form" enctype="multipart/form-data"><div class="form-grid"><div class="form-field"><label for="enq-name">Full name <span class="required">*</span></label><input id="enq-name" name="name" required minlength="2" maxlength="120" autocomplete="name"></div><div class="form-field"><label for="enq-company">Company name</label><input id="enq-company" name="company" maxlength="160" autocomplete="organization"></div><div class="form-field"><label for="enq-phone">Mobile number <span class="required">*</span></label><input id="enq-phone" name="phone" required minlength="7" maxlength="40" autocomplete="tel" inputmode="tel"></div><div class="form-field"><label for="enq-email">Email address</label><input id="enq-email" name="email" type="email" maxlength="200" autocomplete="email"></div><div class="form-field full"><label for="enq-product">Interested machinery</label><select id="enq-product" name="productId"><option value="">Select a published product (optional)</option>${productOptions}</select></div><div class="form-field full"><label for="enq-interest">Or describe the machine</label><input id="enq-interest" name="interestedMachine" maxlength="180" value="${selectedProduct?'':esc(queryProduct)}" placeholder="Machine name or application"></div><div class="form-field full"><label for="enq-details">Requirement details <span class="required">*</span></label><textarea id="enq-details" name="details" required minlength="8" maxlength="5000" placeholder="Tell us about the application or machine you are looking for."></textarea></div><div class="form-field full"><label for="enq-attachment">Attachment (optional)</label><input id="enq-attachment" name="attachment" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"><small>PDF, JPG, PNG or WebP · max 8 MB</small></div><div class="form-field" style="position:absolute;left:-9999px" aria-hidden="true"><label for="enq-website">Website</label><input id="enq-website" name="website" tabindex="-1" autocomplete="off"></div><div class="form-field full"><button class="btn" type="submit" id="enquiry-submit">Send enquiry ${icon('arrow',16)}</button><p class="form-message" id="enquiry-message" role="status" aria-live="polite"></p></div></div></form></div></div></div></section>${embedUrl ? `<section class="section section-muted"><div class="wrap"><div class="section-heading"><p class="eyebrow">Find us</p><h2>OM ENGINEERING in Indore</h2><p>${esc(s.address)}</p></div><iframe class="map-frame" title="Google Maps location for OM ENGINEERING" src="${esc(embedUrl)}" loading="lazy" referrerpolicy="no-referrer-when-downgrade" allowfullscreen></iframe><div style="margin-top:13px"><a class="text-link" href="${esc(mapUrl)}" target="_blank" rel="noopener noreferrer" data-track="google_maps_click">Open directions in Google Maps ${icon('external',15)}</a></div></div></section>` : ''}`;
  document.getElementById('enquiry-form').addEventListener('submit', async(event)=>{
    event.preventDefault();
    const form=event.currentTarget;
    const submit=document.getElementById('enquiry-submit');
    const message=document.getElementById('enquiry-message');
    submit.disabled=true; submit.textContent='Sending…'; message.className='form-message'; message.textContent='';
    try {
      const response=await fetch('/api/public/enquiries',{method:'POST',body:new FormData(form)});
      let data={}; try{data=await response.json();}catch{}
      if(!response.ok) throw new Error(data.error || 'Please check the information and try again.');
      message.className='form-message success show';
      message.innerHTML=`${esc(data.message || 'Thank you. Your enquiry has been received.')}${data.id?`<br><strong>Enquiry ID: ${esc(data.id)}</strong>`:''}<br><a href="${esc(whatsappHref(`Hello OM ENGINEERING, I just submitted website enquiry ${data.id || ''}.`))}" target="_blank" rel="noopener noreferrer">Continue on WhatsApp ${icon('external',13)}</a>`;
      form.reset(); track('form_submission');
    } catch(error) { message.className='form-message error show'; message.textContent=error.message; }
    finally { submit.disabled=false; submit.innerHTML=`Send enquiry ${icon('arrow',16)}`; }
  });
}
function policyPage(kind) {
  const s = settings();
  const privacy = kind==='privacy';
  const title = privacy ? 'Privacy Policy' : 'Terms & Conditions';
  const content = privacy ? s.privacyPolicy : s.termsConditions;
  document.getElementById('main-content').innerHTML = `${pageHero('Website information',title,privacy?'How information submitted through this website is handled.':'Information about using the OM ENGINEERING website.',title)}<section class="page-body"><article class="wrap policy-content"><p>${textLines(content || 'This page is being updated. Contact OM ENGINEERING for further information.')}</p><p>For questions, contact <a class="text-link" href="${emailHref()}">${esc(s.email)}</a>.</p></article></section>`;
}
function cataloguePage() {
  const s = settings();
  document.getElementById('main-content').innerHTML = `${pageHero('Product information','Machinery Catalogue','Download a catalogue generated from published machinery, or browse the current products online.','Catalogue')}<section class="page-body"><div class="wrap"><div class="cta-band"><div><p class="eyebrow">OM ENGINEERING</p><h2>Download the machinery catalogue</h2><p>The downloadable catalogue reflects published product information and available specifications.</p></div><div class="cta-actions"><a class="btn" href="/catalogue.pdf" target="_blank" rel="noopener" data-track="catalogue_download">Download Catalogue PDF ${icon('download',16)}</a><a class="btn btn-outline" href="/products">Browse products</a></div></div><div class="about-content" style="max-width:760px;margin-top:44px"><h2>Product categories</h2>${categoryCards()}</div></div></section>`;
}
function notFoundPage() {
  document.getElementById('main-content').innerHTML = `<section class="not-found"><div class="wrap"><strong>404</strong><h1>Page not found</h1><p class="section-heading">The page may have moved or is no longer published.</p><a class="btn" href="/">Return to home</a></div></section>`;
}

async function render() {
  const path = currentPath();
  const p = path.split('/').filter(Boolean);
  if (path === '/') {
    beginShell(path,'OM ENGINEERING | Precision Engineering. Reliable Machinery.',settings().homepageDescription);
    homePage(); return;
  }
  if (path === '/about') { beginShell(path,'About OM ENGINEERING | Industrial Machinery Manufacturer',settings().aboutIntro); aboutPage(); return; }
  if (path === '/products') { beginShell(path,'Machinery Catalogue | OM ENGINEERING',settings().homepageDescription); await productsPage(); return; }
  if (p[0] === 'products' && p[1]) { beginShell('/products', 'Product | OM ENGINEERING', 'Industrial machinery information from OM ENGINEERING.'); await productPage(decodeURIComponent(p[1])); return; }
  if (path === '/gallery') { beginShell(path,'Manufacturing Gallery | OM ENGINEERING','Workshop and machinery photographs published by OM ENGINEERING.'); await galleryPage(); return; }
  if (path === '/videos') { beginShell(path,'Machine Demonstrations | OM ENGINEERING','Machine demonstrations and manufacturing videos published by OM ENGINEERING.'); await videosPage(); return; }
  if (path === '/contact') { beginShell(path,'Contact OM ENGINEERING | Indore, Madhya Pradesh','Contact OM ENGINEERING for industrial machinery enquiries and quotation requests.'); await contactPage(); return; }
  if (path === '/privacy') { beginShell(path,'Privacy Policy | OM ENGINEERING','Privacy information for the OM ENGINEERING website.'); policyPage('privacy'); return; }
  if (path === '/terms') { beginShell(path,'Terms & Conditions | OM ENGINEERING','Terms for using the OM ENGINEERING website.'); policyPage('terms'); return; }
  if (path === '/catalogue') { beginShell(path,'Machinery Catalogue | OM ENGINEERING','Download the OM ENGINEERING machinery catalogue.'); cataloguePage(); return; }
  beginShell(path,'Page not found | OM ENGINEERING','The requested page could not be found.'); notFoundPage();
}
async function init() {
  try { bootstrapData = await getJson('/api/public/bootstrap'); } catch { bootstrapData = { ...bootstrapData, settings: DEFAULT_SETTINGS }; }
  applyBranding();
  loadAnalytics();
  await render();
}
init();
