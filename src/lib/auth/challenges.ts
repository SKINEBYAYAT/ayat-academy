import 'server-only';
import { VerificationCode, User, type UserData } from '@/lib/db/models/auth';
import { hashToken, newCode, newToken } from './crypto';
import { sendEmail } from '@/lib/email/service';
import type { Types } from 'mongoose';
import { after } from 'next/server';
import { rateLimit } from './rate-limit';
import { assertEmailConfig, getAppUrl } from '@/lib/config';
import { HttpError } from '@/lib/http';

export function deliverChallenge(email: string, token: string, code: string, purpose: 'login' | 'reset') {
  // Run after the HTTP response: SMTP timing/failure must not reveal account existence.
  // Next's after() keeps the Vercel invocation alive for this work.
  after(async () => {
    try {
      await sendEmail({ to: email, kind: purpose === 'login' ? 'login' : 'password-reset', subject: purpose === 'login' ? 'Your Ayat Academy security code' : 'Reset your Ayat Academy password', text: purpose === 'login' ? `Your one-time security code is ${code}. It expires in 10 minutes. If you did not request this, do not share this code.` : `Reset your password: ${getAppUrl()}/reset-password#token=${token}\nThis link expires in 10 minutes and can only be used once.` });
    } catch (error) {
      const details = error as { name?: string; message?: string; code?: string; responseCode?: number; command?: string };
      console.error('Security email delivery failed.', {
        name: details?.name,
        message: details?.message,
        code: details?.code,
        responseCode: details?.responseCode,
        command: details?.command,
      });
    }
  });
}
export async function sendChallenge(user: UserData & { _id: Types.ObjectId }, purpose: 'login' | 'reset') {
  assertEmailConfig();
  await rateLimit(`email:${purpose}:${user._id}`, 5);
  const token = newToken();
  const code = purpose === 'login' ? newCode() : token;
  await VerificationCode.create({ tokenHash: hashToken(token), codeHash: hashToken(`${token}:${code}`), userId: user._id, purpose, authVersion: user.authVersion, expiresAt: new Date(Date.now() + 600000) });
  deliverChallenge(user.email, token, code, purpose);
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
  const user = await User.findOne({ _id: challenge.userId, authVersion: challenge.authVersion });
  if (!user) throw new HttpError(410, 'This verification request is no longer valid.');
  const code = challenge.purpose === 'login' ? newCode() : token;
  const updated = await VerificationCode.findOneAndUpdate(
    { _id: challenge._id, lastSentAt: challenge.lastSentAt, attempts: { $lt: 5 } },
    { $set: { codeHash: hashToken(`${token}:${code}`), lastSentAt: now, expiresAt: new Date(now.getTime() + 600_000) } },
    { returnDocument: 'after' },
  );
  if (!updated) throw new HttpError(429, 'Please request another code in a moment.');
  deliverChallenge(user.email, token, code, challenge.purpose);
  return { message: 'If this request is still valid, a new security message has been sent.' };
}
