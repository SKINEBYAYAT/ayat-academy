import { NextResponse } from 'next/server';
import { connectDB } from '@/lib/db/connect';
import { assertAuthConfig, getAppUrl } from '@/lib/config';
import { errorResponse, HttpError } from '@/lib/http';
import { rateLimit, requestIp } from '@/lib/auth/rate-limit';
import { createOAuthAuthorization, type OAuthProvider } from '@/lib/auth/oauth';

export const runtime = 'nodejs';
const providers = ['google', 'apple'] as const;
export async function GET(request: Request, context: { params: Promise<{ provider: string }> }) {
  try {
    const { provider } = await context.params;
    if (!providers.includes(provider as OAuthProvider)) throw new HttpError(404, 'Sign-in provider not found.');
    // OAuth state cookies must be set on the same host that receives the provider callback.
    // Canonicalize preview deployment URLs to APP_URL before issuing any cookies.
    const incoming = new URL(request.url);
    const canonical = new URL(incoming.pathname + incoming.search, getAppUrl());
    if (incoming.origin !== canonical.origin) return NextResponse.redirect(canonical, 307);
    assertAuthConfig();
    await connectDB();
    await rateLimit('oauth-start:' + requestIp(request) + ':' + provider, 15);
    const next = new URL(request.url).searchParams.get('next') ?? '';
    return NextResponse.redirect(await createOAuthAuthorization(provider as OAuthProvider, next), 302);
  } catch (error) {
    return errorResponse(error);
  }
}
