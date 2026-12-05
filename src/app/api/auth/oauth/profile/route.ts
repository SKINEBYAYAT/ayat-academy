import { NextResponse } from 'next/server';
import { z } from 'zod';
import { connectDB } from '@/lib/db/connect';
import { assertAuthConfig } from '@/lib/config';
import { sameOrigin, readJson, errorResponse, HttpError } from '@/lib/http';
import { rateLimit, requestIp } from '@/lib/auth/rate-limit';
import { completeOAuthProfile } from '@/lib/auth/oauth';
import { personName } from '@/lib/auth/validation';

export const runtime = 'nodejs';
const profileSchema = z.object({ firstName: personName, lastName: personName });

export async function POST(request: Request) {
  try {
    sameOrigin(request);
    assertAuthConfig();
    await connectDB();
    await rateLimit('oauth-profile:' + requestIp(request), 5);
    const input = profileSchema.parse(await readJson(request));
    const result = await completeOAuthProfile(input.firstName, input.lastName, request);
    return NextResponse.json(result);
  } catch (error) { return errorResponse(error); }
}
