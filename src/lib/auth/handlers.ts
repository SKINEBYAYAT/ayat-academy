import 'server-only';
import { cookies } from 'next/headers';
import { Types } from 'mongoose';
import { NextResponse } from 'next/server';
import { User, Session, TrustedDevice, VerificationCode, PendingRegistration } from '@/lib/db/models/auth';
import { registerSchema, loginSchema, verifySchema, resetSchema, forgotSchema, challengeSchema } from './validation';
import { hashPassword, verifyPassword, hashToken, newToken } from './crypto';
import { rateLimit } from './rate-limit';
import { sendChallenge, sendSignupChallenge, resendChallenge } from './challenges';
import { createSession, cookieOptions, deviceCookie, sessionCookie } from './session';
import { HttpError } from '@/lib/http';
import { SupportTicket } from '@/lib/db/models/support';

export async function register(data: unknown, _request: Request) {
  const input = registerSchema.parse(data);
  await rateLimit(`register:${input.email}`, 3);
  const existing = await User.findOne({ email: input.email });
  if (existing) {
    await hashPassword(input.password);
    throw new HttpError(409, 'An account with this email already exists. Please sign in.');
  }

  const fullName = input.firstName && input.lastName ? input.firstName + ' ' + input.lastName : input.fullName!;
  const passwordHash = await hashPassword(input.password);
  const expiresAt = new Date(Date.now() + 30 * 60_000);
  // Only a short-lived pending record is stored before email verification.
  // No permanent User or login session exists until the code is confirmed.
  const previousPending = await PendingRegistration.findOne({ email: input.email });
  if (previousPending) await VerificationCode.deleteMany({ userId: previousPending._id, purpose: 'signup' });
  await PendingRegistration.deleteMany({ email: input.email });
  const pending = await PendingRegistration.create({ fullName, email: input.email, passwordHash, expiresAt });
  let challenge: string;
  try {
    challenge = await sendSignupChallenge(pending);
  } catch (error) {
    await VerificationCode.deleteMany({ userId: pending._id, purpose: 'signup' });
    throw error;
  }
  return NextResponse.json({ challenge });
}

export async function login(data: unknown, request: Request) {
  const input = loginSchema.parse(data);
  await rateLimit(`login:${input.email}`, 8);
  const user = await User.findOne({ email: input.email }).select('+passwordHash');
  const valid = await verifyPassword(input.password, user?.passwordHash ?? '$2b$12$R9h/cIPz0gi.URNNX3kh2OPST9/PgBkqquzi.Ss7KIUgO2t0jWMUW');
  if (!user || !valid) throw new HttpError(401, 'Email or password is incorrect.');

  // Administrators always receive a fresh email challenge. Students receive one
  // whenever this browser does not present a valid registered-device credential.
  if (user.role === 'admin') {
    const challenge = await sendChallenge(user, 'login');
    return NextResponse.json({ challenge });
  }

  const jar = await cookies();
  const existingToken = jar.get(deviceCookie)?.value;
  const ua = request.headers.get('user-agent') ?? '';
  const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
  const deviceCategory = mobile ? 'mobile' : 'desktop';
  const existing = existingToken ? await TrustedDevice.findOne({
    tokenHash: hashToken(existingToken), userId: user._id, authVersion: user.authVersion,
    deviceCategory, expiresAt: { $gt: new Date() },
  }) : null;

  if (existing && user.emailVerifiedAt) {
    await createSession(user);
    return NextResponse.json({ redirect: '/dashboard' });
  }

  const challenge = await sendChallenge(user, 'login');
  return NextResponse.json({ challenge });
}

export async function verify(data: unknown, request: Request) {
  const input = verifySchema.parse(data);
  await rateLimit(`verify:${input.challenge}`, 5);
  const challenge = await VerificationCode.findOneAndUpdate({
    tokenHash: hashToken(input.challenge), purpose: { $in: ['login', 'signup'] },
    expiresAt: { $gt: new Date() }, attempts: { $lt: 5 },
  }, { $inc: { attempts: 1 } }, { returnDocument: 'after' }).select('+codeHash');
  if (!challenge || challenge.codeHash !== hashToken(`${input.challenge}:${input.code}`)) {
    throw new HttpError(400, 'Invalid or expired code.');
  }
  const consumed = await VerificationCode.deleteOne({ _id: challenge._id, codeHash: challenge.codeHash });
  if (consumed.deletedCount !== 1) throw new HttpError(400, 'This code has already been used.');

  let user;
  if (challenge.purpose === 'signup') {
    const pending = await PendingRegistration.findOne({ _id: challenge.userId, expiresAt: { $gt: new Date() } }).select('+passwordHash');
    if (!pending) throw new HttpError(400, 'This registration has expired. Please sign up again.');
    try {
      user = await User.create({
        fullName: pending.fullName,
        email: pending.email,
        passwordHash: pending.passwordHash,
        role: 'student',
        emailVerifiedAt: new Date(),
        profileCompletedAt: new Date(),
      });
    } catch (error) {
      if ((error as { code?: number }).code === 11000) throw new HttpError(409, 'An account with this email already exists. Please sign in.');
      throw error;
    }
    await PendingRegistration.deleteOne({ _id: pending._id });
  } else {
    user = await User.findOneAndUpdate(
      { _id: challenge.userId, authVersion: challenge.authVersion },
      { $set: { emailVerifiedAt: new Date() } },
      { returnDocument: 'after' },
    );
    if (!user) throw new HttpError(400, 'Please sign in again.');
  }

  if (user.role !== 'admin') {
    const jar = await cookies();
    const existingToken = jar.get(deviceCookie)?.value;
    const ua = request.headers.get('user-agent') ?? '';
    const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
    const deviceCategory = mobile ? 'mobile' : 'desktop';
    const existing = existingToken ? await TrustedDevice.findOne({
      tokenHash: hashToken(existingToken), userId: user._id, authVersion: user.authVersion,
      deviceCategory, expiresAt: { $gt: new Date() },
    }) : null;

    const slotField = mobile ? 'mobileDeviceId' : 'desktopDeviceId';
    if (existing) {
      if (!user[slotField]) await User.updateOne({ _id: user._id, [slotField]: null }, { $set: { [slotField]: existing._id } });
    } else {
      const now = new Date();
      const oldSlotId = user[slotField];
      if (oldSlotId) {
        const slotDevice = await TrustedDevice.findOne({ _id: oldSlotId, userId: user._id, deviceCategory, expiresAt: { $gt: now } });
        if (!slotDevice) await User.updateOne({ _id: user._id, [slotField]: oldSlotId }, { $unset: { [slotField]: 1 } });
      }
      await TrustedDevice.deleteMany({ userId: user._id, deviceCategory, expiresAt: { $lte: now } });
      const active = await TrustedDevice.countDocuments({ userId: user._id, deviceCategory, expiresAt: { $gt: now } });
      if (active >= 1) {
        const subject = 'Device replacement request';
        const pending = await SupportTicket.findOne({ userId: user._id, category: 'device', subject, status: { $ne: 'resolved' } });
        if (!pending) await SupportTicket.create({
          userId: user._id, category: 'device', deviceCategory, subject,
          message: 'Email-verified login from a new ' + deviceCategory + ' browser/device was blocked. Please verify ownership and approve replacement of the registered ' + deviceCategory + ' device.',
          priority: 'normal',
        });
        throw new HttpError(409, 'A ' + deviceCategory + ' device is already registered. A device replacement request has been sent to Academy support for review.');
      }

      const token = newToken();
      const maxAge = 60 * 60 * 24 * 3650;
      const deviceId = new Types.ObjectId();
      const reserved = await User.findOneAndUpdate(
        { _id: user._id, [slotField]: null },
        { $set: { [slotField]: deviceId } },
        { returnDocument: 'after' },
      );
      if (!reserved) throw new HttpError(409, 'A device of this type is already being registered. Please sign in again.');
      try {
        await TrustedDevice.create({
          _id: deviceId, userId: user._id, authVersion: user.authVersion, tokenHash: hashToken(token),
          userAgentHash: hashToken(ua), deviceCategory,
          deviceLabel: mobile ? 'Mobile device' : 'Desktop / laptop',
          lastSeenAt: now, registeredAt: now,
          expiresAt: new Date(now.getTime() + maxAge * 1000),
        });
      } catch (error) {
        await User.updateOne({ _id: user._id, [slotField]: deviceId }, { $unset: { [slotField]: 1 } });
        if ((error as { code?: number }).code === 11000) {
          throw new HttpError(409, 'A device of this type was registered at the same time. Please sign in again.');
        }
        throw error;
      }
      jar.set(deviceCookie, token, { ...cookieOptions, maxAge });
    }
  }

  await createSession(user);
  return NextResponse.json({ redirect: user.role === 'admin' ? '/admin' : '/dashboard' });
}

export async function forgot(data: unknown) {
  const input = forgotSchema.parse(data);
  await rateLimit(`forgot:${input.email}`, 5);
  const user = await User.findOne({ email: input.email });
  if (user) {
    try { await sendChallenge(user, 'reset'); }
    catch { console.error('Password recovery request could not be processed.'); }
  }
  return NextResponse.json({ message: 'If an account exists for that address, a password reset link has been sent.' });
}

export async function resend(data: unknown) {
  const input = challengeSchema.parse(data);
  const result = await resendChallenge(input.challenge);
  return NextResponse.json(result);
}
export async function reset(data: unknown) {
  const input = resetSchema.parse(data);
  await rateLimit(`reset:${hashToken(input.token)}`, 5);
  const passwordHash = await hashPassword(input.password);
  const challenge = await VerificationCode.findOneAndDelete({ tokenHash: hashToken(input.token), codeHash: hashToken(`${input.token}:${input.token}`), purpose: 'reset', expiresAt: { $gt: new Date() } });
  if (!challenge) throw new HttpError(400, 'Invalid or expired reset link.');
  const user = await User.findOneAndUpdate({ _id: challenge.userId, authVersion: challenge.authVersion }, { $set: { passwordHash }, $inc: { authVersion: 1 }, $unset: { mobileDeviceId: 1, desktopDeviceId: 1 } });
  if (!user) throw new HttpError(400, 'This reset link is no longer valid.');
  await Promise.all([Session.deleteMany({ userId: user._id }), TrustedDevice.deleteMany({ userId: user._id }), VerificationCode.deleteMany({ userId: user._id })]);
  return NextResponse.json({ message: 'Password updated. Sign in with your new password.' });
}
export async function logout() {
  const jar = await cookies();
  const token = jar.get(sessionCookie)?.value;
  if (token) await Session.deleteOne({ tokenHash: hashToken(token) });
  jar.set(sessionCookie, '', { ...cookieOptions, maxAge: 0 });
  return NextResponse.json({ redirect: '/login' });
}
