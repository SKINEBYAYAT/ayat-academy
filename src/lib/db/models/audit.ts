import { Schema, model, models, type InferSchemaType, type Model } from 'mongoose';

const adminAuditSchema = new Schema({
  adminUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  action: { type: String, required: true, maxlength: 80 },
  targetType: { type: String, required: true, maxlength: 80 },
  targetId: { type: String, maxlength: 120 },
  summary: { type: String, required: true, maxlength: 500 },
  ipHash: { type: String, required: true, select: false },
  userAgentHash: { type: String, required: true, select: false },
}, { timestamps: { createdAt: true, updatedAt: false } });

adminAuditSchema.index({ createdAt: -1 });
adminAuditSchema.index({ targetType: 1, targetId: 1, createdAt: -1 });

export const AdminAuditLog = (models.AdminAuditLog as Model<InferSchemaType<typeof adminAuditSchema>>)
  || model('AdminAuditLog', adminAuditSchema);
