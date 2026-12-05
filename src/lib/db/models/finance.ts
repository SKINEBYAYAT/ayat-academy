import { Schema, model, models, type InferSchemaType, type Model } from 'mongoose';

const financeEntrySchema = new Schema({
  entryType: { type: String, enum: ['expense', 'payout'], required: true, index: true },
  bucket: { type: String, enum: ['marwan', 'growth_fund', 'ayat'], required: true, index: true },
  amountMinor: { type: Number, required: true, min: 1 },
  currency: { type: String, required: true, uppercase: true, minlength: 3, maxlength: 3, index: true },
  description: { type: String, required: true, trim: true, maxlength: 300 },
  reference: { type: String, trim: true, maxlength: 160 },
  createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
}, { timestamps: true });

financeEntrySchema.index({ currency: 1, createdAt: -1 });
export const FinanceEntry = (models.FinanceEntry as Model<InferSchemaType<typeof financeEntrySchema>>)
  || model('FinanceEntry', financeEntrySchema);


const financeMutationLockSchema = new Schema({
  currency: { type: String, required: true },
  bucket: { type: String, enum: ['marwan', 'growth_fund', 'ayat'], required: true },
  expiresAt: { type: Date, required: true },
}, { timestamps: true });
financeMutationLockSchema.index({ currency: 1, bucket: 1 }, { unique: true });
financeMutationLockSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const FinanceMutationLock = (models.FinanceMutationLock as Model<InferSchemaType<typeof financeMutationLockSchema>>)
  || model('FinanceMutationLock', financeMutationLockSchema);
