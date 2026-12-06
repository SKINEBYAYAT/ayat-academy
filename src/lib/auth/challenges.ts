import 'server-only';
import { VerificationCode, User, PendingRegistration, type UserData, type PendingRegistrationData } from '@/lib/db/models/auth';
import { hashToken, newCode, newToken } from './crypto';
import { sendEmail } from '@/lib/email/service';
import type { Types } from 'mongoose';
import { rateLimit } from './rate-limit';
import { assertEmailConfig, getAppUrl } from '@/lib/config';
import { HttpError } from '@/lib/http';

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character] || character);
}

function challengeEmailHtml(purpose: 'login' | 'reset' | 'signup', code: string, token: string, name?: string) {
  const appUrl = getAppUrl();
  const greeting = name ? 'Hello ' + escapeHtml(name) + ',' : 'Hello,';
  const isLogin = purpose === 'login' || purpose === 'signup';
  const actionUrl = appUrl + '/reset-password#token=' + encodeURIComponent(token);
  const content = isLogin
    ? '<p style="margin:0 0 24px;color:#5f6964;font-size:15px;line-height:1.7">' + (purpose === 'signup' ? 'Use this one-time security code to verify your email address and finish creating your account.' : 'Use this one-time security code to continue signing in to your account.') + '</p><div style="background:#ffffff;border:1px solid #e5e8e4;border-radius:12px;padding:22px 16px;text-align:center"><div style="font-size:12px;letter-spacing:2px;text-transform:uppercase;color:#78827c;margin-bottom:10px">Your security code</div><div style="font-size:34px;letter-spacing:9px;font-weight:700;color:#263b35">' + escapeHtml(code) + '</div></div><p style="margin:18px 0 0;color:#78827c;font-size:13px;line-height:1.6">This code expires in 10 minutes and can only be used once.</p>'
    : '<p style="margin:0 0 24px;color:#5f6964;font-size:15px;line-height:1.7">We received a request to reset your Ayat Academy password. Use the button below to choose a new password.</p><div style="text-align:center;margin:28px 0"><a href="' + escapeHtml(actionUrl) + '" style="display:inline-block;background:#263b35;color:#ffffff;text-decoration:none;padding:15px 28px;border-radius:8px;font-size:14px;font-weight:700">Reset password</a></div><p style="margin:18px 0 0;color:#78827c;font-size:13px;line-height:1.6">This link expires in 10 minutes and can only be used once.</p>';
  return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;padding:32px 12px;background:#f5f1ea;font-family:Arial,Helvetica,sans-serif;color:#263b35"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto"><tr><td style="background:#f5f1ea;padding:12px 8px 28px;text-align:center"><img src="' + escapeHtml(appUrl + '/ayat-academy-email-logo.svg') + '" width="56" height="56" alt="Ayat Academy" style="display:block;margin:0 auto 12px;border-radius:12px"><div style="font-size:19px;font-weight:700;letter-spacing:2px;color:#263b35">AYAT ACADEMY</div><div style="margin-top:7px;font-size:10px;letter-spacing:2px;color:#78827c">LEARN &bull; GROW &bull; UNDERSTAND</div></td></tr><tr><td style="background:#ffffff;border:1px solid #e8e4dc;border-radius:16px;padding:36px 32px"><div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#8a948d;margin-bottom:12px">' + (purpose === 'signup' ? 'Email verification' : isLogin ? 'Account security' : 'Account recovery') + '</div><h1 style="margin:0 0 18px;font-size:27px;line-height:1.25;color:#263b35">' + (purpose === 'signup' ? 'Verify your email' : isLogin ? 'Your sign-in code' : 'Reset your password') + '</h1><p style="margin:0 0 18px;color:#5f6964;font-size:15px;line-height:1.7">' + greeting + '</p>' + content + '<p style="margin:28px 0 0;color:#78827c;font-size:13px;line-height:1.6">If you did not request this, you can safely ignore this email. Never share your code or reset link with anyone.</p></td></tr><tr><td style="padding:24px 12px;text-align:center;color:#78827c;font-size:12px;line-height:1.7">A deeper understanding of skin.<br>AYAT ACADEMY</td></tr></table></body></html>';
}

export async function deliverChallenge(email: string, token: string, code: string, purpose: 'login' | 'reset' | 'signup', name?: string) {
      const isLogin = purpose === 'login' || purpose === 'signup';
      const resetUrl = getAppUrl() + '/reset-password#token=' + token;
      await sendEmail({
        to: email,
        kind: isLogin ? 'login' : 'password-reset',
        subject: purpose === 'signup' ? 'Verify your Ayat Academy email' : isLogin ? 'Your Ayat Academy security code' : 'Reset your Ayat Academy password',
        text: isLogin
          ? (purpose === 'signup' ? 'Your Ayat Academy email verification code is ' : 'Your one-time security code is ') + code + '. It expires in 10 minutes. If you did not request this, do not share this code.'
          : 'Reset your password: ' + resetUrl + '\nThis link expires in 10 minutes and can only be used once.',
        html: challengeEmailHtml(purpose, code, token, name),
      });
}
export async function sendChallenge(user: UserData & { _id: Types.ObjectId }, purpose: 'login' | 'reset') {
  assertEmailConfig();
  await rateLimit('email:' + purpose + ':' + user._id, 5);
  const token = newToken();
  const code = purpose === 'login' ? newCode() : token;
  const record = await VerificationCode.create({ tokenHash: hashToken(token), codeHash: hashToken(token + ':' + code), userId: user._id, purpose, authVersion: user.authVersion, expiresAt: new Date(Date.now() + 600000) });
  try { await deliverChallenge(user.email, token, code, purpose, user.fullName); }
  catch (error) { await VerificationCode.deleteOne({ _id: record._id }); throw error; }
  return token;
}

export async function sendSignupChallenge(pending: PendingRegistrationData & { _id: Types.ObjectId }) {
  assertEmailConfig();
  await rateLimit('email:signup:' + pending._id, 5);
  const token = newToken();
  const code = newCode();
  const record = await VerificationCode.create({ tokenHash: hashToken(token), codeHash: hashToken(token + ':' + code), userId: pending._id, purpose: 'signup', authVersion: 0, expiresAt: new Date(Date.now() + 600000) });
  try { await deliverChallenge(pending.email, token, code, 'signup', pending.fullName); }
  catch (error) { await VerificationCode.deleteOne({ _id: record._id }); throw error; }
  return token;
}

export async function resendChallenge(token: string) {
  assertEmailConfig();
  const now = new Date();
  const challenge = await VerificationCode.findOne({
    tokenHash: hashToken(token),
    expiresAt: { $gt: now },
    attempts: { $lt: 5 },
  }).select('+codeHash');
  if (!challenge) throw new HttpError(410, 'This verification request has expired. Please start again.');
  if (now.getTime() - challenge.lastSentAt.getTime() < 60_000) {
    throw new HttpError(429, 'Please wait before requesting another code.');
  }
  const signup = challenge.purpose === 'signup';
  const user = signup ? await PendingRegistration.findOne({ _id: challenge.userId, expiresAt: { $gt: now } }).select('+passwordHash') : await User.findOne({ _id: challenge.userId, authVersion: challenge.authVersion });
  if (!user) throw new HttpError(410, 'This verification request is no longer valid.');
  const code = challenge.purpose === 'reset' ? token : newCode();
  const updated = await VerificationCode.findOneAndUpdate(
    { _id: challenge._id, lastSentAt: challenge.lastSentAt, attempts: { $lt: 5 } },
    { $set: { codeHash: hashToken(token + ':' + code), lastSentAt: now, expiresAt: new Date(now.getTime() + 600_000) } },
    { returnDocument: 'after' },
  );
  if (!updated) throw new HttpError(429, 'Please request another code in a moment.');
  await deliverChallenge(user.email, token, code, challenge.purpose as 'login' | 'reset' | 'signup', user.fullName);
  return { message: 'If this request is still valid, a new security message has been sent.' };
}
