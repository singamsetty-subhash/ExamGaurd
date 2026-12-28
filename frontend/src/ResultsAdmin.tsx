import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { api, message } from './api';
import {
  IconAlert,
  IconAward,
  IconCheckCircle,
  IconDownload,
  IconEdit,
  IconRefresh,
  IconSearch,
  IconX,
} from './Icons';

type QSet = 'A' | 'B' | 'C';
type ExamOpt = { id: number; title: string; windowState: string };

type ResultRow = {
  rank: number;
  attemptId: number;
  attemptNo: number;
  fullName: string;
  email: string;
  rollNo: string;
  department: string;
  institution: string;
  assignedSet: QSet;
  status: 'IN_PROGRESS' | 'SUBMITTED' | 'AUTO_SUBMITTED' | 'TERMINATED';
  submissionsCount: number;
  autoScore: number;
  adjustment: number;
  finalScore: number;
  maxMarks: number;
  percentage: number | null;
  passedCases: number;
  failedCases: number;
  totalCases: number;
  failedRatePct: number | null;
  runTotal: number;
  runFailed: number;
  runFailedRatePct: number | null;
  timeTakenSec: number | null;
  avgTimeMs: number | null;
  peakMemoryKb: number | null;
  timeComplexity: string | null;
  spaceComplexity: string | null;
  violationCount: number;
  startedAt: string;
  endedAt: string | null;
};

type ResultsPayload = {
  summary: {
    totalStudents: number;
    submittedCount: number;
    terminatedCount: number;
    avgScore: number;
    highestScore: number;
    maxMarks: number;
    avgFailedRatePct: number | null;
  };
  rows: ResultRow[];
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
  runStats: { totalRuns: number; passedRuns: number; failedRuns: number; failedRatePct: number };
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
    testCaseResults: { testCaseId: number; hidden: boolean; status: string; timeMs: number | null; memoryKb: number | null }[];
  }[];
  violations: { id: number; type: string; createdAt: string }[];
};

const SET_PILL: Record<QSet, string> = {
  A: 'bg-indigo-50 text-indigo-700 ring-indigo-200',
  B: 'bg-violet-50 text-violet-700 ring-violet-200',
  C: 'bg-sky-50 text-sky-700 ring-sky-200',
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
  return kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${kb} KB`;
};

const fmtDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';

const csvEscape = (v: unknown) => {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export default function ResultsAdmin() {
  const [exams, setExams] = useState<ExamOpt[]>([]);
  const [examId, setExamId] = useState<number | null>(null);
  const [data, setData] = useState<ResultsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [search, setSearch] = useState('');
  const [setFilter, setSetFilter] = useState<QSet | ''>('');
  const [statusFilter, setStatusFilter] = useState('');
  const [sortBy, setSortBy] = useState<'rank' | 'fastest' | 'failRate' | 'violations'>('rank');

  const [detail, setDetail] = useState<AttemptDetail | null>(null);
  const [evaluating, setEvaluating] = useState(false);

  const [adjustTarget, setAdjustTarget] = useState<ResultRow | null>(null);
  const [adjustVal, setAdjustVal] = useState('0');
  const [adjustReason, setAdjustReason] = useState('');
  const [adjustBusy, setAdjustBusy] = useState(false);

  const [toast, setToast] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const notify = useCallback((kind: 'success' | 'error', text: string) => {
    setToast({ kind, text });
    window.setTimeout(() => setToast(null), 3500);
  }, []);

  const loadExams = useCallback(() => {
    return api
      .get<ExamOpt[]>('/admin/exams')
      .then(r => {
        setExams(r.data);
        setExamId(curr => curr ?? (r.data[0]?.id ?? null));
      })
      .catch(e => setError(message(e)));
  }, []);

  const loadResults = useCallback((id: number) => {
    setLoading(true);
    setError('');
    return api
      .get<ResultsPayload>(`/admin/exams/${id}/results`)
      .then(r => setData(r.data))
      .catch(e => setError(message(e)))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadExams().finally(() => setLoading(false));
  }, [loadExams]);

  useEffect(() => {
    if (examId != null) loadResults(examId);
  }, [examId, loadResults]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = (data?.rows ?? []).filter(r => {
      if (setFilter && r.assignedSet !== setFilter) return false;
      if (statusFilter && r.status !== statusFilter) return false;
      if (q) {
        const hit = [r.fullName, r.rollNo, r.email, r.department, r.institution].some(v =>
          v.toLowerCase().includes(q),
        );
        if (!hit) return false;
      }
      return true;
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'fastest') return (a.timeTakenSec ?? 1e9) - (b.timeTakenSec ?? 1e9);
      if (sortBy === 'failRate') return (a.failedRatePct ?? 101) - (b.failedRatePct ?? 101);
      if (sortBy === 'violations') return b.violationCount - a.violationCount;
      return a.rank - b.rank;
    });
  }, [data, search, setFilter, statusFilter, sortBy]);

  async function openDetail(attemptId: number) {
    if (examId == null) return;
    try {
      const r = await api.get<AttemptDetail>(`/admin/exams/${examId}/attempts/${attemptId}`);
      setDetail(r.data);
    } catch (e) {
      notify('error', message(e));
    }
  }

  async function evaluateNow(attemptId: number) {
    if (examId == null) return;
    setEvaluating(true);
    try {
      const r = await api.post<AttemptDetail>(`/admin/exams/${examId}/attempts/${attemptId}/evaluate`);
      setDetail(r.data);
      await loadResults(examId);
      notify('success', 'Submissions evaluated and results updated.');
    } catch (e) {
      notify('error', message(e));
    } finally {
      setEvaluating(false);
    }
  }

  async function submitAdjustment(e: FormEvent) {
    e.preventDefault();
    if (examId == null || !adjustTarget) return;
    setAdjustBusy(true);
    try {
      await api.patch(`/admin/exams/${examId}/attempts/${adjustTarget.attemptId}/adjustment`, {
        adjustment: Number(adjustVal),
        reason: adjustReason,
      });
      await loadResults(examId);
      notify('success', `Updated score adjustment for ${adjustTarget.fullName}.`);
      setAdjustTarget(null);
    } catch (err) {
      notify('error', message(err));
    } finally {
      setAdjustBusy(false);
    }
  }

  function exportCsv() {
    if (!data || !examId) return;
    const examTitle = exams.find(e => e.id === examId)?.title ?? 'exam';
    const headers = [
      'Rank', 'Name', 'Roll No', 'Email', 'Department', 'Institution', 'Set', 'Status',
      'Auto Score', 'Adjustment', 'Final Score', 'Max Marks', 'Percent',
      'Passed Cases', 'Failed Cases', 'Total Cases', 'Failed Rate %',
      'Run Failed', 'Run Total', 'Run Failed Rate %',
      'Time Taken (sec)', 'Avg Runtime (ms)', 'Peak Memory (KB)',
      'Est. Time Complexity', 'Est. Space Complexity', 'Violations',
    ];
    const lines = [headers.join(',')];
    for (const r of filtered) {
      lines.push(
        [
          r.rank, r.fullName, r.rollNo, r.email, r.department, r.institution, r.assignedSet, r.status,
          r.autoScore, r.adjustment, r.finalScore, r.maxMarks, r.percentage ?? '',
          r.passedCases, r.failedCases, r.totalCases, r.failedRatePct ?? '',
          r.runFailed, r.runTotal, r.runFailedRatePct ?? '',
          r.timeTakenSec ?? '', r.avgTimeMs ?? '', r.peakMemoryKb ?? '',
          r.timeComplexity ?? '', r.spaceComplexity ?? '', r.violationCount,
        ]
          .map(csvEscape)
          .join(','),
      );
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${examTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-results.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Results & leaderboard</h1>
          <p className="mt-1 text-sm text-slate-500">
            Ranked scores based on each participant's final submitted answers, failed test case rates, runtime, memory, and complexity estimates.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Select exam"
            value={examId ?? ''}
            onChange={e => setExamId(e.target.value ? Number(e.target.value) : null)}
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-800 outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10"
          >
            {exams.length === 0 ? (
              <option value="">No exams yet</option>
            ) : (
              exams.map(e => (
                <option key={e.id} value={e.id}>
                  {e.title} ({e.windowState})
                </option>
              ))
            )}
          </select>
          <button
            type="button"
            disabled={examId == null || loading}
            onClick={() => examId != null && loadResults(examId)}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <IconRefresh className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            disabled={!data || filtered.length === 0}
            onClick={exportCsv}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm shadow-indigo-600/20 hover:bg-indigo-700 disabled:opacity-50"
          >
            <IconDownload className="h-4 w-4" />
            Export CSV
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          <IconAlert className="h-4 w-4 shrink-0" />
          {error}
        </div>
      )}

      {/* Summary KPI Cards */}
      {data && (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
          <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Participants</p>
            <p className="mt-1.5 text-2xl font-bold text-slate-900">{data.summary.totalStudents}</p>
            <p className="text-xs text-slate-500">{data.summary.submittedCount} submitted</p>
          </div>
          <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Average score</p>
            <p className="mt-1.5 text-2xl font-bold text-slate-900">
              {data.summary.avgScore} <span className="text-xs font-medium text-slate-400">/ {data.summary.maxMarks}</span>
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Highest score</p>
            <p className="mt-1.5 text-2xl font-bold text-emerald-600">{data.summary.highestScore}</p>
          </div>
          <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Avg failed rate</p>
            <p className={`mt-1.5 text-2xl font-bold ${
              data.summary.avgFailedRatePct == null
                ? 'text-slate-400'
                : data.summary.avgFailedRatePct === 0
                  ? 'text-emerald-600'
                  : 'text-rose-600'
            }`}>
              {data.summary.avgFailedRatePct == null ? '—' : `${data.summary.avgFailedRatePct}%`}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Terminated</p>
            <p className={`mt-1.5 text-2xl font-bold ${data.summary.terminatedCount > 0 ? 'text-rose-600' : 'text-slate-900'}`}>
              {data.summary.terminatedCount}
            </p>
          </div>
        </div>
      )}

      {/* Results Table Card */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative w-full lg:w-72">
            <IconSearch className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search name, roll no, email…"
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2 pl-9 pr-3 text-sm outline-none focus:border-indigo-500 focus:bg-white focus:ring-4 focus:ring-indigo-500/10"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={setFilter}
              onChange={e => setSetFilter(e.target.value as QSet | '')}
              aria-label="Filter by set"
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700"
            >
              <option value="">All sets</option>
              <option value="A">Set A</option>
              <option value="B">Set B</option>
              <option value="C">Set C</option>
            </select>
            <select
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value)}
              aria-label="Filter by status"
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700"
            >
              <option value="">All statuses</option>
              <option value="SUBMITTED">Submitted</option>
              <option value="AUTO_SUBMITTED">Auto-submitted</option>
              <option value="TERMINATED">Terminated</option>
              <option value="IN_PROGRESS">In progress</option>
            </select>
            <select
              value={sortBy}
              onChange={e => setSortBy(e.target.value as typeof sortBy)}
              aria-label="Sort by"
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700"
            >
              <option value="rank">Sort: Rank</option>
              <option value="fastest">Sort: Fastest time</option>
              <option value="failRate">Sort: Lowest fail rate</option>
              <option value="violations">Sort: Most flags</option>
            </select>
          </div>
        </div>

        {loading ? (
          <div className="p-12 text-center text-sm text-slate-500">Loading results…</div>
        ) : exams.length === 0 ? (
          <div className="p-16 text-center">
            <IconAward className="mx-auto h-10 w-10 text-slate-300" />
            <p className="mt-3 text-sm font-semibold text-slate-900">No exams created yet</p>
            <p className="mt-1 text-sm text-slate-500">Results will appear here once students attempt an exam.</p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-16 text-center">
            <IconAward className="mx-auto h-10 w-10 text-slate-300" />
            <p className="mt-3 text-sm font-semibold text-slate-900">No matching results</p>
            <p className="mt-1 text-sm text-slate-500">Try clearing filters or wait for participants to start this exam.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[960px] text-left text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="px-4 py-3">Rank</th>
                  <th className="px-4 py-3">Participant</th>
                  <th className="px-3 py-3">Set</th>
                  <th className="px-3 py-3">Status</th>
                  <th className="px-3 py-3">Final score</th>
                  <th className="px-3 py-3">Failed rate</th>
                  <th className="px-3 py-3">Time taken</th>
                  <th className="px-3 py-3">Runtime / Mem</th>
                  <th className="px-3 py-3">Complexity (est.)</th>
                  <th className="px-3 py-3">Flags</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map(r => (
                  <tr key={r.attemptId} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3.5">
                      <span
                        className={`inline-flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${
                          r.rank === 1
                            ? 'bg-amber-100 text-amber-800 ring-1 ring-amber-300'
                            : r.rank === 2
                              ? 'bg-slate-200 text-slate-800'
                              : r.rank === 3
                                ? 'bg-orange-100 text-orange-800'
                                : 'bg-slate-50 text-slate-600'
                        }`}
                      >
                        {r.rank}
                      </span>
                    </td>
                    <td className="px-4 py-3.5">
                      <p className="font-semibold text-slate-900">{r.fullName}</p>
                      <p className="text-xs text-slate-500">
                        {r.rollNo} · {r.department || r.email}
                      </p>
                    </td>
                    <td className="px-3 py-3.5">
                      <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-bold ring-1 ring-inset ${SET_PILL[r.assignedSet]}`}>
                        Set {r.assignedSet}
                      </span>
                    </td>
                    <td className="px-3 py-3.5 text-xs font-semibold">
                      <span
                        className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 ring-1 ring-inset ${
                          r.status === 'TERMINATED'
                            ? 'bg-rose-50 text-rose-700 ring-rose-200'
                            : r.status === 'IN_PROGRESS'
                              ? 'bg-indigo-50 text-indigo-700 ring-indigo-200'
                              : 'bg-emerald-50 text-emerald-700 ring-emerald-200'
                        }`}
                      >
                        {r.status.replace('_', ' ')}
                      </span>
                    </td>
                    <td className="px-3 py-3.5">
                      <p className="font-bold text-slate-900">
                        {r.finalScore} <span className="text-xs font-normal text-slate-400">/ {r.maxMarks}</span>
                      </p>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-500">
                        {r.percentage != null && <span>{r.percentage}%</span>}
                        {Number(r.adjustment) !== 0 && (
                          <span className={Number(r.adjustment) > 0 ? 'text-emerald-600' : 'text-rose-600'}>
                            ({Number(r.adjustment) > 0 ? '+' : ''}{r.adjustment})
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-3.5 text-xs">
                      {r.totalCases > 0 ? (
                        <>
                          <span className={`font-bold ${r.failedCases > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                            {r.failedRatePct}%
                          </span>
                          <p className="text-[11px] text-slate-500">
                            {r.failedCases}/{r.totalCases} failed
                          </p>
                        </>
                      ) : r.runTotal > 0 ? (
                        <>
                          <span className={`font-bold ${r.runFailed > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
                            {r.runFailedRatePct}% runs
                          </span>
                          <p className="text-[11px] text-slate-500">
                            {r.runFailed}/{r.runTotal} failed
                          </p>
                        </>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-3 py-3.5 whitespace-nowrap text-xs font-medium text-slate-700">
                      {fmtDuration(r.timeTakenSec)}
                    </td>
                    <td className="px-3 py-3.5 whitespace-nowrap text-xs text-slate-600">
                      <p>{r.avgTimeMs == null ? '—' : `${r.avgTimeMs} ms`}</p>
                      <p className="text-[11px] text-slate-400">{fmtMem(r.peakMemoryKb)}</p>
                    </td>
                    <td className="px-3 py-3.5 text-xs">
                      {r.timeComplexity ? (
                        <div className="flex flex-col gap-1">
                          <span className="inline-flex w-fit rounded bg-indigo-50 px-1.5 py-0.5 font-mono text-[11px] font-bold text-indigo-700">
                            T: {r.timeComplexity}
                          </span>
                          <span className="inline-flex w-fit rounded bg-violet-50 px-1.5 py-0.5 font-mono text-[11px] font-bold text-violet-700">
                            S: {r.spaceComplexity}
                          </span>
                        </div>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-3 py-3.5">
                      <span className={`font-semibold ${r.violationCount > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                        {r.violationCount}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setAdjustTarget(r);
                            setAdjustVal(String(r.adjustment ?? 0));
                            setAdjustReason('');
                          }}
                          title="Adjust score"
                          className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <IconEdit className="h-3 w-3" />
                          Adjust
                        </button>
                        <button
                          type="button"
                          onClick={() => openDetail(r.attemptId)}
                          className="cursor-pointer rounded-lg bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-200 hover:bg-indigo-100"
                        >
                          Details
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

      {/* Adjust Score Modal */}
      {adjustTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]"
          onClick={() => !adjustBusy && setAdjustTarget(null)}
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl" onClick={e => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold text-slate-900">Adjust score</h2>
                <p className="text-sm text-slate-500">
                  {adjustTarget.fullName} · Auto score: {adjustTarget.autoScore} / {adjustTarget.maxMarks}
                </p>
              </div>
              <button type="button" onClick={() => setAdjustTarget(null)} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100">
                <IconX className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={submitAdjustment} className="mt-4 space-y-4">
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">Adjustment marks (use negative for penalty)</span>
                <input
                  type="number"
                  step="0.5"
                  required
                  value={adjustVal}
                  onChange={e => setAdjustVal(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2 text-sm outline-none focus:border-indigo-500 focus:bg-white focus:ring-4 focus:ring-indigo-500/10"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">Reason (audit log)</span>
                <input
                  type="text"
                  value={adjustReason}
                  onChange={e => setAdjustReason(e.target.value)}
                  placeholder="e.g., Partial credit for edge case"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2 text-sm outline-none focus:border-indigo-500 focus:bg-white focus:ring-4 focus:ring-indigo-500/10"
                />
              </label>
              <p className="rounded-xl bg-slate-50 px-3.5 py-2 text-xs text-slate-600">
                New final score: <strong>{(Number(adjustTarget.autoScore) + Number(adjustVal || 0)).toFixed(2)}</strong> / {adjustTarget.maxMarks}
              </p>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setAdjustTarget(null)} className="cursor-pointer rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
                  Cancel
                </button>
                <button type="submit" disabled={adjustBusy} className="cursor-pointer rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60">
                  Save adjustment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Full Student Performance Detail Modal */}
      {detail && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px] overflow-y-auto"
          onClick={() => setDetail(null)}
          role="dialog"
          aria-modal="true"
        >
          <div className="my-auto flex max-h-[90vh] w-full max-w-3xl flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl" onClick={e => e.stopPropagation()}>
            <div className="flex shrink-0 items-start justify-between border-b border-slate-100 px-6 py-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  {detail.fullName} — Set {detail.assignedSet}
                </h2>
                <p className="text-sm text-slate-500">
                  {detail.rollNo ? `${detail.rollNo} · ` : ''}{detail.status.replace('_', ' ')} · Started {fmtDate(detail.startedAt)}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {detail.submissions.length > 0 && (
                  <button
                    type="button"
                    disabled={evaluating}
                    onClick={() => evaluateNow(detail.attemptId)}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-60"
                  >
                    <IconRefresh className={`h-3 w-3 ${evaluating ? 'animate-spin' : ''}`} />
                    {evaluating ? 'Evaluating…' : 'Evaluate / re-run'}
                  </button>
                )}
                <button type="button" onClick={() => setDetail(null)} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100">
                  <IconX className="h-4.5 w-4.5" />
                </button>
              </div>
            </div>
            <div className="overflow-y-auto p-6 space-y-5">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p className="text-[10px] font-bold uppercase text-slate-500">Score</p>
                  <p className="mt-1 text-lg font-bold text-slate-900">{detail.autoScore} / {detail.totalMaxMarks}</p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p className="text-[10px] font-bold uppercase text-slate-500">Failed test rate</p>
                  <p className="mt-1 text-lg font-bold text-rose-600">
                    {detail.overallFailedRatePct == null ? '—' : `${detail.overallFailedRatePct}%`}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p className="text-[10px] font-bold uppercase text-slate-500">Time taken</p>
                  <p className="mt-1 text-lg font-bold text-slate-900">{fmtDuration(detail.timeTakenTotalSec)}</p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p className="text-[10px] font-bold uppercase text-slate-500">Peak memory</p>
                  <p className="mt-1 text-lg font-bold text-slate-900">{fmtMem(detail.peakMemoryKb)}</p>
                </div>
              </div>

              {detail.submissions.map(s => (
                <div key={s.id} className="overflow-hidden rounded-xl border border-slate-200">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-4 py-2.5 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-slate-900">{s.questionTitle}</span>
                      {s.isFinal && (
                        <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700 ring-1 ring-inset ring-indigo-200">
                          Final
                        </span>
                      )}
                      <span className="rounded bg-slate-200/80 px-1.5 py-0.5 font-semibold text-slate-700">{s.language}</span>
                      <span className="font-semibold text-slate-600">{s.status.replace('_', ' ')}</span>
                    </div>
                    <span className="font-semibold text-slate-800">
                      {s.score == null ? '—' : `${s.score} / ${s.maxMarks}`}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-3 border-b border-slate-100 px-4 py-2.5 text-xs sm:grid-cols-4">
                    <div>
                      <span className="block text-[10px] uppercase text-slate-400">Time to submit</span>
                      <span className="font-semibold">{fmtDuration(s.timeTakenSec)}</span>
                    </div>
                    <div>
                      <span className="block text-[10px] uppercase text-slate-400">Failed rate</span>
                      <span className={`font-semibold ${(s.testCasesFailed ?? 0) > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                        {s.testCasesTotal > 0 ? `${s.testCasesFailed}/${s.testCasesTotal} (${s.failedRatePct}%)` : '—'}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[10px] uppercase text-slate-400">Time complexity (est.)</span>
                      <span className="font-mono font-bold text-indigo-700">{s.timeComplexity}</span>
                    </div>
                    <div>
                      <span className="block text-[10px] uppercase text-slate-400">Space complexity (est.)</span>
                      <span className="font-mono font-bold text-violet-700">{s.spaceComplexity}</span>
                    </div>
                  </div>
                  <details>
                    <summary className="cursor-pointer px-4 py-2 text-xs font-semibold text-indigo-600 hover:bg-slate-50">
                      View source code
                    </summary>
                    <pre className="max-h-56 overflow-auto bg-slate-950 p-3.5 font-mono text-xs text-slate-100">
                      {s.sourceCode}
                    </pre>
                  </details>
                </div>
              ))}
            </div>
          </div>
        </div>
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
