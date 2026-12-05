import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireUser } from '@/lib/auth/session';
import { FinanceEntry, FinanceMutationLock } from '@/lib/db/models/finance';
import { getFinanceOverview } from '@/lib/finance/service';
import { auditAdminAction } from '@/lib/audit/admin';
import { rateLimit } from '@/lib/auth/rate-limit';
import { errorResponse, HttpError, readJson, sameOrigin } from '@/lib/http';

const schema = z.object({
  entryType: z.enum(['expense', 'payout']),
  bucket: z.enum(['marwan', 'growth_fund', 'ayat']),
  amountMinor: z.number().int().positive().max(100_000_000),
  currency: z.string().regex(/^[A-Z]{3}$/),
  description: z.string().trim().min(3).max(300),
  reference: z.string().trim().max(160).optional(),
});

export async function GET() {
  try {
    await requireUser(true);
    return NextResponse.json(await getFinanceOverview(), { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const admin = await requireUser(true);
    await rateLimit('finance-entry:' + admin._id, 50);
    const input = schema.parse(await readJson(request));

    if (input.entryType === 'expense' && input.bucket !== 'growth_fund') {
      throw new HttpError(400, 'Operating expenses must be recorded against the Growth & Operations Fund.');
    }
    if (input.entryType === 'payout' && input.bucket === 'growth_fund') {
      throw new HttpError(400, 'The Growth & Operations Fund is reserved for business expenses.');
    }

    await FinanceMutationLock.init();
    const lockNow = new Date();
    try {
      await FinanceMutationLock.findOneAndUpdate(
        { currency: input.currency, bucket: input.bucket, expiresAt: { $lte: lockNow } },
        { $set: { expiresAt: new Date(lockNow.getTime() + 60_000) } },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      );
    } catch (error) {
      if ((error as { code?: number }).code === 11000) {
        throw new HttpError(429, 'Another ledger entry is being recorded for this allocation. Please retry.');
      }
      throw error;
    }

    try {
      const overview = await getFinanceOverview();
      const summary = overview.summaries.find(item => item.currency === input.currency);
      const available = !summary ? 0 : input.bucket === 'marwan'
        ? summary.marwanAvailable
        : input.bucket === 'ayat'
          ? summary.ayatAvailable
          : summary.growthFundAvailable;
      if (input.amountMinor > available) {
        throw new HttpError(409, 'This entry exceeds the currently available balance for that allocation.');
      }

      const entry = await FinanceEntry.create({ ...input, createdBy: admin._id });
      await auditAdminAction(admin, request, {
        action: 'finance.entry.created',
        targetType: 'finance-entry',
        targetId: String(entry._id),
        summary: 'Recorded ' + input.entryType + ' against ' + input.bucket + ' (' + input.currency + ')',
      });
      return NextResponse.json({ entry: { id: String(entry._id) } }, { status: 201 });
    } finally {
      await FinanceMutationLock.deleteOne({ currency: input.currency, bucket: input.bucket });
    }
  } catch (error) {
    return errorResponse(error);
  }
}
