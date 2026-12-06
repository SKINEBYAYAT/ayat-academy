import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireUser } from '@/lib/auth/session';
import { Course } from '@/lib/db/models/courses';
import { ExamAttempt, ExamQuestion } from '@/lib/db/models/exams';
import { ensureCertificateForCompletion } from '@/lib/certificates/service';
import { auditAdminAction } from '@/lib/audit/admin';
import { rateLimit } from '@/lib/auth/rate-limit';
import { errorResponse, HttpError, readJson, sameOrigin } from '@/lib/http';

const schema = z.object({
  scores: z.array(z.object({
    questionId: z.string().regex(/^[a-f\d]{24}$/i),
    awardedPoints: z.number().int().min(0).max(100),
  })).min(1),
  feedback: z.string().trim().max(5000).optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ courseId: string; attemptId: string }> },
) {
  try {
    sameOrigin(request);
    const admin = await requireUser(true);
    await rateLimit('exam-grade:' + admin._id, 100);
    const { courseId, attemptId } = await context.params;
    const input = schema.parse(await readJson(request));
    const [course, attempt] = await Promise.all([
      Course.findById(courseId),
      ExamAttempt.findOne({ _id: attemptId, courseId, status: 'pending_review' }),
    ]);
    if (!course) throw new HttpError(404, 'Course not found.');
    if (!attempt) throw new HttpError(404, 'Pending written assessment not found.');

    const questions = await ExamQuestion.find({
      _id: { $in: attempt.answers.map(answer => answer.questionId) },
      courseId,
    }).lean();
    const manualQuestions = questions.filter(question => (question.questionType ?? 'qcm') !== 'qcm');
    const scoreMap = new Map(input.scores.map(score => [score.questionId, score.awardedPoints]));
    if (scoreMap.size !== manualQuestions.length || manualQuestions.some(question => !scoreMap.has(String(question._id)))) {
      throw new HttpError(400, 'Grade every written and case-study answer exactly once.');
    }

    const questionMap = new Map(questions.map(question => [String(question._id), question]));
    let manualPoints = 0;
    for (const answer of attempt.answers) {
      const question = questionMap.get(String(answer.questionId));
      if (!question) throw new HttpError(409, 'An exam question was removed after this assessment was submitted.');
      if ((question.questionType ?? 'qcm') === 'qcm') continue;
      const awarded = scoreMap.get(String(question._id));
      if (awarded == null || awarded > (question.points ?? 1)) {
        throw new HttpError(400, 'Awarded points cannot exceed the question maximum.');
      }
      answer.awardedPoints = awarded;
      manualPoints += awarded;
    }

    const totalPoints = Math.max(attempt.totalPoints ?? 1, 1);
    const scorePercent = Math.round(((attempt.autoPoints ?? 0) + manualPoints) / totalPoints * 100);
    const passed = scorePercent >= (course.examPassPercent ?? 70);
    const nextAttemptAt = passed ? undefined : new Date(Date.now() + (course.examRetakeDays ?? 15) * 24 * 60 * 60 * 1000);

    const update: Record<string, unknown> = { $set: {
      answers: attempt.answers,
      status: 'graded',
      scorePercent: Math.min(100, scorePercent),
      passed,
      feedback: input.feedback,
      gradedBy: admin._id,
      gradedAt: new Date(),
    } };
    if (nextAttemptAt) (update.$set as Record<string, unknown>).nextAttemptAt = nextAttemptAt;
    else update.$unset = { nextAttemptAt: 1 };
    const graded = await ExamAttempt.updateOne({ _id: attempt._id, status: 'pending_review' }, update);
    if (graded.modifiedCount !== 1) throw new HttpError(409, 'This assessment has already been graded by another administrator.');

    let certificateId: string | null = null;
    if (passed) {
      const certificate = await ensureCertificateForCompletion(attempt.userId, course._id);
      certificateId = certificate?.certificateId ?? null;
    }

    await auditAdminAction(admin, request, {
      action: 'exam.attempt.graded',
      targetType: 'exam-attempt',
      targetId: attemptId,
      summary: 'Graded written assessment: ' + scorePercent + '% (' + (passed ? 'passed' : 'not passed') + ')',
    });

    return NextResponse.json({ scorePercent, passed, nextAttemptAt: nextAttemptAt ?? null, certificateId });
  } catch (error) {
    return errorResponse(error);
  }
}
