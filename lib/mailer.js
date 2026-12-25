import nodemailer from 'nodemailer';
import { escapeHtml } from './utils.js';

const host = process.env.SMTP_HOST?.trim();
const port = Number(process.env.SMTP_PORT || 587);
const user = process.env.SMTP_USER?.trim();
const pass = process.env.SMTP_PASS || '';
const secure = String(process.env.SMTP_SECURE || 'false').toLowerCase() === 'true';
const from = process.env.SMTP_FROM?.trim() || user || '';

export const emailConfigured = Boolean(host && port && from);
const transporter = emailConfigured
  ? nodemailer.createTransport({ host, port, secure, auth: user ? { user, pass } : undefined, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000 })
  : null;

export async function sendAdminLoginCode(email, code) {
  if (!transporter) return { sent: false, reason: 'smtp-not-configured' };
  await transporter.sendMail({
    from,
    to: email,
    subject: 'OM ENGINEERING admin sign-in code',
    text: `Your OM ENGINEERING admin sign-in code is ${code}. It expires in 10 minutes. If you did not request this code, ignore this message.`,
    html: `<p>Your OM ENGINEERING admin sign-in code is:</p><p style="font-size:26px;font-weight:700;letter-spacing:6px">${escapeHtml(code)}</p><p>This code expires in 10 minutes. If you did not request it, ignore this message.</p>`
  });
  return { sent: true };
}

export async function sendEnquiryNotification(enquiry, productName = '', toAddress = 'business.omengineering@gmail.com') {
  if (!transporter) return { sent: false, reason: 'smtp-not-configured' };
  const to = toAddress || 'business.omengineering@gmail.com';
  const subject = `New website enquiry ${enquiry.id}${productName ? ` — ${productName}` : ''}`;
  const plain = [
    `Enquiry ID: ${enquiry.id}`,
    `Name: ${enquiry.name}`,
    `Company: ${enquiry.company || '—'}`,
    `Phone: ${enquiry.phone}`,
    `Email: ${enquiry.email || '—'}`,
    `Interested in: ${productName || enquiry.interested_machine || 'Not specified'}`,
    '',
    'Requirement:',
    enquiry.details
  ].join('\n');
  const html = `<h2>New OM Engineering website enquiry</h2>
    <p><strong>Enquiry ID:</strong> ${escapeHtml(enquiry.id)}</p>
    <p><strong>Name:</strong> ${escapeHtml(enquiry.name)}</p>
    <p><strong>Company:</strong> ${escapeHtml(enquiry.company || '—')}</p>
    <p><strong>Phone:</strong> ${escapeHtml(enquiry.phone)}</p>
    <p><strong>Email:</strong> ${escapeHtml(enquiry.email || '—')}</p>
    <p><strong>Interested in:</strong> ${escapeHtml(productName || enquiry.interested_machine || 'Not specified')}</p>
    <p><strong>Requirement:</strong></p><p>${escapeHtml(enquiry.details).replace(/\r?\n/g, '<br>')}</p>
    <p>View this enquiry in the OM Engineering admin dashboard.</p>`;
  await transporter.sendMail({ from, to, subject, text: plain, html, replyTo: enquiry.email || undefined });
  return { sent: true };
}
