import { requirePageUser } from '@/lib/auth/session';
import { AdminAuditLog } from '@/lib/db/models/audit';
import { User } from '@/lib/db/models/auth';

export const dynamic = 'force-dynamic';

export default async function AuditPage() {
  await requirePageUser(true);
  const events = await AdminAuditLog.find().sort({ createdAt: -1 }).limit(500).lean();
  const adminIds = [...new Set(events.map(event => String(event.adminUserId)))];
  const admins = await User.find({ _id: { $in: adminIds } }).select('fullName email').lean();
  const byId = new Map(admins.map(admin => [String(admin._id), admin]));

  return <section className="admin-page">
    <div className="admin-page-head">
      <div>
        <span className="eyebrow">Security</span>
        <h1>Administrator activity</h1>
        <p>Recent sensitive changes made in the academy. Request metadata is hashed before storage.</p>
      </div>
    </div>
    <div className="panel">
      {events.length === 0 ? <p>No administrator activity has been recorded yet.</p> :
        <div style={{ overflowX: 'auto' }}>
          <table>
            <thead><tr><th>When</th><th>Administrator</th><th>Action</th><th>Target</th><th>Details</th></tr></thead>
            <tbody>{events.map(event => {
              const actor = byId.get(String(event.adminUserId));
              return <tr key={String(event._id)}>
                <td>{new Date(event.createdAt).toLocaleString()}</td>
                <td>{actor?.fullName || 'Administrator'}<br /><small>{actor?.email || ''}</small></td>
                <td>{event.action}</td>
                <td>{event.targetType}{event.targetId ? <><br /><small>{event.targetId}</small></> : null}</td>
                <td>{event.summary}</td>
              </tr>;
            })}</tbody>
          </table>
        </div>}
    </div>
  </section>;
}
