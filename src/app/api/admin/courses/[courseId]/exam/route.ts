import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireUser } from '@/lib/auth/session';
import { Course } from '@/lib/db/models/courses';
import { ExamAttempt, ExamQuestion } from '@/lib/db/models/exams';
import { errorResponse, HttpError, readJson, sameOrigin } from '@/lib/http';
import { auditAdminAction } from '@/lib/audit/admin';

const settingsSchema = z.object({ action: z.literal('settings'), enabled: z.boolean(), passPercent: z.number().int().min(1).max(100).default(70), retakeDays: z.number().int().min(0).max(365).default(15) });
const createSchema = z.object({ action: z.literal('create'), question: z.string().trim().min(3).max(1000), questionType: z.enum(['qcm','written','case']).default('qcm'), options: z.array(z.string().trim().min(1).max(500)).max(6).default([]), correctIndex: z.number().int().min(0).max(5).optional(), rubric: z.string().trim().min(10).max(5000).optional(), points: z.number().int().min(1).max(100).default(1), published: z.boolean().default(true) });
const deleteSchema = z.object({ action: z.literal('delete'), id: z.string().regex(/^[a-f\d]{24}$/i) });
const inputSchema = z.discriminatedUnion('action', [settingsSchema, createSchema, deleteSchema]);

export async function GET(_: Request, context: { params: Promise<{ courseId: string }> }) {
  try {
    await requireUser(true);
    const { courseId } = await context.params;
    const course = await Course.findById(courseId).select('title examEnabled examPassPercent examRetakeDays').lean();
    if (!course) throw new HttpError(404, 'Course not found.');
    const [questions, attempts] = await Promise.all([
      ExamQuestion.find({ courseId }).sort({ order: 1, createdAt: 1 }).lean(),
      ExamAttempt.find({ courseId, status: 'pending_review' }).sort({ submittedAt: 1 }).limit(100)
        .populate('userId', 'fullName email')
        .populate('answers.questionId', 'question questionType rubric points')
        .lean(),
    ]);
    return NextResponse.json({ course, questions, attempts }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) { return errorResponse(error); }
}

export async function POST(request: Request, context: { params: Promise<{ courseId: string }> }) {
  try {
    sameOrigin(request); const admin = await requireUser(true);
    const { courseId } = await context.params;
    const course = await Course.findById(courseId);
    if (!course) throw new HttpError(404, 'Course not found.');
    const input = inputSchema.parse(await readJson(request));
    if (input.action === 'settings') {
      course.examEnabled = input.enabled; course.examPassPercent = input.passPercent; course.examRetakeDays = input.retakeDays;
      await course.save();
      await auditAdminAction(admin, request, { action: 'exam.settings.updated', targetType: 'course-exam', targetId: courseId, summary: 'Updated final exam settings' });
      return NextResponse.json({ message: 'Exam settings saved.' });
    }
    if (input.action === 'create') {
      if (input.questionType === 'qcm') {
        if (input.options.length < 2 || input.correctIndex == null || input.correctIndex >= input.options.length) throw new HttpError(400, 'QCM questions need at least two options and a valid correct answer.');
      } else if (!input.rubric) {
        throw new HttpError(400, 'Written and case-study questions need a grading rubric for Ayat.');
      }
      const count = await ExamQuestion.countDocuments({ courseId });
      const question = await ExamQuestion.create({ courseId, question: input.question, questionType: input.questionType, options: input.options, correctIndex: input.correctIndex, rubric: input.rubric, points: input.points, published: input.published, order: count });
      await auditAdminAction(admin, request, { action: 'exam.question.created', targetType: 'exam-question', targetId: String(question._id), summary: 'Created an exam question' });
      return NextResponse.json({ question }, { status: 201 });
    }
    const deleted = await ExamQuestion.findOneAndDelete({ _id: input.id, courseId });
    if (!deleted) throw new HttpError(404, 'Question not found.');
    await auditAdminAction(admin, request, { action: 'exam.question.deleted', targetType: 'exam-question', targetId: input.id, summary: 'Deleted an exam question' });
    return NextResponse.json({ message: 'Question deleted.' });
  } catch (error) { return errorResponse(error); }
}
