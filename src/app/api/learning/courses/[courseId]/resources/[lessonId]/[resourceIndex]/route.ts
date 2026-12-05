import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/session';
import { CourseProgress, Lesson } from '@/lib/db/models/courses';
import { requireCourseAccess, getPublishedCourseTree, isLessonAccessible } from '@/lib/learning/service';
import { blobUrlFromRef } from '@/lib/media/storage';
import { resolvePrivateAsset } from '@/lib/learning/assets';
import { rateLimit } from '@/lib/auth/rate-limit';
import { errorResponse, HttpError } from '@/lib/http';

export const runtime = 'nodejs';

export async function GET(
  request: Request,
  context: { params: Promise<{ courseId: string; lessonId: string; resourceIndex: string }> },
) {
  try {
    const user = await requireUser();
    const { courseId, lessonId, resourceIndex } = await context.params;
    await rateLimit('resource:' + user._id + ':' + courseId, 300);
    const course = await requireCourseAccess(user._id, courseId, user.role === 'admin');

    if (!/^[a-f\d]{24}$/i.test(lessonId)) throw new HttpError(404, 'Resource not found.');
    const index = Number(resourceIndex);
    if (!Number.isSafeInteger(index) || index < 0 || index > 99) throw new HttpError(404, 'Resource not found.');

    if (user.role !== 'admin') {
      const [tree, progress] = await Promise.all([
        getPublishedCourseTree(course._id),
        CourseProgress.findOne({ userId: user._id, courseId: course._id }),
      ]);
      if (!isLessonAccessible(tree.lessons, progress?.completedLessonIds ?? [], lessonId)) {
        throw new HttpError(403, 'Complete the earlier required lessons before opening this resource.');
      }
    }

    const lesson = await Lesson.findOne({ _id: lessonId, courseId: course._id, published: true })
      .select('+resources.privateAssetId')
      .lean();
    const resource = lesson?.resources?.[index];
    if (!resource?.privateAssetId) throw new HttpError(404, 'Resource not found.');

    const blobUrl = blobUrlFromRef(resource.privateAssetId);
    if (!blobUrl) {
      const localPath = resolvePrivateAsset(resource.privateAssetId);
      if (process.env.NODE_ENV !== 'production' && localPath?.startsWith('/uploads/')) {
        return NextResponse.redirect(new URL(localPath, request.url));
      }
      throw new HttpError(404, 'Resource not found.');
    }

    const upstream = await fetch(blobUrl, { cache: 'no-store', redirect: 'error' });
    if (!upstream.ok || !upstream.body) throw new HttpError(502, 'Unable to retrieve this course resource.');

    const filename = (resource.title || 'course-resource')
      .replace(/[\r\n"]/g, '_')
      .replace(/[^\p{L}\p{N}._ -]/gu, '_')
      .slice(0, 120) || 'course-resource';
    const headers = new Headers({
      'Content-Type': upstream.headers.get('content-type') || 'application/octet-stream',
      'Content-Disposition': "attachment; filename=\"" + filename.replace(/["\\]/g, '_') + "\"; filename*=UTF-8''" + encodeURIComponent(filename),
      'Cache-Control': 'private, no-store, max-age=0',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    });
    const length = upstream.headers.get('content-length');
    if (length) headers.set('Content-Length', length);
    return new NextResponse(upstream.body, { status: 200, headers });
  } catch (error) {
    return errorResponse(error);
  }
}
