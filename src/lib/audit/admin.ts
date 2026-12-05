import 'server-only';
import type { Types } from 'mongoose';
import { AdminAuditLog } from '@/lib/db/models/audit';
import { hashToken } from '@/lib/auth/crypto';
import { requestIp } from '@/lib/auth/rate-limit';

type AdminActor = { _id: Types.ObjectId };
type AuditEntry = {
  action: string;
  targetType: string;
  targetId?: string;
  summary: string;
};

export async function auditAdminAction(admin: AdminActor, request: Request, entry: AuditEntry) {
  try {
    await AdminAuditLog.create({
      adminUserId: admin._id,
      action: entry.action.slice(0, 80),
      targetType: entry.targetType.slice(0, 80),
      targetId: entry.targetId?.slice(0, 120),
      summary: entry.summary.slice(0, 500),
      ipHash: hashToken(requestIp(request)),
      userAgentHash: hashToken(request.headers.get('user-agent') ?? ''),
    });
  } catch {
    // Do not leak request metadata or interrupt an already completed admin action.
    console.error('Administrator audit event could not be persisted.', { action: entry.action });
  }
}
