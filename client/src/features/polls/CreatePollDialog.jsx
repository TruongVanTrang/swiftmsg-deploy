import { useState } from "react";
import { BarChart3, Plus, Trash2, X } from "lucide-react";

export default function CreatePollDialog({
  open,
  groupName,
  busy,
  onClose,
  onCreate,
}) {
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState(["", ""]);
  const [allowMultiple, setAllowMultiple] = useState(false);
  const [anonymous, setAnonymous] = useState(false);
  const [error, setError] = useState("");

  if (!open) return null;

  const updateOption = (index, value) => {
    setOptions((prev) => prev.map((item, idx) => (idx === index ? value : item)));
  };

  const addOption = () => {
    if (options.length >= 10) return;
    setOptions((prev) => [...prev, ""]);
  };

  const removeOption = (index) => {
    if (options.length <= 2) return;
    setOptions((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleClose = () => {
    if (busy) return;
    setError("");
    onClose?.();
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const trimmedQuestion = question.trim();
    const cleanedOptions = options.map((o) => o.trim()).filter(Boolean);
    if (!trimmedQuestion) {
      setError("Vui lòng nhập câu hỏi bình chọn");
      return;
    }
    if (cleanedOptions.length < 2) {
      setError("Cần ít nhất 2 phương án bình chọn");
      return;
    }
    setError("");
    try {
      await onCreate({
        question: trimmedQuestion,
        options: cleanedOptions,
        allowMultiple,
        anonymous,
      });
      setQuestion("");
      setOptions(["", ""]);
      setAllowMultiple(false);
      setAnonymous(false);
    } catch (err) {
      setError(err?.message || "Không thể tạo bình chọn");
    }
  };

  return (
    <div
      className="overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Tạo bình chọn nhóm"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <form className="dialog create-poll-dialog" onSubmit={handleSubmit}>
        <header>
          <span className="create-poll-title">
            <BarChart3 size={18} />
            <strong>Tạo bình chọn</strong>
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
          {groupName && (
            <p className="create-poll-subtitle">Nhóm: {groupName}</p>
          )}
          {error && <div className="alert error">{error}</div>}

          <label className="create-poll-field">
            <span>Câu hỏi bình chọn</span>
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ví dụ: Tối nay nhóm họp lúc mấy giờ?"
              maxLength={300}
              autoFocus
              disabled={busy}
            />
          </label>

          <div className="create-poll-field">
            <span>Các phương án ({options.length}/10)</span>
            <div className="create-poll-options">
              {options.map((opt, idx) => (
                <div key={idx} className="create-poll-option-row">
                  <input
                    type="text"
                    value={opt}
                    onChange={(e) => updateOption(idx, e.target.value)}
                    placeholder={`Phương án ${idx + 1}`}
                    maxLength={120}
                    disabled={busy}
                  />
                  {options.length > 2 && (
                    <button
                      type="button"
                      className="icon-button"
                      title="Xóa phương án"
                      aria-label={`Xóa phương án ${idx + 1}`}
                      onClick={() => removeOption(idx)}
                      disabled={busy}
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>
              ))}
            </div>
            {options.length < 10 && (
              <button
                type="button"
                className="create-poll-add-btn"
                onClick={addOption}
                disabled={busy}
              >
                <Plus size={15} />
                <span>Thêm phương án</span>
              </button>
            )}
          </div>

          <div className="create-poll-toggles">
            <label className="create-poll-checkbox">
              <input
                type="checkbox"
                checked={allowMultiple}
                onChange={(e) => setAllowMultiple(e.target.checked)}
                disabled={busy}
              />
              <span>Cho phép chọn nhiều phương án</span>
            </label>
            <label className="create-poll-checkbox">
              <input
                type="checkbox"
                checked={anonymous}
                onChange={(e) => setAnonymous(e.target.checked)}
                disabled={busy}
              />
              <span>Bình chọn ẩn danh</span>
            </label>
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
            {busy ? "Đang tạo…" : "Tạo bình chọn"}
          </button>
        </footer>
      </form>
    </div>
  );
}
