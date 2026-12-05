'use client';

import { useEffect, useState, useSyncExternalStore, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight } from 'lucide-react';

type Mode = 'register' | 'login' | 'verify' | 'forgot' | 'reset';
function subscribeHash(callback: () => void) {
  window.addEventListener('hashchange', callback);
  window.addEventListener('popstate', callback);
  return () => { window.removeEventListener('hashchange', callback); window.removeEventListener('popstate', callback); };
}
const readHash = () => window.location.hash;
const serverHash = () => '';
const copy: Record<Mode, { title: string; intro: string; submit: string }> = {
  register: { title: 'Begin your journey.', intro: 'Create your account and make room for something beautiful: a deeper understanding of skin.', submit: 'Continue with email' },
  login: { title: 'Welcome back.', intro: 'A little more knowledge. A little more confidence. Sign in to your learning space.', submit: 'Sign in' },
  verify: { title: 'A little reassurance.', intro: 'If your request is eligible, a six-digit security code will arrive by email. Enter it below within 10 minutes. Check your spam folder, too.', submit: 'Verify & continue' },
  forgot: { title: 'Let’s get you back.', intro: 'Enter your email address. If you have an account, we’ll send you a secure password reset link.', submit: 'Send reset link' },
  reset: { title: 'A fresh start.', intro: 'Choose a strong, unique password. Updating it will sign you out on all your devices.', submit: 'Save new password' },
};

export function AuthForm({ mode, next = '', googleEnabled = false, appleEnabled = false, oauthError = false }: { mode: Mode; next?: string; googleEnabled?: boolean; appleEnabled?: boolean; oauthError?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [registrationStep, setRegistrationStep] = useState<1 | 2>(1);
  const [registrationEmail, setRegistrationEmail] = useState('');
  const [error, setError] = useState(oauthError ? 'Sign-in could not be completed. Please try again or use your email and password.' : '');
  const [message, setMessage] = useState('');
  const hash = useSyncExternalStore(subscribeHash, readHash, serverHash);
  const hashParams = new URLSearchParams(hash.slice(1));
  const token = hashParams.get(mode === 'verify' ? 'challenge' : 'token') ?? '';
  const hashNext = hashParams.get('next') ?? '';
  const safeNext = (mode === 'verify' ? hashNext : next).startsWith('/') && !(mode === 'verify' ? hashNext : next).startsWith('//') && !(mode === 'verify' ? hashNext : next).startsWith('/admin') ? (mode === 'verify' ? hashNext : next) : '';
  const [cooldown, setCooldown] = useState(60);
  const [done, setDone] = useState(false);
  // Fragments never reach server access logs or Referer headers.
  const tokenError = !done && ['verify', 'reset'].includes(mode) && !/^[A-Za-z0-9_-]{43}$/.test(token)
    ? (mode === 'verify' ? 'Please sign in or register to request a security code.' : 'Open the complete reset link from your email, or request a new one.') : '';
  useEffect(() => {
    if (mode !== 'verify' || cooldown <= 0) return;
    const timeout = window.setTimeout(() => setCooldown(value => value - 1), 1000);
    return () => window.clearTimeout(timeout);
  }, [mode, cooldown]);

  async function request(action: string, data: Record<string, unknown>) {
    const response = await fetch(`/api/auth/${action}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error ?? 'Please try again.');
    return result;
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(''); setMessage('');
    const form = new FormData(event.currentTarget);
    if (mode === 'register' && registrationStep === 1) {
      const emailValue = String(form.get('email') ?? '').trim();
      if (!emailValue) { setError('Enter your email address to continue.'); setBusy(false); return; }
      setRegistrationEmail(emailValue); setRegistrationStep(2); setBusy(false); return;
    }
    const data: Record<string, unknown> = Object.fromEntries(form.entries());
    if (mode === 'register') data.email = registrationEmail;
    if (mode === 'verify') data.challenge = token;
    if (mode === 'reset') data.token = token;
    try {
      const result = await request(mode, data);
      if (result.challenge) router.push(`/verify#challenge=${encodeURIComponent(result.challenge)}${safeNext ? `&next=${encodeURIComponent(safeNext)}` : ''}`);
      else if (result.redirect) { router.replace(result.redirect === '/dashboard' && safeNext ? safeNext : result.redirect); router.refresh(); }
      else { setMessage(result.message); if (mode === 'reset') { setDone(true); window.history.replaceState(null, '', '/reset-password'); } }
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to connect. Please try again.'); }
    finally { setBusy(false); }
  }
  async function resend() {
    setBusy(true); setError(''); setMessage('');
    try { const result = await request('resend', { challenge: token }); setMessage(result.message); setCooldown(60); }
    catch (err) { setError(err instanceof Error ? err.message : 'Unable to resend.'); }
    finally { setBusy(false); }
  }
  const content = copy[mode];
  return <><span className="eyebrow">Your learning, beautifully personal</span><h1>{content.title}</h1><p className="intro">{content.intro}</p><form onSubmit={submit} className="auth-form">
    {(error || tokenError) && <div role="alert" className="notice error">{error || tokenError}</div>}
    {message && <div role="status" className="notice">{message}</div>}
    {!done && <>
      {mode === 'register' && registrationStep === 2 && <><label className="field">First name<input name="firstName" autoComplete="given-name" placeholder="First name" required maxLength={50} /></label><label className="field">Last name<input name="lastName" autoComplete="family-name" placeholder="Last name" required maxLength={50} /></label><label className="field">Email address<input name="email" type="email" value={registrationEmail} readOnly /></label></>}
      {((mode === 'register' && registrationStep === 1) || ['login', 'forgot'].includes(mode)) && <label className="field">Email address<input name="email" type="email" autoComplete="email" placeholder="you@example.com" required maxLength={254} /></label>}
      {((mode === 'register' && registrationStep === 2) || ['login', 'reset'].includes(mode)) && <label className="field">{mode === 'reset' ? 'New password' : 'Password'}<input name="password" type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} placeholder={mode === 'login' ? 'Your password' : 'At least 8 characters'} required minLength={mode === 'login' ? 1 : 8} maxLength={72} />{mode !== 'login' && <small>Use 8 or more characters and include at least one letter. A unique passphrase works well.</small>}</label>}
      {((mode === 'register' && registrationStep === 2) || mode === 'reset') && <label className="field">Confirm password<input name="passwordConfirmation" type="password" autoComplete="new-password" placeholder="Enter the same password again" required minLength={8} maxLength={72} /></label>}
      {mode === 'login' && <div className="form-row"><span>Make yourself at home.</span><Link className="text-link" href="/forgot-password">Forgot password?</Link></div>}
      {mode === 'verify' && <><label className="field">Security code<input className="code-input" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" minLength={6} maxLength={6} placeholder="000000" required /></label><p className="auth-help-text">New devices are verified by email. Administrators must verify every sign-in.</p></>}
      {mode === 'register' && registrationStep === 2 && <button className="text-link" type="button" onClick={() => { setRegistrationStep(1); setError(''); }}>← Back to email</button>}
      <button className="button" type="submit" disabled={busy || (['verify', 'reset'].includes(mode) && !/^[A-Za-z0-9_-]{43}$/.test(token))}>{busy ? 'Please wait…' : mode === 'register' && registrationStep === 2 ? 'Create my account' : content.submit}<ArrowRight size={16} aria-hidden="true" /></button>
    </>}
  </form>
  {(mode === 'login' || (mode === 'register' && registrationStep === 1)) && <div className="oauth-options">
    {(googleEnabled || appleEnabled) ? <><div className="oauth-divider"><span>Or continue with</span></div><div className="oauth-buttons">
      {googleEnabled && <Link className="button secondary oauth-button" href={safeNext ? "/api/auth/oauth/google?next=" + encodeURIComponent(safeNext) : "/api/auth/oauth/google"}>Continue with Google</Link>}
      {appleEnabled && <Link className="button secondary oauth-button" href={safeNext ? "/api/auth/oauth/apple?next=" + encodeURIComponent(safeNext) : "/api/auth/oauth/apple"}>Continue with Apple</Link>}
    </div></> : <p className="auth-help-text">Google and Apple sign-in will appear here once provider credentials are configured.</p>}
  </div>}
  {mode === 'verify' && <p className="form-foot">Didn’t receive a code? <button className="resend" onClick={resend} disabled={busy || cooldown > 0 || !token}>{cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend code'}</button><br /><Link className="text-link" href="/login">Start again with a new sign-in</Link></p>}
  {mode === 'register' && <p className="form-foot">Already have an account? <Link className="text-link" href={safeNext ? '/login?next=' + encodeURIComponent(safeNext) : '/login'}>Sign in</Link></p>}
  {mode === 'login' && <p className="form-foot">New to the academy? <Link className="text-link" href={safeNext ? '/register?next=' + encodeURIComponent(safeNext) : '/register'}>Create an account</Link></p>}
  {['forgot', 'reset'].includes(mode) && <p className="form-foot"><Link className="text-link" href={mode === 'reset' && !done ? '/forgot-password' : '/login'}>{mode === 'reset' && !done ? 'Request a new reset link' : 'Back to sign in'}</Link></p>}
  </>;
}
