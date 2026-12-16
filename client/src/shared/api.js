import axios from "axios";
import { beginTrackedRequest, endTrackedRequest } from "./loadingBus";

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || "/api",
  withCredentials: true,
  timeout: 30000,
});

const SILENT_LOADER_PATTERNS = [
  /\/read-position$/,
  /\/ai\/chat$/,
  /\/ai\/status$/,
  /\/auth\/tokens$/,
  /\/avatar/,
  /\/content$/,
];

function shouldTrackSlow(config) {
  if (!config || config.silentLoader) return false;
  const url = String(config.url || "");
  return !SILENT_LOADER_PATTERNS.some((re) => re.test(url));
}

export function setAccessToken(token) {
  if (token) api.defaults.headers.common.Authorization = `Bearer ${token}`;
  else delete api.defaults.headers.common.Authorization;
}

api.interceptors.request.use(
  (config) => {
    if (shouldTrackSlow(config)) {
      config.__trackedSlow = true;
      beginTrackedRequest(1500);
    }
    return config;
  },
  (error) => Promise.reject(error),
);

api.interceptors.response.use(
  (r) => {
    if (r.config?.__trackedSlow) endTrackedRequest();
    return r.data;
  },
  (e) => {
    if (e.config?.__trackedSlow) endTrackedRequest();
    return Promise.reject(
      Object.assign(new Error(e.response?.data?.message || e.message), {
        fields: e.response?.data?.fields,
        status: e.response?.status,
      }),
    );
  },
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
