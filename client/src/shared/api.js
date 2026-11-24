import axios from "axios";
export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || "/api",
  withCredentials: true,
  timeout: 30000,
});
export function setAccessToken(token) {
  if (token) api.defaults.headers.common.Authorization = `Bearer ${token}`;
  else delete api.defaults.headers.common.Authorization;
}
api.interceptors.response.use(
  (r) => r.data,
  (e) =>
    Promise.reject(
      Object.assign(new Error(e.response?.data?.message || e.message), {
        fields: e.response?.data?.fields,
        status: e.response?.status,
      }),
    ),
);

let refreshPromise;
export function refreshSession() {
  if (refreshPromise) return refreshPromise;
  const run = () => api.post("/auth/tokens", {});
  refreshPromise = (
    navigator.locks
      ? navigator.locks.request("chatweb-session-refresh", run)
      : run()
  ).finally(() => {
    refreshPromise = null;
  });
  return refreshPromise;
}
