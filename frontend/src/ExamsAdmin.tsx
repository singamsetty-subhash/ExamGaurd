import { FormEvent, ReactNode, useCallback, useEffect, useState } from 'react';
import { api, message } from './api';
import {
  IconActivity,
  IconAlert,
  IconAlertTriangle,
  IconArrowLeft,
  IconCalendar,
  IconCheckCircle,
  IconClock,
  IconCode,
  IconCopy,
  IconEdit,
  IconLayers,
  IconPlus,
  IconRefresh,
  IconTrash,
  IconX,
} from './Icons';

type QSet = 'A' | 'B' | 'C';
type Language = 'C' | 'CPP' | 'JAVA' | 'PYTHON' | 'JAVASCRIPT';
type TestCase = { id?: number; inputData: string; expectedOutput: string; hidden: boolean; weight: number };

type Question = {
  id: number;
  questionSet: QSet;
  title: string;
  problemStatement: string;
  inputFormat: string;
  outputFormat: string;
  constraintsText: string;
  sampleInput: string;
  sampleOutput: string;
  maxMarks: number;
  timeLimitMs: number;
  memoryLimitKb: number;
  position: number;
  testCases: TestCase[];
};

type ExamSummary = {
  id: number;
  title: string;
  description: string;
  instructions: string;
  startsAt: string;
  endsAt: string;
  durationMinutes: number;
  maxSubmissions: number;
  randomizeQuestions: boolean;
  eligibilityType: 'ALL_APPROVED' | 'DEPARTMENT';
  eligibilityDepartment: string | null;
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  windowState: 'DRAFT' | 'SCHEDULED' | 'ACTIVE' | 'ENDED' | 'ARCHIVED';
  languages: Language[];
  setCounts: Record<QSet, number>;
  attemptCount: number;
};

type ExamDetail = Omit<ExamSummary, 'setCounts' | 'attemptCount'> & { questions: Question[] };

type MonitorAttempt = {
  attemptId: number;
  attemptNo: number;
  fullName: string;
  email: string;
  rollNo: string;
  department: string;
  status: 'IN_PROGRESS' | 'SUBMITTED' | 'AUTO_SUBMITTED' | 'TERMINATED';
  assignedSet: QSet;
  startedAt: string;
  deadlineAt: string;
  endedAt: string | null;
  lastHeartbeatAt: string | null;
  submissionCount: number;
  violationCount: number;
  retakeGranted: boolean;
};

type AttemptDetail = {
  attemptId: number;
  attemptNo: number;
  fullName: string;
  email: string;
  rollNo: string;
  status: string;
  assignedSet: QSet;
  startedAt: string;
  endedAt: string | null;
  timeTakenTotalSec: number | null;
  autoScore: number;
  totalMaxMarks: number;
  overallPassedCases: number;
  overallFailedCases: number;
  overallTotalCases: number;
  overallFailedRatePct: number | null;
  avgTimeMs: number | null;
  peakMemoryKb: number | null;
  runStats: {
    totalRuns: number;
    passedRuns: number;
    failedRuns: number;
    failedRatePct: number;
  };
  submissions: {
    id: number;
    questionId: number;
    questionTitle: string;
    maxMarks: number;
    score: number | null;
    language: string;
    sourceCode: string;
    status: string;
    submittedAt: string;
    timeTakenSec: number | null;
    testCasesPassed: number;
    testCasesFailed: number;
    testCasesTotal: number;
    failedRatePct: number | null;
    avgTimeMs: number | null;
    maxTimeMs: number | null;
    maxMemoryKb: number | null;
    timeComplexity: string;
    spaceComplexity: string;
    isFinal?: boolean;
    testCaseResults: {
      testCaseId: number;
      hidden: boolean;
      status: string;
      timeMs: number | null;
      memoryKb: number | null;
    }[];
  }[];
  violations: { id: number; type: string; details: unknown; createdAt: string }[];
};

const fmtDuration = (sec: number | null) => {
  if (sec == null) return '—';
  if (sec < 60) return `${sec}s`;
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return h > 0 ? `${h}h ${m}m ${s}s` : `${m}m ${s}s`;
};

const fmtMem = (kb: number | null) => {
  if (kb == null) return 'N/A';
  if (kb >= 1024) return `${(kb / 1024).toFixed(1)} MB`;
  return `${kb} KB`;
};

const ALL_LANGS: { value: Language; label: string }[] = [
  { value: 'PYTHON', label: 'Python' },
  { value: 'JAVA', label: 'Java' },
  { value: 'CPP', label: 'C++' },
  { value: 'C', label: 'C' },
  { value: 'JAVASCRIPT', label: 'JavaScript' },
];

const SET_STYLES: Record<QSet, { pill: string; ring: string; label: string }> = {
  A: { pill: 'bg-indigo-50 text-indigo-700 ring-indigo-200', ring: 'border-indigo-500 text-indigo-700', label: 'Set A' },
  B: { pill: 'bg-violet-50 text-violet-700 ring-violet-200', ring: 'border-violet-500 text-violet-700', label: 'Set B' },
  C: { pill: 'bg-sky-50 text-sky-700 ring-sky-200', ring: 'border-sky-500 text-sky-700', label: 'Set C' },
};

const WINDOW_BADGE: Record<string, string> = {
  DRAFT: 'bg-slate-100 text-slate-700 ring-slate-200',
  SCHEDULED: 'bg-sky-50 text-sky-700 ring-sky-200',
  ACTIVE: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  ENDED: 'bg-amber-50 text-amber-700 ring-amber-200',
  ARCHIVED: 'bg-slate-100 text-slate-500 ring-slate-200',
};

const toLocalInput = (iso: string) => {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const fmtDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';

const inputCls =
  'w-full rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 outline-none transition focus:border-indigo-500 focus:bg-white focus:ring-4 focus:ring-indigo-500/10';

function Modal({
  title,
  subtitle,
  onClose,
  wide = false,
  children,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  wide?: boolean;
  children: ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px] animate-fade-in overflow-y-auto"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className={`my-auto w-full ${wide ? 'max-w-3xl' : 'max-w-xl'} max-h-[90vh] flex flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl animate-slide-up`}
        onClick={e => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-100 px-6 py-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">{title}</h2>
            {subtitle && <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <IconX className="h-4.5 w-4.5" />
          </button>
        </div>
        <div className="overflow-y-auto p-6">{children}</div>
      </div>
    </div>
  );
}

function ExamFormModal({
  initial,
  onClose,
  onSaved,
}: {
  initial?: ExamSummary | ExamDetail;
  onClose: () => void;
  onSaved: (detail: ExamDetail) => void;
}) {
  const now = new Date();
  const later = new Date(now.getTime() + 2 * 60 * 60 * 1000);
  const [title, setTitle] = useState(initial?.title ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [instructions, setInstructions] = useState(
    initial?.instructions ??
      'You will be randomly assigned one question set (A, B, or C). Keep fullscreen active and avoid switching tabs. Code is auto-saved.',
  );
  const [startsAt, setStartsAt] = useState(initial ? toLocalInput(initial.startsAt) : toLocalInput(now.toISOString()));
  const [endsAt, setEndsAt] = useState(initial ? toLocalInput(initial.endsAt) : toLocalInput(later.toISOString()));
  const [durationMinutes, setDurationMinutes] = useState(initial?.durationMinutes ?? 60);
  const [maxSubmissions, setMaxSubmissions] = useState(initial?.maxSubmissions ?? 1);
  const [randomizeQuestions, setRandomizeQuestions] = useState(initial?.randomizeQuestions ?? true);
  const [eligibilityType, setEligibilityType] = useState<'ALL_APPROVED' | 'DEPARTMENT'>(initial?.eligibilityType ?? 'ALL_APPROVED');
  const [eligibilityDepartment, setEligibilityDepartment] = useState(initial?.eligibilityDepartment ?? '');
  const [languages, setLanguages] = useState<Language[]>(initial?.languages ?? ['PYTHON', 'JAVA', 'CPP']);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const toggleLang = (l: Language) => {
    setLanguages(curr => (curr.includes(l) ? curr.filter(x => x !== l) : [...curr, l]));
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (languages.length === 0) {
      setError('Select at least one programming language.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const payload = {
        title,
        description,
        instructions,
        startsAt: new Date(startsAt).toISOString(),
        endsAt: new Date(endsAt).toISOString(),
        durationMinutes: Number(durationMinutes),
        maxSubmissions: Number(maxSubmissions),
        randomizeQuestions,
        eligibilityType,
        eligibilityDepartment: eligibilityType === 'DEPARTMENT' ? eligibilityDepartment : null,
        languages,
      };
      const res = initial
        ? await api.patch<ExamDetail>(`/admin/exams/${initial.id}`, payload)
        : await api.post<ExamDetail>('/admin/exams', payload);
      onSaved(res.data);
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      wide
      title={initial ? 'Edit examination' : 'Create new examination'}
      subtitle="Configure timing, allowed languages, and student eligibility. You will add Sets A, B, and C next."
      onClose={() => !busy && onClose()}
    >
      <form onSubmit={submit} className="space-y-4">
        <label className="block space-y-1.5">
          <span className="text-xs font-semibold text-slate-700">Exam title</span>
          <input required maxLength={200} value={title} onChange={e => setTitle(e.target.value)} placeholder="Data Structures Mid-Term Exam" className={inputCls} />
        </label>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-slate-700">Window opens</span>
            <input required type="datetime-local" value={startsAt} onChange={e => setStartsAt(e.target.value)} className={inputCls} />
          </label>
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-slate-700">Window closes</span>
            <input required type="datetime-local" value={endsAt} onChange={e => setEndsAt(e.target.value)} className={inputCls} />
          </label>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-slate-700">Duration (minutes)</span>
            <input required type="number" min={1} max={600} value={durationMinutes} onChange={e => setDurationMinutes(Number(e.target.value))} className={inputCls} />
          </label>
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-slate-700">Max submissions per question</span>
            <input required type="number" min={1} max={100} value={maxSubmissions} onChange={e => setMaxSubmissions(Number(e.target.value))} className={inputCls} />
          </label>
        </div>

        <div className="space-y-1.5">
          <span className="text-xs font-semibold text-slate-700">Allowed languages</span>
          <div className="flex flex-wrap gap-2">
            {ALL_LANGS.map(l => {
              const on = languages.includes(l.value);
              return (
                <button
                  key={l.value}
                  type="button"
                  onClick={() => toggleLang(l.value)}
                  className={`cursor-pointer rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                    on
                      ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {l.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-slate-700">Eligibility</span>
            <select value={eligibilityType} onChange={e => setEligibilityType(e.target.value as 'ALL_APPROVED' | 'DEPARTMENT')} className={inputCls}>
              <option value="ALL_APPROVED">All approved students</option>
              <option value="DEPARTMENT">Specific department</option>
            </select>
          </label>
          {eligibilityType === 'DEPARTMENT' && (
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">Department name</span>
              <input required value={eligibilityDepartment} onChange={e => setEligibilityDepartment(e.target.value)} placeholder="Computer Science" className={inputCls} />
            </label>
          )}
        </div>

        <label className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 text-sm text-slate-700">
          <input type="checkbox" checked={randomizeQuestions} onChange={e => setRandomizeQuestions(e.target.checked)} className="h-4 w-4 accent-indigo-600" />
          <span>Shuffle question order within each student's assigned set (A, B, or C)</span>
        </label>

        <label className="block space-y-1.5">
          <span className="text-xs font-semibold text-slate-700">Description (optional)</span>
          <textarea rows={2} value={description} onChange={e => setDescription(e.target.value)} placeholder="Brief overview shown on the exam card." className={inputCls} />
        </label>

        <label className="block space-y-1.5">
          <span className="text-xs font-semibold text-slate-700">Exam instructions</span>
          <textarea rows={2} value={instructions} onChange={e => setInstructions(e.target.value)} className={inputCls} />
        </label>

        {error && (
          <div role="alert" className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
            <IconAlert className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button type="button" onClick={onClose} className="cursor-pointer rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
            Cancel
          </button>
          <button type="submit" disabled={busy} className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60">
            {busy && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white" />}
            {initial ? 'Save changes' : 'Create exam'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function QuestionFormModal({
  examId,
  defaultSet,
  initial,
  onClose,
  onSaved,
}: {
  examId: number;
  defaultSet: QSet;
  initial?: Question;
  onClose: () => void;
  onSaved: (detail: ExamDetail) => void;
}) {
  const [questionSet, setQuestionSet] = useState<QSet>(initial?.questionSet ?? defaultSet);
  const [title, setTitle] = useState(initial?.title ?? '');
  const [problemStatement, setProblemStatement] = useState(initial?.problemStatement ?? '');
  const [inputFormat, setInputFormat] = useState(initial?.inputFormat ?? '');
  const [outputFormat, setOutputFormat] = useState(initial?.outputFormat ?? '');
  const [constraintsText, setConstraintsText] = useState(initial?.constraintsText ?? '');
  const [sampleInput, setSampleInput] = useState(initial?.sampleInput ?? '');
  const [sampleOutput, setSampleOutput] = useState(initial?.sampleOutput ?? '');
  const [maxMarks, setMaxMarks] = useState(initial?.maxMarks ?? 10);
  const [memoryLimitKb, setMemoryLimitKb] = useState(initial?.memoryLimitKb ?? 262144);
  const [testCases, setTestCases] = useState<TestCase[]>(
    initial?.testCases ?? [{ inputData: '', expectedOutput: '', hidden: true, weight: 1 }],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const addTc = () => setTestCases(c => [...c, { inputData: '', expectedOutput: '', hidden: true, weight: 1 }]);
  const updateTc = (idx: number, patch: Partial<TestCase>) =>
    setTestCases(c => c.map((tc, i) => (i === idx ? { ...tc, ...patch } : tc)));
  const removeTc = (idx: number) => setTestCases(c => c.filter((_, i) => i !== idx));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const cleanedCases = testCases.filter(t => t.inputData !== '' || t.expectedOutput !== '');
      const payload = {
        questionSet,
        title,
        problemStatement,
        inputFormat,
        outputFormat,
        constraintsText,
        sampleInput,
        sampleOutput,
        maxMarks: Number(maxMarks),
        memoryLimitKb: Number(memoryLimitKb),
        testCases: cleanedCases.map(t => ({
          inputData: t.inputData,
          expectedOutput: t.expectedOutput,
          hidden: t.hidden,
          weight: Number(t.weight) || 1,
        })),
      };
      const res = initial?.id
        ? await api.put<ExamDetail>(`/admin/exams/${examId}/questions/${initial.id}`, payload)
        : await api.post<ExamDetail>(`/admin/exams/${examId}/questions`, payload);
      onSaved(res.data);
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      wide
      title={initial?.id ? `Edit question (${SET_STYLES[questionSet].label})` : `Add coding question`}
      subtitle="Define the problem statement, sample I/O, and evaluation test cases."
      onClose={() => !busy && onClose()}
    >
      <form onSubmit={submit} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="space-y-1.5">
            <span className="text-xs font-semibold text-slate-700">Question set</span>
            <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-slate-100 p-1">
              {(['A', 'B', 'C'] as QSet[]).map(s => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setQuestionSet(s)}
                  className={`cursor-pointer rounded-lg py-1.5 text-xs font-bold transition ${
                    questionSet === s ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  Set {s}
                </button>
              ))}
            </div>
          </div>
          <label className="block space-y-1.5 sm:col-span-2">
            <span className="text-xs font-semibold text-slate-700">Problem title</span>
            <input required maxLength={200} value={title} onChange={e => setTitle(e.target.value)} placeholder="Two Sum Indices" className={inputCls} />
          </label>
        </div>

        <label className="block space-y-1.5">
          <span className="text-xs font-semibold text-slate-700">Problem statement</span>
          <textarea required rows={4} value={problemStatement} onChange={e => setProblemStatement(e.target.value)} placeholder="Describe the task clearly..." className={inputCls} />
        </label>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-slate-700">Input format</span>
            <textarea required rows={2} value={inputFormat} onChange={e => setInputFormat(e.target.value)} placeholder="First line contains integer N..." className={inputCls} />
          </label>
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-slate-700">Output format</span>
            <textarea required rows={2} value={outputFormat} onChange={e => setOutputFormat(e.target.value)} placeholder="Print two space-separated indices..." className={inputCls} />
          </label>
        </div>

        <label className="block space-y-1.5">
          <span className="text-xs font-semibold text-slate-700">Constraints</span>
          <input required value={constraintsText} onChange={e => setConstraintsText(e.target.value)} placeholder="1 <= N <= 10^5, -10^9 <= A[i] <= 10^9" className={inputCls} />
        </label>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-slate-700">Sample input</span>
            <textarea required rows={3} value={sampleInput} onChange={e => setSampleInput(e.target.value)} placeholder={"4 9\n2 7 11 15"} className={`${inputCls} font-mono text-xs`} />
          </label>
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-slate-700">Sample output</span>
            <textarea required rows={3} value={sampleOutput} onChange={e => setSampleOutput(e.target.value)} placeholder="0 1" className={`${inputCls} font-mono text-xs`} />
          </label>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-slate-700">Max marks</span>
            <input required type="number" step="0.5" min="0.5" value={maxMarks} onChange={e => setMaxMarks(Number(e.target.value))} className={inputCls} />
          </label>
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-slate-700">Memory limit (KB)</span>
            <input required type="number" min={16384} max={1048576} value={memoryLimitKb} onChange={e => setMemoryLimitKb(Number(e.target.value))} className={inputCls} />
          </label>
        </div>

        {/* Test cases */}
        <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/50 p-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-slate-800">Evaluation test cases</p>
              <p className="text-[11px] text-slate-500">Hidden test cases are never exposed to students.</p>
            </div>
            <button
              type="button"
              onClick={addTc}
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50"
            >
              <IconPlus className="h-3.5 w-3.5" />
              Add case
            </button>
          </div>
          {testCases.length === 0 ? (
            <p className="text-xs text-slate-500">No test cases added yet.</p>
          ) : (
            <div className="space-y-2.5">
              {testCases.map((tc, idx) => (
                <div key={idx} className="grid gap-2 rounded-xl border border-slate-200 bg-white p-3 sm:grid-cols-12 sm:items-start">
                  <textarea
                    rows={2}
                    placeholder="Input"
                    value={tc.inputData}
                    onChange={e => updateTc(idx, { inputData: e.target.value })}
                    className="sm:col-span-5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs outline-none focus:border-indigo-500"
                  />
                  <textarea
                    rows={2}
                    placeholder="Expected output"
                    value={tc.expectedOutput}
                    onChange={e => updateTc(idx, { expectedOutput: e.target.value })}
                    className="sm:col-span-4 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs outline-none focus:border-indigo-500"
                  />
                  <div className="sm:col-span-3 flex items-center justify-between gap-2 pt-1">
                    <label className="flex items-center gap-1.5 text-xs text-slate-600">
                      <input type="checkbox" checked={tc.hidden} onChange={e => updateTc(idx, { hidden: e.target.checked })} className="accent-indigo-600" />
                      Hidden
                    </label>
                    <input
                      type="number"
                      min={0.5}
                      step={0.5}
                      title="Weight"
                      value={tc.weight}
                      onChange={e => updateTc(idx, { weight: Number(e.target.value) })}
                      className="w-14 rounded-lg border border-slate-200 px-2 py-1 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => removeTc(idx)}
                      aria-label="Remove test case"
                      className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <IconTrash className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {error && (
          <div role="alert" className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
            <IconAlert className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button type="button" onClick={onClose} className="cursor-pointer rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
            Cancel
          </button>
          <button type="submit" disabled={busy} className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60">
            {busy && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white" />}
            {initial?.id ? 'Save question' : `Add to Set ${questionSet}`}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export default function ExamsAdmin() {
  const [exams, setExams] = useState<ExamSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<ExamDetail | null>(null);
  const [subView, setSubView] = useState<'questions' | 'monitor'>('questions');
  const [activeSet, setActiveSet] = useState<QSet>('A');
  const [monitor, setMonitor] = useState<{
    attempts: MonitorAttempt[];
    setDistribution: Record<QSet, number>;
    activeDevices?: number;
    maxDevices?: number;
  } | null>(null);
  const [attemptModal, setAttemptModal] = useState<AttemptDetail | null>(null);

  const [examModal, setExamModal] = useState<{ open: boolean; initial?: ExamSummary | ExamDetail }>({ open: false });
  const [qModal, setQModal] = useState<{ open: boolean; initial?: Question; defaultSet: QSet }>({ open: false, defaultSet: 'A' });
  const [restartExamModal, setRestartExamModal] = useState<{ open: boolean; examId: number; title: string; defaultOpenMin: number } | null>(null);
  const [restartMinutes, setRestartMinutes] = useState(120);
  const [restartAllowAll, setRestartAllowAll] = useState(false);
  const [restartBusy, setRestartBusy] = useState(false);
  const [restartAttemptTarget, setRestartAttemptTarget] = useState<MonitorAttempt | null>(null);
  const [removeAttemptTarget, setRemoveAttemptTarget] = useState<MonitorAttempt | null>(null);
  const [evaluatingAttempt, setEvaluatingAttempt] = useState(false);
  const [toast, setToast] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const notify = useCallback((kind: 'success' | 'error', text: string) => {
    setToast({ kind, text });
    window.setTimeout(() => setToast(null), 3500);
  }, []);

  const loadList = useCallback(() => {
    setLoading(true);
    setError('');
    return api
      .get<ExamSummary[]>('/admin/exams')
      .then(r => setExams(r.data))
      .catch(e => setError(message(e)))
      .finally(() => setLoading(false));
  }, []);

  const openExam = useCallback(async (id: number, view: 'questions' | 'monitor' = 'questions') => {
    try {
      const r = await api.get<ExamDetail>(`/admin/exams/${id}`);
      setSelected(r.data);
      setSubView(view);
      if (view === 'monitor') {
        const m = await api.get(`/admin/exams/${id}/monitor`);
        setMonitor(m.data);
      }
    } catch (e) {
      notify('error', message(e));
    }
  }, [notify]);

  const loadMonitor = useCallback(async (id: number) => {
    try {
      const m = await api.get(`/admin/exams/${id}/monitor`);
      setMonitor(m.data);
    } catch (e) {
      notify('error', message(e));
    }
  }, [notify]);

  useEffect(() => {
    loadList();
  }, [loadList]);

  async function changeStatus(examId: number, status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED') {
    try {
      const res = await api.patch<ExamDetail>(`/admin/exams/${examId}/status`, { status });
      if (selected?.id === examId) setSelected(res.data);
      await loadList();
      notify('success', `Exam status updated to ${status.toLowerCase()}.`);
    } catch (e) {
      notify('error', message(e));
    }
  }

  async function deleteExam(exam: ExamSummary) {
    try {
      await api.delete(`/admin/exams/${exam.id}`);
      notify('success', `Deleted "${exam.title}".`);
      if (selected?.id === exam.id) setSelected(null);
      await loadList();
    } catch (e) {
      notify('error', message(e));
    }
  }

  async function deleteQuestion(q: Question) {
    if (!selected) return;
    try {
      await api.delete(`/admin/exams/${selected.id}/questions/${q.id}`);
      const r = await api.get<ExamDetail>(`/admin/exams/${selected.id}`);
      setSelected(r.data);
      await loadList();
      notify('success', `Removed "${q.title}" from Set ${q.questionSet}.`);
    } catch (e) {
      notify('error', message(e));
    }
  }

  async function duplicateToSet(q: Question, targetSet: QSet) {
    if (!selected) return;
    try {
      const res = await api.post<ExamDetail>(`/admin/exams/${selected.id}/questions`, {
        questionSet: targetSet,
        title: q.title,
        problemStatement: q.problemStatement,
        inputFormat: q.inputFormat,
        outputFormat: q.outputFormat,
        constraintsText: q.constraintsText,
        sampleInput: q.sampleInput,
        sampleOutput: q.sampleOutput,
        maxMarks: q.maxMarks,
        memoryLimitKb: q.memoryLimitKb,
        testCases: q.testCases.map(t => ({
          inputData: t.inputData,
          expectedOutput: t.expectedOutput,
          hidden: t.hidden,
          weight: t.weight,
        })),
      });
      setSelected(res.data);
      setActiveSet(targetSet);
      await loadList();
      notify('success', `Copied "${q.title}" into Set ${targetSet}. Edit it to make it unique.`);
    } catch (e) {
      notify('error', message(e));
    }
  }

  async function viewAttempt(attemptId: number) {
    if (!selected) return;
    try {
      const res = await api.get<AttemptDetail>(`/admin/exams/${selected.id}/attempts/${attemptId}`);
      setAttemptModal(res.data);
    } catch (e) {
      notify('error', message(e));
    }
  }

  async function submitRestartExam(e: FormEvent) {
    e.preventDefault();
    if (!restartExamModal) return;
    setRestartBusy(true);
    try {
      const res = await api.post<ExamDetail & { retakesGranted?: number }>(
        `/admin/exams/${restartExamModal.examId}/restart`,
        { openMinutes: Number(restartMinutes), allowAllRetake: restartAllowAll },
      );
      if (selected?.id === restartExamModal.examId) {
        setSelected(res.data);
        if (subView === 'monitor') await loadMonitor(restartExamModal.examId);
      }
      await loadList();
      const extra = res.data.retakesGranted
        ? ` Retake granted to ${res.data.retakesGranted} student${res.data.retakesGranted === 1 ? '' : 's'}.`
        : '';
      notify('success', `Exam reopened for ${restartMinutes} minutes.${extra}`);
      setRestartExamModal(null);
    } catch (err) {
      notify('error', message(err));
    } finally {
      setRestartBusy(false);
    }
  }

  async function submitRestartAttempt() {
    if (!selected || !restartAttemptTarget) return;
    setRestartBusy(true);
    try {
      await api.post(`/admin/exams/${selected.id}/attempts/${restartAttemptTarget.attemptId}/restart`);
      await loadMonitor(selected.id);
      notify('success', `${restartAttemptTarget.fullName} can now restart the exam.`);
      setRestartAttemptTarget(null);
    } catch (err) {
      notify('error', message(err));
    } finally {
      setRestartBusy(false);
    }
  }

  async function evaluateAttemptNow(attemptId: number) {
    if (!selected) return;
    setEvaluatingAttempt(true);
    try {
      const res = await api.post<AttemptDetail>(`/admin/exams/${selected.id}/attempts/${attemptId}/evaluate`);
      setAttemptModal(res.data);
      await loadMonitor(selected.id);
      notify('success', 'Submissions evaluated and performance metrics updated.');
    } catch (e) {
      notify('error', message(e));
    } finally {
      setEvaluatingAttempt(false);
    }
  }

  async function submitRemoveAttempt() {
    if (!selected || !removeAttemptTarget) return;
    setRestartBusy(true);
    try {
      await api.delete(`/admin/exams/${selected.id}/attempts/${removeAttemptTarget.attemptId}`);
      await loadMonitor(selected.id);
      await loadList();
      notify('success', `Removed Attempt #${removeAttemptTarget.attemptNo} for ${removeAttemptTarget.fullName}.`);
      setRemoveAttemptTarget(null);
    } catch (err) {
      notify('error', message(err));
    } finally {
      setRestartBusy(false);
    }
  }

  // ---------- Detail View (Questions Sets A/B/C + Monitor) ----------
  if (selected) {
    const counts: Record<QSet, number> = { A: 0, B: 0, C: 0 };
    selected.questions.forEach(q => counts[q.questionSet]++);
    const uneven = !(counts.A === counts.B && counts.B === counts.C && counts.A > 0);
    const setQuestions = selected.questions.filter(q => q.questionSet === activeSet);

    return (
      <div className="space-y-6 animate-fade-in">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={() => {
                setSelected(null);
                setMonitor(null);
                loadList();
              }}
              className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-indigo-600"
            >
              <IconArrowLeft className="h-3.5 w-3.5" />
              Back to all exams
            </button>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold tracking-tight text-slate-900">{selected.title}</h1>
              <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${WINDOW_BADGE[selected.windowState]}`}>
                {selected.windowState}
              </span>
            </div>
            <p className="text-sm text-slate-500">
              {selected.durationMinutes} min · {fmtDate(selected.startsAt)} → {fmtDate(selected.endsAt)} ·{' '}
              {selected.languages.join(', ')}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setRestartMinutes(Math.max(selected.durationMinutes + 30, 120));
                setRestartAllowAll(false);
                setRestartExamModal({ open: true, examId: selected.id, title: selected.title, defaultOpenMin: Math.max(selected.durationMinutes + 30, 120) });
              }}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm shadow-indigo-600/20 hover:bg-indigo-700"
            >
              <IconRefresh className="h-3.5 w-3.5" />
              Restart exam
            </button>
            <button
              type="button"
              onClick={() => setExamModal({ open: true, initial: selected })}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <IconEdit className="h-3.5 w-3.5" />
              Settings
            </button>
            {selected.status === 'DRAFT' && (
              <button
                type="button"
                onClick={() => changeStatus(selected.id, 'PUBLISHED')}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                <IconCheckCircle className="h-3.5 w-3.5" />
                Publish exam
              </button>
            )}
            {selected.status === 'PUBLISHED' && (
              <button
                type="button"
                onClick={() => changeStatus(selected.id, 'ARCHIVED')}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Archive
              </button>
            )}
          </div>
        </div>

        {/* Sub-view switcher */}
        <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 w-fit">
          <button
            type="button"
            onClick={() => setSubView('questions')}
            className={`inline-flex cursor-pointer items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition ${
              subView === 'questions' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <IconLayers className="h-3.5 w-3.5" />
            Question sets (A / B / C)
          </button>
          <button
            type="button"
            onClick={() => {
              setSubView('monitor');
              loadMonitor(selected.id);
            }}
            className={`inline-flex cursor-pointer items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition ${
              subView === 'monitor' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <IconActivity className="h-3.5 w-3.5" />
            Attempts & monitor
          </button>
        </div>

        {subView === 'questions' ? (
          <div className="space-y-4">
            {uneven && (
              <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
                <IconAlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <span>
                  Set balance: <strong>Set A ({counts.A})</strong>, <strong>Set B ({counts.B})</strong>,{' '}
                  <strong>Set C ({counts.C})</strong>. Only non-empty sets are assigned randomly when students begin.
                  Add equal questions to all 3 sets for fair exams.
                </span>
              </div>
            )}

            {/* Set A / B / C tabs */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="grid grid-cols-3 gap-2 sm:w-auto">
                {(['A', 'B', 'C'] as QSet[]).map(s => {
                  const active = activeSet === s;
                  return (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setActiveSet(s)}
                      className={`cursor-pointer rounded-xl border px-4 py-2.5 text-left transition ${
                        active
                          ? `bg-white shadow-xs ring-2 ring-indigo-500/20 ${SET_STYLES[s].ring}`
                          : 'border-slate-200 bg-white/70 text-slate-600 hover:bg-white'
                      }`}
                    >
                      <span className="block text-xs font-bold">Set {s}</span>
                      <span className="text-[11px] text-slate-500">
                        {counts[s]} {counts[s] === 1 ? 'problem' : 'problems'}
                      </span>
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={() => setQModal({ open: true, defaultSet: activeSet })}
                className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm shadow-indigo-600/20 hover:bg-indigo-700"
              >
                <IconPlus className="h-4 w-4" />
                Add question to Set {activeSet}
              </button>
            </div>

            {setQuestions.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center">
                <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
                  <IconCode className="h-6 w-6" />
                </div>
                <p className="text-sm font-semibold text-slate-900">Set {activeSet} has no coding questions yet</p>
                <p className="mt-1 text-sm text-slate-500">Add a problem statement with sample I/O and test cases.</p>
                <button
                  type="button"
                  onClick={() => setQModal({ open: true, defaultSet: activeSet })}
                  className="mt-4 inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                >
                  <IconPlus className="h-3.5 w-3.5" />
                  Add first question
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {setQuestions.map((q, idx) => (
                  <div key={q.id} className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-bold ring-1 ring-inset ${SET_STYLES[q.questionSet].pill}`}>
                            Set {q.questionSet} · Q{idx + 1}
                          </span>
                          <h3 className="text-base font-bold text-slate-900">{q.title}</h3>
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                            {q.maxMarks} marks
                          </span>
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500">
                            {q.testCases.length} test {q.testCases.length === 1 ? 'case' : 'cases'}
                          </span>
                        </div>
                        <p className="line-clamp-2 text-sm text-slate-600">{q.problemStatement}</p>
                        <p className="text-xs text-slate-400">
                          Memory limit: {Math.round(q.memoryLimitKb / 1024)} MB
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                        {(['A', 'B', 'C'] as QSet[])
                          .filter(s => s !== q.questionSet)
                          .map(target => (
                            <button
                              key={target}
                              type="button"
                              onClick={() => duplicateToSet(q, target)}
                              title={`Copy to Set ${target}`}
                              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                            >
                              <IconCopy className="h-3 w-3" />
                              → {target}
                            </button>
                          ))}
                        <button
                          type="button"
                          onClick={() => setQModal({ open: true, initial: q, defaultSet: q.questionSet })}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700"
                        >
                          <IconEdit className="h-3.5 w-3.5" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteQuestion(q)}
                          aria-label="Delete question"
                          className="inline-flex cursor-pointer items-center rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <IconTrash className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-2">
                {(['A', 'B', 'C'] as QSet[]).map(s => (
                  <span key={s} className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-inset ${SET_STYLES[s].pill}`}>
                    Set {s}: {monitor?.setDistribution[s] ?? 0} students
                  </span>
                ))}
                {monitor?.maxDevices != null && (
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-inset ${
                      (monitor.activeDevices ?? 0) >= monitor.maxDevices
                        ? 'bg-rose-50 text-rose-700 ring-rose-200'
                        : (monitor.activeDevices ?? 0) >= Math.floor(monitor.maxDevices * 0.85)
                          ? 'bg-amber-50 text-amber-700 ring-amber-200'
                          : 'bg-emerald-50 text-emerald-700 ring-emerald-200'
                    }`}
                  >
                    Active devices: {monitor.activeDevices ?? 0} / {monitor.maxDevices}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => loadMonitor(selected.id)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <IconRefresh className="h-3.5 w-3.5" />
                Refresh
              </button>
            </div>

            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
              {!monitor || monitor.attempts.length === 0 ? (
                <div className="px-6 py-14 text-center text-sm text-slate-500">
                  No student attempts recorded for this exam yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[780px] text-left">
                    <thead>
                      <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        <th className="px-4 py-3">Student</th>
                        <th className="px-3 py-3">Set</th>
                        <th className="px-3 py-3">Status</th>
                        <th className="px-3 py-3">Subs</th>
                        <th className="px-3 py-3">Flags</th>
                        <th className="px-3 py-3">Last heartbeat</th>
                        <th className="px-4 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {monitor.attempts.map(a => (
                        <tr key={a.attemptId} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3.5">
                            <div className="flex items-center gap-2">
                              <p className="font-semibold text-slate-900">{a.fullName}</p>
                              {a.attemptNo > 1 && (
                                <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                                  Attempt #{a.attemptNo}
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-slate-500">
                              {a.rollNo} · {a.email}
                            </p>
                          </td>
                          <td className="px-3 py-3.5">
                            <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-bold ring-1 ring-inset ${SET_STYLES[a.assignedSet].pill}`}>
                              Set {a.assignedSet}
                            </span>
                          </td>
                          <td className="px-3 py-3.5 text-xs font-semibold">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`inline-flex rounded-full px-2.5 py-0.5 ring-1 ring-inset ${
                                  a.status === 'TERMINATED'
                                    ? 'bg-rose-50 text-rose-700 ring-rose-200'
                                    : a.status === 'IN_PROGRESS'
                                      ? 'bg-indigo-50 text-indigo-700 ring-indigo-200'
                                      : 'bg-emerald-50 text-emerald-700 ring-emerald-200'
                                }`}
                              >
                                {a.status.replace('_', ' ')}
                              </span>
                              {a.retakeGranted && (
                                <span className="inline-flex rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700 ring-1 ring-inset ring-amber-200">
                                  Retake ready
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-3.5 text-slate-700">{a.submissionCount}</td>
                          <td className="px-3 py-3.5">
                            <span className={`font-semibold ${a.violationCount > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                              {a.violationCount}
                            </span>
                          </td>
                          <td className="px-3 py-3.5 whitespace-nowrap text-xs text-slate-500">{fmtDate(a.lastHeartbeatAt)}</td>
                          <td className="px-4 py-3.5 text-right">
                            <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                              {!a.retakeGranted && (
                                <button
                                  type="button"
                                  onClick={() => setRestartAttemptTarget(a)}
                                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                                >
                                  <IconRefresh className="h-3 w-3" />
                                  Restart
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => viewAttempt(a.attemptId)}
                                className="cursor-pointer rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                View details
                              </button>
                              <button
                                type="button"
                                onClick={() => setRemoveAttemptTarget(a)}
                                title={`Remove attempt #${a.attemptNo}`}
                                className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                              >
                                <IconTrash className="h-3 w-3" />
                                Remove
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {examModal.open && (
          <ExamFormModal
            initial={examModal.initial}
            onClose={() => setExamModal({ open: false })}
            onSaved={detail => {
              setSelected(detail);
              setExamModal({ open: false });
              loadList();
              notify('success', 'Exam settings saved.');
            }}
          />
        )}

        {qModal.open && (
          <QuestionFormModal
            examId={selected.id}
            defaultSet={qModal.defaultSet}
            initial={qModal.initial}
            onClose={() => setQModal({ open: false, defaultSet: activeSet })}
            onSaved={detail => {
              setSelected(detail);
              setQModal({ open: false, defaultSet: activeSet });
              loadList();
              notify('success', qModal.initial ? 'Question updated.' : 'Question added.');
            }}
          />
        )}

        {attemptModal && (
          <Modal
            wide
            title={`${attemptModal.fullName} — Set ${attemptModal.assignedSet}${attemptModal.attemptNo > 1 ? ` (Attempt #${attemptModal.attemptNo})` : ''}`}
            subtitle={`${attemptModal.rollNo ? `${attemptModal.rollNo} · ` : ''}${attemptModal.status.replace('_', ' ')} · Started ${fmtDate(attemptModal.startedAt)}`}
            onClose={() => setAttemptModal(null)}
          >
            <div className="space-y-6">
              {/* Performance Summary KPIs */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Score</p>
                  <p className="mt-1 text-lg font-bold text-slate-900">
                    {attemptModal.autoScore} <span className="text-xs font-medium text-slate-400">/ {attemptModal.totalMaxMarks}</span>
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Failed test rate</p>
                  <p className={`mt-1 text-lg font-bold ${
                    attemptModal.overallFailedRatePct == null
                      ? 'text-slate-400'
                      : attemptModal.overallFailedRatePct === 0
                        ? 'text-emerald-600'
                        : 'text-rose-600'
                  }`}>
                    {attemptModal.overallFailedRatePct == null ? '—' : `${attemptModal.overallFailedRatePct}%`}
                  </p>
                  {attemptModal.overallTotalCases > 0 && (
                    <p className="text-[11px] text-slate-500">
                      {attemptModal.overallFailedCases}/{attemptModal.overallTotalCases} failed
                    </p>
                  )}
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Time to submit</p>
                  <p className="mt-1 text-lg font-bold text-slate-900">
                    {fmtDuration(attemptModal.timeTakenTotalSec)}
                  </p>
                  {attemptModal.avgTimeMs != null && (
                    <p className="text-[11px] text-slate-500">Avg run: {attemptModal.avgTimeMs} ms</p>
                  )}
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Space usage</p>
                  <p className="mt-1 text-lg font-bold text-slate-900">{fmtMem(attemptModal.peakMemoryKb)}</p>
                  <p className="text-[11px] text-slate-500">Peak memory</p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Test runs failed</p>
                  <p className={`mt-1 text-lg font-bold ${
                    attemptModal.runStats.totalRuns === 0
                      ? 'text-slate-400'
                      : attemptModal.runStats.failedRuns > 0
                        ? 'text-amber-600'
                        : 'text-emerald-600'
                  }`}>
                    {attemptModal.runStats.totalRuns === 0 ? '—' : `${attemptModal.runStats.failedRatePct}%`}
                  </p>
                  {attemptModal.runStats.totalRuns > 0 && (
                    <p className="text-[11px] text-slate-500">
                      {attemptModal.runStats.failedRuns}/{attemptModal.runStats.totalRuns} failed
                    </p>
                  )}
                </div>
              </div>

              {/* Submissions & Per-Submission Performance */}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Submissions & performance ({attemptModal.submissions.length})
                  </h3>
                  {attemptModal.submissions.length > 0 && (
                    <button
                      type="button"
                      disabled={evaluatingAttempt}
                      onClick={() => evaluateAttemptNow(attemptModal.attemptId)}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-60"
                    >
                      <IconRefresh className={`h-3 w-3 ${evaluatingAttempt ? 'animate-spin' : ''}`} />
                      {evaluatingAttempt ? 'Evaluating…' : 'Evaluate / re-run'}
                    </button>
                  )}
                </div>
                {attemptModal.submissions.length === 0 ? (
                  <p className="mt-2 text-sm text-slate-500">No code submitted yet.</p>
                ) : (
                  <div className="mt-3 space-y-4">
                    {attemptModal.submissions.map(s => (
                      <div key={s.id} className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                        {/* Header */}
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-4 py-2.5 text-xs">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-slate-900">{s.questionTitle}</span>
                            {s.isFinal && (
                              <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700 ring-1 ring-inset ring-indigo-200">
                                Final
                              </span>
                            )}
                            <span className="rounded-md bg-slate-200/80 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                              {s.language}
                            </span>
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ring-1 ring-inset ${
                                s.status === 'ACCEPTED'
                                  ? 'bg-emerald-50 text-emerald-700 ring-emerald-200'
                                  : s.status === 'QUEUED'
                                    ? 'bg-amber-50 text-amber-700 ring-amber-200'
                                    : 'bg-rose-50 text-rose-700 ring-rose-200'
                              }`}
                            >
                              {s.status.replace('_', ' ')}
                            </span>
                          </div>
                          <div className="flex items-center gap-3 text-slate-500">
                            <span className="font-semibold text-slate-800">
                              Score: {s.score == null ? '—' : `${s.score} / ${s.maxMarks}`}
                            </span>
                            <span>{fmtDate(s.submittedAt)}</span>
                          </div>
                        </div>

                        {/* Performance Metrics Grid */}
                        <div className="grid grid-cols-2 gap-3 border-b border-slate-100 px-4 py-3 text-xs sm:grid-cols-5">
                          <div>
                            <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">Time to submit</span>
                            <span className="mt-0.5 block font-semibold text-slate-800">{fmtDuration(s.timeTakenSec)}</span>
                          </div>
                          <div>
                            <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">Exec runtime</span>
                            <span className="mt-0.5 block font-semibold text-slate-800">
                              {s.maxTimeMs == null ? '—' : `${s.avgTimeMs} ms avg · ${s.maxTimeMs} ms max`}
                            </span>
                          </div>
                          <div>
                            <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">Space usage</span>
                            <span className="mt-0.5 block font-semibold text-slate-800">{fmtMem(s.maxMemoryKb)}</span>
                          </div>
                          <div>
                            <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">Time complexity (est.)</span>
                            <span className="mt-0.5 inline-flex rounded-md bg-indigo-50 px-2 py-0.5 font-mono font-bold text-indigo-700">
                              {s.timeComplexity}
                            </span>
                          </div>
                          <div>
                            <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">Space complexity (est.)</span>
                            <span className="mt-0.5 inline-flex rounded-md bg-violet-50 px-2 py-0.5 font-mono font-bold text-violet-700">
                              {s.spaceComplexity}
                            </span>
                          </div>
                        </div>

                        {/* Failed Test Case Rate Bar */}
                        {s.testCasesTotal > 0 && (
                          <div className="border-b border-slate-100 px-4 py-2.5 text-xs">
                            <div className="flex items-center justify-between">
                              <span className="font-semibold text-slate-700">
                                Failed test case rate:{' '}
                                <span className={s.testCasesFailed > 0 ? 'text-rose-600' : 'text-emerald-600'}>
                                  {s.testCasesFailed} / {s.testCasesTotal} failed ({s.failedRatePct}%)
                                </span>
                              </span>
                              <span className="text-emerald-700 font-semibold">{s.testCasesPassed} passed</span>
                            </div>
                            <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-emerald-100">
                              <div
                                className="h-full rounded-full bg-rose-500 transition-all"
                                style={{ width: `${s.failedRatePct ?? 0}%` }}
                              />
                            </div>

                            {s.testCaseResults.length > 0 && (
                              <div className="mt-2.5 overflow-x-auto">
                                <table className="w-full text-left text-[11px]">
                                  <thead>
                                    <tr className="text-slate-400">
                                      <th className="py-1 pr-3 font-semibold">Case</th>
                                      <th className="py-1 pr-3 font-semibold">Type</th>
                                      <th className="py-1 pr-3 font-semibold">Result</th>
                                      <th className="py-1 pr-3 font-semibold">Runtime</th>
                                      <th className="py-1 font-semibold">Memory</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {s.testCaseResults.map((tc, idx) => (
                                      <tr key={tc.testCaseId}>
                                        <td className="py-1.5 pr-3 font-mono text-slate-600">#{idx + 1}</td>
                                        <td className="py-1.5 pr-3 text-slate-500">{tc.hidden ? 'Hidden' : 'Sample'}</td>
                                        <td className="py-1.5 pr-3">
                                          <span className={`font-semibold ${tc.status === 'ACCEPTED' ? 'text-emerald-600' : 'text-rose-600'}`}>
                                            {tc.status.replace('_', ' ')}
                                          </span>
                                        </td>
                                        <td className="py-1.5 pr-3 text-slate-600">{tc.timeMs == null ? '—' : `${tc.timeMs} ms`}</td>
                                        <td className="py-1.5 text-slate-600">{fmtMem(tc.memoryKb)}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )}
                          </div>
                        )}

                        <details className="group">
                          <summary className="cursor-pointer select-none px-4 py-2 text-xs font-semibold text-indigo-600 hover:bg-slate-50">
                            View submitted source code
                          </summary>
                          <pre className="max-h-56 overflow-auto bg-slate-950 p-3.5 font-mono text-xs text-slate-100">
                            {s.sourceCode}
                          </pre>
                        </details>
                      </div>
                    ))}
                  </div>
                )}
                <p className="mt-2 text-[11px] text-slate-400">
                  Time and space complexity values are static heuristic estimates based on loops, recursion, sorting, and allocations.
                </p>
              </div>

              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Proctoring violations ({attemptModal.violations.length})
                </h3>
                {attemptModal.violations.length === 0 ? (
                  <p className="mt-2 text-sm text-emerald-600">No violations logged.</p>
                ) : (
                  <ul className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200">
                    {attemptModal.violations.map(v => (
                      <li key={v.id} className="flex items-center justify-between px-3.5 py-2.5 text-xs">
                        <span className="font-semibold text-rose-700">{v.type.replace('_', ' ')}</span>
                        <span className="text-slate-500">{fmtDate(v.createdAt)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </Modal>
        )}

        {restartExamModal && (
          <Modal
            title="Restart exam"
            subtitle={`Reopen "${restartExamModal.title}" starting now.`}
            onClose={() => !restartBusy && setRestartExamModal(null)}
          >
            <form onSubmit={submitRestartExam} className="space-y-4">
              <div className="space-y-1.5">
                <span className="text-xs font-semibold text-slate-700">Keep exam window open for (minutes)</span>
                <input
                  type="number"
                  min={5}
                  max={10080}
                  required
                  value={restartMinutes}
                  onChange={e => setRestartMinutes(Number(e.target.value))}
                  className={inputCls}
                />
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {[60, 120, 240, 1440].map(m => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setRestartMinutes(m)}
                      className={`cursor-pointer rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                        restartMinutes === m
                          ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {m < 1440 ? `${m / 60}h` : '24h'}
                    </button>
                  ))}
                </div>
              </div>
              <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={restartAllowAll}
                  onChange={e => setRestartAllowAll(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-indigo-600"
                />
                <span>
                  <strong className="block text-slate-900">Allow all previous students to retake</strong>
                  Previous submissions and violation logs remain saved for audit. Students get a fresh attempt and timer.
                </span>
              </label>
              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button type="button" disabled={restartBusy} onClick={() => setRestartExamModal(null)} className="cursor-pointer rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
                  Cancel
                </button>
                <button type="submit" disabled={restartBusy} className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60">
                  {restartBusy && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white" />}
                  Restart exam now
                </button>
              </div>
            </form>
          </Modal>
        )}

        {restartAttemptTarget && (
          <Modal
            title="Restart student exam?"
            subtitle={`${restartAttemptTarget.fullName} · ${restartAttemptTarget.rollNo}`}
            onClose={() => !restartBusy && setRestartAttemptTarget(null)}
          >
            <p className="text-sm leading-relaxed text-slate-600">
              This will let <strong>{restartAttemptTarget.fullName}</strong> start a fresh attempt (with a new timer and random question set). Their previous attempt, submissions, and violation logs remain saved in the database.
            </p>
            {selected.windowState !== 'ACTIVE' && (
              <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800">
                <IconAlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <span>
                  This exam is currently <strong>{selected.windowState}</strong>. Click <strong>Restart exam</strong> at the top to reopen the exam window so the student can enter.
                </span>
              </div>
            )}
            <div className="mt-6 flex items-center justify-end gap-2.5">
              <button type="button" disabled={restartBusy} onClick={() => setRestartAttemptTarget(null)} className="cursor-pointer rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
                Cancel
              </button>
              <button type="button" disabled={restartBusy} onClick={submitRestartAttempt} className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60">
                {restartBusy && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white" />}
                Allow restart
              </button>
            </div>
          </Modal>
        )}

        {removeAttemptTarget && (
          <Modal
            title={`Remove Attempt #${removeAttemptTarget.attemptNo}?`}
            subtitle={`${removeAttemptTarget.fullName} · ${removeAttemptTarget.rollNo}`}
            onClose={() => !restartBusy && setRemoveAttemptTarget(null)}
          >
            <p className="text-sm leading-relaxed text-slate-600">
              This will permanently delete <strong>Attempt #{removeAttemptTarget.attemptNo}</strong> for{' '}
              <strong>{removeAttemptTarget.fullName}</strong> along with its submissions, drafts, sessions, and violation logs.
            </p>
            <div className="mt-6 flex items-center justify-end gap-2.5">
              <button type="button" disabled={restartBusy} onClick={() => setRemoveAttemptTarget(null)} className="cursor-pointer rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
                Cancel
              </button>
              <button type="button" disabled={restartBusy} onClick={submitRemoveAttempt} className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-60">
                {restartBusy && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white" />}
                Remove attempt
              </button>
            </div>
          </Modal>
        )}

        {toast && (
          <div className={`fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-xl border bg-white px-4 py-3 text-sm font-medium shadow-lg animate-toast ${toast.kind === 'success' ? 'border-emerald-200 text-emerald-800' : 'border-rose-200 text-rose-700'}`}>
            {toast.kind === 'success' ? <IconCheckCircle className="h-4 w-4 text-emerald-500" /> : <IconAlert className="h-4 w-4 text-rose-500" />}
            {toast.text}
          </div>
        )}
      </div>
    );
  }

  // ---------- Exams List View ----------
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Exams & question sets</h1>
          <p className="mt-1 text-sm text-slate-500">
            Create coding examinations with 3 question sets (A, B, C) randomly assigned to each student.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => loadList()}
            className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <IconRefresh className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => setExamModal({ open: true })}
            className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm shadow-indigo-600/20 hover:bg-indigo-700"
          >
            <IconPlus className="h-4 w-4" />
            Create exam
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          <IconAlert className="h-4 w-4" />
          {error}
        </div>
      )}

      {loading && exams.length === 0 ? (
        <div className="grid gap-4 md:grid-cols-2">
          {[0, 1].map(i => (
            <div key={i} className="h-44 animate-pulse rounded-2xl border border-slate-200 bg-white p-5" />
          ))}
        </div>
      ) : exams.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
            <IconLayers className="h-6 w-6" />
          </div>
          <p className="text-sm font-semibold text-slate-900">No examinations yet</p>
          <p className="mt-1 text-sm text-slate-500">
            Create your first exam and add coding problems to Set A, Set B, and Set C.
          </p>
          <button
            type="button"
            onClick={() => setExamModal({ open: true })}
            className="mt-5 inline-flex cursor-pointer items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            <IconPlus className="h-4 w-4" />
            Create exam
          </button>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {exams.map(e => (
            <div key={e.id} className="flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs transition hover:border-indigo-200 hover:shadow-md">
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${WINDOW_BADGE[e.windowState]}`}>
                      {e.windowState}
                    </span>
                    <h2 className="mt-2 text-lg font-bold text-slate-900">{e.title}</h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => deleteExam(e)}
                    aria-label={`Delete ${e.title}`}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <IconTrash className="h-4 w-4" />
                  </button>
                </div>
                {e.description && <p className="line-clamp-2 text-sm text-slate-500">{e.description}</p>}

                <div className="flex flex-wrap gap-1.5 pt-1">
                  {(['A', 'B', 'C'] as QSet[]).map(s => (
                    <span key={s} className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold ring-1 ring-inset ${SET_STYLES[s].pill}`}>
                      Set {s}: {e.setCounts[s]}
                    </span>
                  ))}
                  <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
                    {e.attemptCount} attempts
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                  <span className="inline-flex items-center gap-1">
                    <IconClock className="h-3.5 w-3.5" />
                    {e.durationMinutes} min
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <IconCalendar className="h-3.5 w-3.5" />
                    {fmtDate(e.startsAt)}
                  </span>
                </div>
              </div>

              <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => openExam(e.id, 'questions')}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                >
                  <IconLayers className="h-3.5 w-3.5" />
                  Manage sets
                </button>
                <button
                  type="button"
                  onClick={() => openExam(e.id, 'monitor')}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <IconActivity className="h-3.5 w-3.5" />
                  Monitor
                </button>
                {e.status === 'DRAFT' && (
                  <button
                    type="button"
                    onClick={() => changeStatus(e.id, 'PUBLISHED')}
                    className="ml-auto cursor-pointer rounded-xl bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200 hover:bg-emerald-100"
                  >
                    Publish
                  </button>
                )}
                {(e.windowState === 'ENDED' || e.status === 'ARCHIVED') && (
                  <button
                    type="button"
                    onClick={() => {
                      setRestartMinutes(Math.max(e.durationMinutes + 30, 120));
                      setRestartAllowAll(false);
                      setRestartExamModal({ open: true, examId: e.id, title: e.title, defaultOpenMin: Math.max(e.durationMinutes + 30, 120) });
                    }}
                    className="ml-auto inline-flex cursor-pointer items-center gap-1 rounded-xl bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-200 hover:bg-indigo-100"
                  >
                    <IconRefresh className="h-3 w-3" />
                    Restart
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {examModal.open && (
        <ExamFormModal
          initial={examModal.initial}
          onClose={() => setExamModal({ open: false })}
          onSaved={detail => {
            setExamModal({ open: false });
            setSelected(detail);
            setSubView('questions');
            setActiveSet('A');
            loadList();
            notify('success', 'Exam created! Now add questions to Sets A, B, and C.');
          }}
        />
      )}

      {restartExamModal && (
        <Modal
          title="Restart exam"
          subtitle={`Reopen "${restartExamModal.title}" starting now.`}
          onClose={() => !restartBusy && setRestartExamModal(null)}
        >
          <form onSubmit={submitRestartExam} className="space-y-4">
            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">Keep exam window open for (minutes)</span>
              <input
                type="number"
                min={5}
                max={10080}
                required
                value={restartMinutes}
                onChange={e => setRestartMinutes(Number(e.target.value))}
                className={inputCls}
              />
              <div className="flex flex-wrap gap-1.5 pt-1">
                {[60, 120, 240, 1440].map(m => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setRestartMinutes(m)}
                    className={`cursor-pointer rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                      restartMinutes === m
                        ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {m < 1440 ? `${m / 60}h` : '24h'}
                  </button>
                ))}
              </div>
            </div>
            <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={restartAllowAll}
                onChange={e => setRestartAllowAll(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-indigo-600"
              />
              <span>
                <strong className="block text-slate-900">Allow all previous students to retake</strong>
                Previous submissions and violation logs remain saved for audit. Students get a fresh attempt and timer.
              </span>
            </label>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button type="button" disabled={restartBusy} onClick={() => setRestartExamModal(null)} className="cursor-pointer rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
                Cancel
              </button>
              <button type="submit" disabled={restartBusy} className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60">
                {restartBusy && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white" />}
                Restart exam now
              </button>
            </div>
          </form>
        </Modal>
      )}

      {toast && (
        <div className={`fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-xl border bg-white px-4 py-3 text-sm font-medium shadow-lg animate-toast ${toast.kind === 'success' ? 'border-emerald-200 text-emerald-800' : 'border-rose-200 text-rose-700'}`}>
          {toast.kind === 'success' ? <IconCheckCircle className="h-4 w-4 text-emerald-500" /> : <IconAlert className="h-4 w-4 text-rose-500" />}
          {toast.text}
        </div>
      )}
    </div>
  );
}
