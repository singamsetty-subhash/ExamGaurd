import { FormEvent, ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { api, message } from './api';
import {
  IconAlert,
  IconBan,
  IconBuilding,
  IconCheck,
  IconCheckCircle,
  IconChevronLeft,
  IconChevronRight,
  IconClock,
  IconCopy,
  IconEye,
  IconEyeOff,
  IconKey,
  IconRefresh,
  IconSearch,
  IconSparkles,
  IconUserPlus,
  IconUsers,
  IconX,
} from './Icons';

type Status = 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' | 'SUSPENDED';
type Row = {
  id: number;
  fullName: string;
  email: string;
  status: Status;
  studentId: string;
  department: string;
  institution: string;
};

type Toast = { id: number; kind: 'success' | 'error'; text: string };

const STATUS_META: Record<Status, { label: string; badge: string; dot: string }> = {
  PENDING_APPROVAL: {
    label: 'Pending',
    badge: 'bg-amber-50 text-amber-700 ring-amber-200/80',
    dot: 'bg-amber-500',
  },
  APPROVED: {
    label: 'Approved',
    badge: 'bg-emerald-50 text-emerald-700 ring-emerald-200/80',
    dot: 'bg-emerald-500',
  },
  REJECTED: {
    label: 'Rejected',
    badge: 'bg-rose-50 text-rose-700 ring-rose-200/80',
    dot: 'bg-rose-500',
  },
  SUSPENDED: {
    label: 'Suspended',
    badge: 'bg-slate-100 text-slate-700 ring-slate-200',
    dot: 'bg-slate-500',
  },
};

const AVATAR_TONES = [
  'bg-indigo-100 text-indigo-700',
  'bg-violet-100 text-violet-700',
  'bg-sky-100 text-sky-700',
  'bg-emerald-100 text-emerald-700',
  'bg-amber-100 text-amber-700',
  'bg-rose-100 text-rose-700',
];

const TABS: { value: Status | ''; label: string }[] = [
  { value: 'PENDING_APPROVAL', label: 'Pending' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'REJECTED', label: 'Rejected' },
  { value: 'SUSPENDED', label: 'Suspended' },
  { value: '', label: 'All students' },
];

function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map(p => p[0]?.toUpperCase() ?? '')
    .join('');
}

function randomTempPassword(len = 14) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%';
  const arr = new Uint32Array(len);
  crypto.getRandomValues(arr);
  return Array.from(arr, n => chars[n % chars.length]).join('');
}

function Modal({
  title,
  subtitle,
  onClose,
  children,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-[2px] animate-fade-in"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl animate-slide-up"
        onClick={e => e.stopPropagation()}
      >
        <div className="mb-5 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900">{title}</h2>
            {subtitle && <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
          >
            <IconX className="h-4.5 w-4.5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export default function Students() {
  const [status, setStatus] = useState<Status | ''>('PENDING_APPROVAL');
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState('');
  const [data, setData] = useState<{ items: Row[]; totalPages: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const [confirmAction, setConfirmAction] = useState<{
    row: Row;
    next: Status;
    verb: string;
    description: string;
    tone: 'emerald' | 'rose' | 'slate';
  } | null>(null);

  const [resetTarget, setResetTarget] = useState<Row | null>(null);
  const [tempPassword, setTempPassword] = useState('');
  const [showTempPassword, setShowTempPassword] = useState(true);

  const [showNewAdmin, setShowNewAdmin] = useState(false);
  const [adminError, setAdminError] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);

  const [toast, setToast] = useState<Toast | null>(null);

  const notify = useCallback((kind: Toast['kind'], text: string) => {
    const id = Date.now();
    setToast({ id, kind, text });
    window.setTimeout(() => {
      setToast(curr => (curr?.id === id ? null : curr));
    }, 3500);
  }, []);

  const load = useCallback(() => {
    setLoading(true);
    setError('');
    return api
      .get('/admin/users', { params: { status: status || undefined, page } })
      .then(r => setData(r.data))
      .catch(e => setError(message(e)))
      .finally(() => setLoading(false));
  }, [status, page]);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(() => {
    const items = data?.items ?? [];
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(r =>
      [r.fullName, r.email, r.studentId, r.department, r.institution].some(v =>
        v.toLowerCase().includes(q),
      ),
    );
  }, [data, search]);

  const pageCounts = useMemo(() => {
    const items = data?.items ?? [];
    return {
      shown: items.length,
      institutions: new Set(items.map(i => i.institution.toLowerCase())).size,
      departments: new Set(items.map(i => i.department.toLowerCase())).size,
    };
  }, [data]);

  async function submitDecision() {
    if (!confirmAction) return;
    setBusy(true);
    try {
      await api.patch(`/admin/users/${confirmAction.row.id}/approval`, { status: confirmAction.next });
      notify('success', `${confirmAction.row.fullName} marked as ${STATUS_META[confirmAction.next].label.toLowerCase()}.`);
      setConfirmAction(null);
      await load();
    } catch (e) {
      notify('error', message(e));
    } finally {
      setBusy(false);
    }
  }

  async function submitReset(e: FormEvent) {
    e.preventDefault();
    if (!resetTarget || tempPassword.length < 10) return;
    setBusy(true);
    try {
      await api.post(`/admin/users/${resetTarget.id}/password`, { password: tempPassword });
      notify('success', `Temporary password set for ${resetTarget.fullName}.`);
      setResetTarget(null);
      setTempPassword('');
      await load();
    } catch (err) {
      notify('error', message(err));
    } finally {
      setBusy(false);
    }
  }

  async function submitNewAdmin(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setAdminError('');
    try {
      const payload = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
      await api.post('/admin/admins', payload);
      notify('success', `Administrator ${payload.fullName} created.`);
      setShowNewAdmin(false);
    } catch (err) {
      setAdminError(message(err));
    } finally {
      setBusy(false);
    }
  }

  const copyPassword = async () => {
    try {
      await navigator.clipboard.writeText(tempPassword);
      notify('success', 'Password copied to clipboard.');
    } catch {
      notify('error', 'Could not copy password.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Student management</h1>
          <p className="mt-1 text-sm text-slate-500">
            Review student registrations, manage account access, and issue password resets.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => load()}
            disabled={loading}
            className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 shadow-xs transition hover:bg-slate-50 disabled:opacity-60"
          >
            <IconRefresh className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => {
              setAdminError('');
              setShowNewAdmin(true);
            }}
            className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm shadow-indigo-600/20 transition hover:bg-indigo-700"
          >
            <IconUserPlus className="h-4 w-4" />
            Add admin
          </button>
        </div>
      </div>

      {/* Compact Overview Cards */}
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              {status ? `${STATUS_META[status].label} on page` : 'Students on page'}
            </span>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
              <IconUsers className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-2.5 text-2xl font-bold text-slate-900">{data ? pageCounts.shown : '—'}</p>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">Departments</span>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-violet-50 text-violet-600">
              <IconClock className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-2.5 text-2xl font-bold text-slate-900">{data ? pageCounts.departments : '—'}</p>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">Institutions</span>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
              <IconBuilding className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-2.5 text-2xl font-bold text-slate-900">{data ? pageCounts.institutions : '—'}</p>
        </div>
      </div>

      {/* Main Table Card */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
        {/* Toolbar */}
        <div className="flex flex-col gap-3 border-b border-slate-200/80 p-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-100/90 p-1">
            {TABS.map(tab => {
              const active = status === tab.value;
              return (
                <button
                  key={tab.value || 'ALL'}
                  type="button"
                  onClick={() => {
                    setStatus(tab.value);
                    setPage(0);
                  }}
                  className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    active
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="relative w-full lg:w-72">
            <IconSearch className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search name, ID, email…"
              aria-label="Search students"
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 outline-none transition focus:border-indigo-500 focus:bg-white focus:ring-4 focus:ring-indigo-500/10"
            />
          </div>
        </div>

        {/* Error */}
        {error && (
          <div className="m-4 flex items-center gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">
            <IconAlert className="h-4.5 w-4.5 shrink-0 text-rose-500" />
            <span>{error}</span>
          </div>
        )}

        {/* Loading Skeleton */}
        {loading && !data ? (
          <div className="divide-y divide-slate-100">
            {[0, 1, 2, 3].map(i => (
              <div key={i} className="flex items-center gap-4 px-5 py-4 animate-pulse">
                <div className="h-10 w-10 rounded-full bg-slate-200" />
                <div className="flex-1 space-y-2">
                  <div className="h-3.5 w-44 rounded bg-slate-200" />
                  <div className="h-3 w-64 rounded bg-slate-100" />
                </div>
                <div className="h-6 w-20 rounded-full bg-slate-100" />
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-6 py-16 text-center">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
              <IconUsers className="h-6 w-6" />
            </div>
            <p className="text-sm font-semibold text-slate-900">
              {search ? 'No matching students' : 'No students in this view'}
            </p>
            <p className="mt-1 text-sm text-slate-500">
              {search
                ? 'Try clearing your search filter or switching status tabs.'
                : status === 'PENDING_APPROVAL'
                  ? 'You are all caught up. New registrations will appear here for review.'
                  : 'Students with this status will be listed here.'}
            </p>
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="mt-4 cursor-pointer rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Clear search
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[740px] border-collapse text-left">
              <thead>
                <tr className="border-b border-slate-200/80 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="px-5 py-3">Student</th>
                  <th className="px-5 py-3">Academic details</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map(row => {
                  const meta = STATUS_META[row.status];
                  const tone = AVATAR_TONES[row.id % AVATAR_TONES.length];
                  return (
                    <tr key={row.id} className="transition hover:bg-slate-50/70">
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-3">
                          <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-xs font-bold ${tone}`}>
                            {initials(row.fullName)}
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-slate-900">{row.fullName}</p>
                            <p className="truncate text-xs text-slate-500">{row.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-4">
                        <p className="text-sm font-medium text-slate-800">{row.department}</p>
                        <p className="text-xs text-slate-500">
                          {row.institution} · <span className="font-mono text-slate-600">{row.studentId}</span>
                        </p>
                      </td>
                      <td className="px-5 py-4">
                        <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${meta.badge}`}>
                          <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
                          {meta.label}
                        </span>
                      </td>
                      <td className="px-5 py-4">
                        <div className="flex items-center justify-end gap-2">
                          {row.status !== 'APPROVED' && (
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmAction({
                                  row,
                                  next: 'APPROVED',
                                  verb: 'Approve',
                                  description: `${row.fullName} will be able to sign in immediately.`,
                                  tone: 'emerald',
                                })
                              }
                              className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-700"
                            >
                              <IconCheck className="h-3.5 w-3.5" />
                              Approve
                            </button>
                          )}
                          {row.status === 'PENDING_APPROVAL' && (
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmAction({
                                  row,
                                  next: 'REJECTED',
                                  verb: 'Reject',
                                  description: `${row.fullName} will not be able to sign in with this registration.`,
                                  tone: 'rose',
                                })
                              }
                              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-100"
                            >
                              <IconX className="h-3.5 w-3.5" />
                              Reject
                            </button>
                          )}
                          {row.status === 'APPROVED' && (
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmAction({
                                  row,
                                  next: 'SUSPENDED',
                                  verb: 'Suspend',
                                  description: `All active sessions for ${row.fullName} will be revoked immediately.`,
                                  tone: 'slate',
                                })
                              }
                              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
                            >
                              <IconBan className="h-3.5 w-3.5" />
                              Suspend
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setResetTarget(row);
                              setTempPassword(randomTempPassword());
                              setShowTempPassword(true);
                            }}
                            title="Reset password"
                            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700"
                          >
                            <IconKey className="h-3.5 w-3.5" />
                            Reset
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {data && data.totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-slate-200/80 px-5 py-3 text-sm">
            <span className="text-xs font-medium text-slate-500">
              Page <span className="font-semibold text-slate-800">{page + 1}</span> of{' '}
              <span className="font-semibold text-slate-800">{data.totalPages}</span>
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page === 0}
                onClick={() => setPage(p => p - 1)}
                className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <IconChevronLeft className="h-3.5 w-3.5" />
                Previous
              </button>
              <button
                type="button"
                disabled={page + 1 >= data.totalPages}
                onClick={() => setPage(p => p + 1)}
                className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
              >
                Next
                <IconChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Confirm Status Change Modal */}
      {confirmAction && (
        <Modal
          title={`${confirmAction.verb} student?`}
          subtitle={`${confirmAction.row.fullName} · ${confirmAction.row.studentId}`}
          onClose={() => !busy && setConfirmAction(null)}
        >
          <p className="text-sm text-slate-600 leading-relaxed">{confirmAction.description}</p>
          <div className="mt-6 flex items-center justify-end gap-2.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirmAction(null)}
              className="cursor-pointer rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={submitDecision}
              className={`inline-flex cursor-pointer items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold text-white transition disabled:opacity-60 ${
                confirmAction.tone === 'emerald'
                  ? 'bg-emerald-600 hover:bg-emerald-700'
                  : confirmAction.tone === 'rose'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-slate-800 hover:bg-slate-900'
              }`}
            >
              {busy && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white" />}
              {confirmAction.verb}
            </button>
          </div>
        </Modal>
      )}

      {/* Reset Password Modal */}
      {resetTarget && (
        <Modal
          title="Reset student password"
          subtitle={`Set a temporary password for ${resetTarget.fullName}.`}
          onClose={() => !busy && setResetTarget(null)}
        >
          <form onSubmit={submitReset} className="space-y-4">
            <p className="text-xs text-slate-500">
              All active sessions will be signed out. The student will be required to choose a new password on their next login.
            </p>
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">Temporary password (10+ characters)</span>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <input
                    type={showTempPassword ? 'text' : 'password'}
                    required
                    minLength={10}
                    maxLength={72}
                    value={tempPassword}
                    onChange={e => setTempPassword(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 pr-10 font-mono text-sm text-slate-900 outline-none focus:border-indigo-500 focus:bg-white focus:ring-4 focus:ring-indigo-500/10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowTempPassword(s => !s)}
                    aria-label={showTempPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-600"
                  >
                    {showTempPassword ? <IconEyeOff className="h-4 w-4" /> : <IconEye className="h-4 w-4" />}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={copyPassword}
                  title="Copy password"
                  className="cursor-pointer rounded-xl border border-slate-200 bg-white px-3 text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                >
                  <IconCopy className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setTempPassword(randomTempPassword())}
                  title="Generate password"
                  className="cursor-pointer rounded-xl border border-slate-200 bg-white px-3 text-indigo-600 hover:bg-indigo-50"
                >
                  <IconSparkles className="h-4 w-4" />
                </button>
              </div>
            </label>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setResetTarget(null)}
                className="cursor-pointer rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy || tempPassword.length < 10}
                className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
              >
                {busy && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white" />}
                Save temporary password
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Add Administrator Modal */}
      {showNewAdmin && (
        <Modal
          title="Add administrator"
          subtitle="Create a new admin account with student management access."
          onClose={() => !busy && setShowNewAdmin(false)}
        >
          <form onSubmit={submitNewAdmin} className="space-y-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">Full name</span>
              <input
                name="fullName"
                required
                maxLength={120}
                placeholder="Dr. Meera Nair"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:bg-white focus:ring-4 focus:ring-indigo-500/10"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">Email address</span>
              <input
                name="email"
                type="email"
                required
                maxLength={190}
                placeholder="admin@institution.edu"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:bg-white focus:ring-4 focus:ring-indigo-500/10"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">Temporary password (12+ characters)</span>
              <div className="relative">
                <input
                  name="password"
                  type={showAdminPassword ? 'text' : 'password'}
                  required
                  minLength={12}
                  maxLength={72}
                  placeholder="At least 12 characters"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 pr-10 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:bg-white focus:ring-4 focus:ring-indigo-500/10"
                />
                <button
                  type="button"
                  onClick={() => setShowAdminPassword(s => !s)}
                  aria-label={showAdminPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-600"
                >
                  {showAdminPassword ? <IconEyeOff className="h-4 w-4" /> : <IconEye className="h-4 w-4" />}
                </button>
              </div>
              <span className="block text-xs text-slate-500">They will be asked to change it on first sign-in.</span>
            </label>
            {adminError && (
              <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                <IconAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
                <span>{adminError}</span>
              </div>
            )}
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setShowNewAdmin(false)}
                className="cursor-pointer rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
              >
                {busy && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white" />}
                Create admin
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-50 flex items-center gap-2.5 rounded-xl border px-4 py-3 text-sm font-medium shadow-lg animate-toast ${
            toast.kind === 'success'
              ? 'border-emerald-200 bg-white text-emerald-800'
              : 'border-rose-200 bg-white text-rose-700'
          }`}
        >
          {toast.kind === 'success' ? (
            <IconCheckCircle className="h-4.5 w-4.5 text-emerald-500" />
          ) : (
            <IconAlert className="h-4.5 w-4.5 text-rose-500" />
          )}
          <span>{toast.text}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Dismiss"
            className="ml-1 rounded p-0.5 text-slate-400 hover:text-slate-600"
          >
            <IconX className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
