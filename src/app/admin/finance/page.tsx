import { requirePageUser } from '@/lib/auth/session';
import { getFinanceOverview } from '@/lib/finance/service';
import { FinanceEntryForm } from '@/components/admin/finance-entry-form';

export const dynamic = 'force-dynamic';

function money(minor: number, currency: string) {
  try { return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(minor / 100); }
  catch { return (minor / 100).toFixed(2) + ' ' + currency; }
}

export default async function FinancePage() {
  await requirePageUser(true);
  const { summaries, entries } = await getFinanceOverview();

  return <section className="admin-page">
    <div className="admin-page-head">
      <div>
        <span className="eyebrow">Business operations</span>
        <h1>Finance & allocations</h1>
        <p>Paid orders are allocated 20% to Marwan, 15% to the Growth & Operations Fund, and 65% to Ayat. Balances are calculated from gross paid revenue, excluding refunded orders.</p>
      </div>
    </div>

    {summaries.length === 0
      ? <div className="panel"><h2>No collected revenue yet</h2><p>Once verified paid orders exist, the allocation balances will appear here.</p></div>
      : summaries.map(summary => <section className="panel" key={summary.currency} style={{ marginBottom: 18 }}>
        <div className="admin-page-head">
          <div><span className="eyebrow">{summary.currency}</span><h2>{money(summary.gross, summary.currency)} gross collected</h2><p>{summary.orderCount} paid orders · allocations are calculated before provider fees</p></div>
        </div>
        <div className="admin-metric-grid">
          <article className="panel stat"><span className="eyebrow">Marwan · 20%</span><strong>{money(summary.marwanAllocated, summary.currency)}</strong><p>Paid out: {money(summary.marwanPayouts, summary.currency)}</p><p>Available: <b>{money(summary.marwanAvailable, summary.currency)}</b></p></article>
          <article className="panel stat"><span className="eyebrow">Growth & Operations · 15%</span><strong>{money(summary.growthFundAllocated, summary.currency)}</strong><p>Expenses: {money(summary.growthFundExpenses, summary.currency)}</p><p>Available: <b>{money(summary.growthFundAvailable, summary.currency)}</b></p></article>
          <article className="panel stat"><span className="eyebrow">Ayat · 65%</span><strong>{money(summary.ayatAllocated, summary.currency)}</strong><p>Paid out: {money(summary.ayatPayouts, summary.currency)}</p><p>Available: <b>{money(summary.ayatAvailable, summary.currency)}</b></p></article>
        </div>
      </section>)}

    <FinanceEntryForm />

    <section className="panel" style={{ marginTop: 18 }}>
      <h2>Recent ledger entries</h2>
      {entries.length === 0 ? <p>No expenses or payouts have been recorded.</p> :
        <div style={{ overflowX: 'auto' }}>
          <table>
            <thead><tr><th>Date</th><th>Type</th><th>Allocation</th><th>Amount</th><th>Description</th><th>Recorded by</th></tr></thead>
            <tbody>{entries.map(entry => {
              const actor = entry.createdBy && typeof entry.createdBy === 'object' && 'fullName' in entry.createdBy
                ? String(entry.createdBy.fullName)
                : 'Administrator';
              return <tr key={String(entry._id)}>
                <td>{new Date(entry.createdAt).toLocaleDateString()}</td>
                <td>{entry.entryType}</td>
                <td>{entry.bucket.replace('_', ' ')}</td>
                <td>{money(entry.amountMinor, entry.currency)}</td>
                <td>{entry.description}{entry.reference ? <><br /><small>{entry.reference}</small></> : null}</td>
                <td>{actor}</td>
              </tr>;
            })}</tbody>
          </table>
        </div>}
    </section>
  </section>;
}
