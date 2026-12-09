'use client';

import { useState, type FormEvent } from 'react';

type Question = {
  _id: string;
  question: string;
  questionType?: 'qcm' | 'written' | 'case';
  options: string[];
  correctIndex?: number;
  rubric?: string;
  points?: number;
  published: boolean;
};

export function ExamBuilder({
  courseId,
  initialEnabled,
  initialPassPercent,
  initialRetakeDays,
  initialQuestions,
}: {
  courseId: string;
  initialEnabled: boolean;
  initialPassPercent: number;
  initialRetakeDays: number;
  initialQuestions: Question[];
}) {
  const [questions, setQuestions] = useState(initialQuestions);
  const [enabled, setEnabled] = useState(initialEnabled);
  const [passPercent, setPassPercent] = useState(initialPassPercent);
  const [retakeDays, setRetakeDays] = useState(initialRetakeDays);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  async function send(payload: unknown) {
    const response = await fetch('/api/admin/courses/' + courseId + '/exam', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error ?? 'Unable to save.');
    return body;
  }

  async function saveSettings() {
    try {
      await send({ action: 'settings', enabled, passPercent, retakeDays });
      setMessage('Assessment settings saved.');
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save.');
    }
  }

  async function addQcmQuestion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const options = [0, 1, 2, 3].map(index => String(values.get('option' + index) ?? '').trim()).filter(Boolean);
    const correctIndex = Number(values.get('correctIndex') ?? 0);
    try {
      const body = await send({
        action: 'create',
        questionType: 'qcm',
        question: String(values.get('question') ?? ''),
        options,
        correctIndex,
        points: Number(values.get('points') ?? 1),
        published: true,
      });
      setQuestions(current => [...current, body.question]);
      form.reset();
      setMessage('QCM question added.');
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save.');
    }
  }

  async function addManualQuestion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    try {
      const body = await send({
        action: 'create',
        questionType: String(values.get('questionType')),
        question: String(values.get('question') ?? ''),
        rubric: String(values.get('rubric') ?? ''),
        points: Number(values.get('points') ?? 1),
        options: [],
        published: true,
      });
      setQuestions(current => [...current, body.question]);
      form.reset();
      setMessage('Written assessment question added.');
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save.');
    }
  }

  async function remove(id: string) {
    if (!confirm('Delete this exam question?')) return;
    try {
      await send({ action: 'delete', id });
      setQuestions(current => current.filter(question => question._id !== id));
      setMessage('Question deleted.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete.');
    }
  }

  return <div className="builder">
    <section className="panel">
      <span className="eyebrow">Final assessment settings</span>
      <h2>Passing rules</h2>
      <div className="admin-form-grid">
        <label className="checkbox"><input type="checkbox" checked={enabled} onChange={event => setEnabled(event.target.checked)} /><span>Enable final assessment</span></label>
        <label className="field">Passing score %<input type="number" min="1" max="100" value={passPercent} onChange={event => setPassPercent(Number(event.target.value))} /></label>
        <label className="field">Retake wait (days)<input type="number" min="0" max="365" value={retakeDays} onChange={event => setRetakeDays(Number(event.target.value))} /></label>
      </div>
      <button className="button" type="button" onClick={saveSettings}>Save assessment settings</button>
    </section>

    <form className="panel course-form" onSubmit={addQcmQuestion}>
      <span className="eyebrow">Automatic grading</span>
      <h2>Add QCM question</h2>
      <label className="field">Question<textarea name="question" required rows={3} /></label>
      {[0, 1, 2, 3].map(index => <label className="field" key={index}>Answer {index + 1}<input name={'option' + index} required={index < 2} /></label>)}
      <label className="field">Correct answer<select name="correctIndex" defaultValue="0">{[0, 1, 2, 3].map(index => <option key={index} value={index}>Answer {index + 1}</option>)}</select></label>
      <label className="field">Points<input name="points" type="number" min="1" max="100" defaultValue="1" required /></label>
      <button className="button">Add QCM question</button>
    </form>

    <form className="panel course-form" onSubmit={addManualQuestion}>
      <span className="eyebrow">Ayat-reviewed assessment</span>
      <h2>Add written question or case study</h2>
      <label className="field">Question type<select name="questionType" defaultValue="written"><option value="written">Written answer</option><option value="case">Practical case study</option></select></label>
      <label className="field">Prompt<textarea name="question" required minLength={3} maxLength={1000} rows={4} placeholder="Ask the student to explain their reasoning, assess a skincare scenario, or justify a treatment choice." /></label>
      <label className="field">Grading rubric for Ayat<textarea name="rubric" required minLength={10} maxLength={5000} rows={4} placeholder="Describe what a complete, safe, evidence-based answer must include and how to award points." /></label>
      <label className="field">Maximum points<input name="points" type="number" min="1" max="100" defaultValue="5" required /></label>
      <button className="button">Add written / case question</button>
    </form>

    {error && <p className="error-text" role="alert">{error}</p>}
    {message && <p className="save-state" role="status">{message}</p>}

    <section className="panel">
      <h2>Question bank ({questions.length})</h2>
      {questions.length === 0 ? <p>No questions yet.</p> : questions.map((question, index) => {
        const type = question.questionType ?? 'qcm';
        return <div className="builder-row lesson-row" key={question._id}>
          <div className="builder-copy">
            <strong>{index + 1}. {question.question}</strong>
            <small>{type.toUpperCase()} · {question.points ?? 1} points</small>
            {type === 'qcm'
              ? <small>Correct answer: {question.options[question.correctIndex ?? 0]}</small>
              : <small>Rubric: {question.rubric}</small>}
          </div>
          <button className="danger-link" type="button" onClick={() => remove(question._id)}>Delete</button>
        </div>;
      })}
    </section>
  </div>;
}
