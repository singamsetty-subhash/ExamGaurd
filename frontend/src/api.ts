import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';

export type Session = { accessToken: string; fullName: string; role: 'ADMIN' | 'STUDENT'; mustChangePassword: boolean };

const BASE_URL = import.meta.env.VITE_API_URL
  ? `${String(import.meta.env.VITE_API_URL).replace(/\/$/, '')}/api`
  : '/api';

export const api = axios.create({ baseURL: BASE_URL, withCredentials: true });
let token = '';
let pending: Promise<Session> | null = null;

export const setToken = (t: string) => { token = t; };

/** One refresh at a time: replaying a rotated token would sign the user out. */
export function refresh(): Promise<Session> {
  pending ??= axios.post<Session>(`${BASE_URL}/auth/refresh`, undefined, { withCredentials: true })
    .then(r => { setToken(r.data.accessToken); return r.data; })
    .finally(() => { pending = null; });
  return pending;
}

api.interceptors.request.use(c => {
  if (token) c.headers.Authorization = `Bearer ${token}`;
  return c;
});

api.interceptors.response.use(undefined, async (error: AxiosError) => {
  const config = error.config as (InternalAxiosRequestConfig & { retried?: boolean }) | undefined;
  if (error.response?.status === 401 && config && !config.retried && !/^\/auth\/(login|refresh|logout)/.test(config.url ?? '')) {
    config.retried = true;
    await refresh();
    return api(config);
  }
  throw error;
});

export const message = (e: unknown) =>
  (axios.isAxiosError(e) && e.response?.data?.message) || 'Something went wrong. Please try again.';
