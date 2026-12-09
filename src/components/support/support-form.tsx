'use client';

import { useState, type FormEvent } from 'react';

export function SupportForm() {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMsg('');
    const form = event.currentTarget;
    const values = new FormData(form);

    try {
      const response = await fetch('/api/support/tickets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: values.get('category'),
          subject: values.get('subject'),
          message: values.get('message'),
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Unable to create ticket.');
      form.reset();
      window.location.reload();
    } catch (error) {
      setMsg(error instanceof Error ? error.message : 'Unable to create ticket.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="panel support-form" onSubmit={submit}>
      <h2>Contact support</h2>
      <label className="support-field">
        <span>Category</span>
        <select name="category" defaultValue="technical">
          <option value="device">Device</option>
          <option value="payment">Payment</option>
          <option value="certificate_name">Certificate name</option>
          <option value="account">Account</option>
          <option value="suspension_appeal">Suspension appeal</option>
          <option value="technical">Technical</option>
          <option value="other">Other</option>
        </select>
      </label>
      <label className="support-field">
        <span>Subject</span>
        <input name="subject" required minLength={3} maxLength={180} />
      </label>
      <label className="support-field">
        <span>Message</span>
        <textarea name="message" required minLength={10} maxLength={8000} rows={6} />
      </label>
      <button className="button" disabled={busy}>{busy ? 'Sending…' : 'Send request'}</button>
      {msg && <p className="support-form-message" role="alert">{msg}</p>}
    </form>
  );
}
