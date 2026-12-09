import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireUser } from '@/lib/auth/session';
import { CourseProgress } from '@/lib/db/models/courses';
import { ExamAttempt, ExamQuestion, ExamSubmissionLock } from '@/lib/db/models/exams';
import { ensureCertificateForCompletion } from '@/lib/certificates/service';
import { getPublishedCourseTree, progressStats, requireCourseAccess } from '@/lib/learning/service';
import { errorResponse, HttpError, readJson, sameOrigin } from '@/lib/http';
import { rateLimit } from '@/lib/auth/rate-limit';

const submitSchema = z.object({
  answers: z.array(z.object({
    questionId: z.string().regex(/^[a-f\d]{24}$/i),
    selectedIndex: z.number().int().min(0).max(5).optional(),
    textAnswer: z.string().trim().max(10000).optional(),
  })).min(1),
});

export async function GET(_: Request, context: { params: Promise<{ courseId: string }> }) {
  try {
    const user = await requireUser();
    const { courseId } = await context.params;
    await rateLimit('exam:' + user._id + ':' + courseId, 20);
    const course = await requireCourseAccess(user._id, courseId, user.role === 'admin');
    if (!course.examEnabled) throw new HttpError(404, 'Exam is not enabled.');
    const tree = await getPublishedCourseTree(course._id);
    const progress = await CourseProgress.findOne({ userId: user._id, courseId: course._id });
    const stats = progressStats(tree.lessons, progress?.completedLessonIds ?? []);
    if (stats.percentage < 100) throw new HttpError(403, 'Complete all required course lessons before taking the exam.');

    const latest = await ExamAttempt.findOne({ userId: user._id, courseId: course._id }).sort({ submittedAt: -1 });
    const pendingReview = latest?.status === 'pending_review';
    const canAttempt = !latest?.passed && !pendingReview && !(latest?.nextAttemptAt && latest.nextAttemptAt > new Date());
    const questions = canAttempt
      ? await ExamQuestion.find({ courseId: course._id, published: true }).sort({ order: 1, createdAt: 1 }).lean()
      : [];

    if (canAttempt && !questions.length) throw new HttpError(409, 'This exam has no published questions yet.');
    return NextResponse.json({
      passPercent: course.examPassPercent ?? 70,
      retakeDays: course.examRetakeDays ?? 15,
      passed: Boolean(latest?.passed),
      pendingReview,
      latestScore: latest?.status === 'graded' ? latest.scorePercent : null,
      feedback: latest?.feedback ?? null,
      nextAttemptAt: latest?.nextAttemptAt ?? null,
      questions: questions.map(q => ({
        id: String(q._id),
        question: q.question,
        questionType: q.questionType ?? 'qcm',
        points: q.points ?? 1,
        options: q.questionType === 'written' || q.questionType === 'case' ? [] : q.options,
      })),
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) { return errorResponse(error); }
}

export async function POST(request: Request, context: { params: Promise<{ courseId: string }> }) {
  try {
    sameOrigin(request);
    const user = await requireUser();
    const { courseId } = await context.params;
    await rateLimit('exam-submit:' + user._id + ':' + courseId, 5);
    const course = await requireCourseAccess(user._id, courseId, user.role === 'admin');
    if (!course.examEnabled) throw new HttpError(404, 'Exam is not enabled.');

    const tree = await getPublishedCourseTree(course._id);
    const progress = await CourseProgress.findOne({ userId: user._id, courseId: course._id });
    const stats = progressStats(tree.lessons, progress?.completedLessonIds ?? []);
    if (stats.percentage < 100) throw new HttpError(403, 'Complete the course before taking the exam.');

    const latest = await ExamAttempt.findOne({ userId: user._id, courseId: course._id }).sort({ submittedAt: -1 });
    if (latest?.passed) throw new HttpError(409, 'You already passed this exam.');
    if (latest?.status === 'pending_review') throw new HttpError(409, 'Your written assessment is awaiting Ayat’s review.');
    if (latest?.nextAttemptAt && latest.nextAttemptAt > new Date()) throw new HttpError(429, 'Your retake is not available yet.');

    const input = submitSchema.parse(await readJson(request));
    const questions = await ExamQuestion.find({ courseId: course._id, published: true }).sort({ order: 1, createdAt: 1 });
    if (!questions.length) throw new HttpError(409, 'This exam has no published questions yet.');

    const answerMap = new Map(input.answers.map(answer => [answer.questionId, answer]));
    if (answerMap.size !== questions.length || questions.some(question => !answerMap.has(String(question._id)))) {
      throw new HttpError(400, 'Answer every exam question exactly once.');
    }

    let autoPoints = 0;
    let totalPoints = 0;
    let requiresManualReview = false;
    const answers = questions.map(question => {
      const answer = answerMap.get(String(question._id))!;
      const type = question.questionType ?? 'qcm';
      const points = question.points ?? 1;
      totalPoints += points;

      if (type === 'qcm') {
        if (answer.selectedIndex == null || answer.selectedIndex >= question.options.length || answer.textAnswer) {
          throw new HttpError(400, 'Select one valid answer for every QCM question.');
        }
        if (answer.selectedIndex === question.correctIndex) autoPoints += points;
        return { questionId: question._id, selectedIndex: answer.selectedIndex };
      }

      const textAnswer = answer.textAnswer?.trim() ?? '';
      if (textAnswer.length < 20 || answer.selectedIndex != null) {
        throw new HttpError(400, 'Written and case-study answers must contain at least 20 characters.');
      }
      requiresManualReview = true;
      return { questionId: question._id, textAnswer };
    });

    const autoScorePercent = totalPoints ? Math.round((autoPoints / totalPoints) * 100) : 0;
    const pendingReview = requiresManualReview;
    const passPercent = course.examPassPercent ?? 70;
    const passed = !pendingReview && autoScorePercent >= passPercent;
    const retakeDays = course.examRetakeDays ?? 15;
    const nextAttemptAt = !pendingReview && !passed ? new Date(Date.now() + retakeDays * 24 * 60 * 60 * 1000) : undefined;

    await ExamSubmissionLock.init();
    const lockNow = new Date();
    try {
      await ExamSubmissionLock.findOneAndUpdate(
        { userId: user._id, courseId: course._id, expiresAt: { $lte: lockNow } },
        { $set: { expiresAt: new Date(lockNow.getTime() + 120_000) } },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      );
    } catch (error) {
      if ((error as { code?: number }).code === 11000) {
        throw new HttpError(429, 'An assessment submission is already being processed. Please wait.');
      }
      throw error;
    }

    try {
      const latestAfterLock = await ExamAttempt.findOne({ userId: user._id, courseId: course._id }).sort({ submittedAt: -1 });
      if (latestAfterLock?.passed) throw new HttpError(409, 'You already passed this exam.');
      if (latestAfterLock?.status === 'pending_review') throw new HttpError(409, 'Your written assessment is awaiting Ayat’s review.');
      if (latestAfterLock?.nextAttemptAt && latestAfterLock.nextAttemptAt > new Date()) throw new HttpError(429, 'Your retake is not available yet.');

      await ExamAttempt.create({
        userId: user._id,
        courseId: course._id,
        answers,
        autoPoints,
        totalPoints: Math.max(totalPoints, 1),
        scorePercent: autoScorePercent,
        passed,
        status: pendingReview ? 'pending_review' : 'graded',
        nextAttemptAt,
      });
    } finally {
      await ExamSubmissionLock.deleteOne({ userId: user._id, courseId: course._id });
    }

    let certificateId: string | null = null;
    if (passed) {
      const certificate = await ensureCertificateForCompletion(user._id, course._id);
      certificateId = certificate?.certificateId ?? null;
    }
    return NextResponse.json({
      passed,
      pendingReview,
      scorePercent: pendingReview ? null : autoScorePercent,
      passPercent,
      nextAttemptAt: nextAttemptAt ?? null,
      certificateId,
    });
  } catch (error) { return errorResponse(error); }
}
