import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { api, refresh, Session, setToken } from './api';
import { ChangePassword, Login, Register } from './Auth';
import ExamsAdmin from './ExamsAdmin';
import { BrandLogo, IconAward, IconClipboard, IconLayers, IconLogOut, IconUsers } from './Icons';
import ResultsAdmin from './ResultsAdmin';
import { ExamWorkspace, StudentExamsList } from './StudentExams';
import Students from './Students';
import './index.css';

function Shell({ session, onLogout }: { session: Session; onLogout: () => void }) {
  const userInitial = session.fullName.trim().charAt(0).toUpperCase() || 'U';
  const isAdmin = session.role === 'ADMIN';

  const navItemClass = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-semibold transition ${
      isActive ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
    }`;

  return (
    <div className="min-h-screen bg-slate-50 lg:flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col border-r border-slate-200/80 bg-white">
        <div className="flex h-16 items-center border-b border-slate-100 px-5">
          <BrandLogo size="sm" />
        </div>

        <nav className="flex-1 space-y-1 p-3">
          <p className="px-3 pb-1.5 pt-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            {isAdmin ? 'Administration' : 'Student portal'}
          </p>
          {isAdmin ? (
            <>
              <NavLink to="/students" className={navItemClass}>
                <IconUsers className="h-4.5 w-4.5" />
                Student management
              </NavLink>
              <NavLink to="/exams" className={navItemClass}>
                <IconLayers className="h-4.5 w-4.5" />
                Exams & sets
              </NavLink>
              <NavLink to="/results" className={navItemClass}>
                <IconAward className="h-4.5 w-4.5" />
                Results
              </NavLink>
            </>
          ) : (
            <NavLink to="/exams" className={navItemClass}>
              <IconClipboard className="h-4.5 w-4.5" />
              Examinations
            </NavLink>
          )}
        </nav>

        <div className="border-t border-slate-100 p-3">
          <div className="flex items-center gap-2.5 rounded-xl bg-slate-50 p-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-xs font-bold text-white">
              {userInitial}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-slate-900">{session.fullName}</p>
              <p className="text-[11px] font-medium text-slate-500">{isAdmin ? 'Administrator' : 'Student'}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="mt-2 flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 hover:text-slate-900"
          >
            <IconLogOut className="h-3.5 w-3.5" />
            Sign out
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile Header */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-2 border-b border-slate-200/80 bg-white/90 px-4 backdrop-blur-md lg:hidden">
          <BrandLogo size="sm" />
          <div className="flex items-center gap-2">
            {isAdmin && (
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5 text-xs font-semibold">
                <NavLink to="/students" className={({ isActive }) => `rounded-md px-2.5 py-1 ${isActive ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-600'}`}>
                  Students
                </NavLink>
                <NavLink to="/exams" className={({ isActive }) => `rounded-md px-2.5 py-1 ${isActive ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-600'}`}>
                  Exams
                </NavLink>
                <NavLink to="/results" className={({ isActive }) => `rounded-md px-2.5 py-1 ${isActive ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-600'}`}>
                  Results
                </NavLink>
              </div>
            )}
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <IconLogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <Routes>
            {isAdmin ? (
              <>
                <Route path="/students" element={<Students />} />
                <Route path="/exams" element={<ExamsAdmin />} />
                <Route path="/results" element={<ResultsAdmin />} />
                <Route path="*" element={<Navigate to="/exams" replace />} />
              </>
            ) : (
              <>
                <Route path="/exams" element={<StudentExamsList />} />
                <Route path="*" element={<Navigate to="/exams" replace />} />
              </>
            )}
          </Routes>
        </main>
      </div>
    </div>
  );
}

function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);

  useEffect(() => {
    refresh().then(setSession, () => setSession(null));
  }, []);

  if (session === undefined) {
    return (
      <div className="grid min-h-screen place-items-center bg-slate-50">
        <div className="flex flex-col items-center gap-4">
          <BrandLogo />
          <div className="h-1 w-32 overflow-hidden rounded-full bg-slate-200">
            <div className="h-full w-1/2 animate-pulse rounded-full bg-indigo-600" />
          </div>
        </div>
      </div>
    );
  }

  if (!session) {
    return (
      <Routes>
        <Route path="/register" element={<Register />} />
        <Route path="/login" element={<Login onSession={setSession} />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  if (session.mustChangePassword) return <ChangePassword onSession={setSession} />;

  const logout = () =>
    api.post('/auth/logout').finally(() => {
      setToken('');
      setSession(null);
    });

  return (
    <Routes>
      {session.role === 'STUDENT' && <Route path="/exam/:attemptId" element={<ExamWorkspace />} />}
      <Route path="*" element={<Shell session={session} onLogout={logout} />} />
    </Routes>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
