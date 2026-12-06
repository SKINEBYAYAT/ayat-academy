import 'server-only';
import nodemailer from 'nodemailer';
import { assertEmailConfig } from '@/lib/config';

export type EmailKind = 'verification' | 'login' | 'password-reset' | 'purchase' | 'completion' | 'certificate' | 'waitlist-launch' | 'support';

export async function sendEmail(message: { to: string; subject: string; text: string; html?: string; kind: EmailKind; replyTo?: string }) {
  assertEmailConfig();
  const { EMAIL_PROVIDER = 'smtp', SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, EMAIL_FROM } = process.env;
  const resendApiKey = process.env.RESEND_API_KEY || process.env.EMAIL_API_KEY;

  if (EMAIL_PROVIDER === 'resend') {
    if (!resendApiKey || !EMAIL_FROM) throw new Error('Resend is not configured.');
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${resendApiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: EMAIL_FROM,
        to: [message.to],
        subject: message.subject,
        text: message.text,
        ...(message.html ? { html: message.html } : {}),
        ...(message.replyTo ? { reply_to: message.replyTo } : {}),
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) {
      const detail = await response.text();
      throw new Error(`Resend request failed (${response.status}): ${detail.slice(0, 500)}`);
    }
    return;
  }

  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASSWORD || !EMAIL_FROM) throw new Error('SMTP is not configured.');
  const transport = nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(SMTP_PORT || 587),
    secure: SMTP_PORT === '465',
    requireTLS: process.env.SMTP_REQUIRE_TLS === 'false' ? false : SMTP_PORT !== '465',
    auth: { user: SMTP_USER, pass: SMTP_PASSWORD },
    connectionTimeout: 10000,
  });
  await transport.sendMail({
    from: EMAIL_FROM, to: message.to, subject: message.subject, text: message.text,
    ...(message.html ? { html: message.html } : {}),
    ...(message.replyTo ? { replyTo: message.replyTo } : {}),
  });
}
