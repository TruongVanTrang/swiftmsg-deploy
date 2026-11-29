import { useEffect, useState } from "react";
import { Search, X, LoaderCircle, Paperclip, MessageSquare } from "lucide-react";
import { api } from "../../shared/api";

function normalizeVietnamese(value) {
  return (value || "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase();
}

function highlightVietnamese(text, rawQuery) {
  const query = normalizeVietnamese(rawQuery).trim();
  if (!text || !query) return text;

  // Map từng ký tự đã chuẩn hóa về chỉ số ký tự gốc trong text
  let norm = "";
  const indexMap = [];
  for (let i = 0; i < text.length; i++) {
    const piece = normalizeVietnamese(text[i]);
    for (let j = 0; j < piece.length; j++) {
      norm += piece[j];
      indexMap.push(i);
    }
  }

  const parts = [];
  let cursor = 0;
  let searchFrom = 0;
  let matchIndex = norm.indexOf(query, searchFrom);

  while (matchIndex !== -1) {
    const startOrig = indexMap[matchIndex];
    const endOrig = indexMap[matchIndex + query.length - 1] + 1;
    if (startOrig > cursor) {
      parts.push(text.slice(cursor, startOrig));
    }
    parts.push(
      <mark key={`${startOrig}-${endOrig}`} className="search-mark">
        {text.slice(startOrig, endOrig)}
      </mark>,
    );
    cursor = endOrig;
    searchFrom = matchIndex + query.length;
    matchIndex = norm.indexOf(query, searchFrom);
  }

  if (cursor < text.length) {
    parts.push(text.slice(cursor));
  }
  return parts.length ? parts : text;
}

export default function MessageSearchDialog({
  conversation,
  onClose,
  onSelectMessage,
}) {
  const [query, setQuery] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const runSearch = async (e) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) {
      setSubmittedQuery("");
      setResults([]);
      setError("");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const rows = await api.get(
        `/conversations/${conversation._id}/messages`,
        { params: { q: trimmed } },
      );
      setSubmittedQuery(trimmed);
      setResults(rows);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="message-search-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section className="dialog message-search-dialog">
        <header>
          <h2 id="message-search-title">Tìm tin nhắn trong {conversation.name}</h2>
          <button
            type="button"
            className="icon-button"
            aria-label="Đóng"
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </header>

        <div className="create-group-body">
          <form className="message-search-bar" onSubmit={runSearch}>
            <div className="create-group-search" style={{ flex: 1 }}>
              <Search size={16} />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Nhập từ khóa (hỗ trợ tiếng Việt không dấu)…"
                maxLength={100}
                autoFocus
              />
              {query && (
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Xóa từ khóa"
                  onClick={() => {
                    setQuery("");
                    setSubmittedQuery("");
                    setResults([]);
                    setError("");
                  }}
                >
                  <X size={14} />
                </button>
              )}
            </div>
            <button type="submit" className="primary" disabled={loading || !query.trim()}>
              {loading ? <LoaderCircle size={15} className="spin" /> : "Tìm"}
            </button>
          </form>

          {error && (
            <div className="error auth-alert" role="alert">
              {error}
            </div>
          )}

          {submittedQuery && !loading && (
            <div className="message-search-count">
              Tìm thấy <b>{results.length}</b> tin nhắn khớp với &ldquo;{submittedQuery}&rdquo;
            </div>
          )}

          <div className="message-search-results">
            {loading ? (
              <div className="create-group-empty">
                <LoaderCircle size={18} className="spin" />
                Đang tìm kiếm tin nhắn…
              </div>
            ) : !submittedQuery ? (
              <div className="create-group-empty">
                <MessageSquare size={22} />
                <span>
                  Nhập từ khóa có dấu hoặc không dấu (ví dụ: <code>hop nhom</code>) rồi nhấn Enter.
                </span>
              </div>
            ) : results.length === 0 ? (
              <div className="create-group-empty">
                Không tìm thấy tin nhắn nào phù hợp trong hội thoại này.
              </div>
            ) : (
              results.map((m) => (
                <button
                  type="button"
                  key={m._id}
                  className="message-search-item"
                  onClick={async () => {
                    onClose();
                    await onSelectMessage(m._id);
                  }}
                >
                  <div className="message-search-item-head">
                    <b>{m.senderId?.displayName || "Thành viên"}</b>
                    <time>
                      {new Date(m.createdAt).toLocaleString("vi-VN", {
                        hour: "2-digit",
                        minute: "2-digit",
                        day: "2-digit",
                        month: "2-digit",
                      })}
                    </time>
                  </div>
                  <p className="message-search-item-body">
                    {m.type === "attachment" && (
                      <Paperclip size={13} className="inline-icon" />
                    )}
                    {highlightVietnamese(m.content, submittedQuery)}
                  </p>
                </button>
              ))
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
