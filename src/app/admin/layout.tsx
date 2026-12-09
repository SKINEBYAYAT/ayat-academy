import Link from 'next/link';
import type { Metadata } from 'next';
import { requirePageUser } from '@/lib/auth/session';

export const metadata: Metadata = { robots: { index: false, follow: false } };

export const dynamic = 'force-dynamic';

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  await requirePageUser(true);
  return <div className="admin-shell">
    <aside className="admin-sidebar">
      <div><span className="eyebrow">Ayat Academy</span><h2>Admin</h2></div>
      <nav aria-label="Administration">
        <Link href="/admin">Overview</Link>
        <Link href="/admin/courses">Courses</Link>
        <Link href="/admin/students">Students</Link>
        <Link href="/admin/reviews">Reviews</Link>
        <Link href="/admin/analytics">Analytics</Link>
        <Link href="/admin/support">Support</Link>
        <Link href="/admin/audit">Audit log</Link>
        <Link href="/admin/payments">Orders</Link>
        <Link href="/admin/finance">Finance</Link>
        <Link href="/admin/settings">Settings</Link>
        <Link href="/admin/system">System</Link>
      </nav>
      <Link className="text-link" href="/dashboard">Student dashboard</Link>
    </aside>
    <div className="admin-main">{children}</div>
  </div>;
}
