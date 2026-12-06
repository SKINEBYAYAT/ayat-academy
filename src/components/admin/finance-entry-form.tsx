'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';

export function FinanceEntryForm() {
  const router = useRouter();
  const [entryType, setEntryType] = useState<'expense' | 'payout'>('expense');
  const [bucket, setBucket] = useState<'growth_fund' | 'marwan' | 'ayat'>('growth_fund');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [description, setDescription] = useState('');
  const [reference, setReference] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const value = Number(amount);
      if (!Number.isFinite(value) || value <= 0) throw new Error('Enter a valid positive amount.');
      const response = await fetch('/api/admin/finance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entryType,
          bucket,
          amountMinor: Math.round(value * 100),
          currency: currency.toUpperCase(),
          description,
          reference: reference || undefined,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Unable to save finance entry.');
      setAmount('');
      setDescription('');
      setReference('');
      setMessage('Finance entry recorded.');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save finance entry.');
    } finally {
      setBusy(false);
    }
  }

  return <form className="panel admin-form-grid" onSubmit={submit}>
    <div className="admin-form-section">
      <h2>Record a manual entry</h2>
      <p>Record bookkeeping only. This does not send money or trigger a bank transfer.</p>
      <div className="admin-form-grid">
        <label className="field">Entry type
          <select value={entryType} onChange={event => { const value = event.target.value as 'expense' | 'payout'; setEntryType(value); setBucket(value === 'expense' ? 'growth_fund' : 'marwan'); }}>
            <option value="expense">Business expense</option>
            <option value="payout">Partner payout</option>
          </select>
        </label>
        <label className="field">Allocation
          <select value={bucket} onChange={event => setBucket(event.target.value as typeof bucket)}>
            {entryType === 'expense'
              ? <option value="growth_fund">Growth & Operations Fund</option>
              : <><option value="marwan">Marwan · 20%</option><option value="ayat">Ayat · 65%</option></>}
          </select>
        </label>
        <label className="field">Amount
          <input type="number" min="0.01" step="0.01" value={amount} onChange={event => setAmount(event.target.value)} placeholder="0.00" required />
        </label>
        <label className="field">Currency
          <input value={currency} onChange={event => setCurrency(event.target.value.toUpperCase().slice(0, 3))} minLength={3} maxLength={3} required />
        </label>
        <label className="field">Description
          <input value={description} onChange={event => setDescription(event.target.value)} minLength={3} maxLength={300} placeholder="What was this expense or payout for?" required />
        </label>
        <label className="field">Reference (optional)
          <input value={reference} onChange={event => setReference(event.target.value)} maxLength={160} placeholder="Receipt, transfer or invoice reference" />
        </label>
      </div>
      {error && <p className="notice error" role="alert">{error}</p>}
      {message && <p className="notice" role="status">{message}</p>}
      <button className="button" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Record entry'}</button>
    </div>
  </form>;
}
