import { useEffect, useMemo, useRef, useState } from "react";
import {
  Image as ImageIcon,
  Paperclip,
  Smile,
  Sparkles,
  Send,
  ThumbsUp,
  X,
  FileText,
  Reply,
  LoaderCircle,
  BarChart3,
} from "lucide-react";
import { ProtectedImage } from "../../shared/ProtectedImage";
import {
  formatFileSize,
  getAvatarTone,
  getInitials,
} from "../../shared/mediaUtils";

const EMOJI_GROUPS = [
  {
    label: "Phổ biến",
    items: [
      "😀", "😂", "🥹", "😍", "🥰", "😎", "🤔", "😢",
      "😡", "👍", "❤️", "🔥", "🎉", "👏", "🙏", "💯",
    ],
  },
  {
    label: "Cảm xúc",
    items: [
      "😊", "😁", "😅", "🤣", "😉", "😌", "😋", "😜",
      "🤪", "🥳", "🤩", "😴", "🤯", "😱", "😭", "😤",
    ],
  },
  {
    label: "Công việc",
    items: [
      "✅", "📌", "📎", "📄", "📊", "📅", "⏰", "💡",
      "🚀", "⚡", "🎯", "👀", "🤝", "👌", "🙌", "💪",
    ],
  },
];

function normalizeText(value = "") {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase();
}

export default function Composer({
  active,
  user,
  token,
  text,
  onTextChange,
  reply,
  onClearReply,
  uploadState,
  onClearUploadState,
  onRetryUpload,
  pendingFile,
  onPendingFileChange,
  busy,
  aiThinking,
  onSendText,
  onSendLike,
  onSendFile,
  onAskAi,
  onOpenPoll,
  onTypingChange,
}) {
  const textareaRef = useRef(null);
  const imageInputRef = useRef(null);
  const fileInputRef = useRef(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [emojiTab, setEmojiTab] = useState(0);
  const [aiMode, setAiMode] = useState(false);
  const [mentionQuery, setMentionQuery] = useState(null);
  const [mentionIdx, setMentionIdx] = useState(0);
  const [selectedMentions, setSelectedMentions] = useState([]);
  const typingTimerRef = useRef(null);
  const isTypingRef = useRef(false);

  const isGroup = active?.type === "group";
  const canUseAi = Boolean(isGroup && active?.aiEnabled);
  const effectiveAiMode = canUseAi && aiMode;

  const otherMembers = isGroup
    ? (active.members || [])
        .map((m) => m.userId)
        .filter((u) => u && String(u._id) !== String(user._id))
    : [];

  const mentionCandidates =
    isGroup && !effectiveAiMode && mentionQuery !== null
      ? otherMembers.filter((u) =>
          normalizeText(u.displayName).includes(normalizeText(mentionQuery)),
        )
      : [];

  const previewUrl = useMemo(() => {
    if (!pendingFile || !pendingFile.type?.startsWith("image/")) return null;
    return URL.createObjectURL(pendingFile);
  }, [pendingFile]);

  useEffect(() => {
    if (!previewUrl) return;
    return () => URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "42px";
    el.style.height = `${Math.min(132, Math.max(42, el.scrollHeight))}px`;
  }, [text]);

  useEffect(() => {
    return () => {
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    };
  }, []);

  const notifyTyping = (activeState) => {
    if (!onTypingChange || effectiveAiMode) return;
    if (activeState) {
      if (!isTypingRef.current) {
        isTypingRef.current = true;
        onTypingChange(true);
      }
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      typingTimerRef.current = setTimeout(() => {
        isTypingRef.current = false;
        onTypingChange(false);
      }, 2400);
    } else if (isTypingRef.current) {
      isTypingRef.current = false;
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      onTypingChange(false);
    }
  };

  const handleInputChange = (val) => {
    onTextChange(val);
    notifyTyping(Boolean(val.trim()));
    if (isGroup && !effectiveAiMode) {
      const cursor = textareaRef.current?.selectionStart ?? val.length;
      const before = val.slice(0, cursor);
      const match = before.match(/(?:^|\s)@([^\s@]{0,24})$/);
      if (match) {
        setMentionQuery(match[1]);
        setMentionIdx(0);
      } else {
        setMentionQuery(null);
      }
    }
  };

  const insertMention = (member) => {
    const el = textareaRef.current;
    const cursor = el?.selectionStart ?? text.length;
    const before = text.slice(0, cursor);
    const after = text.slice(cursor);
    const replaced = before.replace(/@([^\s@]{0,24})$/, `@${member.displayName} `);
    const next = replaced + after;
    onTextChange(next);
    setSelectedMentions((prev) =>
      prev.includes(member._id) ? prev : [...prev, member._id],
    );
    setMentionQuery(null);
    requestAnimationFrame(() => {
      if (el) {
        el.focus();
        el.setSelectionRange(replaced.length, replaced.length);
      }
    });
  };

  const insertEmoji = (emoji) => {
    const el = textareaRef.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    const next = text.slice(0, start) + emoji + text.slice(end);
    onTextChange(next);
    requestAnimationFrame(() => {
      if (el) {
        el.focus();
        const pos = start + emoji.length;
        el.setSelectionRange(pos, pos);
      }
    });
  };

  const submitCurrent = () => {
    notifyTyping(false);
    setEmojiOpen(false);
    setMentionQuery(null);

    if (effectiveAiMode) {
      const q = text.trim();
      const file = pendingFile;
      if (!q && !file) return;
      onTextChange("");
      if (file) onPendingFileChange(null);
      onAskAi?.({ question: q, file });
      return;
    }

    if (pendingFile) {
      const file = pendingFile;
      onPendingFileChange(null);
      onSendFile(file);
      if (text.trim()) {
        onSendText(selectedMentions);
        setSelectedMentions([]);
      }
      return;
    }
    if (text.trim()) {
      onSendText(selectedMentions);
      setSelectedMentions([]);
    }
  };

  const handlePaste = (e) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.kind === "file") {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          onPendingFileChange(file);
          return;
        }
      }
    }
  };

  const handleFilePick = (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (effectiveAiMode) {
      onPendingFileChange(file);
      textareaRef.current?.focus();
    } else {
      onSendFile(file);
    }
  };

  return (
    <footer
      className={`zcomposer-shell ${effectiveAiMode ? "is-ai-mode" : ""}`}
    >
      {/* Viền ánh sáng động bao quanh khung nhập khi bật chế độ Hỏi AI */}
      {effectiveAiMode && (
        <div className="zcomposer-ai-banner">
          <span className="zcomposer-ai-banner-title">
            <Sparkles size={14} />
            <span>
              Chế độ <b>SwiftMsg AI</b> đang bật — Nhập câu hỏi hoặc gửi tệp để
              AI trả lời ngay
            </span>
          </span>
          <button
            type="button"
            className="zcomposer-ai-exit"
            onClick={() => setAiMode(false)}
          >
            <X size={13} />
            Thoát AI
          </button>
        </div>
      )}

      {/* Thanh trạng thái upload */}
      {uploadState && (
        <div
          className={`upload-status-bar ${uploadState.status === "error" ? "is-error" : ""}`}
          role="status"
        >
          <div className="upload-status-meta">
            <span className="upload-status-name">
              {uploadState.status === "error"
                ? `Lỗi tải "${uploadState.fileName}": ${uploadState.error}`
                : `Đang tải "${uploadState.fileName}"… ${uploadState.percent}%`}
            </span>
            <div className="upload-status-actions">
              {uploadState.status === "error" && (
                <button
                  type="button"
                  className="upload-retry-btn"
                  onClick={() => onRetryUpload(uploadState.file)}
                >
                  Thử lại
                </button>
              )}
              <button
                type="button"
                className="icon-button"
                aria-label="Đóng thông báo tải tệp"
                onClick={onClearUploadState}
              >
                <X size={14} />
              </button>
            </div>
          </div>
          {uploadState.status === "uploading" && (
            <div className="upload-progress-track">
              <div
                className="upload-progress-fill"
                style={{ width: `${uploadState.percent}%` }}
              />
            </div>
          )}
        </div>
      )}

      {/* Khung trích dẫn trả lời */}
      {reply && !effectiveAiMode && (
        <div className="zcomposer-reply-bar">
          <div className="zcomposer-reply-accent" />
          <Reply size={15} className="zcomposer-reply-icon" />
          <div className="zcomposer-reply-copy">
            <b>Trả lời {reply.senderId?.displayName || "tin nhắn"}</b>
            <span>
              {reply.type === "attachment"
                ? `[Tệp] ${reply.content}`
                : reply.content}
            </span>
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label="Hủy trả lời"
            onClick={onClearReply}
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* Xem trước tệp đính kèm / ảnh dán */}
      {pendingFile && (
        <div className="zcomposer-pending-file">
          {previewUrl ? (
            <img
              src={previewUrl}
              alt="Xem trước ảnh"
              className="zcomposer-preview-thumb"
            />
          ) : (
            <span className="zcomposer-preview-icon">
              <FileText size={20} />
            </span>
          )}
          <div className="zcomposer-preview-meta">
            <b>{pendingFile.name || "Ảnh dán từ bộ nhớ tạm"}</b>
            <small>
              {formatFileSize(pendingFile.size)}
              {effectiveAiMode ? " · AI sẽ phân tích tệp này" : ""}
            </small>
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label="Bỏ tệp đã chọn"
            onClick={() => onPendingFileChange(null)}
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* Popup @mention (khi gõ @ trực tiếp từ bàn phím trong nhóm) */}
      {mentionCandidates.length > 0 && (
        <div
          className="zmention-popup"
          role="listbox"
          aria-label="Nhắc tên thành viên"
        >
          {mentionCandidates.slice(0, 6).map((m, idx) => {
            const tone = getAvatarTone(m._id || m.displayName);
            return (
              <button
                key={m._id}
                type="button"
                role="option"
                aria-selected={idx === mentionIdx}
                className={`zmention-item ${idx === mentionIdx ? "is-active" : ""}`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  insertMention(m);
                }}
              >
                <span
                  className="zmention-avatar"
                  style={{ background: tone.bg, color: tone.fg }}
                >
                  {getInitials(m.displayName)}
                  {m.avatarKey && (
                    <ProtectedImage
                      path={`/users/${m._id}/avatar?v=${m.avatarKey}`}
                      token={token}
                      alt={m.displayName}
                    />
                  )}
                </span>
                <span>{m.displayName}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Popup Emoji */}
      {emojiOpen && (
        <div className="zemoji-popover" role="dialog" aria-label="Chọn biểu cảm">
          <div className="zemoji-tabs">
            {EMOJI_GROUPS.map((grp, idx) => (
              <button
                key={grp.label}
                type="button"
                className={emojiTab === idx ? "is-active" : ""}
                onClick={() => setEmojiTab(idx)}
              >
                {grp.label}
              </button>
            ))}
          </div>
          <div className="zemoji-grid">
            {EMOJI_GROUPS[emojiTab].items.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => insertEmoji(emoji)}
              >
                {emoji}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Thanh công cụ gọn sạch (đã bỏ nút @ và dòng chỉ dẫn) */}
      <div className="composer-toolbar zcomposer-toolbar">
        <button
          type="button"
          className={`icon-button ${emojiOpen ? "is-active-tool" : ""}`}
          title="Biểu cảm"
          aria-label="Biểu cảm"
          onClick={() => setEmojiOpen((v) => !v)}
        >
          <Smile size={20} />
        </button>
        <button
          type="button"
          className="icon-button"
          title="Gửi hình ảnh"
          aria-label="Chọn ảnh"
          disabled={busy || aiThinking}
          onClick={() => imageInputRef.current?.click()}
        >
          <ImageIcon size={20} />
        </button>
        <input
          ref={imageInputRef}
          type="file"
          hidden
          accept="image/*"
          onChange={handleFilePick}
        />
        <button
          type="button"
          className="icon-button"
          title="Đính kèm tệp"
          aria-label="Đính kèm tệp"
          disabled={busy || aiThinking}
          onClick={() => fileInputRef.current?.click()}
        >
          <Paperclip size={20} />
        </button>
        <input
          ref={fileInputRef}
          type="file"
          hidden
          onChange={handleFilePick}
          disabled={busy || aiThinking}
        />
        {isGroup && !effectiveAiMode && onOpenPoll && (
          <button
            type="button"
            className="icon-button"
            title="Tạo bình chọn nhóm"
            aria-label="Tạo bình chọn nhóm"
            disabled={busy || aiThinking}
            onClick={onOpenPoll}
          >
            <BarChart3 size={20} />
          </button>
        )}
        {canUseAi && (
          <button
            type="button"
            className={`zcomposer-ai-shortcut ${effectiveAiMode ? "is-selected" : ""}`}
            title={
              effectiveAiMode
                ? "Tắt chế độ Hỏi AI"
                : "Bật chế độ Hỏi AI ngay tại ô nhập tin nhắn"
            }
            onClick={() => {
              const next = !aiMode;
              setAiMode(next);
              if (next) {
                setMentionQuery(null);
                requestAnimationFrame(() => textareaRef.current?.focus());
              }
            }}
          >
            <Sparkles size={14} />
            <span>Hỏi AI</span>
          </button>
        )}
      </div>

      {/* Ô nhập tin nhắn */}
      <div className="composer zcomposer-input-row">
        <textarea
          ref={textareaRef}
          rows={1}
          placeholder={
            effectiveAiMode
              ? "Hỏi SwiftMsg AI về tin nhắn, quyết định hoặc tài liệu nhóm…"
              : `Nhập tin nhắn tới ${active.name}…`
          }
          value={text}
          disabled={aiThinking}
          onPaste={handlePaste}
          onChange={(e) => handleInputChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape" && effectiveAiMode) {
              setAiMode(false);
              return;
            }
            if (mentionCandidates.length > 0) {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setMentionIdx(
                  (i) => (i + 1) % Math.min(6, mentionCandidates.length),
                );
                return;
              }
              if (e.key === "ArrowUp") {
                e.preventDefault();
                const len = Math.min(6, mentionCandidates.length);
                setMentionIdx((i) => (i - 1 + len) % len);
                return;
              }
              if (e.key === "Enter" || e.key === "Tab") {
                e.preventDefault();
                insertMention(mentionCandidates[mentionIdx]);
                return;
              }
              if (e.key === "Escape") {
                setMentionQuery(null);
                return;
              }
            }
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submitCurrent();
            }
          }}
        />
        {effectiveAiMode ? (
          <button
            type="button"
            className="primary zcomposer-ai-send-btn"
            onClick={submitCurrent}
            disabled={busy || aiThinking || (!text.trim() && !pendingFile)}
          >
            {aiThinking ? (
              <>
                <LoaderCircle size={16} className="spin" />
                <span>Đang trả lời…</span>
              </>
            ) : (
              <>
                <Sparkles size={16} />
                <span>Hỏi AI</span>
              </>
            )}
          </button>
        ) : text.trim() || pendingFile ? (
          <button
            type="button"
            className="primary zcomposer-send-btn"
            onClick={submitCurrent}
            disabled={busy}
            title="Gửi tin nhắn"
            aria-label="Gửi"
          >
            <Send size={17} />
            <span>Gửi</span>
          </button>
        ) : (
          <button
            type="button"
            className="zcomposer-like-btn"
            onClick={() => onSendLike?.()}
            disabled={busy}
            title="Gửi nhanh Thích (👍)"
            aria-label="Gửi nhanh biểu cảm Thích"
          >
            <ThumbsUp size={20} />
          </button>
        )}
      </div>
    </footer>
  );
}
