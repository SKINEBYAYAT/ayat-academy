import { HttpError } from '@/lib/http';

export function getAppUrl() {
  const explicit = process.env.APP_URL?.trim();
  const vercel = process.env.VERCEL_URL?.trim();
  const candidate = explicit || (vercel ? `https://${vercel}` : '');
  try {
    const url = new URL(candidate);
    if (!['http:', 'https:'].includes(url.protocol) || (process.env.NODE_ENV === 'production' && url.protocol !== 'https:')) throw new Error();
    return url.origin;
  } catch { throw new HttpError(503, 'Application URL is not configured correctly.'); }
}

export function assertAuthConfig() {
  if (!process.env.MONGODB_URI) throw new HttpError(503, 'Database service is not configured.');
  if (!process.env.AUTH_SECRET || process.env.AUTH_SECRET.length < 32) throw new HttpError(503, 'Authentication service is not configured.');
}

export function assertEmailConfig() {
  const provider = process.env.EMAIL_PROVIDER || 'smtp';
  const hasFrom = Boolean(process.env.EMAIL_FROM);
  const smtpReady = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASSWORD);
  const resendReady = Boolean(process.env.RESEND_API_KEY || process.env.EMAIL_API_KEY);
  if (!hasFrom || (provider === 'smtp' && !smtpReady) || (provider === 'resend' && !resendReady) || !['smtp', 'resend'].includes(provider)) {
    throw new HttpError(503, 'Email service is not configured. Contact the site administrator.');
  }
  if (provider === 'smtp') {
    const port = Number(process.env.SMTP_PORT || 587);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new HttpError(503, 'Email service is not configured correctly.');
  }
}
