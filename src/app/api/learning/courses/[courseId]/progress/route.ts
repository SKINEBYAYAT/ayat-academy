import { NextResponse } from 'next/server';
import { z } from 'zod';
import mongoose from 'mongoose';
import { requireUser } from '@/lib/auth/session';
import { CourseProgress } from '@/lib/db/models/courses';
import { getPublishedCourseTree, isLessonAccessible, isVideoCompletionEligible, progressStats, requireCourseAccess } from '@/lib/learning/service';
import { errorResponse, HttpError, readJson, sameOrigin } from '@/lib/http';
import { ensureCertificateForCompletion } from '@/lib/certificates/service';
import { rateLimit } from '@/lib/auth/rate-limit';

const schema = z.object({
  currentLessonId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
  completedLessonId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
  videoPositionSeconds: z.number().min(0).max(10_000_000).optional(),
});

export async function PATCH(request: Request, context: { params: Promise<{ courseId: string }> }) {
  try {
    sameOrigin(request);
    const user = await requireUser();
    const { courseId } = await context.params;
    await rateLimit(`progress:${user._id}:${courseId}`, 900);
    const course = await requireCourseAccess(user._id, courseId, user.role === 'admin');
    const input = schema.parse(await readJson(request));

    const lessonId = input.currentLessonId ?? input.completedLessonId;
    if (!lessonId) throw new HttpError(400, 'A lesson is required.');
    if (input.currentLessonId && input.completedLessonId && input.currentLessonId !== input.completedLessonId) {
      throw new HttpError(400, 'You can only complete the lesson currently being updated.');
    }

    const tree = await getPublishedCourseTree(course._id);
    const lessonIndex = tree.lessons.findIndex(item => String(item._id) === lessonId);
    if (lessonIndex < 0) throw new HttpError(404, 'Lesson not found.');

    const lesson = tree.lessons[lessonIndex];
    const existingProgress = await CourseProgress.findOne({ userId: user._id, courseId: course._id });
    const previouslyCompleted = new Set((existingProgress?.completedLessonIds ?? []).map(String));

    // Repair any out-of-order completion records created before server-side lesson gating.
    // Required lessons must form a contiguous completed prefix; later lessons cannot be
    // completed until every earlier required lesson is complete.
    const validCompletedIds: mongoose.Types.ObjectId[] = [];
    let sequenceBlocked = false;
    for (const item of tree.lessons) {
      const id = String(item._id);
      if (item.required !== false) {
        if (previouslyCompleted.has(id) && !sequenceBlocked) validCompletedIds.push(new mongoose.Types.ObjectId(id));
        else if (!previouslyCompleted.has(id)) sequenceBlocked = true;
      } else if (!sequenceBlocked && previouslyCompleted.has(id)) {
        validCompletedIds.push(new mongoose.Types.ObjectId(id));
      }
    }
    const repairedCompleted = new Set(validCompletedIds.map(String));
    if (!isLessonAccessible(tree.lessons, [...repairedCompleted], lessonId)) {
      throw new HttpError(403, 'Complete the earlier required lessons before continuing.');
    }

    const now = new Date();
    const previousVideoPosition = Number(existingProgress?.videoPositions?.get(String(lesson._id)) ?? 0);
    const lastVideoUpdate = existingProgress?.videoPositionUpdatedAt?.get(String(lesson._id));
    let acceptedVideoPosition = previousVideoPosition;
    if (input.videoPositionSeconds != null) {
      const elapsedSeconds = lastVideoUpdate
        ? Math.max(0, (now.getTime() - new Date(lastVideoUpdate).getTime()) / 1000)
        : 20;
      const maxForwardPosition = previousVideoPosition + Math.max(20, Math.min(45, elapsedSeconds) * 1.5 + 5);
      if (input.videoPositionSeconds > maxForwardPosition) {
        throw new HttpError(429, 'Video progress cannot jump forward. Continue watching before marking this lesson complete.');
      }
      acceptedVideoPosition = Math.max(previousVideoPosition, Math.floor(input.videoPositionSeconds));
    }
    if (input.completedLessonId && !isVideoCompletionEligible(lesson, acceptedVideoPosition)) {
      throw new HttpError(403, 'Watch at least 80% of this lesson video before marking it complete.');
    }

    const update: Record<string, unknown> = {
      currentLessonId: lesson._id,
      lastAccessedAt: now,
    };
    if (input.completedLessonId && !repairedCompleted.has(input.completedLessonId)) {
      validCompletedIds.push(new mongoose.Types.ObjectId(input.completedLessonId));
    }
    if (input.videoPositionSeconds != null) {
      update['videoPositions.' + String(lesson._id)] = acceptedVideoPosition;
      update['videoPositionUpdatedAt.' + String(lesson._id)] = now;
    }
    const operations: Record<string, unknown> = { $set: { ...update, completedLessonIds: validCompletedIds } };

    const progress = await CourseProgress.findOneAndUpdate(
      { userId: user._id, courseId: course._id },
      operations,
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
    );

    const stats = progressStats(tree.lessons, progress.completedLessonIds ?? []);
    let certificateId: string | null = null;

    if (stats.lessonCount > 0 && stats.percentage === 100 && !progress.completedAt) {
      progress.completedAt = new Date();
      await progress.save();
    } else if (stats.percentage < 100 && progress.completedAt) {
      progress.completedAt = undefined;
      await progress.save();
    }

    if (stats.lessonCount > 0 && stats.percentage === 100 && !course.examEnabled) {
      const certificate = await ensureCertificateForCompletion(user._id, course._id);
      certificateId = certificate?.certificateId ?? null;
    }

    return NextResponse.json({
      progress: {
        currentLessonId: progress.currentLessonId ? String(progress.currentLessonId) : null,
        completedLessonIds: (progress.completedLessonIds ?? []).map(String),
        percentage: stats.percentage,
        completedAt: progress.completedAt ?? null,
        certificateId,
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
