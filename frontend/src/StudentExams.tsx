import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api, message } from './api';
import {
  BrandLogo,
  IconAlert,
  IconAlertTriangle,
  IconCalendar,
  IconCheckCircle,
  IconClock,
  IconCode,
  IconCopy,
  IconLayers,
  IconMaximize,
  IconPlay,
  IconRefresh,
  IconSend,
  IconShieldCheck,
  IconTerminal,
  IconX,
} from './Icons';

type QSet = 'A' | 'B' | 'C';
type Language = 'C' | 'CPP' | 'JAVA' | 'PYTHON' | 'JAVASCRIPT';

type StudentExam = {
  id: number;
  title: string;
  description: string;
  instructions: string;
  startsAt: string;
  endsAt: string;
  durationMinutes: number;
  maxSubmissions: number;
  languages: Language[];
  setCount: number;
  windowState: 'UPCOMING' | 'ACTIVE' | 'ENDED';
  serverNow: string;
  attempt: {
    id: number;
    status: 'IN_PROGRESS' | 'SUBMITTED' | 'AUTO_SUBMITTED' | 'TERMINATED';
    assignedSet: QSet;
    startedAt: string;
    deadlineAt: string;
    endedAt: string | null;
  } | null;
};

type ExamQuestion = {
  id: number;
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
};

type SubmissionItem = {
  id: number;
  questionId: number;
  language: Language;
  sourceCode: string;
  status: string;
  submittedAt: string;
};

type Workspace = {
  attemptId: number;
  examId: number;
  examTitle: string;
  instructions: string;
  maxSubmissions: number;
  status: 'IN_PROGRESS' | 'SUBMITTED' | 'AUTO_SUBMITTED' | 'TERMINATED';
  assignedSet: QSet;
  sessionId: string;
  startedAt: string;
  deadlineAt: string;
  endedAt: string | null;
  serverNow: string;
  languages: Language[];
  questions: ExamQuestion[];
  drafts: { questionId: number; language: Language; sourceCode: string; savedAt: string }[];
  submissions: SubmissionItem[];
  violationCount: number;
  strikeCount: number;
  maxViolations: number;
};

const LANG_LABEL: Record<Language, string> = {
  C: 'C',
  CPP: 'C++',
  JAVA: 'Java',
  PYTHON: 'Python',
  JAVASCRIPT: 'JavaScript',
};

const TEMPLATES: Record<Language, string> = {
  PYTHON: `def solve():\n    # Read input from stdin and print output\n    pass\n\nif __name__ == "__main__":\n    solve()\n`,
  JAVA: `import java.util.*;\n\npublic class Main {\n    public static void main(String[] args) {\n        Scanner sc = new Scanner(System.in);\n        // Write your solution here\n    }\n}\n`,
  CPP: `#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    ios::sync_with_stdio(false);\n    cin.tie(nullptr);\n    // Write your solution here\n    return 0;\n}\n`,
  C: `#include <stdio.h>\n\nint main() {\n    // Write your solution here\n    return 0;\n}\n`,
  JAVASCRIPT: `'use strict';\nconst fs = require('fs');\nconst input = fs.readFileSync(0, 'utf8').trim();\n// Write your solution here\n`,
};

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

function fmtRemaining(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

const makeUuid = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
        const r = (Math.random() * 16) | 0;
        return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
      });

// ---------- Student Exam List View ----------
export function StudentExamsList() {
  const nav = useNavigate();
  const [exams, setExams] = useState<StudentExam[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [starting, setStarting] = useState<StudentExam | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    setError('');
    return api
      .get<StudentExam[]>('/student/exams')
      .then(r => setExams(r.data))
      .catch(e => setError(message(e)))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function begin(exam: StudentExam) {
    setBusy(true);
    setError('');
    try {
      // Request fullscreen on user gesture for exam mode
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        document.documentElement.requestFullscreen().catch(() => undefined);
      }
      const res = await api.post<{ attemptId: number; sessionId: string }>(`/student/exams/${exam.id}/start`);
      sessionStorage.setItem(`eg_session_${res.data.attemptId}`, res.data.sessionId);
      setStarting(null);
      nav(`/exam/${res.data.attemptId}`);
    } catch (e) {
      setError(message(e));
      setStarting(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Examinations</h1>
          <p className="mt-1 text-sm text-slate-500">
            Select an active assessment to enter proctored exam mode. Each student receives one randomly assigned question set (A, B, or C).
          </p>
        </div>
        <button
          type="button"
          onClick={() => load()}
          className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          <IconRefresh className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          <IconAlert className="h-4 w-4 shrink-0" />
          {error}
        </div>
      )}

      {loading && exams.length === 0 ? (
        <div className="grid gap-4 md:grid-cols-2">
          {[0, 1].map(i => (
            <div key={i} className="h-48 animate-pulse rounded-2xl border border-slate-200 bg-white" />
          ))}
        </div>
      ) : exams.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
            <IconShieldCheck className="h-6 w-6" />
          </div>
          <p className="text-sm font-semibold text-slate-900">No examinations scheduled right now</p>
          <p className="mt-1 text-sm text-slate-500">
            Your account is approved. Published exams will appear here automatically.
          </p>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {exams.map(e => {
            const att = e.attempt;
            const inProgress = att?.status === 'IN_PROGRESS';
            const completed = att && att.status !== 'IN_PROGRESS';
            const canStart = e.windowState === 'ACTIVE' && !att;
            return (
              <div key={e.id} className="flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs transition hover:border-indigo-200 hover:shadow-md">
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${
                        completed
                          ? 'bg-emerald-50 text-emerald-700 ring-emerald-200'
                          : inProgress
                            ? 'bg-indigo-50 text-indigo-700 ring-indigo-200'
                            : e.windowState === 'ACTIVE'
                              ? 'bg-emerald-50 text-emerald-700 ring-emerald-200'
                              : e.windowState === 'UPCOMING'
                                ? 'bg-sky-50 text-sky-700 ring-sky-200'
                                : 'bg-slate-100 text-slate-600 ring-slate-200'
                      }`}
                    >
                      {completed
                        ? att.status.replace('_', ' ')
                        : inProgress
                          ? `In progress · Set ${att.assignedSet}`
                          : e.windowState}
                    </span>
                    {e.setCount > 1 && !att && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-violet-50 px-2.5 py-0.5 text-[11px] font-semibold text-violet-700 ring-1 ring-inset ring-violet-200">
                        <IconLayers className="h-3 w-3" />
                        {e.setCount} randomized sets
                      </span>
                    )}
                  </div>

                  <h2 className="text-lg font-bold text-slate-900">{e.title}</h2>
                  {e.description && <p className="text-sm text-slate-500">{e.description}</p>}

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-500 pt-1">
                    <span className="inline-flex items-center gap-1">
                      <IconClock className="h-3.5 w-3.5" />
                      {e.durationMinutes} min
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <IconCalendar className="h-3.5 w-3.5" />
                      {fmtDate(e.startsAt)} → {fmtDate(e.endsAt)}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {e.languages.map(l => (
                      <span key={l} className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                        {LANG_LABEL[l]}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="mt-5 border-t border-slate-100 pt-4">
                  {inProgress ? (
                    <button
                      type="button"
                      onClick={() => nav(`/exam/${att.id}`)}
                      className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
                    >
                      <IconPlay className="h-4 w-4" />
                      Resume exam (Set {att.assignedSet})
                    </button>
                  ) : canStart ? (
                    <button
                      type="button"
                      onClick={() => setStarting(e)}
                      className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
                    >
                      <IconMaximize className="h-4 w-4" />
                      Enter exam mode
                    </button>
                  ) : completed ? (
                    <div className="flex items-center justify-center gap-2 rounded-xl bg-emerald-50 px-4 py-2 text-xs font-semibold text-emerald-700">
                      <IconCheckCircle className="h-4 w-4" />
                      Submitted (Set {att.assignedSet})
                    </div>
                  ) : (
                    <div className="rounded-xl bg-slate-100 px-4 py-2 text-center text-xs font-semibold text-slate-500">
                      {e.windowState === 'UPCOMING' ? `Opens ${fmtDate(e.startsAt)}` : 'Exam window closed'}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Pre-Exam Instructions Modal */}
      {starting && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs animate-fade-in"
          onClick={() => !busy && setStarting(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl animate-slide-up"
            onClick={ev => ev.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-indigo-600">Before you begin</p>
                <h2 className="mt-1 text-xl font-bold text-slate-900">{starting.title}</h2>
              </div>
              <button type="button" onClick={() => setStarting(null)} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100">
                <IconX className="h-4.5 w-4.5" />
              </button>
            </div>

            {starting.instructions && (
              <p className="mt-4 rounded-xl bg-slate-50 p-3.5 text-sm leading-relaxed text-slate-700">
                {starting.instructions}
              </p>
            )}

            <ul className="mt-4 space-y-2.5 text-xs text-slate-600">
              <li className="flex items-start gap-2.5">
                <IconLayers className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
                <span>You will be randomly assigned <strong>one question set</strong> (A, B, or C) for the entire exam.</span>
              </li>
              <li className="flex items-start gap-2.5">
                <IconClock className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
                <span>Your <strong>{starting.durationMinutes}-minute</strong> countdown starts immediately and auto-submits when time runs out.</span>
              </li>
              <li className="flex items-start gap-2.5">
                <IconShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                <span>
                  <strong>Single-attempt strict lockdown:</strong> Fullscreen is mandatory. Copy, paste, and right-click are blocked. Switching tabs, leaving the window, or exiting fullscreen will <strong>immediately terminate your exam</strong>.
                </span>
              </li>
            </ul>

            <div className="mt-6 flex items-center justify-end gap-2.5">
              <button type="button" disabled={busy} onClick={() => setStarting(null)} className="cursor-pointer rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => begin(starting)}
                className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
              >
                {busy && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white" />}
                Start exam now
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- Fullscreen Proctored Exam Mode Workspace ----------
export function ExamWorkspace() {
  const { attemptId } = useParams();
  const nav = useNavigate();
  const id = Number(attemptId);

  const [ws, setWs] = useState<Workspace | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [qIdx, setQIdx] = useState(0);
  const [leftTab, setLeftTab] = useState<'problem' | 'submissions'>('problem');
  const [lang, setLang] = useState<Language>('PYTHON');
  const [codeMap, setCodeMap] = useState<Record<string, string>>({});
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [submitting, setSubmitting] = useState(false);
  const [running, setRunning] = useState(false);
  const [runResult, setRunResult] = useState<{
    codeKey: string;
    sourceCode: string;
    status: string;
    passed: boolean;
    input?: string;
    expectedOutput?: string;
    stdout?: string;
    stderr?: string;
    compileOutput?: string;
    timeSec?: string | null;
    memoryKb?: number | null;
    error?: string;
  } | null>(null);
  const [confirmFinish, setConfirmFinish] = useState(false);
  const [banner, setBanner] = useState<{ kind: 'warn' | 'ok' | 'err'; text: string } | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(!!document.fullscreenElement);
  const [lockedReason, setLockedReason] = useState<string | null>(null);

  const [remainingMs, setRemainingMs] = useState(0);
  const skewRef = useRef(0);
  const lastStrikeRef = useRef(0);
  const blurTimerRef = useRef<number | null>(null);
  const saveTimerRef = useRef<number | null>(null);

  const sessionId = useMemo(
    () => (id ? sessionStorage.getItem(`eg_session_${id}`) || ws?.sessionId || '' : ''),
    [id, ws?.sessionId],
  );

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get<Workspace>(`/student/attempts/${id}`);
      const data = res.data;
      setWs(data);
      skewRef.current = new Date(data.serverNow).getTime() - Date.now();
      setRemainingMs(new Date(data.deadlineAt).getTime() - (Date.now() + skewRef.current));
      const defaultLang = data.languages[0] ?? 'PYTHON';
      setLang(defaultLang);
      const initialMap: Record<string, string> = {};
      for (const d of data.drafts) {
        initialMap[`${d.questionId}:${d.language}`] = d.sourceCode;
      }
      setCodeMap(initialMap);
    } catch (e) {
      setError(message(e));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  const currentQuestion = ws?.questions[qIdx] ?? null;
  const codeKey = currentQuestion ? `${currentQuestion.id}:${lang}` : '';
  const currentCode = codeKey ? (codeMap[codeKey] ?? TEMPLATES[lang]) : '';

  const showBanner = useCallback((kind: 'warn' | 'ok' | 'err', text: string) => {
    setBanner({ kind, text });
    window.setTimeout(() => setBanner(curr => (curr?.text === text ? null : curr)), 4500);
  }, []);

  // Live server-synced countdown timer
  useEffect(() => {
    if (!ws || ws.status !== 'IN_PROGRESS') return;
    const tick = () => {
      const rem = new Date(ws.deadlineAt).getTime() - (Date.now() + skewRef.current);
      setRemainingMs(rem);
      if (rem <= 0) {
        api.post(`/student/attempts/${ws.attemptId}/heartbeat`, { sessionId }).then(r => {
          setWs(prev => (prev ? { ...prev, status: r.data.status } : prev));
        }).catch(() => undefined);
      }
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [ws, sessionId]);

  // Heartbeat every 10s
  useEffect(() => {
    if (!ws || ws.status !== 'IN_PROGRESS') return;
    const timer = window.setInterval(() => {
      api
        .post(`/student/attempts/${ws.attemptId}/heartbeat`, { sessionId })
        .then(r => {
          skewRef.current = new Date(r.data.serverNow).getTime() - Date.now();
          if (r.data.status !== 'IN_PROGRESS') {
            setWs(prev => (prev ? { ...prev, status: r.data.status } : prev));
          }
        })
        .catch(() => undefined);
    }, 10000);
    return () => window.clearInterval(timer);
  }, [ws?.attemptId, ws?.status, sessionId]);

  // Strict Lockdown: Fullscreen + Keyboard Lock + Tab/Blur/Shortcut/Clipboard blocking
  const enterFullscreenLock = useCallback(async () => {
    try {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      }
      // Best-effort Keyboard Lock API (supported in Chromium fullscreen to intercept Esc)
      const kb = (navigator as Navigator & { keyboard?: { lock?: (keys?: string[]) => Promise<void> } }).keyboard;
      if (kb?.lock) {
        await kb.lock(['Escape']).catch(() => undefined);
      }
      setIsFullscreen(!!document.fullscreenElement);
      setLockedReason(null);
    } catch {
      setIsFullscreen(!!document.fullscreenElement);
    }
  }, []);

  const releaseKeyboardLock = useCallback(() => {
    const kb = (navigator as Navigator & { keyboard?: { unlock?: () => void } }).keyboard;
    kb?.unlock?.();
  }, []);

  useEffect(() => {
    if (!ws || ws.status !== 'IN_PROGRESS') {
      releaseKeyboardLock();
      return;
    }

    const reportViolation = (type: string, label: string, lockScreen: boolean) => {
      const isStrike = type === 'TAB_HIDDEN' || type === 'FOCUS_LOST' || type === 'FULLSCREEN_EXIT';
      const now = Date.now();
      if (isStrike) {
        if (lockScreen) setLockedReason(label);
        if (now - lastStrikeRef.current < 2500) return;
        lastStrikeRef.current = now;
      }

      api
        .post<{
          violationCount: number;
          strikeCount: number;
          maxViolations: number;
          status: Workspace['status'];
          terminated: boolean;
        }>(`/student/attempts/${ws.attemptId}/violations`, { sessionId, type })
        .then(r => {
          setWs(prev =>
            prev
              ? {
                  ...prev,
                  violationCount: r.data.violationCount,
                  strikeCount: r.data.strikeCount,
                  maxViolations: r.data.maxViolations,
                  status: r.data.status,
                }
              : prev,
          );
          if (r.data.terminated) {
            releaseKeyboardLock();
            if (document.fullscreenElement && document.exitFullscreen) {
              document.exitFullscreen().catch(() => undefined);
            }
          }
        })
        .catch(() => undefined);

      if (!isStrike) {
        showBanner('warn', `${label} — blocked and logged.`);
      }
    };

    const onVisibility = () => {
      if (document.hidden) reportViolation('TAB_HIDDEN', 'Tab switching is blocked during exam mode.', true);
    };
    const onBlur = () => {
      if (blurTimerRef.current) window.clearTimeout(blurTimerRef.current);
      blurTimerRef.current = window.setTimeout(() => {
        if (!document.hidden && !document.hasFocus()) {
          reportViolation('FOCUS_LOST', 'Leaving the exam window is blocked during exam mode.', true);
        }
      }, 150);
    };
    const onFocus = () => {
      if (blurTimerRef.current) window.clearTimeout(blurTimerRef.current);
    };
    const onFs = () => {
      const active = !!document.fullscreenElement;
      setIsFullscreen(active);
      if (!active) {
        reportViolation('FULLSCREEN_EXIT', 'Exiting fullscreen mode is blocked during exam mode.', true);
      }
    };
    const onCopy = (e: ClipboardEvent) => {
      e.preventDefault();
      reportViolation('COPY', 'Copying is disabled during exam mode', false);
    };
    const onPaste = (e: ClipboardEvent) => {
      e.preventDefault();
      reportViolation('PASTE', 'Pasting is disabled during exam mode', false);
    };
    const onCut = (e: ClipboardEvent) => {
      e.preventDefault();
      reportViolation('CUT', 'Cutting is disabled during exam mode', false);
    };
    const onContext = (e: MouseEvent) => e.preventDefault();
    const onKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      const ctrl = e.ctrlKey || e.metaKey;
      const blocked =
        e.key === 'F12' ||
        e.key === 'F11' ||
        (ctrl && ['t', 'w', 'n', 'r', 'l', 'c', 'v', 'x'].includes(key)) ||
        (ctrl && e.shiftKey && ['i', 'j', 'c'].includes(key));
      if (blocked) {
        e.preventDefault();
        e.stopPropagation();
        if (ctrl && ['c', 'v', 'x'].includes(key)) {
          showBanner('warn', 'Clipboard shortcuts are disabled during exam mode.');
        } else {
          showBanner('warn', 'Browser navigation and shortcut keys are disabled in exam mode.');
        }
      }
    };
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    document.addEventListener('fullscreenchange', onFs);
    document.addEventListener('copy', onCopy, true);
    document.addEventListener('paste', onPaste, true);
    document.addEventListener('cut', onCut, true);
    document.addEventListener('contextmenu', onContext, true);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      if (blurTimerRef.current) window.clearTimeout(blurTimerRef.current);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('fullscreenchange', onFs);
      document.removeEventListener('copy', onCopy, true);
      document.removeEventListener('paste', onPaste, true);
      document.removeEventListener('cut', onCut, true);
      document.removeEventListener('contextmenu', onContext, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [ws?.attemptId, ws?.status, sessionId, showBanner, releaseKeyboardLock]);

  // Debounced auto-save draft
  const onCodeChange = (nextCode: string) => {
    if (!ws || !currentQuestion || ws.status !== 'IN_PROGRESS') return;
    const key = `${currentQuestion.id}:${lang}`;
    setCodeMap(prev => ({ ...prev, [key]: nextCode }));
    setSaveState('saving');
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      api
        .put(`/student/attempts/${ws.attemptId}/draft`, {
          questionId: currentQuestion.id,
          language: lang,
          sourceCode: nextCode,
        })
        .then(() => setSaveState('saved'))
        .catch(() => setSaveState('error'));
    }, 800);
  };

  async function runTestCase() {
    if (!ws || !currentQuestion) return;
    setRunning(true);
    const runKey = `${currentQuestion.id}:${lang}`;
    const runCode = currentCode;
    try {
      const res = await api.post<{
        status: string;
        passed: boolean;
        input: string;
        expectedOutput: string;
        stdout: string;
        stderr: string;
        compileOutput: string;
        timeSec: string | null;
        memoryKb: number | null;
      }>(`/student/attempts/${ws.attemptId}/run`, {
        questionId: currentQuestion.id,
        language: lang,
        sourceCode: runCode,
      });
      setRunResult({ codeKey: runKey, sourceCode: runCode, ...res.data });
      if (res.data.passed) {
        showBanner('ok', 'Sample test case passed — Submit solution is now enabled.');
      } else {
        showBanner('warn', `Test case result: ${res.data.status}. Fix your code and run again.`);
      }
    } catch (e) {
      setRunResult({
        codeKey: runKey,
        sourceCode: runCode,
        status: 'Unavailable',
        passed: false,
        error: message(e),
      });
      showBanner('err', message(e));
    } finally {
      setRunning(false);
    }
  }

  async function submitSolution() {
    if (!ws || !currentQuestion) return;
    setSubmitting(true);
    try {
      const idempotencyKey = makeUuid();
      const res = await api.post<{ id: number; status: string; submittedAt: string }>(
        `/student/attempts/${ws.attemptId}/submit-question`,
        {
          questionId: currentQuestion.id,
          language: lang,
          sourceCode: currentCode,
          idempotencyKey,
        },
      );
      const newSub: SubmissionItem = {
        id: res.data.id,
        questionId: currentQuestion.id,
        language: lang,
        sourceCode: currentCode,
        status: res.data.status,
        submittedAt: res.data.submittedAt,
      };
      setWs(prev => (prev ? { ...prev, submissions: [newSub, ...prev.submissions] } : prev));
      setSaveState('saved');
      setLeftTab('submissions');
      showBanner('ok', `Solution recorded (${res.data.status}) — saved for evaluation.`);
    } catch (e) {
      showBanner('err', message(e));
    } finally {
      setSubmitting(false);
    }
  }

  async function finishExam() {
    if (!ws) return;
    try {
      const res = await api.post<{ status: Workspace['status']; endedAt: string }>(
        `/student/attempts/${ws.attemptId}/finish`,
      );
      releaseKeyboardLock();
      if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => undefined);
      }
      setWs(prev => (prev ? { ...prev, status: res.data.status, endedAt: res.data.endedAt } : prev));
      setConfirmFinish(false);
    } catch (e) {
      showBanner('err', message(e));
    }
  }

  const toggleFullscreen = () => {
    enterFullscreenLock();
  };

  if (loading) {
    return (
      <div className="grid min-h-screen place-items-center bg-slate-950 text-white">
        <div className="flex flex-col items-center gap-4">
          <BrandLogo dark />
          <p className="text-sm text-slate-400">Preparing your assigned question set…</p>
        </div>
      </div>
    );
  }

  if (error || !ws) {
    return (
      <div className="grid min-h-screen place-items-center bg-slate-950 p-6 text-white">
        <div className="max-w-md rounded-2xl border border-white/10 bg-slate-900 p-7 text-center">
          <IconAlert className="mx-auto h-8 w-8 text-rose-400" />
          <h1 className="mt-3 text-lg font-bold">Could not load exam</h1>
          <p className="mt-1 text-sm text-slate-400">{error || 'Attempt not found.'}</p>
          <button
            type="button"
            onClick={() => nav('/')}
            className="mt-5 cursor-pointer rounded-xl bg-indigo-600 px-5 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            Back to dashboard
          </button>
        </div>
      </div>
    );
  }

  // Completed / Submitted / Terminated screen
  if (ws.status !== 'IN_PROGRESS') {
    const submittedCount = new Set(ws.submissions.map(s => s.questionId)).size;
    const isTerminated = ws.status === 'TERMINATED';
    return (
      <div className="grid min-h-screen place-items-center bg-slate-950 p-6 text-white">
        <div className="w-full max-w-md rounded-2xl border border-white/10 bg-slate-900 p-8 text-center animate-slide-up">
          <div
            className={`mx-auto flex h-14 w-14 items-center justify-center rounded-2xl ring-8 ${
              isTerminated
                ? 'bg-rose-500/15 text-rose-400 ring-rose-500/5'
                : 'bg-emerald-500/15 text-emerald-400 ring-emerald-500/5'
            }`}
          >
            {isTerminated ? <IconAlertTriangle className="h-7 w-7" /> : <IconCheckCircle className="h-7 w-7" />}
          </div>
          <h1 className="mt-5 text-2xl font-bold">
            {isTerminated
              ? 'Exam terminated'
              : ws.status === 'AUTO_SUBMITTED'
                ? 'Time expired — submitted'
                : 'Exam submitted'}
          </h1>
          <p className="mt-1.5 text-sm text-slate-400">{ws.examTitle}</p>
          {isTerminated && (
            <p className="mt-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
              Your exam was immediately terminated due to a lockdown violation (tab switch, focus loss, or fullscreen exit). Only one attempt is allowed.
            </p>
          )}
          <div className="mt-6 grid grid-cols-3 gap-2 rounded-xl bg-slate-950/70 p-4 text-center">
            <div>
              <p className="text-[11px] uppercase tracking-wider text-slate-500">Set</p>
              <p className="mt-1 text-lg font-bold text-indigo-400">{ws.assignedSet}</p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wider text-slate-500">Answered</p>
              <p className="mt-1 text-lg font-bold text-white">
                {submittedCount}/{ws.questions.length}
              </p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wider text-slate-500">Attempt</p>
              <p className={`mt-1 text-lg font-bold ${isTerminated ? 'text-rose-400' : 'text-emerald-400'}`}>
                {isTerminated ? 'Terminated' : '1 / 1'}
              </p>
            </div>
          </div>
          <p className="mt-4 text-xs text-slate-400">
            Your submitted source code is saved securely and queued for evaluation.
          </p>
          <button
            type="button"
            onClick={() => nav('/')}
            className="mt-6 w-full cursor-pointer rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            Return to exams
          </button>
        </div>
      </div>
    );
  }

  const qSubmissions = currentQuestion
    ? ws.submissions.filter(s => s.questionId === currentQuestion.id)
    : [];
  const urgent = remainingMs < 5 * 60 * 1000;
  const critical = remainingMs < 60 * 1000;
  const lineCount = currentCode.split('\n').length;

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-slate-950 text-slate-100">
      {/* Top Proctored Exam Bar */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-white/10 bg-slate-900 px-4">
        <div className="flex min-w-0 items-center gap-3">
          <BrandLogo dark size="sm" />
          <span className="hidden h-5 w-px bg-white/10 sm:block" />
          <p className="hidden truncate text-sm font-semibold text-slate-200 sm:block">{ws.examTitle}</p>
          <span className="inline-flex shrink-0 items-center rounded-full bg-indigo-500/20 px-2.5 py-0.5 text-xs font-bold text-indigo-300 ring-1 ring-inset ring-indigo-400/30">
            Set {ws.assignedSet}
          </span>
        </div>

        <div className="flex items-center gap-2.5">
          <span
            className="hidden items-center gap-1 rounded-full bg-rose-500/15 px-2.5 py-1 text-xs font-semibold text-rose-300 ring-1 ring-inset ring-rose-400/30 sm:inline-flex"
          >
            <IconShieldCheck className="h-3.5 w-3.5" />
            Strict lock · 1 attempt
          </span>

          <div
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 font-mono text-sm font-bold ring-1 ring-inset ${
              critical
                ? 'animate-pulse bg-rose-500/20 text-rose-300 ring-rose-400/40'
                : urgent
                  ? 'bg-amber-500/20 text-amber-300 ring-amber-400/40'
                  : 'bg-white/5 text-white ring-white/10'
            }`}
          >
            <IconClock className="h-4 w-4" />
            {fmtRemaining(remainingMs)}
          </div>

          {!isFullscreen && (
            <button
              type="button"
              onClick={toggleFullscreen}
              title="Enter fullscreen"
              className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-amber-400/30 bg-amber-500/15 px-2.5 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/25"
            >
              <IconMaximize className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Fullscreen</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setConfirmFinish(true)}
            className="cursor-pointer rounded-xl bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
          >
            Submit exam
          </button>
        </div>
      </header>

      {/* Proctoring / Submission Feedback Banner */}
      {banner && (
        <div
          className={`flex shrink-0 items-center justify-between gap-2 px-4 py-2 text-xs font-semibold ${
            banner.kind === 'warn'
              ? 'bg-amber-500/20 text-amber-200 border-b border-amber-500/30'
              : banner.kind === 'ok'
                ? 'bg-emerald-500/20 text-emerald-200 border-b border-emerald-500/30'
                : 'bg-rose-500/20 text-rose-200 border-b border-rose-500/30'
          }`}
        >
          <span className="inline-flex items-center gap-2">
            {banner.kind === 'ok' ? <IconCheckCircle className="h-4 w-4" /> : <IconAlertTriangle className="h-4 w-4" />}
            {banner.text}
          </span>
          <button type="button" onClick={() => setBanner(null)} className="opacity-70 hover:opacity-100">
            <IconX className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Split Workspace */}
      <div className="grid min-h-0 flex-1 lg:grid-cols-12">
        {/* Left: Question Navigator + Problem Statement */}
        <section className="flex min-h-0 min-w-0 flex-col border-b border-white/10 bg-slate-900/60 lg:col-span-5 lg:border-b-0 lg:border-r">
          {/* Question pills */}
          <div className="flex shrink-0 items-center gap-1.5 overflow-x-auto border-b border-white/10 px-4 py-2.5">
            {ws.questions.map((q, i) => {
              const hasSub = ws.submissions.some(s => s.questionId === q.id);
              const active = i === qIdx;
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => {
                    setQIdx(i);
                    setLeftTab('problem');
                  }}
                  className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    active
                      ? 'bg-indigo-600 text-white'
                      : 'bg-white/5 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${hasSub ? 'bg-emerald-400' : active ? 'bg-white/60' : 'bg-slate-600'}`} />
                  Q{i + 1}
                </button>
              );
            })}
          </div>

          {/* Problem / Submissions toggle */}
          <div className="flex shrink-0 items-center gap-4 border-b border-white/10 px-5 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setLeftTab('problem')}
              className={`cursor-pointer border-b-2 py-2.5 transition ${
                leftTab === 'problem' ? 'border-indigo-400 text-white' : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              Problem
            </button>
            <button
              type="button"
              onClick={() => setLeftTab('submissions')}
              className={`cursor-pointer border-b-2 py-2.5 transition ${
                leftTab === 'submissions' ? 'border-indigo-400 text-white' : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              Submissions ({qSubmissions.length}/{ws.maxSubmissions})
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-5">
            {!currentQuestion ? (
              <p className="text-sm text-slate-400">No questions available in Set {ws.assignedSet}.</p>
            ) : leftTab === 'problem' ? (
              <div className="space-y-5 text-sm leading-relaxed">
                <div>
                  <h1 className="text-xl font-bold text-white">{currentQuestion.title}</h1>
                  <div className="mt-2 flex flex-wrap gap-2 text-[11px] font-semibold">
                    <span className="rounded-md bg-indigo-500/15 px-2 py-0.5 text-indigo-300">
                      {currentQuestion.maxMarks} marks
                    </span>
                    <span className="rounded-md bg-white/5 px-2 py-0.5 text-slate-300">
                      Time: {currentQuestion.timeLimitMs} ms
                    </span>
                    <span className="rounded-md bg-white/5 px-2 py-0.5 text-slate-300">
                      Memory: {Math.round(currentQuestion.memoryLimitKb / 1024)} MB
                    </span>
                  </div>
                </div>

                <div className="whitespace-pre-wrap text-slate-200">{currentQuestion.problemStatement}</div>

                <div>
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">Input format</h2>
                  <p className="mt-1 whitespace-pre-wrap text-slate-300">{currentQuestion.inputFormat}</p>
                </div>

                <div>
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">Output format</h2>
                  <p className="mt-1 whitespace-pre-wrap text-slate-300">{currentQuestion.outputFormat}</p>
                </div>

                <div>
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">Constraints</h2>
                  <p className="mt-1 rounded-lg bg-slate-950/70 px-3 py-2 font-mono text-xs text-slate-300">
                    {currentQuestion.constraintsText}
                  </p>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-white/10 bg-slate-950/80 p-3">
                    <div className="mb-1.5 flex items-center justify-between">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Sample input</span>
                      <button
                        type="button"
                        onClick={() => navigator.clipboard.writeText(currentQuestion.sampleInput).catch(() => undefined)}
                        className="text-slate-400 hover:text-white"
                        title="Copy sample input"
                      >
                        <IconCopy className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <pre className="whitespace-pre-wrap font-mono text-xs text-slate-200">{currentQuestion.sampleInput}</pre>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-slate-950/80 p-3">
                    <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-slate-400">Sample output</span>
                    <pre className="whitespace-pre-wrap font-mono text-xs text-emerald-300">{currentQuestion.sampleOutput}</pre>
                  </div>
                </div>
              </div>
            ) : qSubmissions.length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-400">
                <IconTerminal className="mx-auto mb-2 h-6 w-6 text-slate-600" />
                No submissions yet for this problem.
              </div>
            ) : (
              <div className="space-y-3">
                {qSubmissions.map(s => (
                  <div key={s.id} className="overflow-hidden rounded-xl border border-white/10 bg-slate-950/80">
                    <div className="flex items-center justify-between bg-white/5 px-3.5 py-2 text-xs">
                      <span className="font-semibold text-indigo-300">{LANG_LABEL[s.language]}</span>
                      <span className="flex items-center gap-2">
                        <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                          {s.status}
                        </span>
                        <span className="text-slate-400">{fmtDate(s.submittedAt)}</span>
                      </span>
                    </div>
                    <pre className="max-h-48 overflow-auto p-3 font-mono text-xs text-slate-200">{s.sourceCode}</pre>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Right: Code Editor */}
        <section className="flex min-h-0 min-w-0 flex-col bg-[#0d1117] lg:col-span-7">
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-slate-900/90 px-4 py-2">
            <div className="flex items-center gap-2.5">
              <IconCode className="h-4 w-4 text-indigo-400" />
              <select
                value={lang}
                onChange={e => setLang(e.target.value as Language)}
                aria-label="Programming language"
                className="rounded-lg border border-white/10 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white outline-none focus:border-indigo-400"
              >
                {ws.languages.map(l => (
                  <option key={l} value={l}>
                    {LANG_LABEL[l]}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => onCodeChange(TEMPLATES[lang])}
                className="cursor-pointer rounded-lg px-2.5 py-1.5 text-[11px] font-medium text-slate-400 hover:bg-white/5 hover:text-slate-200"
              >
                Reset template
              </button>
            </div>
            <span className="text-[11px] font-medium text-slate-400">
              {saveState === 'saving'
                ? 'Saving draft…'
                : saveState === 'saved'
                  ? 'Draft saved'
                  : saveState === 'error'
                    ? 'Save failed'
                    : 'Auto-save ready'}
            </span>
          </div>

          {/* Code area with line numbers */}
          <div className="relative flex min-h-0 flex-1 overflow-auto font-mono text-[13px] leading-6">
            <div className="select-none border-r border-white/5 bg-slate-950/50 px-3 py-4 text-right text-slate-600">
              {Array.from({ length: Math.max(lineCount, 18) }, (_, i) => (
                <div key={i}>{i + 1}</div>
              ))}
            </div>
            <textarea
              spellCheck={false}
              value={currentCode}
              onChange={e => onCodeChange(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Tab') {
                  e.preventDefault();
                  const el = e.currentTarget;
                  const s = el.selectionStart;
                  const end = el.selectionEnd;
                  const next = currentCode.slice(0, s) + '    ' + currentCode.slice(end);
                  onCodeChange(next);
                  requestAnimationFrame(() => {
                    el.selectionStart = el.selectionEnd = s + 4;
                  });
                }
              }}
              className="min-h-full w-full flex-1 resize-none bg-transparent p-4 text-slate-100 outline-none"
            />
          </div>

          {/* Sample Test Case Output Console */}
          {runResult && runResult.codeKey === codeKey && (
            <div className="shrink-0 border-t border-white/10 bg-slate-900/95 max-h-56 overflow-y-auto px-4 py-3 text-xs">
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-bold ring-1 ring-inset ${
                      runResult.error
                        ? 'bg-amber-500/15 text-amber-300 ring-amber-400/30'
                        : runResult.passed
                          ? 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/30'
                          : 'bg-rose-500/15 text-rose-300 ring-rose-400/30'
                    }`}
                  >
                    {runResult.passed ? <IconCheckCircle className="h-3.5 w-3.5" /> : <IconAlertTriangle className="h-3.5 w-3.5" />}
                    {runResult.error ? 'Runner error' : runResult.passed ? 'Test case passed' : runResult.status}
                  </span>
                  {runResult.timeSec && <span className="text-slate-400">{runResult.timeSec}s</span>}
                  {runResult.memoryKb != null && <span className="text-slate-400">{Math.round(runResult.memoryKb / 1024)} MB</span>}
                  {runResult.passed && runResult.sourceCode !== currentCode && (
                    <span className="text-amber-300">Code edited — re-run to re-enable submit</span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setRunResult(null)}
                  aria-label="Close output"
                  className="rounded p-1 text-slate-400 hover:bg-white/5 hover:text-white"
                >
                  <IconX className="h-3.5 w-3.5" />
                </button>
              </div>
              {runResult.error ? (
                <p className="rounded-lg border border-amber-500/20 bg-amber-500/10 px-3 py-2 text-amber-200">
                  {runResult.error}
                </p>
              ) : (
                <div className="space-y-2">
                  {runResult.compileOutput && (
                    <pre className="whitespace-pre-wrap rounded-lg bg-rose-950/60 p-2.5 font-mono text-[11px] text-rose-200">
                      {runResult.compileOutput}
                    </pre>
                  )}
                  {runResult.stderr && (
                    <pre className="whitespace-pre-wrap rounded-lg bg-rose-950/60 p-2.5 font-mono text-[11px] text-rose-200">
                      {runResult.stderr}
                    </pre>
                  )}
                  <div className="grid gap-2 sm:grid-cols-3">
                    <div className="rounded-lg border border-white/10 bg-slate-950/80 p-2">
                      <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">Sample input</span>
                      <pre className="mt-1 whitespace-pre-wrap font-mono text-[11px] text-slate-200">{runResult.input}</pre>
                    </div>
                    <div className="rounded-lg border border-white/10 bg-slate-950/80 p-2">
                      <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">Expected</span>
                      <pre className="mt-1 whitespace-pre-wrap font-mono text-[11px] text-emerald-300">{runResult.expectedOutput}</pre>
                    </div>
                    <div className="rounded-lg border border-white/10 bg-slate-950/80 p-2">
                      <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">Your output</span>
                      <pre className={`mt-1 whitespace-pre-wrap font-mono text-[11px] ${runResult.passed ? 'text-emerald-300' : 'text-rose-300'}`}>
                        {runResult.stdout || '(empty)'}
                      </pre>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Action footer */}
          {(() => {
            const samplePassed = !!(
              runResult &&
              !runResult.error &&
              runResult.passed &&
              runResult.codeKey === codeKey &&
              runResult.sourceCode === currentCode
            );
            return (
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-white/10 bg-slate-900/90 px-4 py-3">
                <p className="text-xs text-slate-400">
                  Submissions left: <span className="font-semibold text-white">{Math.max(0, ws.maxSubmissions - qSubmissions.length)}</span>
                  {qSubmissions.length < ws.maxSubmissions && !samplePassed && (
                    <span className="hidden text-amber-300/90 sm:inline"> · Pass sample test case to enable Submit</span>
                  )}
                </p>
                <div className="flex items-center gap-2">
                  {qSubmissions.length >= ws.maxSubmissions ? (
                    <>
                      <span className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-300 ring-1 ring-inset ring-emerald-400/30">
                        <IconCheckCircle className="h-3.5 w-3.5" />
                        Submitted
                      </span>
                      <button
                        type="button"
                        onClick={() => setConfirmFinish(true)}
                        className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-700"
                      >
                        <IconSend className="h-3.5 w-3.5" />
                        Submit exam
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={running || !currentQuestion || !currentCode.trim()}
                        onClick={runTestCase}
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-indigo-400/30 bg-indigo-500/15 px-3.5 py-2 text-xs font-semibold text-indigo-200 transition hover:bg-indigo-500/25 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {running ? (
                          <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-indigo-200/30 border-t-indigo-200" />
                        ) : (
                          <IconPlay className="h-3.5 w-3.5" />
                        )}
                        Run test case
                      </button>
                      <button
                        type="button"
                        disabled={submitting || !currentQuestion || !samplePassed}
                        title={samplePassed ? 'Submit your solution' : 'Run and pass the sample test case first'}
                        onClick={submitSolution}
                        className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        {submitting ? (
                          <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                        ) : (
                          <IconSend className="h-3.5 w-3.5" />
                        )}
                        Submit solution
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })()}
        </section>
      </div>

      {/* Confirm Finish Modal */}
      {confirmFinish && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-white/10 bg-slate-900 p-6 text-white shadow-2xl">
            <h2 className="text-lg font-bold">Submit exam now?</h2>
            <p className="mt-2 text-sm text-slate-300">
              You have submitted solutions for{' '}
              <strong>{new Set(ws.submissions.map(s => s.questionId)).size}</strong> of{' '}
              <strong>{ws.questions.length}</strong> problems in Set {ws.assignedSet}. Once submitted, you cannot re-enter.
            </p>
            <div className="mt-6 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmFinish(false)}
                className="cursor-pointer rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-sm font-medium text-slate-200 hover:bg-white/10"
              >
                Keep working
              </button>
              <button
                type="button"
                onClick={finishExam}
                className="cursor-pointer rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
              >
                Confirm & submit
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Mandatory Fullscreen & Tab-Switch Lockout Gate (completely hides exam content) */}
      {(!isFullscreen || lockedReason) && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950 p-6 text-white"
          role="alertdialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-rose-500/30 bg-slate-900 p-8 text-center shadow-2xl">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-500/15 text-rose-400 ring-8 ring-rose-500/5">
              <IconAlertTriangle className="h-7 w-7" />
            </div>
            <h2 className="mt-5 text-2xl font-bold text-white">
              {lockedReason ? 'Exam locked' : 'Fullscreen required'}
            </h2>
            <p className="mt-2 text-sm text-slate-300 leading-relaxed">
              {lockedReason || 'You must stay in fullscreen mode to view questions and write code.'}
            </p>
            <div className="mt-5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs font-semibold text-rose-200">
              Single-attempt lockdown active
              <span className="mt-1 block font-normal text-rose-200/80">
                Any tab switch, window focus loss, or fullscreen exit will immediately terminate your exam.
              </span>
            </div>
            <button
              type="button"
              onClick={enterFullscreenLock}
              className="mt-6 inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-indigo-700"
            >
              <IconMaximize className="h-4 w-4" />
              {lockedReason ? 'Return to fullscreen & resume' : 'Enter fullscreen to start'}
            </button>
            <p className="mt-3 font-mono text-xs text-slate-400">
              Time remaining: {fmtRemaining(remainingMs)}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
