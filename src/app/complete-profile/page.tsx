import type { Metadata } from 'next';
import { AuthShell } from '@/components/auth-shell';
import { OAuthProfileForm } from '@/components/oauth-profile-form';

export const metadata: Metadata = { title: 'Complete your account' };

export default function Page() {
  return <AuthShell><OAuthProfileForm /></AuthShell>;
}
