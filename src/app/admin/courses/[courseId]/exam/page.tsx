import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requirePageUser } from '@/lib/auth/session';
import { Course } from '@/lib/db/models/courses';
import { ExamAttempt, ExamQuestion } from '@/lib/db/models/exams';
import { ExamBuilder } from '@/components/admin/exam-builder';
import { ExamAttemptsReview } from '@/components/admin/exam-attempts-review';

export const dynamic = 'force-dynamic';
export default async function AdminExamPage({ params }: { params: Promise<{ courseId: string }> }) {
  await requirePageUser(true);
  const { courseId } = await params;
  const course = await Course.findById(courseId).lean();
  if (!course) notFound();
  const [questions, attempts] = await Promise.all([
    ExamQuestion.find({ courseId }).sort({ order: 1, createdAt: 1 }).lean(),
    ExamAttempt.find({ courseId, status: 'pending_review' }).sort({ submittedAt: 1 }).limit(100)
      .populate('userId', 'fullName email')
      .populate('answers.questionId', 'question questionType rubric points')
      .lean(),
  ]);
  return <section className="admin-page">
    <div className="admin-page-head"><div><span className="eyebrow">Courses / {course.title} / Exam</span><h1>Final assessment</h1><p>Students unlock this assessment after completing all required lessons. QCM questions are auto-graded; written answers and case studies require Ayat’s review.</p></div><Link className="button secondary" href={'/admin/courses/'+courseId+'/content'}>Course content</Link></div>
    <ExamBuilder courseId={courseId} initialEnabled={Boolean(course.examEnabled)} initialPassPercent={course.examPassPercent ?? 70} initialRetakeDays={course.examRetakeDays ?? 15} initialQuestions={JSON.parse(JSON.stringify(questions))} />
    <ExamAttemptsReview courseId={courseId} attempts={JSON.parse(JSON.stringify(attempts))} />
  </section>;
}
