import { useEffect, useState } from "react";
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
} from "lucide-react";
import { api } from "../../shared/api";

const INDEX_META = {
  ready: { label: "Sẵn sàng", className: "is-ready", icon: CheckCircle2 },
  pending: { label: "Đang chờ", className: "is-pending", icon: Clock },
  processing: { label: "Đang xử lý", className: "is-pending", icon: LoaderCircle },
  failed: { label: "Lỗi xử lý", className: "is-failed", icon: AlertCircle },
  none: { label: "Chưa lập chỉ mục", className: "is-none", icon: Clock },
};

export default function GroupAiPanel({ group, onClose }) {
  const [tab, setTab] = useState("documents");
  const [docs, setDocs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reindexingId, setReindexingId] = useState(null);

  const groupId = group?._id;

  const loadDocuments = async () => {
    if (!groupId) return;
    setLoading(true);
    setError("");
    try {
      const rows = await api.get(`/groups/${groupId}/ai/documents`);
      setDocs(rows);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!groupId) return;
    let cancelled = false;
    api
      .get(`/groups/${groupId}/ai/documents`)
      .then((rows) => {
        if (!cancelled) {
          setDocs(rows);
          setError("");
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [groupId]);

  const handleReindex = async (fileId) => {
    setReindexingId(fileId);
    setError("");
    try {
      await api.post(`/groups/${group._id}/ai/documents/${fileId}/reindex`);
      await loadDocuments();
    } catch (err) {
      setError(err.message);
    } finally {
      setReindexingId(null);
    }
  };

  const readyCount = docs.filter((d) => d.aiIndexStatus === "ready").length;

  return (
    <aside className="info ai-panel" aria-label="Bảng AI nhóm">
      <div className="info-title">
        <h3 className="ai-panel-heading">
          <Sparkles size={17} />
          Trợ lý AI nhóm
        </h3>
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
          ["documents", `Tài liệu (${readyCount}/${docs.length})`],
          ["summary", "Tóm tắt"],
          ["decisions", "Quyết định"],
          ["qa", "Hỏi đáp"],
        ].map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={`ai-tab-btn ${tab === key ? "selected" : ""}`}
            onClick={() => setTab(key)}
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
            <span>Trạng thái lập chỉ mục</span>
            <button
              type="button"
              className="icon-button"
              title="Làm mới trạng thái"
              aria-label="Làm mới trạng thái"
              onClick={loadDocuments}
              disabled={loading}
            >
              <RefreshCw size={15} className={loading ? "spin" : ""} />
            </button>
          </div>

          {loading && !docs.length ? (
            <div className="ai-empty-box">
              <LoaderCircle size={18} className="spin" />
              Đang tải danh sách tài liệu…
            </div>
          ) : docs.length === 0 ? (
            <div className="ai-empty-box">
              <FileText size={22} />
              <p>
                Chưa có tài liệu nào trong nhóm. Hãy gửi tệp <code>.txt</code>,{" "}
                <code>.md</code>, <code>.csv</code>, <code>.json</code> hoặc{" "}
                <code>.docx</code> để AI tự động lập chỉ mục.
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
                        Lập chỉ mục lại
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
          <div className="ai-empty-box">
            <Sparkles size={22} />
            <strong>
              {tab === "summary"
                ? "Tóm tắt tin chưa đọc"
                : tab === "decisions"
                  ? "Tìm lại quyết định đã chốt"
                  : "Hỏi đáp tài liệu nhóm"}
            </strong>
            <p>
              Hạ tầng Redis + BullMQ Worker và lập chỉ mục tài liệu đã sẵn sàng.
              Chức năng gọi mô hình AI và trích dẫn nguồn sẽ được kích hoạt ở{" "}
              <b>Slice 5</b>.
            </p>
          </div>
        </div>
      )}
    </aside>
  );
}
