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
  ListTodo,
  Plus,
  Trash2,
  Check,
  ChevronRight,
  ChevronDown,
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
  const [tasks, setTasks] = useState([]);
  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [extractingTasks, setExtractingTasks] = useState(false);
  const [aiStatus, setAiStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [question, setQuestion] = useState("");
  const [selectedDocIds, setSelectedDocIds] = useState([]);
  const [shareToChat, setShareToChat] = useState(true);
  const [expandedResultMap, setExpandedResultMap] = useState({});
  const [error, setError] = useState("");
  const [reindexingId, setReindexingId] = useState(null);
  const [docDeleteMode, setDocDeleteMode] = useState(false);
  const [deleteDocIds, setDeleteDocIds] = useState([]);
  const [removingDocs, setRemovingDocs] = useState(false);

  const groupId = group?._id;

  const reloadAll = useCallback(async () => {
    if (!groupId) return;
    setLoading(true);
    setError("");
    try {
      const [docRows, reqRows, statusRes, taskRows] = await Promise.all([
        api.get(`/groups/${groupId}/ai/documents`),
        api.get(`/groups/${groupId}/ai/requests`),
        api.get(`/groups/${groupId}/ai/status`).catch(() => null),
        api.get(`/groups/${groupId}/ai/tasks`).catch(() => []),
      ]);
      setDocs(docRows);
      setHistory(reqRows);
      setTasks(taskRows);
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
        api.get(`/groups/${groupId}/ai/tasks`).catch(() => []),
      ])
        .then(([docRows, reqRows, statusRes, taskRows]) => {
          if (!cancelled) {
            setDocs(docRows);
            setHistory(reqRows);
            setTasks(taskRows);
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

  const toggleDeleteDocId = (fileId) => {
    setDeleteDocIds((prev) =>
      prev.includes(fileId)
        ? prev.filter((id) => id !== fileId)
        : [...prev, fileId],
    );
  };

  const handleRemoveSelectedDocs = async () => {
    if (!groupId || !deleteDocIds.length || removingDocs) return;
    setRemovingDocs(true);
    setError("");
    try {
      const res = await api.post(`/groups/${groupId}/ai/documents/remove`, {
        fileIds: deleteDocIds,
      });
      const removedSet = new Set(res?.removedIds || deleteDocIds);
      setDocs((prev) => prev.filter((d) => !removedSet.has(d._id)));
      setSelectedDocIds((prev) => prev.filter((id) => !removedSet.has(id)));
      setDeleteDocIds([]);
      setDocDeleteMode(false);
      pushToast(
        `Đã xóa ${res?.removedCount || removedSet.size} tài liệu khỏi trợ lý AI`,
        "success",
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setRemovingDocs(false);
    }
  };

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
      } else {
        pushToast(
          res?.message ||
            "Bạn đã đọc hết tin nhắn trong nhóm, không có tin chưa đọc mới.",
          "info",
        );
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setRunning(false);
    }
  };

  const toggleSelectedDoc = (fileId) => {
    setSelectedDocIds((prev) => {
      if (prev.includes(fileId)) {
        return prev.filter((id) => id !== fileId);
      }
      if (prev.length >= 3) {
        pushToast("Chỉ được chọn tối đa 3 tài liệu cùng lúc", "info");
        return prev;
      }
      return [...prev, fileId];
    });
  };

  const submitDocQuestion = async (rawQ) => {
    const q = (rawQ ?? question).trim();
    if (!groupId || !q || running) return;
    setRunning(true);
    setError("");
    try {
      const validSelected = selectedDocIds.filter((id) =>
        docs.some((d) => d._id === id && d.aiIndexStatus === "ready"),
      );
      const res = await api.post(`/groups/${groupId}/ai/documents/ask`, {
        question: q,
        fileIds: validSelected,
        shareToChat,
      });
      if (res?.request) {
        setHistory((prev) => [res.request, ...prev]);
      }
      if (res?.message) {
        pushToast("Đã gửi kết quả AI vào đoạn chat nhóm", "success");
      }
      setQuestion("");
    } catch (err) {
      setError(err.message);
    } finally {
      setRunning(false);
    }
  };

  const runQuestion = async (e) => {
    e.preventDefault();
    await submitDocQuestion(question);
  };

  const handleExtractTasks = async () => {
    if (!groupId || extractingTasks) return;
    setExtractingTasks(true);
    setError("");
    try {
      const res = await api.post(`/groups/${groupId}/ai/tasks/extract`);
      if (Array.isArray(res?.tasks)) setTasks(res.tasks);
      const count = res?.created?.length || 0;
      pushToast(
        count > 0
          ? `AI đã trích xuất thêm ${count} đầu việc mới`
          : "Không phát hiện thêm đầu việc mới nào",
        count > 0 ? "success" : "info",
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setExtractingTasks(false);
    }
  };

  const handleCreateTask = async (e) => {
    e.preventDefault();
    const title = newTaskTitle.trim();
    if (!groupId || !title) return;
    setError("");
    try {
      const created = await api.post(`/groups/${groupId}/ai/tasks`, { title });
      setTasks((prev) => [created, ...prev]);
      setNewTaskTitle("");
    } catch (err) {
      setError(err.message);
    }
  };

  const handleToggleTask = async (task) => {
    const nextStatus = task.status === "done" ? "todo" : "done";
    try {
      const updated = await api.patch(
        `/groups/${groupId}/ai/tasks/${task._id}`,
        { status: nextStatus },
      );
      setTasks((prev) =>
        prev.map((item) => (item._id === task._id ? updated : item)),
      );
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDeleteTask = async (taskId) => {
    try {
      await api.delete(`/groups/${groupId}/ai/tasks/${taskId}`);
      setTasks((prev) => prev.filter((item) => item._id !== taskId));
    } catch (err) {
      setError(err.message);
    }
  };

  const readyDocs = docs.filter((d) => d.aiIndexStatus === "ready");
  const readyCount = readyDocs.length;
  const effectiveSelectedDocIds = selectedDocIds.filter((id) =>
    readyDocs.some((d) => d._id === id),
  );
  const openTasksCount = tasks.filter((t) => t.status !== "done").length;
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
              {aiStatus.retrievalMode === "hybrid"
                ? `Hybrid Vector (${aiStatus.embeddedChunks}/${aiStatus.totalChunks})`
                : aiStatus.embeddingMode && aiStatus.embeddingMode !== "none"
                  ? "Vector sẵn sàng"
                  : "Từ khóa"}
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
          ["qa", "Hỏi tài liệu"],
          ["tasks", `Đầu việc (${openTasksCount})`],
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

      {tab === "tasks" ? (
        <div className="ai-panel-section">
          <div className="ztask-toolbar">
            <button
              type="button"
              className="primary ai-action-btn"
              disabled={extractingTasks}
              onClick={handleExtractTasks}
            >
              {extractingTasks ? (
                <LoaderCircle size={15} className="spin" />
              ) : (
                <Sparkles size={15} />
              )}
              {extractingTasks
                ? "AI đang trích xuất…"
                : "Trích xuất đầu việc từ chat"}
            </button>
          </div>

          <form className="ztask-form" onSubmit={handleCreateTask}>
            <input
              value={newTaskTitle}
              onChange={(e) => setNewTaskTitle(e.target.value)}
              placeholder="Thêm đầu việc thủ công…"
              maxLength={300}
            />
            <button
              type="submit"
              className="secondary"
              disabled={!newTaskTitle.trim()}
              title="Thêm đầu việc"
              aria-label="Thêm đầu việc"
            >
              <Plus size={15} />
            </button>
          </form>

          {tasks.length === 0 ? (
            <div className="ai-empty-box">
              <ListTodo size={22} />
              <p>
                Chưa có đầu việc nào. Bấm{" "}
                <strong>Trích xuất đầu việc từ chat</strong> để AI tự động gom
                các việc cần làm từ cuộc trò chuyện nhóm.
              </p>
            </div>
          ) : (
            <div className="ztask-list">
              {tasks.map((task) => {
                const isDone = task.status === "done";
                return (
                  <div
                    key={task._id}
                    className={`ztask-item ${isDone ? "is-done" : ""}`}
                  >
                    <button
                      type="button"
                      className={`ztask-check ${isDone ? "is-checked" : ""}`}
                      aria-label={
                        isDone ? "Đánh dấu chưa xong" : "Đánh dấu hoàn thành"
                      }
                      onClick={() => handleToggleTask(task)}
                    >
                      {isDone && <Check size={12} />}
                    </button>
                    <div className="ztask-content">
                      <p className="ztask-title">{task.title}</p>
                      <div className="ztask-meta">
                        {task.extractedByAi && (
                          <span className="ztask-pill is-ai">
                            <Sparkles size={10} />
                            AI
                          </span>
                        )}
                        {task.assigneeName && (
                          <span className="ztask-pill">{task.assigneeName}</span>
                        )}
                        {task.dueText && (
                          <span className="ztask-pill is-due">
                            <Clock size={10} />
                            {task.dueText}
                          </span>
                        )}
                        {task.sourceMessageId && (
                          <button
                            type="button"
                            className="ztask-jump-btn"
                            onClick={() =>
                              onJumpToMessage?.(task.sourceMessageId)
                            }
                          >
                            <ExternalLink size={10} />
                            Nguồn
                          </button>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="icon-button ztask-del-btn"
                      title="Xóa đầu việc"
                      aria-label="Xóa đầu việc"
                      onClick={() => handleDeleteTask(task._id)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : tab === "documents" ? (
        <div className="ai-panel-section">
          <div className="ai-section-head">
            <span>Trạng thái xử lý tài liệu</span>
            <div className="zdoc-head-actions">
              {docs.length > 0 && (
                <button
                  type="button"
                  className={`icon-button zdoc-trash-toggle ${docDeleteMode ? "is-active" : ""}`}
                  title={
                    docDeleteMode
                      ? "Tắt chế độ chọn xóa"
                      : "Chọn xóa tài liệu không cần dùng cho AI"
                  }
                  aria-label="Chọn xóa tài liệu khỏi AI"
                  onClick={() => {
                    setDocDeleteMode((prev) => !prev);
                    setDeleteDocIds([]);
                  }}
                >
                  <Trash2 size={15} />
                </button>
              )}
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
          </div>

          {docDeleteMode && docs.length > 0 && (
            <div className="zdoc-delete-bar">
              <label className="zdoc-delete-all">
                <input
                  type="checkbox"
                  checked={
                    docs.length > 0 && deleteDocIds.length === docs.length
                  }
                  onChange={(e) =>
                    setDeleteDocIds(
                      e.target.checked ? docs.map((d) => d._id) : [],
                    )
                  }
                  disabled={removingDocs}
                />
                <span>Chọn tất cả ({deleteDocIds.length}/{docs.length})</span>
              </label>
              <div className="zdoc-delete-btns">
                <button
                  type="button"
                  className="ghost"
                  disabled={removingDocs}
                  onClick={() => {
                    setDocDeleteMode(false);
                    setDeleteDocIds([]);
                  }}
                >
                  Hủy
                </button>
                <button
                  type="button"
                  className="zdoc-delete-confirm"
                  disabled={removingDocs || deleteDocIds.length === 0}
                  onClick={handleRemoveSelectedDocs}
                >
                  <Trash2 size={13} />
                  {removingDocs
                    ? "Đang xóa…"
                    : `Xóa (${deleteDocIds.length})`}
                </button>
              </div>
            </div>
          )}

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
                <code>.docx</code>, <code>.pdf</code> hoặc <b>hình ảnh</b>{" "}
                (<code>.png</code>, <code>.jpg</code>, <code>.webp</code>) để AI
                tự động phân tích &amp; chia đoạn.
              </p>
            </div>
          ) : (
            <div className="ai-doc-list">
              {docs.map((doc) => {
                const meta =
                  INDEX_META[doc.aiIndexStatus] || INDEX_META.none;
                const Icon = meta.icon;
                const isMarkedDelete = deleteDocIds.includes(doc._id);
                return (
                  <div
                    key={doc._id}
                    className={`ai-doc-card ${docDeleteMode ? "is-selectable" : ""} ${isMarkedDelete ? "is-marked-delete" : ""}`}
                    onClick={
                      docDeleteMode
                        ? () => toggleDeleteDocId(doc._id)
                        : undefined
                    }
                  >
                    <div className="ai-doc-top">
                      {docDeleteMode && (
                        <input
                          type="checkbox"
                          className="zdoc-card-check"
                          checked={isMarkedDelete}
                          onChange={() => toggleDeleteDocId(doc._id)}
                          onClick={(e) => e.stopPropagation()}
                          aria-label={`Chọn xóa ${doc.originalName}`}
                        />
                      )}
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
            <>
              <div className="zdoc-picker">
                <div className="zdoc-picker-head">
                  <span>
                    Chọn tài liệu ({effectiveSelectedDocIds.length}/3)
                  </span>
                  {effectiveSelectedDocIds.length > 0 && (
                    <button
                      type="button"
                      className="zdoc-clear-btn"
                      onClick={() => setSelectedDocIds([])}
                      disabled={running}
                    >
                      Bỏ chọn
                    </button>
                  )}
                </div>
                {readyDocs.length === 0 ? (
                  <small className="ai-hint-note">
                    Chưa có tài liệu nào ở trạng thái Sẵn sàng.
                  </small>
                ) : (
                  <div className="zdoc-picker-list">
                    {readyDocs.map((doc) => {
                      const checked = effectiveSelectedDocIds.includes(doc._id);
                      const disabled =
                        running ||
                        (!checked && effectiveSelectedDocIds.length >= 3);
                      return (
                        <label
                          key={doc._id}
                          className={`zdoc-picker-item ${checked ? "is-checked" : ""} ${disabled && !checked ? "is-disabled" : ""}`}
                          title={
                            disabled && !checked
                              ? "Chỉ được chọn tối đa 3 tài liệu"
                              : doc.originalName
                          }
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={disabled}
                            onChange={() => toggleSelectedDoc(doc._id)}
                          />
                          <FileText size={13} />
                          <span className="zdoc-picker-name">
                            {doc.originalName}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              <form className="ai-question-form" onSubmit={runQuestion}>
                <input
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="Hỏi nội dung, tóm tắt, so sánh hoặc xin gợi ý…"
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

              {effectiveSelectedDocIds.length === 0 &&
                question.trim().length > 0 &&
                readyDocs.length > 0 && (
                  <small className="zdoc-select-hint" role="status">
                    Gợi ý: Bạn hãy tích chọn ít nhất 1 tài liệu ở khung trên
                    (tối đa 3) để AI trả lời đúng trọng tâm hơn.
                  </small>
                )}

              <label className="zdoc-share-toggle">
                <input
                  type="checkbox"
                  checked={shareToChat}
                  onChange={(e) => setShareToChat(e.target.checked)}
                  disabled={running}
                />
                <span>Đăng kết quả chung vào đoạn chat nhóm</span>
              </label>
            </>
          )}

          <div className="ai-result-list">
            {visibleHistory.length === 0 ? (
              <div className="ai-empty-box">
                <Sparkles size={20} />
                <p>
                  {tab === "summary"
                    ? "Bấm nút phía trên để AI tóm tắt tin nhắn chưa đọc kèm liên kết đến tin gốc."
                    : "Hỏi đáp trực tiếp từ nội dung các tài liệu đã tải lên nhóm."}
                </p>
              </div>
            ) : (
              visibleHistory.map((item, idx) => {
                const isExpanded =
                  item._id in expandedResultMap
                    ? expandedResultMap[item._id]
                    : idx === 0;
                const firstLine =
                  (item.result || "")
                    .split(/\r?\n/)
                    .map((line) => line.trim())
                    .find(Boolean) || "";
                const toggleExpand = () =>
                  setExpandedResultMap((prev) => ({
                    ...prev,
                    [item._id]: !isExpanded,
                  }));

                return (
                  <article
                    key={item._id}
                    className={`ai-result-card ${isExpanded ? "is-expanded" : "is-collapsed"}`}
                  >
                    <button
                      type="button"
                      className="ai-result-head zai-result-toggle"
                      aria-expanded={isExpanded}
                      onClick={toggleExpand}
                      title={isExpanded ? "Thu gọn" : "Xem chi tiết"}
                    >
                      <span className="zai-result-chevron" aria-hidden="true">
                        {isExpanded ? (
                          <ChevronDown size={15} />
                        ) : (
                          <ChevronRight size={15} />
                        )}
                      </span>
                      <b className="zai-result-title">
                        {item.prompt || "Yêu cầu AI"}
                      </b>
                      <time>
                        {new Date(item.createdAt).toLocaleTimeString("vi-VN", {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </time>
                    </button>

                    {isExpanded ? (
                      <div className="ai-result-body">{item.result}</div>
                    ) : (
                      <div
                        className="zai-result-preview"
                        onClick={toggleExpand}
                      >
                        {firstLine}
                      </div>
                    )}
                  </article>
                );
              })
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
