import { useEffect, useState } from "react";
import { Search, X, LoaderCircle, Paperclip, MessageSquare } from "lucide-react";
import { api } from "../../shared/api";
import { highlightVietnamese } from "./highlightVietnamese";

export default function MessageSearchDialog({
  conversation,
  initialQuery = "",
  initialResults = null,
  onClose,
  onSelectMessage,
}) {
  const [query, setQuery] = useState(initialQuery);
  const [submittedQuery, setSubmittedQuery] = useState(
    initialResults ? initialQuery : "",
  );
  const [results, setResults] = useState(initialResults || []);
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
                placeholder="Nhập từ khóa…"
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
                  Nhập từ khóa có dấu hoặc không dấu rồi nhấn Enter.
                </span>
              </div>
            ) : results.length === 0 ? (
              <div className="create-group-empty">
                Không tìm thấy tin nhắn nào phù hợp trong hội thoại này.
              </div>
            ) : (
              results.map((m, idx) => (
                <button
                  type="button"
                  key={m._id}
                  className="message-search-item"
                  onClick={async () => {
                    onClose();
                    await onSelectMessage({
                      message: m,
                      query: submittedQuery,
                      results,
                      index: idx,
                    });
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
