'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';

type ManualAnswer = {
  questionId: { _id: string; question: string; questionType: string; rubric?: string; points?: number };
  textAnswer?: string;
  selectedIndex?: number;
  awardedPoints?: number;
};
type Attempt = {
  _id: string;
  userId: { fullName: string; email: string } | null;
  submittedAt: string;
  answers: ManualAnswer[];
  autoPoints: number;
  totalPoints: number;
};

function AttemptCard({ courseId, attempt }: { courseId: string; attempt: Attempt }) {
  const router = useRouter();
  const manualAnswers = attempt.answers.filter(answer => answer.questionId && (answer.questionId.questionType ?? 'qcm') !== 'qcm');
  const manualMaximum = manualAnswers.reduce((sum, answer) => sum + (answer.questionId.points ?? 1), 0);
  const qcmMaximum = Math.max(0, attempt.totalPoints - manualMaximum);
  const [scores, setScores] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const response = await fetch('/api/admin/courses/' + courseId + '/exam/attempts/' + attempt._id, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scores: manualAnswers.map(answer => ({
            questionId: answer.questionId._id,
            awardedPoints: Number(scores[answer.questionId._id]),
          })),
          feedback,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Unable to grade assessment.');
      setMessage('Graded: ' + result.scorePercent + '% · ' + (result.passed ? 'Passed' : 'Not passed'));
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to grade assessment.');
    } finally {
      setBusy(false);
    }
  }

  return <article className="panel" style={{ marginBottom: 14 }}>
    <div className="status-row">
      <strong>{attempt.userId?.fullName || 'Student'}</strong>
      <span>{attempt.userId?.email || ''}</span>
    </div>
    <p><small>Submitted {new Date(attempt.submittedAt).toLocaleString()} · Auto-graded QCM: {attempt.autoPoints}/{qcmMaximum} points</small></p>
    <form onSubmit={submit}>
      {manualAnswers.map((answer, index) => {
        const question = answer.questionId;
        return <section key={question._id} style={{ borderTop: '1px solid var(--line)', padding: '16px 0' }}>
          <span className="eyebrow">{question.questionType === 'case' ? 'Case study' : 'Written answer'} · {question.points ?? 1} points</span>
          <h3>{index + 1}. {question.question}</h3>
          <div className="panel" style={{ whiteSpace: 'pre-wrap', margin: '10px 0' }}>{answer.textAnswer || 'No written response supplied.'}</div>
          {question.rubric && <p><strong>Grading rubric:</strong> {question.rubric}</p>}
          <label className="field">Points awarded (0–{question.points ?? 1})
            <input type="number" min="0" max={question.points ?? 1} step="1" required value={scores[question._id] ?? ''} onChange={event => setScores(value => ({ ...value, [question._id]: event.target.value }))} />
          </label>
        </section>;
      })}
      <label className="field">Feedback for student (optional)
        <textarea rows={3} maxLength={5000} value={feedback} onChange={event => setFeedback(event.target.value)} />
      </label>
      {error && <p className="error-text" role="alert">{error}</p>}
      {message && <p className="save-state" role="status">{message}</p>}
      <button className="button" type="submit" disabled={busy}>{busy ? 'Saving grade…' : 'Submit grade'}</button>
    </form>
  </article>;
}

export function ExamAttemptsReview({ courseId, attempts }: { courseId: string; attempts: Attempt[] }) {
  return <section className="panel">
    <span className="eyebrow">Ayat review queue</span>
    <h2>Written and case-study submissions ({attempts.length})</h2>
    <p>Review the student&apos;s reasoning against the rubric. Written answers are not auto-approved by the system.</p>
    {attempts.length === 0 ? <p>No written assessments are waiting for review.</p> :
      attempts.map(attempt => <AttemptCard key={attempt._id} courseId={courseId} attempt={attempt} />)}
  </section>;
}
