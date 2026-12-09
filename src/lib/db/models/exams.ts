import { Schema, model, models, type InferSchemaType, type Model } from 'mongoose';

const ref = (name: string) => ({ type: Schema.Types.ObjectId, ref: name, required: true, index: true });

const examQuestionSchema = new Schema({
  courseId: ref('Course'),
  question: { type: String, required: true, trim: true },
  questionType: { type: String, enum: ['qcm', 'written', 'case'], default: 'qcm', required: true },
  options: { type: [String], default: [] },
  correctIndex: { type: Number, min: 0, max: 5 },
  rubric: { type: String, trim: true, maxlength: 5000 },
  points: { type: Number, min: 1, max: 100, default: 1 },
  order: { type: Number, default: 0 },
  published: { type: Boolean, default: true },
}, { timestamps: true });
examQuestionSchema.index({ courseId: 1, order: 1 });

export const ExamQuestion = (models.ExamQuestion as Model<InferSchemaType<typeof examQuestionSchema>>) || model('ExamQuestion', examQuestionSchema);

const examAttemptSchema = new Schema({
  userId: ref('User'),
  courseId: ref('Course'),
  answers: [{
    questionId: { type: Schema.Types.ObjectId, ref: 'ExamQuestion', required: true },
    selectedIndex: { type: Number, min: 0, max: 5 },
    textAnswer: { type: String, trim: true, maxlength: 10000 },
    awardedPoints: { type: Number, min: 0, max: 100 },
  }],
  autoPoints: { type: Number, min: 0, default: 0 },
  totalPoints: { type: Number, min: 1, default: 1 },
  scorePercent: { type: Number, required: true, min: 0, max: 100 },
  passed: { type: Boolean, required: true },
  status: { type: String, enum: ['pending_review', 'graded'], default: 'graded', index: true },
  feedback: { type: String, trim: true, maxlength: 5000 },
  gradedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  gradedAt: Date,
  submittedAt: { type: Date, default: Date.now, required: true },
  nextAttemptAt: Date,
}, { timestamps: true });
examAttemptSchema.index({ userId: 1, courseId: 1, submittedAt: -1 });
examAttemptSchema.index({ courseId: 1, status: 1, submittedAt: -1 });

export const ExamAttempt = (models.ExamAttempt as Model<InferSchemaType<typeof examAttemptSchema>>) || model('ExamAttempt', examAttemptSchema);


const examSubmissionLockSchema = new Schema({
  userId: ref('User'),
  courseId: ref('Course'),
  expiresAt: { type: Date, required: true },
}, { timestamps: true });
examSubmissionLockSchema.index({ userId: 1, courseId: 1 }, { unique: true });
examSubmissionLockSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const ExamSubmissionLock = (models.ExamSubmissionLock as Model<InferSchemaType<typeof examSubmissionLockSchema>>)
  || model('ExamSubmissionLock', examSubmissionLockSchema);
