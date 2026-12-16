import { useCallback, useEffect, useState } from "react";
import {
  Sparkles,
  X,
  RefreshCw,
  FileText,
  CheckCircle2,
  Clock,
  AlertCircle,
  LoaderCircle,
  RotateCw,
  Send,
  ExternalLink,
  Cpu,
} from "lucide-react";
import { api } from "../../shared/api";
import { socket } from "../../shared/socket";
import { pushToast } from "../../shared/toastBus";
import { SwiftMsgLoader } from "../../shared/SwiftMsgLoader";

const INDEX_META = {
  ready: { label: "Sẵn sàng", className: "is-ready", icon: CheckCircle2 },
  pending: { label: "Đang chờ", className: "is-pending", icon: Clock },
  processing: { label: "Đang xử lý", className: "is-pending", icon: LoaderCircle },
  failed: { label: "Lỗi xử lý", className: "is-failed", icon: AlertCircle },
  none: { label: "Chưa tách đoạn", className: "is-none", icon: Clock },
};

const TAB_TO_KIND = {
  summary: "summary",
  decisions: "decision_search",
  qa: "document_ask",
};

const LLM_LABEL = {
  gemini: "Gemini AI",
  openai: "OpenAI",
  extractive: "Trích xuất nội bộ",
  custom: "Tùy chỉnh",
};

export default function GroupAiPanel({ group, onClose, onJumpToMessage }) {
  const [tab, setTab] = useState("summary");
  const [docs, setDocs] = useState([]);
  const [history, setHistory] = useState([]);
  const [aiStatus, setAiStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [question, setQuestion] = useState("");
  const [error, setError] = useState("");
  const [reindexingId, setReindexingId] = useState(null);

  const groupId = group?._id;

  const reloadAll = useCallback(async () => {
    if (!groupId) return;
    setLoading(true);
    setError("");
    try {
      const [docRows, reqRows, statusRes] = await Promise.all([
        api.get(`/groups/${groupId}/ai/documents`),
        api.get(`/groups/${groupId}/ai/requests`),
        api.get(`/groups/${groupId}/ai/status`).catch(() => null),
      ]);
      setDocs(docRows);
      setHistory(reqRows);
      if (statusRes) setAiStatus(statusRes);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [groupId]);

  useEffect(() => {
    if (!groupId) return;
    let cancelled = false;
    const fetchAll = () =>
      Promise.all([
        api.get(`/groups/${groupId}/ai/documents`),
        api.get(`/groups/${groupId}/ai/requests`),
        api.get(`/groups/${groupId}/ai/status`).catch(() => null),
      ])
        .then(([docRows, reqRows, statusRes]) => {
          if (!cancelled) {
            setDocs(docRows);
            setHistory(reqRows);
            if (statusRes) setAiStatus(statusRes);
            setError("");
          }
        })
        .catch((err) => {
          if (!cancelled) setError(err.message);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });

    fetchAll();
    const onIndexed = (payload) => {
      if (String(payload?.groupId) === String(groupId)) {
        fetchAll();
      }
    };
    socket.on("ai.document.indexed", onIndexed);
    return () => {
      cancelled = true;
      socket.off("ai.document.indexed", onIndexed);
    };
  }, [groupId]);

  const handleReindex = async (fileId) => {
    setReindexingId(fileId);
    setError("");
    try {
      await api.post(`/groups/${groupId}/ai/documents/${fileId}/reindex`);
      pushToast("Đã yêu cầu lập chỉ mục lại tài liệu", "success");
      await reloadAll();
      setTimeout(() => reloadAll(), 700);
    } catch (err) {
      setError(err.message);
    } finally {
      setReindexingId(null);
    }
  };

  const runSummary = async (includeRecent = false) => {
    if (!groupId || running) return;
    setRunning(true);
    setError("");
    try {
      const res = await api.post(`/groups/${groupId}/ai/summaries`, {
        includeRecent,
      });
      if (res?.request) {
        setHistory((prev) => [res.request, ...prev]);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setRunning(false);
    }
  };

  const runQuestion = async (e) => {
    e.preventDefault();
    const q = question.trim();
    if (!groupId || !q || running) return;
    setRunning(true);
    setError("");
    try {
      const endpoint =
        tab === "decisions"
          ? `/groups/${groupId}/ai/decisions/search`
          : `/groups/${groupId}/ai/documents/ask`;
      const res = await api.post(endpoint, { question: q });
      if (res?.request) {
        setHistory((prev) => [res.request, ...prev]);
      }
      setQuestion("");
    } catch (err) {
      setError(err.message);
    } finally {
      setRunning(false);
    }
  };

  const readyCount = docs.filter((d) => d.aiIndexStatus === "ready").length;
  const currentKind = TAB_TO_KIND[tab];
  const visibleHistory = currentKind
    ? history.filter((item) => item.kind === currentKind)
    : [];

  return (
    <aside className="info ai-panel zai-panel" aria-label="Bảng AI nhóm">
      <div className="info-title">
        <div className="zai-title-col">
          <h3 className="ai-panel-heading">
            <Sparkles size={17} />
            Trợ lý AI nhóm
          </h3>
          {aiStatus && (
            <small className="zai-mode-pill">
              <Cpu size={11} />
              {LLM_LABEL[aiStatus.llmMode] || aiStatus.llmMode}
              {" · "}
              {aiStatus.workerMode === "bullmq" ? "Redis Worker" : "Xử lý nội bộ"}
            </small>
          )}
        </div>
        <button
          type="button"
          className="icon-button"
          title="Đóng bảng AI"
          aria-label="Đóng bảng AI"
          onClick={onClose}
        >
          <X size={18} />
        </button>
      </div>

      <div className="ai-panel-tabs" role="tablist">
        {[
          ["summary", "Tóm tắt"],
          ["decisions", "Quyết định"],
          ["qa", "Hỏi tài liệu"],
          ["documents", `Tài liệu (${readyCount}/${docs.length})`],
        ].map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={`ai-tab-btn ${tab === key ? "selected" : ""}`}
            onClick={() => {
              setTab(key);
              setError("");
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {error && (
        <div className="error auth-alert ai-panel-alert" role="alert">
          {error}
        </div>
      )}

      {tab === "documents" ? (
        <div className="ai-panel-section">
          <div className="ai-section-head">
            <span>Trạng thái xử lý tài liệu</span>
            <button
              type="button"
              className="icon-button"
              title="Làm mới trạng thái"
              aria-label="Làm mới trạng thái"
              onClick={reloadAll}
              disabled={loading}
            >
              <RefreshCw size={15} className={loading ? "spin" : ""} />
            </button>
          </div>

          {loading && !docs.length ? (
            <SwiftMsgLoader
              variant="inline"
              label="Đang tải danh sách tài liệu…"
              showBrand={false}
            />
          ) : docs.length === 0 ? (
            <div className="ai-empty-box">
              <FileText size={22} />
              <p>
                Chưa có tài liệu nào trong nhóm. Hãy gửi tệp <code>.txt</code>,{" "}
                <code>.md</code>, <code>.csv</code>, <code>.json</code>,{" "}
                <code>.docx</code> hoặc <code>.pdf</code> để AI tự động chia đoạn.
              </p>
            </div>
          ) : (
            <div className="ai-doc-list">
              {docs.map((doc) => {
                const meta =
                  INDEX_META[doc.aiIndexStatus] || INDEX_META.none;
                const Icon = meta.icon;
                return (
                  <div key={doc._id} className="ai-doc-card">
                    <div className="ai-doc-top">
                      <b title={doc.originalName}>{doc.originalName}</b>
                      <span className={`ai-status-pill ${meta.className}`}>
                        <Icon
                          size={12}
                          className={
                            doc.aiIndexStatus === "processing" ? "spin" : ""
                          }
                        />
                        {doc.aiIndexStatus === "ready"
                          ? `${meta.label} (${doc.aiChunkCount} đoạn)`
                          : meta.label}
                      </span>
                    </div>
                    {doc.aiIndexError && (
                      <small className="ai-doc-error">{doc.aiIndexError}</small>
                    )}
                    <div className="ai-doc-footer">
                      <small>
                        {new Date(doc.createdAt).toLocaleDateString("vi-VN")}
                      </small>
                      <button
                        type="button"
                        className="ai-reindex-btn"
                        disabled={reindexingId === doc._id}
                        onClick={() => handleReindex(doc._id)}
                      >
                        <RotateCw
                          size={12}
                          className={reindexingId === doc._id ? "spin" : ""}
                        />
                        Chia đoạn tự động
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="ai-panel-section">
          {tab === "summary" ? (
            <div className="ai-summary-actions">
              <button
                type="button"
                className="primary ai-action-btn"
                disabled={running}
                onClick={() => runSummary(false)}
              >
                {running ? (
                  <LoaderCircle size={15} className="spin" />
                ) : (
                  <Sparkles size={15} />
                )}
                Tóm tắt tin chưa đọc
              </button>
              <button
                type="button"
                className="ai-secondary-btn"
                disabled={running}
                onClick={() => runSummary(true)}
              >
                Tóm tắt 30 tin gần nhất
              </button>
            </div>
          ) : (
            <form className="ai-question-form" onSubmit={runQuestion}>
              <input
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder={
                  tab === "decisions"
                    ? "Hỏi về quyết định đã chốt (VD: chốt dùng DB gì?)…"
                    : "Đặt câu hỏi từ tài liệu nhóm…"
                }
                maxLength={500}
                disabled={running}
              />
              <button
                type="submit"
                className="primary"
                disabled={running || !question.trim()}
                aria-label="Gửi câu hỏi AI"
              >
                {running ? (
                  <LoaderCircle size={15} className="spin" />
                ) : (
                  <Send size={15} />
                )}
              </button>
            </form>
          )}

          {tab === "qa" && (
            <small className="ai-hint-note">
              Đang có <b>{readyCount}</b> tài liệu sẵn sàng để AI trích dẫn.
            </small>
          )}

          <div className="ai-result-list">
            {visibleHistory.length === 0 ? (
              <div className="ai-empty-box">
                <Sparkles size={20} />
                <p>
                  {tab === "summary"
                    ? "Bấm nút phía trên để AI tóm tắt tin nhắn chưa đọc kèm liên kết đến tin gốc."
                    : tab === "decisions"
                      ? "Đặt câu hỏi tự nhiên để AI tìm lại các quyết định nhóm đã chốt."
                      : "Hỏi đáp trực tiếp từ nội dung các tài liệu đã tải lên nhóm."}
                </p>
              </div>
            ) : (
              visibleHistory.map((item) => (
                <article key={item._id} className="ai-result-card">
                  <div className="ai-result-head">
                    <b>{item.prompt || "Yêu cầu AI"}</b>
                    <time>
                      {new Date(item.createdAt).toLocaleTimeString("vi-VN", {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </time>
                  </div>
                  <div className="ai-result-body">{item.result}</div>
                  {item.sourceIds?.length > 0 && (
                    <div className="ai-sources">
                      <span className="ai-sources-title">Nguồn tham chiếu:</span>
                      <div className="ai-source-chips">
                        {item.sourceIds.map((src, idx) => {
                          const targetMsgId =
                            src.messageId ||
                            (src.type === "message" ? src.refId : "");
                          return (
                            <button
                              type="button"
                              key={`${src.refId}-${idx}`}
                              className="ai-source-chip"
                              disabled={!targetMsgId}
                              title="Nhấn để mở nguồn trong cuộc trò chuyện"
                              onClick={() =>
                                targetMsgId && onJumpToMessage?.(targetMsgId)
                              }
                            >
                              <ExternalLink size={11} />
                              <span>{src.label || "Xem nguồn"}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </article>
              ))
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
