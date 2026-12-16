const listeners = new Set();
let seq = 0;

export function subscribeToasts(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function pushToast(message, type = "success", duration = 3200) {
  if (!message) return;
  const item = {
    id: `toast-${Date.now()}-${++seq}`,
    message: String(message),
    type,
    duration,
  };
  for (const fn of listeners) fn(item);
}
