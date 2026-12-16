import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, AlertCircle, Info, X } from "lucide-react";
import { subscribeToasts } from "./toastBus";

const EXIT_DURATION_MS = 260;

export default function ToastStack() {
  const [toasts, setToasts] = useState([]);
  const timersRef = useRef(new Map());

  const clearTimersFor = useCallback((id) => {
    const entry = timersRef.current.get(id);
    if (!entry) return;
    if (entry.stay) clearTimeout(entry.stay);
    if (entry.remove) clearTimeout(entry.remove);
    timersRef.current.delete(id);
  }, []);

  const dismiss = useCallback(
    (id) => {
      clearTimersFor(id);
      setToasts((prev) =>
        prev.map((t) => (t.id === id ? { ...t, leaving: true } : t)),
      );
      const removeTimer = setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
        timersRef.current.delete(id);
      }, EXIT_DURATION_MS);
      timersRef.current.set(id, { remove: removeTimer });
    },
    [clearTimersFor],
  );

  const scheduleAutoDismiss = useCallback(
    (id, duration) => {
      clearTimersFor(id);
      const stay = setTimeout(() => dismiss(id), duration);
      timersRef.current.set(id, { stay });
    },
    [clearTimersFor, dismiss],
  );

  useEffect(() => {
    const timersMap = timersRef.current;
    const unsubscribe = subscribeToasts((item) => {
      setToasts((prev) => {
        const next = [...prev.slice(-3), { ...item, leaving: false }];
        return next;
      });
      scheduleAutoDismiss(item.id, item.duration || 3200);
    });
    return () => {
      unsubscribe();
      for (const entry of timersMap.values()) {
        if (entry.stay) clearTimeout(entry.stay);
        if (entry.remove) clearTimeout(entry.remove);
      }
      timersMap.clear();
    };
  }, [scheduleAutoDismiss]);

  if (!toasts.length) return null;

  return (
    <div className="ztoast-stack" aria-live="polite" aria-atomic="false">
      {toasts.map((t) => {
        const Icon =
          t.type === "error"
            ? AlertCircle
            : t.type === "info"
              ? Info
              : CheckCircle2;
        return (
          <div
            key={t.id}
            role={t.type === "error" ? "alert" : "status"}
            className={`ztoast-item is-${t.type} ${t.leaving ? "is-leaving" : ""}`}
            onMouseEnter={() => clearTimersFor(t.id)}
            onMouseLeave={() => {
              if (!t.leaving) scheduleAutoDismiss(t.id, 1400);
            }}
          >
            <span className="ztoast-icon">
              <Icon size={18} />
            </span>
            <span className="ztoast-msg">{t.message}</span>
            <button
              type="button"
              className="ztoast-close"
              aria-label="Đóng thông báo"
              onClick={() => dismiss(t.id)}
            >
              <X size={14} />
            </button>
            <span
              className="ztoast-progress"
              style={{ animationDuration: `${t.duration || 3200}ms` }}
            />
          </div>
        );
      })}
    </div>
  );
}
