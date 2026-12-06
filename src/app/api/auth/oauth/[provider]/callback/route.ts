import { NextResponse } from 'next/server';
import { connectDB } from '@/lib/db/connect';
import { assertAuthConfig, getAppUrl } from '@/lib/config';
import { HttpError } from '@/lib/http';
import { rateLimit, requestIp } from '@/lib/auth/rate-limit';
import { completeOAuthCallback, type OAuthProvider } from '@/lib/auth/oauth';

export const runtime = 'nodejs';
export const maxDuration = 30;
const providers = ['google', 'apple'] as const;

async function finish(request: Request, providerName: string, values: { code: string; state: string }) {
  const base = getAppUrl();
  let stage = 'validate-provider';
  try {
    if (!providers.includes(providerName as OAuthProvider)) throw new HttpError(404, 'Sign-in provider not found.');
    if (!values.code || !values.state) throw new HttpError(400, 'The provider did not return a complete sign-in response.');
    stage = 'validate-configuration';
    assertAuthConfig();
    stage = 'database-connection';
    await connectDB();
    stage = 'rate-limit';
    await rateLimit('oauth-callback:' + requestIp(request) + ':' + providerName, 20);
    stage = 'provider-callback';
    const result = await completeOAuthCallback(providerName as OAuthProvider, values.code, values.state, request);
    stage = 'redirect';
    return NextResponse.redirect(new URL(result.redirect, base), 303);
  } catch (error) {
    console.error('OAuth callback failed', {
      provider: providerName,
      stage,
      error: error instanceof Error ? error.name : 'UnknownError',
      status: error instanceof HttpError ? error.status : undefined,
      reason: error instanceof HttpError ? error.message : undefined,
    });
    return NextResponse.redirect(new URL('/login?oauth=failed', base), 303);
  }
}

export async function GET(request: Request, context: { params: Promise<{ provider: string }> }) {
  const { provider } = await context.params;
  const url = new URL(request.url);
  if (url.searchParams.has('error')) return NextResponse.redirect(new URL('/login?oauth=failed', getAppUrl()), 303);
  return finish(request, provider, { code: url.searchParams.get('code') ?? '', state: url.searchParams.get('state') ?? '' });
}

export async function POST(request: Request, context: { params: Promise<{ provider: string }> }) {
  const { provider } = await context.params;
  try {
    const form = await request.formData();
    if (form.get('error')) return NextResponse.redirect(new URL('/login?oauth=failed', getAppUrl()), 303);
    return finish(request, provider, { code: String(form.get('code') ?? ''), state: String(form.get('state') ?? '') });
  } catch {
    return NextResponse.redirect(new URL('/login?oauth=failed', getAppUrl()), 303);
  }
}
