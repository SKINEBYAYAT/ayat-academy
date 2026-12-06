'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight } from 'lucide-react';

export function OAuthProfileForm() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    const form = new FormData(event.currentTarget);
    const data = { firstName: String(form.get('firstName') ?? ''), lastName: String(form.get('lastName') ?? '') };
    try {
      const response = await fetch('/api/auth/oauth/profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? 'Please try again.');
      router.replace(result.redirect ?? '/dashboard');
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to complete your account. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return <>
    <span className="eyebrow">One last step</span>
    <h1>What should we call you?</h1>
    <p className="intro">Add your name to personalize your Ayat Academy account.</p>
    <form onSubmit={submit} className="auth-form">
      {error && <div role="alert" className="notice error">{error}</div>}
      <label className="field">First name<input name="firstName" autoComplete="given-name" placeholder="First name" required minLength={1} maxLength={50} /></label>
      <label className="field">Last name<input name="lastName" autoComplete="family-name" placeholder="Last name" required minLength={1} maxLength={50} /></label>
      <p className="auth-help-text">Your name will be saved exactly as entered, with the first letter of each name capitalized.</p>
      <button className="button" type="submit" disabled={busy}>{busy ? 'Please wait…' : 'Complete account'}<ArrowRight size={16} aria-hidden="true" /></button>
    </form>
  </>;
}
