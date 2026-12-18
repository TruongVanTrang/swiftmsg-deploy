import { useState } from "react";
import { AlarmClock, Clock, Send, X } from "lucide-react";

function toLocalDateTimeInput(date) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate(),
  )}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function computePreset(minutesFromNow, tomorrowHour = null) {
  const d = new Date();
  if (tomorrowHour !== null) {
    d.setDate(d.getDate() + 1);
    d.setHours(tomorrowHour, 0, 0, 0);
  } else {
    d.setMinutes(d.getMinutes() + minutesFromNow);
    d.setSeconds(0, 0);
  }
  return toLocalDateTimeInput(d);
}

export default function ScheduleMessageDialog({
  open,
  conversationName,
  initialText = "",
  busy,
  onClose,
  onSchedule,
}) {
  const [kind, setKind] = useState("message");
  const [content, setContent] = useState(initialText);
  const [scheduledValue, setScheduledValue] = useState(() =>
    computePreset(10),
  );
  const [error, setError] = useState("");

  if (!open) return null;

  const handleClose = () => {
    if (busy) return;
    setError("");
    onClose?.();
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const trimmed = content.trim();
    if (!trimmed) {
      setError("Vui lòng nhập nội dung cần gửi hoặc nhắc hẹn");
      return;
    }
    const targetDate = new Date(scheduledValue);
    if (Number.isNaN(targetDate.getTime()) || targetDate.getTime() <= Date.now()) {
      setError("Thời gian hẹn giờ phải ở trong tương lai");
      return;
    }
    setError("");
    try {
      await onSchedule({
        kind,
        content: trimmed,
        scheduledAt: targetDate.toISOString(),
      });
      setContent("");
      setScheduledValue(computePreset(10));
    } catch (err) {
      setError(err?.message || "Không thể đặt lịch hẹn giờ");
    }
  };

  return (
    <div
      className="overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Hẹn giờ gửi tin và nhắc hẹn"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <form className="dialog create-poll-dialog" onSubmit={handleSubmit}>
        <header>
          <span className="create-poll-title">
            <Clock size={18} />
            <strong>Hẹn giờ gửi tin & Nhắc hẹn</strong>
          </span>
          <button
            type="button"
            className="icon-button"
            aria-label="Đóng"
            onClick={handleClose}
          >
            <X size={18} />
          </button>
        </header>

        <div className="create-poll-body">
          {conversationName && (
            <p className="create-poll-subtitle">Hội thoại: {conversationName}</p>
          )}
          {error && <div className="alert error">{error}</div>}

          <div className="zsched-kind-row" role="radiogroup" aria-label="Loại lịch hẹn">
            <button
              type="button"
              className={`zsched-kind-btn ${kind === "message" ? "is-active" : ""}`}
              onClick={() => setKind("message")}
              disabled={busy}
            >
              <Send size={14} />
              <span>Hẹn giờ gửi tin</span>
            </button>
            <button
              type="button"
              className={`zsched-kind-btn ${kind === "reminder" ? "is-active" : ""}`}
              onClick={() => setKind("reminder")}
              disabled={busy}
            >
              <AlarmClock size={14} />
              <span>Tạo nhắc hẹn</span>
            </button>
          </div>

          <label className="create-poll-field">
            <span>
              {kind === "reminder" ? "Nội dung nhắc hẹn" : "Nội dung tin nhắn"}
            </span>
            <textarea
              rows={3}
              className="zsched-textarea"
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder={
                kind === "reminder"
                  ? "Ví dụ: Nộp báo cáo CSDL Phi Quan Hệ trước 23:59!"
                  : "Nhập nội dung tin nhắn muốn tự động gửi…"
              }
              maxLength={4000}
              autoFocus
              disabled={busy}
            />
          </label>

          <label className="create-poll-field">
            <span>Thời gian gửi</span>
            <input
              type="datetime-local"
              value={scheduledValue}
              onChange={(e) => setScheduledValue(e.target.value)}
              disabled={busy}
            />
          </label>

          <div className="zsched-presets">
            <button
              type="button"
              onClick={() => setScheduledValue(computePreset(5))}
              disabled={busy}
            >
              +5 phút
            </button>
            <button
              type="button"
              onClick={() => setScheduledValue(computePreset(30))}
              disabled={busy}
            >
              +30 phút
            </button>
            <button
              type="button"
              onClick={() => setScheduledValue(computePreset(60))}
              disabled={busy}
            >
              +1 giờ
            </button>
            <button
              type="button"
              onClick={() => setScheduledValue(computePreset(0, 9))}
              disabled={busy}
            >
              Sáng mai 09:00
            </button>
          </div>
        </div>

        <footer className="card-footer">
          <button
            type="button"
            className="secondary"
            onClick={handleClose}
            disabled={busy}
          >
            Hủy
          </button>
          <button type="submit" className="primary" disabled={busy}>
            {busy ? "Đang đặt lịch…" : "Đặt lịch"}
          </button>
        </footer>
      </form>
    </div>
  );
}
