import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { requirePageUser } from '@/lib/auth/session';
import { CourseProgress } from '@/lib/db/models/courses';
import { getPublishedCourseTree, progressStats, requireCourseAccessBySlug } from '@/lib/learning/service';
import { HttpError } from '@/lib/http';
import { QcmExam } from '@/components/learning/qcm-exam';

export const dynamic = 'force-dynamic';

type PageUser = Awaited<ReturnType<typeof requirePageUser>>;

async function loadExamData(user: PageUser, slug: string) {
  try {
    const course = await requireCourseAccessBySlug(user._id, slug, user.role === 'admin');
    if (!course.examEnabled) return { kind: 'not-found' as const };
    const tree = await getPublishedCourseTree(course._id);
    const progress = await CourseProgress.findOne({ userId: user._id, courseId: course._id });
    const stats = progressStats(tree.lessons, progress?.completedLessonIds ?? []);
    if (stats.percentage < 100) return { kind: 'redirect' as const };
    return { kind: 'data' as const, course };
  } catch (error) {
    return { kind: 'error' as const, error };
  }
}

export default async function ExamPage({ params }: { params: Promise<{ slug: string }> }) {
  const user = await requirePageUser();
  const { slug } = await params;
  const result = await loadExamData(user, slug);

  if (result.kind === 'error') {
    if (result.error instanceof HttpError && result.error.status === 403) redirect('/dashboard');
    if (result.error instanceof HttpError && result.error.status === 404) notFound();
    throw result.error;
  }
  if (result.kind === 'not-found') notFound();
  if (result.kind === 'redirect') redirect('/dashboard');

  const { course } = result;
  return <main className="page-shell narrow">
    <Link className="text-link" href="/dashboard">← My courses</Link>
    <div className="page-heading"><span className="eyebrow">{course.title}</span><h1>Final assessment</h1><p>Complete the QCM and written case assessment to finish the course and unlock your certificate.</p></div>
    <QcmExam courseId={String(course._id)} />
  </main>;
}
