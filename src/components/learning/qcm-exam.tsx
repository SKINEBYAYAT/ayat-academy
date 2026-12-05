'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

type Question = {
  id: string;
  question: string;
  questionType: 'qcm' | 'written' | 'case';
  points: number;
  options: string[];
};
type ExamData = {
  passPercent: number;
  retakeDays: number;
  passed: boolean;
  pendingReview: boolean;
  latestScore: number | null;
  feedback: string | null;
  nextAttemptAt: string | null;
  questions: Question[];
};
type Answer = { selectedIndex?: number; textAnswer?: string };
type ExamResult = {
  passed: boolean;
  pendingReview: boolean;
  scorePercent: number | null;
  passPercent: number;
  nextAttemptAt: string | null;
  certificateId: string | null;
};

export function QcmExam({ courseId }: { courseId: string }) {
  const router = useRouter();
  const [data, setData] = useState<ExamData | null>(null);
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [error, setError] = useState('');
  const [result, setResult] = useState<ExamResult | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch('/api/learning/courses/' + courseId + '/exam', { cache: 'no-store' })
      .then(async response => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? 'Unable to load exam.');
        setData(body);
      })
      .catch(err => setError(err.message));
  }, [courseId]);

  async function submit() {
    if (!data || busy) return;
    const complete = data.questions.every(question => {
      const answer = answers[question.id];
      return question.questionType === 'qcm'
        ? answer?.selectedIndex != null
        : (answer?.textAnswer?.trim().length ?? 0) >= 20;
    });
    if (!complete) {
      setError('Answer every question. Written and case-study responses need at least 20 characters.');
      return;
    }

    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/learning/courses/' + courseId + '/exam', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          answers: data.questions.map(question => ({
            questionId: question.id,
            ...(question.questionType === 'qcm'
              ? { selectedIndex: answers[question.id].selectedIndex }
              : { textAnswer: answers[question.id].textAnswer }),
          })),
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? 'Unable to submit assessment.');
      setResult(body);
      if (body.passed && body.certificateId) {
        window.setTimeout(() => router.push('/certificate/' + body.certificateId + '?completed=1'), 1800);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit assessment.');
    } finally {
      setBusy(false);
    }
  }

  if (error && !data) return <div className="panel"><p className="error-text">{error}</p></div>;
  if (!data) return <div className="panel"><p>Loading final assessment…</p></div>;
  if ((data.pendingReview || result?.pendingReview) && !result?.passed) {
    return <div className="panel"><span className="eyebrow">Submitted</span><h2>Awaiting Ayat’s review</h2><p>Your written answers and case-study reasoning have been submitted. Ayat will review them against the course rubric before your result and certificate are finalized.</p></div>;
  }
  if (data.passed && !result) return <div className="panel"><h2>Assessment passed</h2><p>You have already passed this final assessment.</p>{data.feedback && <p>{data.feedback}</p>}</div>;
  const locked = data.nextAttemptAt && new Date(data.nextAttemptAt) > new Date();
  if (locked && !result) return <div className="panel"><h2>Retake locked</h2>{data.latestScore != null && <p>Your previous result: {data.latestScore}%.</p>}<p>Your next attempt is available on {new Date(data.nextAttemptAt!).toLocaleDateString()}.</p>{data.feedback && <p>{data.feedback}</p>}</div>;

  return <div className="exam-shell">
    <div className="panel">
      <span className="eyebrow">Final assessment</span>
      <h2>Knowledge, reasoning and practical judgment</h2>
      <p>You need {data.passPercent}% to pass. QCM answers are auto-graded. Written answers and practical case studies are reviewed by Ayat. If you fail, the next attempt opens after {data.retakeDays} days.</p>
    </div>
    {result ? <div className="panel">
      <h2>{result.passed ? 'Passed ✓' : 'Not passed yet'}</h2>
      {result.scorePercent != null && <p>Your score: <strong>{result.scorePercent}%</strong> · Required: {result.passPercent}%.</p>}
      {!result.passed && result.nextAttemptAt && <p>Your next attempt opens on {new Date(result.nextAttemptAt).toLocaleDateString()}.</p>}
    </div> : <>
      {data.questions.map((question, index) => <section className="panel" key={question.id}>
        <div className="status-row"><span className="eyebrow">{question.questionType === 'case' ? 'Practical case study' : question.questionType === 'written' ? 'Written response' : 'QCM'}</span><small>{question.points} points</small></div>
        <h3>{index + 1}. {question.question}</h3>
        {question.questionType === 'qcm'
          ? <div className="exam-options">{question.options.map((option, optionIndex) => <label className="checkbox" key={optionIndex}><input type="radio" name={question.id} checked={answers[question.id]?.selectedIndex === optionIndex} onChange={() => setAnswers(current => ({ ...current, [question.id]: { selectedIndex: optionIndex } }))} /><span>{option}</span></label>)}</div>
          : <label className="field">Your answer<textarea rows={6} minLength={20} maxLength={10000} value={answers[question.id]?.textAnswer ?? ''} onChange={event => setAnswers(current => ({ ...current, [question.id]: { textAnswer: event.target.value } }))} placeholder="Explain your reasoning clearly. Include safety considerations and the practical steps you would take." /></label>}
      </section>)}
      {error && <p className="error-text" role="alert">{error}</p>}
      <button className="button" disabled={busy} onClick={submit}>{busy ? 'Submitting…' : 'Submit final assessment'}</button>
    </>}
  </div>;
}
