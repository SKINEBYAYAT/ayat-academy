const logo = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <rect width="512" height="512" fill="#294c3e"/>
  <rect x="56.5" y="56.5" width="399" height="399" rx="87" ry="87" fill="none" stroke="#b39666" stroke-width="2"/>
  <text x="256" y="276" text-anchor="middle" fill="#f7f5ef" font-family="Arial, Helvetica, sans-serif" font-size="116" font-weight="300" letter-spacing="-6">ayat</text>
  <text x="256" y="335" text-anchor="middle" fill="#f7f5ef" font-family="Arial, Helvetica, sans-serif" font-size="22" letter-spacing="9">ACADEMY</text>
</svg>`;

export const runtime = "nodejs";

export async function GET() {
  return new Response(logo, {
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Cache-Control": "public, max-age=3600, s-maxage=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
