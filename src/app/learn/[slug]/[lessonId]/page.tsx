import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { requirePageUser } from '@/lib/auth/session';
import { getCourseProgress, getPublishedCourseTree, progressStats, requireCourseAccessBySlug } from '@/lib/learning/service';
import { resolveVideoAsset } from '@/lib/learning/assets';
import { HttpError } from '@/lib/http';
import { MarkdownContent } from '@/components/learning/markdown-content';
import { ProgressControls } from '@/components/learning/progress-controls';
import { VideoPlayer } from '@/components/learning/video-player';

export const dynamic = 'force-dynamic';

type PageUser = Awaited<ReturnType<typeof requirePageUser>>;

async function loadLessonData(user: PageUser, slug: string, lessonId: string) {
  try {
    const course = await requireCourseAccessBySlug(user._id, slug, user.role === 'admin');
    const tree = await getPublishedCourseTree(course._id);
    const lessonIndex = tree.lessons.findIndex(lesson => String(lesson._id) === lessonId);
    if (lessonIndex < 0) return { kind: 'not-found' as const };

    const lesson = tree.lessons[lessonIndex];
    const progress = await getCourseProgress(user._id, course._id);
    const completedIds = new Set((progress?.completedLessonIds ?? []).map(String));
    const stats = progressStats(tree.lessons, progress?.completedLessonIds ?? []);
    if (user.role !== 'admin' && !progress?.completedAt) {
      const firstIncompleteRequired = tree.lessons.findIndex(item => item.required !== false && !completedIds.has(String(item._id)));
      if (firstIncompleteRequired >= 0 && lessonIndex > firstIncompleteRequired) {
        return { kind: 'redirect' as const, url: '/learn/' + course.slug + '/' + tree.lessons[firstIncompleteRequired]._id };
      }
    }
    return {
      kind: 'data' as const,
      data: {
        course,
        tree,
        lesson,
        progress,
        completedIds,
        stats,
        previous: lessonIndex > 0 ? tree.lessons[lessonIndex - 1] : null,
        next: lessonIndex < tree.lessons.length - 1 ? tree.lessons[lessonIndex + 1] : null,
        video: resolveVideoAsset(lesson.videoAssetId),
        position: Number(progress?.videoPositions?.get(String(lesson._id)) ?? 0),
      },
    };
  } catch (error) {
    return { kind: 'error' as const, error };
  }
}

export default async function LessonPage({ params }: { params: Promise<{ slug: string; lessonId: string }> }) {
  const user = await requirePageUser();
  const { slug, lessonId } = await params;
  const result = await loadLessonData(user, slug, lessonId);

  if (result.kind === 'error') {
    if (result.error instanceof HttpError && result.error.status === 403) redirect('/dashboard');
    if (result.error instanceof HttpError && result.error.status === 404) notFound();
    throw result.error;
  }
  if (result.kind === 'not-found') notFound();
  if (result.kind === 'redirect') redirect(result.url);

  const { course, tree, lesson, progress, completedIds, stats, previous, next, video, position } = result.data;

  return <div className="learning-shell">
    <aside className="learning-sidebar">
      <div className="learning-course-head">
        <Link className="text-link icon-link" href="/dashboard"><svg className="ui-icon" viewBox="0 0 16 16" aria-hidden="true" fill="none"><path d="M10.5 3.5 6 8l4.5 4.5M6.5 8H13" /></svg> My courses</Link>
        <h2>{course.title}</h2>
        <div className="learning-progress"><span>{stats.percentage}% complete</span><div><i style={{ width: stats.percentage + '%' }} /></div></div>
      </div>

      <nav className="learning-tree" aria-label="Course lessons">
        {tree.levels.map(level => {
          const sections = tree.sections.filter(section => String(section.levelId) === String(level._id));
          return <div className="learning-level" key={String(level._id)}>
            <strong>{level.title}</strong>
            {sections.map(section => {
              const lessons = tree.lessons.filter(item => String(item.sectionId) === String(section._id));
              return <div className="learning-section" key={String(section._id)}>
                <span>{section.title}</span>
                {lessons.map(item => {
                  const id = String(item._id);
                  return <Link className={id === lessonId ? 'learning-lesson active' : 'learning-lesson'} key={id} href={'/learn/' + course.slug + '/' + id}>
                    <b>{completedIds.has(id) ? '✓' : '•'}</b>
                    <span>{item.title}</span>
                  </Link>;
                })}
              </div>;
            })}
          </div>;
        })}
      </nav>
    </aside>

    <main className="lesson-stage">
      <div className="lesson-topline">
        <div><span className="eyebrow">{course.title}</span><h1>{lesson.title}</h1>{lesson.description && <p>{lesson.description}</p>}</div>
        <ProgressControls courseId={String(course._id)} lessonId={String(lesson._id)} completed={completedIds.has(String(lesson._id))} />
      </div>

      {video && <VideoPlayer
        src={video.type === 'url' ? video.src : undefined}
        playbackId={video.type === 'mux' ? video.playbackId : undefined}
        playbackToken={video.type === 'mux' ? video.playbackToken : undefined}
        courseId={String(course._id)}
        lessonId={String(lesson._id)}
        initialPosition={position}
        watermarkText={user.fullName}
      />}
      {lesson.content && <MarkdownContent content={lesson.content} />}

      {lesson.resources?.length ? <section className="student-resources"><span className="eyebrow">Resources</span><div>
        {lesson.resources.map((resource, index) => {
          const href = '/api/learning/courses/' + course._id + '/resources/' + lesson._id + '/' + index;
          return resource.privateAssetId ? <a className="resource-download icon-link" key={index} href={href}>{resource.title || 'Resource'} <svg className="ui-icon" viewBox="0 0 16 16" aria-hidden="true" fill="none"><path d="M6 4h6v6M12 4 5 11" /></svg></a> : null;
        })}
      </div></section> : null}

      <div className="lesson-navigation">
        {previous ? <Link className="button secondary" href={'/learn/' + course.slug + '/' + previous._id}><svg className="ui-icon" viewBox="0 0 16 16" aria-hidden="true" fill="none"><path d="M10.5 3.5 6 8l4.5 4.5M6.5 8H13" /></svg> Previous</Link> : <span />}
        {next
          ? (completedIds.has(String(lesson._id)) || Boolean(progress?.completedAt)
            ? <Link className="button" href={'/learn/' + course.slug + '/' + next._id}>Next lesson <svg className="ui-icon" viewBox="0 0 16 16" aria-hidden="true" fill="none"><path d="m5.5 3.5 4.5 4.5-4.5 4.5M3 8h6.5" /></svg></Link>
            : <span className="button secondary" aria-disabled="true">Complete this lesson to continue</span>)
          : (course.examEnabled && stats.percentage === 100
            ? <Link className="button" href={'/learn/' + course.slug + '/exam'}>Take final exam</Link>
            : <Link className="button secondary" href="/dashboard">Back to dashboard</Link>)}
      </div>
    </main>
  </div>;
}
