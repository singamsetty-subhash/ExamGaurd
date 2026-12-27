import { FormEvent, ReactNode, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, message, Session, setToken } from './api';
import {
  BrandLogo,
  IconAlert,
  IconCheckCircle,
  IconCode,
  IconEye,
  IconEyeOff,
  IconLock,
  IconShieldCheck,
  IconUsers,
} from './Icons';

const HIGHLIGHTS = [
  {
    icon: IconShieldCheck,
    title: 'Proctored integrity',
    desc: 'Fullscreen enforcement, focus checks, and instant session revocation.',
  },
  {
    icon: IconCode,
    title: 'Automated code grading',
    desc: 'Structured problem statements with isolated execution and hidden tests.',
  },
  {
    icon: IconUsers,
    title: 'Verified rosters',
    desc: 'Administrator approval ensures only authorized students enter exams.',
  },
];

function AuthShell({
  title,
  subtitle,
  children,
  footer,
  wide = false,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  return (
    <div className="min-h-screen grid lg:grid-cols-12 bg-slate-50">
      {/* Left Brand Panel */}
      <aside className="relative hidden lg:flex lg:col-span-5 xl:col-span-5 flex-col justify-between overflow-hidden bg-slate-950 p-10 xl:p-14 text-white">
        <div className="pointer-events-none absolute inset-0 auth-grid" />
        <div className="pointer-events-none absolute -top-28 -left-24 h-80 w-80 rounded-full bg-indigo-600/25 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 -right-20 h-96 w-96 rounded-full bg-violet-600/20 blur-3xl" />

        <div className="relative z-10">
          <BrandLogo dark />
        </div>

        <div className="relative z-10 space-y-8 my-auto py-10">
          <div className="space-y-4">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs font-medium text-indigo-200 backdrop-blur-sm">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              Secure Examination Platform
            </span>
            <h2 className="text-3xl xl:text-4xl font-bold tracking-tight text-white leading-[1.15]">
              High-integrity coding exams, made effortless.
            </h2>
            <p className="text-sm xl:text-base text-slate-300 leading-relaxed max-w-md">
              Streamline student onboarding, verify identities, and manage every exam cohort from one unified command center.
            </p>
          </div>

          <ul className="space-y-5 pt-2">
            {HIGHLIGHTS.map(({ icon: Icon, title: t, desc }) => (
              <li key={t} className="flex items-start gap-3.5">
                <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-indigo-300">
                  <Icon className="h-4.5 w-4.5" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-white">{t}</p>
                  <p className="text-xs xl:text-sm text-slate-400 leading-relaxed">{desc}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <p className="relative z-10 text-xs text-slate-500">
          © {new Date().getFullYear()} ExamGuard · Academic Assessment Suite
        </p>
      </aside>

      {/* Right Form Panel */}
      <main className="lg:col-span-7 flex flex-col justify-center px-5 py-10 sm:px-10">
        <div className={`mx-auto w-full ${wide ? 'max-w-lg' : 'max-w-md'} animate-slide-up`}>
          <div className="mb-8 lg:hidden">
            <BrandLogo />
          </div>

          <div className="rounded-2xl border border-slate-200/90 bg-white p-7 sm:p-9 shadow-xl shadow-slate-900/[0.04]">
            <div className="mb-6 space-y-1.5">
              <h1 className="text-2xl font-bold tracking-tight text-slate-900">{title}</h1>
              <p className="text-sm text-slate-500">{subtitle}</p>
            </div>
            {children}
          </div>

          {footer && <div className="mt-6 text-center text-sm text-slate-600">{footer}</div>}
        </div>
      </main>
    </div>
  );
}

function InputField({
  label,
  name,
  type = 'text',
  placeholder,
  autoComplete,
  minLength,
  maxLength,
  required = true,
  value,
  onChange,
}: {
  label: string;
  name: string;
  type?: string;
  placeholder?: string;
  autoComplete?: string;
  minLength?: number;
  maxLength?: number;
  required?: boolean;
  value?: string;
  onChange?: (val: string) => void;
}) {
  const [show, setShow] = useState(false);
  const isPassword = type === 'password';
  const inputType = isPassword ? (show ? 'text' : 'password') : type;

  return (
    <label className="block space-y-1.5">
      <span className="block text-xs font-semibold tracking-wide text-slate-700">{label}</span>
      <div className="relative">
        <input
          name={name}
          type={inputType}
          required={required}
          minLength={minLength}
          maxLength={isPassword ? 72 : maxLength}
          placeholder={placeholder}
          autoComplete={autoComplete}
          value={value}
          onChange={onChange ? e => onChange(e.target.value) : undefined}
          className={`w-full rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 outline-none transition focus:border-indigo-500 focus:bg-white focus:ring-4 focus:ring-indigo-500/10 ${
            isPassword ? 'pr-10' : ''
          }`}
        />
        {isPassword && (
          <button
            type="button"
            tabIndex={-1}
            onClick={() => setShow(s => !s)}
            aria-label={show ? 'Hide password' : 'Show password'}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
          >
            {show ? <IconEyeOff className="h-4 w-4" /> : <IconEye className="h-4 w-4" />}
          </button>
        )}
      </div>
    </label>
  );
}

function PasswordStrength({ value }: { value: string }) {
  if (!value) return null;
  let score = 0;
  if (value.length >= 10) score++;
  if (value.length >= 14) score++;
  if (/[A-Z]/.test(value) && /[a-z]/.test(value)) score++;
  if (/\d/.test(value) || /[^A-Za-z0-9]/.test(value)) score++;
  const meta =
    score <= 1
      ? { label: 'Too weak', color: 'bg-rose-500', text: 'text-rose-600' }
      : score === 2
        ? { label: 'Fair', color: 'bg-amber-500', text: 'text-amber-600' }
        : score === 3
          ? { label: 'Good', color: 'bg-indigo-500', text: 'text-indigo-600' }
          : { label: 'Strong', color: 'bg-emerald-500', text: 'text-emerald-600' };

  return (
    <div className="space-y-1.5 pt-0.5">
      <div className="grid grid-cols-4 gap-1.5">
        {[1, 2, 3, 4].map(i => (
          <div
            key={i}
            className={`h-1.5 rounded-full transition-colors ${i <= score ? meta.color : 'bg-slate-200'}`}
          />
        ))}
      </div>
      <p className={`text-xs font-medium ${meta.text}`}>Password strength: {meta.label}</p>
    </div>
  );
}

function ErrorBanner({ text }: { text: string }) {
  if (!text) return null;
  return (
    <div role="alert" className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700 animate-fade-in">
      <IconAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
      <span>{text}</span>
    </div>
  );
}

function SubmitButton({ busy, label, busyLabel = 'Please wait…' }: { busy: boolean; label: string; busyLabel?: string }) {
  return (
    <button
      type="submit"
      disabled={busy}
      className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm shadow-indigo-600/20 transition hover:bg-indigo-700 focus:outline-none focus:ring-4 focus:ring-indigo-500/20 disabled:cursor-not-allowed disabled:opacity-60"
    >
      {busy && (
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
      )}
      {busy ? busyLabel : label}
    </button>
  );
}

type Props = { onSession: (s: Session) => void };
const start = (s: Session, done: Props['onSession']) => {
  setToken(s.accessToken);
  done(s);
};

export function Login({ onSession }: Props) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const payload = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
      start((await api.post<Session>('/auth/login', payload)).data, onSession);
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell
      title="Welcome back"
      subtitle="Sign in with your administrator or approved student account."
      footer={
        <>
          New student?{' '}
          <Link className="font-semibold text-indigo-600 hover:text-indigo-700 hover:underline" to="/register">
            Request an account
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4">
        <InputField
          label="Email address"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="you@institution.edu"
        />
        <InputField
          label="Password"
          name="password"
          type="password"
          autoComplete="current-password"
          placeholder="Enter your password"
        />
        <ErrorBanner text={error} />
        <div className="pt-1">
          <SubmitButton busy={busy} label="Sign in" busyLabel="Signing in…" />
        </div>
      </form>
    </AuthShell>
  );
}

export function Register() {
  const [doneStatus, setDoneStatus] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [password, setPassword] = useState('');

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const payload = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
      const res = await api.post<{ status: string }>('/auth/register', payload);
      setDoneStatus(res.data.status);
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  if (doneStatus) {
    const approved = doneStatus === 'APPROVED';
    return (
      <AuthShell
        title={approved ? 'Account ready!' : 'Registration submitted'}
        subtitle={approved ? 'Your student account is automatically approved.' : 'Your profile is queued for administrator review.'}
        footer={
          <Link className="font-semibold text-indigo-600 hover:text-indigo-700 hover:underline" to="/login">
            Return to sign in
          </Link>
        }
      >
        <div className="space-y-5 text-center py-2">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 ring-8 ring-emerald-50/50">
            <IconCheckCircle className="h-7 w-7" />
          </div>
          <p className="text-sm text-slate-600 leading-relaxed">
            {approved
              ? 'Your account has been approved automatically. You can sign in right now and enter your exam.'
              : 'Thanks for registering. You will be able to sign in as soon as an administrator approves your student account.'}
          </p>
          <Link
            to="/login"
            className="inline-flex w-full items-center justify-center rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-700"
          >
            {approved ? 'Go to sign in' : 'Back to sign in'}
          </Link>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      wide
      title="Student registration"
      subtitle="Create your account to request access to upcoming exams."
      footer={
        <>
          Already have an account?{' '}
          <Link className="font-semibold text-indigo-600 hover:text-indigo-700 hover:underline" to="/login">
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <InputField label="Full name" name="fullName" placeholder="Aarav Sharma" autoComplete="name" maxLength={120} />
          <InputField label="Student ID" name="studentId" placeholder="CS2026-042" maxLength={40} />
        </div>
        <InputField
          label="Email address"
          name="email"
          type="email"
          placeholder="student@institution.edu"
          autoComplete="email"
          maxLength={190}
        />
        <div className="space-y-1.5">
          <InputField
            label="Password (10+ characters)"
            name="password"
            type="password"
            placeholder="Create a strong password"
            autoComplete="new-password"
            minLength={10}
            value={password}
            onChange={setPassword}
          />
          <PasswordStrength value={password} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <InputField label="Department" name="department" placeholder="Computer Science" maxLength={100} />
          <InputField label="Institution" name="institution" placeholder="State University" maxLength={160} />
        </div>
        <ErrorBanner text={error} />
        <div className="pt-1">
          <SubmitButton busy={busy} label="Submit registration" busyLabel="Submitting…" />
        </div>
      </form>
    </AuthShell>
  );
}

export function ChangePassword({ onSession }: Props) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [nextPassword, setNextPassword] = useState('');

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const payload = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
      start((await api.post<Session>('/auth/change-password', payload)).data, onSession);
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell
      title="Update your password"
      subtitle="For security, please replace your temporary password before continuing."
    >
      <form onSubmit={submit} className="space-y-4">
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800">
          <IconLock className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <span>Choose a new password that is at least 10 characters and different from your current one.</span>
        </div>
        <InputField
          label="Temporary password"
          name="current"
          type="password"
          autoComplete="current-password"
          placeholder="Enter temporary password"
        />
        <div className="space-y-1.5">
          <InputField
            label="New password (10+ characters)"
            name="next"
            type="password"
            autoComplete="new-password"
            minLength={10}
            placeholder="Enter a new password"
            value={nextPassword}
            onChange={setNextPassword}
          />
          <PasswordStrength value={nextPassword} />
        </div>
        <ErrorBanner text={error} />
        <div className="pt-1">
          <SubmitButton busy={busy} label="Save new password" busyLabel="Updating…" />
        </div>
      </form>
    </AuthShell>
  );
}
