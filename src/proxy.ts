import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';

function buildContentSecurityPolicy(nonce: string) {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' https://cdn.jsdelivr.net`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "media-src 'self' blob: https:",
    "font-src 'self' data:",
    "connect-src 'self' https://*.mux.com https://storage.googleapis.com https://*.walletconnect.com https://*.walletconnect.org wss://*.walletconnect.com wss://*.walletconnect.org https://*.reown.com https://api.web3modal.org https://api.web3modal.com",
    "frame-src 'self' https://*.walletconnect.com https://*.walletconnect.org https://*.reown.com",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "upgrade-insecure-requests",
  ].join('; ');
}

export function proxy(request: NextRequest) {
  if (process.env.VERCEL_ENV === 'production') {
    const canonicalHost = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
    const currentHost = request.headers.get('host')?.toLowerCase();
    if (canonicalHost && currentHost && currentHost !== canonicalHost.toLowerCase()) {
      const url = request.nextUrl.clone();
      url.protocol = 'https:';
      url.host = canonicalHost;
      return NextResponse.redirect(url, 307);
    }
  }

  if (process.env.NODE_ENV !== 'production') return NextResponse.next();

  // A per-request nonce lets Next.js attach it to its own scripts. No unsafe-inline
  // or unsafe-eval is allowed for production JavaScript.
  const nonce = Buffer.from(randomUUID()).toString('base64');
  const csp = buildContentSecurityPolicy(nonce);
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('Content-Security-Policy', csp);
  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|pwa-icon).*)'],
};
