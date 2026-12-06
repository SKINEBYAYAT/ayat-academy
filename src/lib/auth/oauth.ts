import 'server-only';
import { createHash, createHmac, createPublicKey, randomBytes, sign, timingSafeEqual, verify } from 'node:crypto';
import { cookies } from 'next/headers';
import { Types } from 'mongoose';
import { User, TrustedDevice } from '@/lib/db/models/auth';
import { SupportTicket } from '@/lib/db/models/support';
import { hashToken, newToken } from './crypto';
import { createSession, cookieOptions, deviceCookie } from './session';
import { sendChallenge } from './challenges';
import { HttpError } from '@/lib/http';
import { getAppUrl } from '@/lib/config';

export type OAuthProvider = 'google' | 'apple';
type OAuthIdentity = { sub: string; email: string; name?: string };
const COOKIE_PREFIX = process.env.NODE_ENV === 'production' ? '__Host-ayat-oauth-' : 'ayat-oauth-';
const cookieName = (part: string) => COOKIE_PREFIX + part;
const profileCookieName = cookieName('profile');
type PendingOAuthProfile = { provider: OAuthProvider; sub: string; email: string; next: string; exp: number };
function sealPendingProfile(value: PendingOAuthProfile) {
  const payload = Buffer.from(JSON.stringify(value)).toString('base64url');
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new HttpError(503, 'Authentication service is not configured.');
  const signature = createHmac('sha256', secret).update(payload).digest('base64url');
  return payload + '.' + signature;
}
function readPendingProfile(value: string): PendingOAuthProfile {
  const [payload, signature, extra] = value.split('.');
  const secret = process.env.AUTH_SECRET;
  if (!payload || !signature || extra || !secret) throw new HttpError(401, 'Your sign-in session expired. Please try again.');
  const expected = createHmac('sha256', secret).update(payload).digest();
  const actual = Buffer.from(signature, 'base64url');
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) throw new HttpError(401, 'Your sign-in session could not be verified. Please try again.');
  let parsed: PendingOAuthProfile;
  try { parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as PendingOAuthProfile; }
  catch { throw new HttpError(401, 'Your sign-in session is invalid. Please try again.'); }
  if (!['google', 'apple'].includes(parsed.provider) || !parsed.sub || !parsed.email || parsed.exp <= Date.now()) throw new HttpError(401, 'Your sign-in session expired. Please try again.');
  return parsed;
}
function safeReturnPath(value: string) {
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\\\')) return '';
  try {
    const base = getAppUrl();
    const target = new URL(value, base);
    if (target.origin !== base || target.pathname === '/admin' || target.pathname.startsWith('/admin/') || target.pathname.startsWith('/api/')) return '';
    return target.pathname + target.search + target.hash;
  } catch { return ''; }
}
const GOOGLE_ISSUER = 'https://accounts.google.com';
const APPLE_ISSUER = 'https://appleid.apple.com';

function providerConfig(provider: OAuthProvider) {
  if (provider === 'google') {
    const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
    if (!clientId || !clientSecret) throw new HttpError(503, 'Google sign-in has not been configured yet.');
    return { clientId, clientSecret, authorize: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', jwks: 'https://www.googleapis.com/oauth2/v3/certs', issuer: GOOGLE_ISSUER };
  }
  const clientId = process.env.APPLE_CLIENT_ID?.trim();
  const teamId = process.env.APPLE_TEAM_ID?.trim();
  const keyId = process.env.APPLE_KEY_ID?.trim();
  const privateKey = process.env.APPLE_PRIVATE_KEY?.replace(/\\n/g, '\n').trim();
  if (!clientId || !teamId || !keyId || !privateKey) throw new HttpError(503, 'Apple sign-in has not been configured yet.');
  return { clientId, teamId, keyId, privateKey, authorize: 'https://appleid.apple.com/auth/authorize', token: 'https://appleid.apple.com/auth/token', jwks: 'https://appleid.apple.com/auth/keys', issuer: APPLE_ISSUER };
}

export function oauthCallbackUri(provider: OAuthProvider) {
  return getAppUrl() + '/api/auth/oauth/' + provider + '/callback';
}
const b64 = (value: string | Buffer) => Buffer.from(value).toString('base64url');
const sha256 = (value: string) => createHash('sha256').update(value).digest('base64url');
function appleClientSecret(config: ReturnType<typeof providerConfig> & { privateKey?: string; teamId?: string; keyId?: string }, now = Math.floor(Date.now() / 1000)) {
  if (!('privateKey' in config) || !config.privateKey || !config.teamId || !config.keyId) throw new HttpError(503, 'Apple sign-in is not configured correctly.');
  const head = b64(JSON.stringify({ alg: 'ES256', kid: config.keyId, typ: 'JWT' }));
  const body = b64(JSON.stringify({ iss: config.teamId, iat: now, exp: now + 300, aud: APPLE_ISSUER, sub: config.clientId }));
  const input = head + '.' + body;
  const signature = sign('sha256', Buffer.from(input), { key: config.privateKey, dsaEncoding: 'ieee-p1363' });
  return input + '.' + b64(signature);
}

export async function createOAuthAuthorization(provider: OAuthProvider, next = '') {
  const config = providerConfig(provider);
  const jar = await cookies();
  const state = randomBytes(32).toString('base64url');
  const nonce = randomBytes(32).toString('base64url');
  const verifier = randomBytes(32).toString('base64url');
  const callback = oauthCallbackUri(provider);
  const params = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: callback,
    response_type: 'code',
    scope: provider === 'google' ? 'openid email profile' : 'openid name email',
    state,
    nonce: provider === 'apple' ? sha256(nonce) : nonce,
    code_challenge: sha256(verifier),
    code_challenge_method: 'S256',
  });
  if (provider === 'google') params.set('access_type', 'online');
  else params.set('response_mode', 'form_post');
  const sameSite = provider === 'apple' ? 'none' as const : 'lax' as const;
  const options = { ...cookieOptions, secure: provider === 'apple' ? true : cookieOptions.secure, sameSite, maxAge: 600 };
  jar.set(cookieName('state'), state, options);
  jar.set(cookieName('nonce'), nonce, options);
  jar.set(cookieName('verifier'), verifier, options);
  const safeNext = safeReturnPath(next);
  jar.set(cookieName('next'), safeNext, options);
  return config.authorize + '?' + params.toString();
}

function safeEqual(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
function decodePart(value: string) {
  try { return JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) as Record<string, unknown>; }
  catch { throw new HttpError(401, 'The identity provider returned an invalid response.'); }
}
async function verifyIdentityToken(provider: OAuthProvider, token: string, expectedNonce: string): Promise<OAuthIdentity> {
  const config = providerConfig(provider);
  if (token.length > 16384) throw new HttpError(401, 'The identity provider returned an oversized identity token.');
  const parts = token.split('.');
  if (parts.length !== 3) throw new HttpError(401, 'The identity provider returned an invalid identity token.');
  const header = decodePart(parts[0]);
  const claims = decodePart(parts[1]);
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') throw new HttpError(401, 'The identity provider used an unsupported signing method.');
  const jwksResponse = await fetch(config.jwks, { signal: AbortSignal.timeout(10000), cache: 'no-store' });
  if (!jwksResponse.ok) throw new HttpError(503, 'Could not verify the identity provider response.');
  const jwks = await jwksResponse.json() as { keys?: Array<{ kid?: string; alg?: string; use?: string; kty: string; n: string; e: string }> };
  const jwk = jwks.keys?.find(key => key.kid === header.kid && (!key.alg || key.alg === 'RS256') && (!key.use || key.use === 'sig'));
  if (!jwk) throw new HttpError(401, 'The identity provider signing key could not be found.');
  const key = createPublicKey({ key: jwk as never, format: 'jwk' });
  const validSignature = verify('RSA-SHA256', Buffer.from(parts[0] + '.' + parts[1]), key, Buffer.from(parts[2], 'base64url'));
  if (!validSignature) throw new HttpError(401, 'The identity provider signature is invalid.');
  const now = Math.floor(Date.now() / 1000);
  const audience = claims.aud;
  const validAudience = audience === config.clientId || (Array.isArray(audience) && audience.includes(config.clientId));
  const nonceClaim = provider === 'apple' ? sha256(expectedNonce) : expectedNonce;
  const validIssuer = claims.iss === config.issuer || (provider === 'google' && claims.iss === 'accounts.google.com');
  if (!validIssuer || !validAudience || typeof claims.exp !== 'number' || claims.exp <= now || typeof claims.iat !== 'number' || claims.iat > now + 60 || claims.nonce !== nonceClaim) {
    throw new HttpError(401, 'The identity provider response failed validation.');
  }
  if (typeof claims.sub !== 'string' || !claims.sub || typeof claims.email !== 'string' || !claims.email || !(claims.email_verified === true || claims.email_verified === 'true')) {
    throw new HttpError(401, 'The provider account must have a verified email address.');
  }
  if (Array.isArray(audience) && claims.azp !== config.clientId) throw new HttpError(401, 'The identity token audience is invalid.');
  const email = claims.email.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(401, 'The provider returned an invalid email address.');
  return { sub: claims.sub, email, name: typeof claims.name === 'string' ? claims.name.slice(0, 100) : undefined };
}

async function exchangeCode(provider: OAuthProvider, code: string, verifier: string) {
  const config = providerConfig(provider);
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: oauthCallbackUri(provider),
    client_id: config.clientId,
    code_verifier: verifier,
  });
  if (provider === 'google') body.set('client_secret', process.env.GOOGLE_CLIENT_SECRET!.trim());
  else body.set('client_secret', appleClientSecret(config as Parameters<typeof appleClientSecret>[0]));
  const response = await fetch(config.token, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body,
    signal: AbortSignal.timeout(10000),
    cache: 'no-store',
  });
  const result = await response.json() as { id_token?: string; error?: string };
  if (!response.ok || !result.id_token) throw new HttpError(401, 'Sign-in with the provider could not be completed.');
  return result.id_token!;
}

async function finishSignIn(provider: OAuthProvider, identity: OAuthIdentity, userAgent: string, next = '', providedFullName = '') {
  const field = provider === 'google' ? 'googleSubject' : 'appleSubject';
  let user = await User.findOne({ [field]: identity.sub }).select('+passwordHash');
  let existingAccountHasPassword = Boolean(user?.passwordHash);
  if (!user) {
    user = await User.findOne({ email: identity.email }).select('+googleSubject +appleSubject +passwordHash');
    existingAccountHasPassword = Boolean(user?.passwordHash);
    if (user) {
      const existingSubject = user.get(field) as string | undefined;
      if (existingSubject && existingSubject !== identity.sub) throw new HttpError(409, 'This email is already linked to a different provider account.');
      try {
        user = await User.findOneAndUpdate(
          { _id: user._id, $or: [{ [field]: { $exists: false } }, { [field]: null }, { [field]: identity.sub }] },
          { $set: { [field]: identity.sub, emailVerifiedAt: user.emailVerifiedAt ?? new Date() } },
          { returnDocument: 'after' },
        ).select('+passwordHash');
      } catch (error) {
        if ((error as { code?: number }).code === 11000) throw new HttpError(409, 'This provider account is already linked to another academy account.');
        throw error;
      }
      if (!user) throw new HttpError(409, 'This email is already linked to a different provider account.');
    } else {
      const fullName = providedFullName.trim().slice(0, 100);
      if (!fullName) throw new HttpError(400, 'Please enter your first and last name to finish creating your account.');
      try {
        user = await User.create({ fullName, email: identity.email, emailVerifiedAt: new Date(), profileCompletedAt: new Date(), role: 'student', [field]: identity.sub });
      } catch (error) {
        if ((error as { code?: number }).code === 11000) throw new HttpError(409, 'An academy account with this email already exists. Sign in with its linked method first.');
        throw error;
      }
    }
  }
  if (!user) throw new HttpError(401, 'Could not complete academy sign-in.');
  if (providedFullName) {
    user.fullName = providedFullName.trim().slice(0, 100);
    user.profileCompletedAt = new Date();
    await user.save();
  } else if (!existingAccountHasPassword && !user.profileCompletedAt) {
    const jar = await cookies();
    const pending: PendingOAuthProfile = { provider, sub: identity.sub, email: identity.email, next: safeReturnPath(next), exp: Date.now() + 10 * 60 * 1000 };
    jar.set(profileCookieName, sealPendingProfile(pending), { ...cookieOptions, maxAge: 600, sameSite: 'lax' });
    return { redirect: '/complete-profile' };
  }
  if (!user.emailVerifiedAt) {
    user = await User.findByIdAndUpdate(user._id, { $set: { emailVerifiedAt: new Date() } }, { returnDocument: 'after' });
  }
  if (!user) throw new HttpError(401, 'Could not complete academy sign-in.');

  if (user.role === 'admin') {
    const challenge = await sendChallenge(user, 'login');
    return { redirect: '/verify#challenge=' + encodeURIComponent(challenge) };
  }

  const jar = await cookies();
  const existingToken = jar.get(deviceCookie)?.value;
  const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(userAgent);
  const category = mobile ? 'mobile' : 'desktop';
  const existing = existingToken ? await TrustedDevice.findOne({
    tokenHash: hashToken(existingToken), userId: user._id, authVersion: user.authVersion,
    deviceCategory: category, expiresAt: { $gt: new Date() },
  }) : null;
  if (existing) {
    await createSession(user);
    return { redirect: next || '/dashboard' };
  }

  const slotField = mobile ? 'mobileDeviceId' : 'desktopDeviceId';
  const now = new Date();
  const currentSlot = user.get(slotField) as Types.ObjectId | undefined;
  if (currentSlot) {
    const activeSlot = await TrustedDevice.exists({ _id: currentSlot, userId: user._id, deviceCategory: category, expiresAt: { $gt: now } });
    if (!activeSlot) await User.updateOne({ _id: user._id, [slotField]: currentSlot }, { $unset: { [slotField]: 1 } });
  }
  const deviceId = new Types.ObjectId();
  const reserved = await User.findOneAndUpdate(
    { _id: user._id, [slotField]: null },
    { $set: { [slotField]: deviceId } },
    { returnDocument: 'after' },
  );
  if (!reserved) {
    const subject = 'Device replacement request';
    const pending = await SupportTicket.findOne({ userId: user._id, category: 'device', subject, status: { $ne: 'resolved' } });
    if (!pending) await SupportTicket.create({
      userId: user._id, category: 'device', deviceCategory: category, subject,
      message: 'OAuth sign-in from a new ' + category + ' browser/device was blocked. Please verify ownership and approve replacement of the registered ' + category + ' device.',
      priority: 'normal',
    });
    throw new HttpError(409, 'A ' + category + ' device is already registered. Academy support must approve its replacement.');
  }
  const token = newToken();
  try {
    await TrustedDevice.create({
      _id: deviceId, userId: user._id, authVersion: user.authVersion, tokenHash: hashToken(token),
      userAgentHash: hashToken(userAgent), deviceCategory: category,
      deviceLabel: mobile ? 'Mobile device' : 'Desktop / laptop',
      lastSeenAt: now, registeredAt: now, expiresAt: new Date(now.getTime() + 10 * 365 * 24 * 60 * 60 * 1000),
    });
  } catch (error) {
    await User.updateOne({ _id: user._id, [slotField]: deviceId }, { $unset: { [slotField]: 1 } });
    throw error;
  }
  jar.set(deviceCookie, token, { ...cookieOptions, maxAge: 10 * 365 * 24 * 60 * 60 });
  await createSession(user);
  return { redirect: next || '/dashboard' };
}

export async function completeOAuthCallback(provider: OAuthProvider, code: string, state: string, request: Request) {
  const jar = await cookies();
  const expectedState = jar.get(cookieName('state'))?.value ?? '';
  const nonce = jar.get(cookieName('nonce'))?.value ?? '';
  const verifier = jar.get(cookieName('verifier'))?.value ?? '';
  const requestedNext = jar.get(cookieName('next'))?.value ?? '';
  const next = safeReturnPath(requestedNext);
  for (const part of ['state', 'nonce', 'verifier', 'next']) jar.set(cookieName(part), '', { ...cookieOptions, sameSite: provider === 'apple' ? 'none' : 'lax', maxAge: 0 });
  if (!/^[A-Za-z0-9_-]{43}$/.test(expectedState) || !/^[A-Za-z0-9_-]{43}$/.test(nonce) || !/^[A-Za-z0-9_-]{43}$/.test(verifier) || !/^[A-Za-z0-9_-]{43}$/.test(state) || !safeEqual(expectedState, state)) throw new HttpError(401, 'The sign-in request expired or could not be verified. Please try again.');
  if (code.length < 10 || code.length > 4096) throw new HttpError(400, 'The provider returned an invalid authorization code.');
  const identityToken = await exchangeCode(provider, code, verifier);
  const identity = await verifyIdentityToken(provider, identityToken, nonce);
  const field = provider === 'google' ? 'googleSubject' : 'appleSubject';
  const existing = await User.exists({ $or: [{ [field]: identity.sub }, { email: identity.email }] });
  if (!existing) {
    const jar = await cookies();
    const pending: PendingOAuthProfile = { provider, sub: identity.sub, email: identity.email, next, exp: Date.now() + 10 * 60 * 1000 };
    jar.set(profileCookieName, sealPendingProfile(pending), { ...cookieOptions, maxAge: 600, sameSite: 'lax' });
    return { redirect: '/complete-profile' };
  }
  return finishSignIn(provider, identity, request.headers.get('user-agent') ?? '', next);
}

export async function completeOAuthProfile(firstName: string, lastName: string, request: Request) {
  const jar = await cookies();
  const value = jar.get(profileCookieName)?.value ?? '';
  jar.set(profileCookieName, '', { ...cookieOptions, maxAge: 0 });
  const pending = readPendingProfile(value);
  const identity: OAuthIdentity = { sub: pending.sub, email: pending.email };
  const fullName = firstName.trim() + ' ' + lastName.trim();
  return finishSignIn(pending.provider, identity, request.headers.get('user-agent') ?? '', pending.next, fullName);
}
