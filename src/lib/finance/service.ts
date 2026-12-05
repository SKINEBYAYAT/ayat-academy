import 'server-only';
import { Order } from '@/lib/db/models/commerce';
import { FinanceEntry } from '@/lib/db/models/finance';

export type FinanceBucket = 'marwan' | 'growth_fund' | 'ayat';

export async function getFinanceOverview() {
  const [orders, entryTotals, entries] = await Promise.all([
    Order.aggregate([
      { $match: { paymentStatus: 'paid' } },
      { $group: { _id: '$currency', gross: { $sum: '$amountMinor' }, orderCount: { $sum: 1 } } },
    ]),
    FinanceEntry.aggregate([
      { $group: { _id: { currency: '$currency', bucket: '$bucket', entryType: '$entryType' }, total: { $sum: '$amountMinor' } } },
    ]),
    FinanceEntry.find().sort({ createdAt: -1 }).limit(200).populate('createdBy', 'fullName').lean(),
  ]);

  const currencies = new Set<string>([
    ...orders.map(row => String(row._id)),
    ...entryTotals.map(row => String(row._id.currency)),
  ]);
  const summaries = [...currencies].sort().map(currency => {
    const order = orders.find(row => String(row._id) === currency);
    const gross = Number(order?.gross ?? 0);
    const marwanAllocated = Math.round(gross * 0.20);
    const growthFundAllocated = Math.round(gross * 0.15);
    const ayatAllocated = gross - marwanAllocated - growthFundAllocated;
    const total = (bucket: FinanceBucket, entryType: 'expense' | 'payout') =>
      Number(entryTotals.find(row => String(row._id.currency) === currency && row._id.bucket === bucket && row._id.entryType === entryType)?.total ?? 0);
    const growthFundExpenses = total('growth_fund', 'expense');
    const marwanPayouts = total('marwan', 'payout');
    const ayatPayouts = total('ayat', 'payout');
    return {
      currency,
      gross,
      orderCount: Number(order?.orderCount ?? 0),
      marwanAllocated,
      marwanPayouts,
      marwanAvailable: marwanAllocated - marwanPayouts,
      growthFundAllocated,
      growthFundExpenses,
      growthFundAvailable: growthFundAllocated - growthFundExpenses,
      ayatAllocated,
      ayatPayouts,
      ayatAvailable: ayatAllocated - ayatPayouts,
    };
  });

  return { summaries, entries };
}
