import { useEffect, useState } from "react";
import {
  Reply,
  Forward,
  Pin,
  Download,
  Undo2,
  SmilePlus,
  Check,
  CheckCheck,
  Clock,
  AlertCircle,
  RotateCw,
  CornerUpRight,
  Sparkles,
  PhoneCall,
  Pencil,
  X,
  BarChart3,
  Lock,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { api } from "../../shared/api";
import { ProtectedImage } from "../../shared/ProtectedImage";
import {
  formatFileSize,
  getFileMeta,
  getAvatarTone,
  getInitials,
  isImageMime,
} from "../../shared/mediaUtils";
import { highlightVietnamese } from "./highlightVietnamese";
import VoiceMessagePlayer from "./VoiceMessagePlayer";

const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "😡"];

function MessageAttachments({ messageId, token, onOpen }) {
  const [files, setFiles] = useState([]);
  useEffect(() => {
    let cancelled = false;
    api
      .get("/messages/" + messageId + "/attachments")
      .then((rows) => {
        if (!cancelled) setFiles(rows);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [messageId]);

  const openAttachment = async (f) => {
    try {
      const response = await fetch(
        (api.defaults.baseURL || "/api") + "/attachments/" + f._id + "/content",
        { headers: { Authorization: "Bearer " + token } },
      );
      if (!response.ok) return;
      const rawBlob = await response.blob();
      const typedBlob = new Blob([rawBlob], {
        type: f.mimeType || rawBlob.type || "application/octet-stream",
      });
      const url = URL.createObjectURL(typedBlob);
      const inlineSupported =
        f.mimeType === "application/pdf" ||
        f.mimeType?.startsWith("text/") ||
        f.mimeType === "application/json" ||
        f.mimeType?.startsWith("audio/") ||
        f.mimeType?.startsWith("video/");
      if (inlineSupported) {
        window.open(url, "_blank", "noopener,noreferrer");
      } else {
        const link = document.createElement("a");
        link.href = url;
        link.download = f.originalName || "file";
        link.click();
      }
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch {
      // Bỏ qua nếu trình duyệt chặn mở tệp
    }
  };

  return (
    <div className="zmsg-attachments">
      {files.map((f) => {
        if (isImageMime(f.mimeType)) {
          return (
            <div key={f._id} className="zmsg-image-wrap">
              <ProtectedImage
                path={"/attachments/" + f._id + "/content"}
                token={token}
                onOpen={onOpen}
                className="protected-image zmsg-photo"
                alt={f.originalName || "Ảnh được chia sẻ"}
              />
            </div>
          );
        }
        if (f.mimeType?.startsWith("audio/")) {
          return (
            <VoiceMessagePlayer key={f._id} attachment={f} token={token} />
          );
        }
        const meta = getFileMeta(f.originalName, f.mimeType);
        const Icon = meta.Icon;
        return (
          <button
            type="button"
            key={f._id}
            className="attachment-file-card zfile-card"
            title={`Nhấn để mở ${f.originalName}`}
            onClick={() => openAttachment(f)}
          >
            <span className={`attachment-file-icon zfile-icon is-${meta.tone}`}>
              <Icon size={20} />
              <span className="zfile-ext">{meta.label}</span>
            </span>
            <span className="attachment-file-info">
              <b>{f.originalName}</b>
              <small>{formatFileSize(f.sizeBytes)}</small>
            </span>
            <span className="zfile-dl" aria-hidden="true">
              <Download size={15} />
            </span>
          </button>
        );
      })}
    </div>
  );
}

const URL_SPLIT_REGEX = /(https?:\/\/[^\s<>()]+)/gi;

function renderFormattedText(content, searchQuery, mentionNames = []) {
  if (!content) return null;
  if (searchQuery) {
    return highlightVietnamese(content, searchQuery);
  }
  const parts = content.split(URL_SPLIT_REGEX);
  const mentionPattern = mentionNames.length
    ? new RegExp(
        `(@(?:${mentionNames
          .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
          .sort((a, b) => b.length - a.length)
          .join("|")}))`,
        "gi",
      )
    : null;

  return parts.map((part, idx) => {
    if (/^https?:\/\//i.test(part)) {
      const cleanUrl = part.replace(/[.,!?;:)\]]+$/, "");
      const trailing = part.slice(cleanUrl.length);
      return (
        <span key={idx}>
          <a
            href={cleanUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="zmsg-link"
            onClick={(e) => e.stopPropagation()}
          >
            {cleanUrl}
          </a>
          {trailing}
        </span>
      );
    }
    if (!mentionPattern) return <span key={idx}>{part}</span>;
    const subParts = part.split(mentionPattern);
    return (
      <span key={idx}>
        {subParts.map((sub, sIdx) =>
          sub.startsWith("@") && mentionPattern.test(sub) ? (
            <span key={sIdx} className="zmsg-mention">
              {sub}
            </span>
          ) : (
            sub
          ),
        )}
      </span>
    );
  });
}

export default function MessageBubble({
  message,
  isMine,
  isGroup,
  isFirstInGroup,
  isLastInGroup,
  isHighlighted,
  isPinned,
  searchQuery,
  token,
  currentUserId,
  mentionNames,
  statusLabel,
  seenUsers,
  onReply,
  onPin,
  onForward,
  onDownload,
  onEdit,
  onRecall,
  onReact,
  onRetry,
  onOpenImage,
  onJumpToMessage,
  onVotePoll,
  onClosePoll,
  canManagePolls,
}) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editDraft, setEditDraft] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [votingPoll, setVotingPoll] = useState(false);
  const [aiExpanded, setAiExpanded] = useState(false);

  if (message.type === "system") {
    return (
      <div id={"message-" + message._id} className="zmsg-system">
        <span>{message.content}</span>
      </div>
    );
  }

  if (message.type === "ai") {
    const isCallSummary = message.aiMeta?.kind === "call_summary";
    const contentText = message.content || "";
    const isCollapsible =
      isCallSummary ||
      contentText.length > 280 ||
      contentText.split(/\r?\n/).length > 5;
    const isExpanded = !isCollapsible || aiExpanded || Boolean(searchQuery);

    return (
      <div
        id={"message-" + message._id}
        className={`zmsg-ai-card-wrap ${isHighlighted ? "is-highlighted" : ""}`}
      >
        <article
          className={`zmsg-ai-card ${isCollapsible && !isExpanded ? "is-collapsed" : ""}`}
        >
          <div className="zmsg-ai-card-head">
            <span className="zmsg-ai-card-badge">
              {isCallSummary ? <PhoneCall size={13} /> : <Sparkles size={13} />}
              <b>
                {isCallSummary
                  ? "SwiftMsg AI · Tóm tắt cuộc gọi nhóm"
                  : "SwiftMsg AI · Trợ lý nhóm"}
              </b>
            </span>
            <span className="zmsg-ai-card-head-right">
              <time>
                {new Date(message.createdAt).toLocaleTimeString("vi-VN", {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </time>
              {isCollapsible && (
                <button
                  type="button"
                  className="zmsg-ai-toggle-btn"
                  aria-expanded={isExpanded}
                  onClick={() => setAiExpanded((prev) => !prev)}
                >
                  {isExpanded ? (
                    <>
                      <ChevronUp size={13} />
                      <span>Thu gọn</span>
                    </>
                  ) : (
                    <>
                      <ChevronDown size={13} />
                      <span>Mở rộng</span>
                    </>
                  )}
                </button>
              )}
            </span>
          </div>
          {message.aiMeta?.prompt && (
            <div className="zmsg-ai-card-prompt">
              {isCallSummary
                ? message.aiMeta.prompt
                : `Câu hỏi: ${message.aiMeta.prompt}`}
            </div>
          )}
          <div
            className={`zmsg-ai-card-body ${isCollapsible && !isExpanded ? "is-clamped" : ""}`}
          >
            {searchQuery
              ? highlightVietnamese(contentText, searchQuery)
              : contentText}
          </div>
          {isCollapsible && (
            <button
              type="button"
              className="zmsg-ai-footer-toggle"
              onClick={() => setAiExpanded((prev) => !prev)}
            >
              {isExpanded ? (
                <>
                  <ChevronUp size={14} />
                  <span>Thu nhỏ biên bản</span>
                </>
              ) : (
                <>
                  <ChevronDown size={14} />
                  <span>Xem toàn bộ nội dung</span>
                </>
              )}
            </button>
          )}
        </article>
      </div>
    );
  }

  const senderObj =
    typeof message.senderId === "object" && message.senderId
      ? message.senderId
      : null;
  const senderId = String(senderObj?._id || message.senderId || "");
  const senderName = senderObj?.displayName || "Thành viên";
  const senderAvatarKey = senderObj?.avatarKey;
  const avatarTone = getAvatarTone(senderId || senderName);

  const isPending = message._optimisticStatus === "sending";
  const isFailed = message._optimisticStatus === "failed";
  const isRecalled = Boolean(message.recalledAt);

  // Gom nhóm reactions theo emoji
  const reactionSummary = [];
  if (!isRecalled && Array.isArray(message.reactions) && message.reactions.length) {
    const byEmoji = new Map();
    for (const r of message.reactions) {
      if (!byEmoji.has(r.emoji)) {
        byEmoji.set(r.emoji, { emoji: r.emoji, count: 0, mine: false });
      }
      const entry = byEmoji.get(r.emoji);
      entry.count += 1;
      if (String(r.userId) === String(currentUserId)) {
        entry.mine = true;
      }
    }
    reactionSummary.push(...byEmoji.values());
  }

  const clusterClass = [
    isFirstInGroup ? "is-first" : "is-cont",
    isLastInGroup ? "is-last" : "is-mid",
  ].join(" ");

  return (
    <div
      id={"message-" + message._id}
      className={`zmsg-row ${isMine ? "is-mine" : "is-other"} ${clusterClass} ${
        isHighlighted ? "is-highlighted" : ""
      } ${isPending ? "is-pending" : ""} ${isFailed ? "is-failed" : ""}`}
      onMouseLeave={() => setPickerOpen(false)}
    >
      {/* Avatar bên trái cho người khác */}
      {!isMine && (
        <div className="zmsg-avatar-col">
          {isFirstInGroup ? (
            <span
              className="zmsg-avatar"
              style={{ background: avatarTone.bg, color: avatarTone.fg }}
              title={senderName}
            >
              {getInitials(senderName)}
              {senderAvatarKey && (
                <ProtectedImage
                  path={`/users/${senderId}/avatar?v=${senderAvatarKey}`}
                  token={token}
                  alt={senderName}
                />
              )}
            </span>
          ) : (
            <span className="zmsg-avatar-spacer" />
          )}
        </div>
      )}

      <div className="zmsg-main">
        {/* Tên người gửi trong chat nhóm */}
        {!isMine && isGroup && isFirstInGroup && (
          <div className="zmsg-sender-name" style={{ color: avatarTone.fg }}>
            {senderName}
          </div>
        )}

        <div className="zmsg-bubble-line">
          {/* Thanh hành động nổi bên trái với tin của mình */}
          {!isRecalled && !isPending && !isFailed && (
            <div className="zmsg-hover-tools" role="toolbar" aria-label="Thao tác tin nhắn">
              <button
                type="button"
                title="Trả lời"
                aria-label="Trả lời"
                onClick={() => onReply(message)}
              >
                <Reply size={15} />
              </button>
              {message.type !== "poll" && (
                <button
                  type="button"
                  title="Chuyển tiếp"
                  aria-label="Chuyển tiếp"
                  onClick={() => onForward(message)}
                >
                  <Forward size={15} />
                </button>
              )}
              <button
                type="button"
                title={isPinned ? "Đã ghim" : "Ghim tin nhắn"}
                aria-label="Ghim"
                className={isPinned ? "is-pinned-btn" : ""}
                onClick={() => onPin(message)}
              >
                <Pin size={14} />
              </button>
              {message.type === "attachment" && (
                <button
                  type="button"
                  title="Tải tệp xuống"
                  aria-label="Tải tệp"
                  onClick={() => onDownload(message)}
                >
                  <Download size={14} />
                </button>
              )}
              {isMine && message.type === "text" && onEdit && (
                <button
                  type="button"
                  title="Chỉnh sửa tin nhắn (trong 15 phút)"
                  aria-label="Chỉnh sửa"
                  onClick={() => {
                    setEditDraft(message.content || "");
                    setEditing(true);
                  }}
                >
                  <Pencil size={14} />
                </button>
              )}
              {isMine && (
                <button
                  type="button"
                  className="is-danger-tool"
                  title="Thu hồi tin nhắn"
                  aria-label="Thu hồi"
                  onClick={() => onRecall(message)}
                >
                  <Undo2 size={14} />
                </button>
              )}
            </div>
          )}

          {/* Bong bóng tin nhắn chính */}
          <div
            className={`message zmsg-bubble ${isMine ? "mine" : ""} ${
              isRecalled ? "is-recalled" : ""
            } ${message.type === "attachment" && !isRecalled ? "is-attachment-bubble" : ""} ${
              isHighlighted ? "highlighted" : ""
            }`}
          >
            {message.forwardedFromId && !isRecalled && (
              <div className="zmsg-forwarded">
                <CornerUpRight size={12} />
                <span>Đã chuyển tiếp</span>
              </div>
            )}

            {!isRecalled && message.replyToId && (
              <button
                type="button"
                className="zmsg-reply-quote"
                onClick={() =>
                  message.replyToId?._id &&
                  onJumpToMessage?.(message.replyToId._id)
                }
              >
                <span className="zmsg-reply-bar" />
                <span className="zmsg-reply-content">
                  <b>
                    {message.replyToId.senderId?.displayName || "Tin nhắn gốc"}
                  </b>
                  <span>
                    {message.replyToId.recalledAt
                      ? "Tin nhắn đã được thu hồi"
                      : message.replyToId.type === "attachment"
                        ? `[Tệp] ${message.replyToId.content}`
                        : message.replyToId.content}
                  </span>
                </span>
              </button>
            )}

            {(isRecalled ||
              (message.type !== "attachment" && message.type !== "poll")) &&
              (editing && !isRecalled ? (
                <form
                  className="zmsg-edit-box"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const trimmed = editDraft.trim();
                    if (!trimmed || savingEdit) return;
                    if (trimmed === message.content) {
                      setEditing(false);
                      return;
                    }
                    setSavingEdit(true);
                    try {
                      await onEdit(message, trimmed);
                      setEditing(false);
                    } finally {
                      setSavingEdit(false);
                    }
                  }}
                >
                  <textarea
                    value={editDraft}
                    onChange={(e) => setEditDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        setEditing(false);
                      } else if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        e.currentTarget.form?.requestSubmit();
                      }
                    }}
                    rows={2}
                    maxLength={10000}
                    autoFocus
                    disabled={savingEdit}
                  />
                  <div className="zmsg-edit-actions">
                    <button
                      type="button"
                      onClick={() => setEditing(false)}
                      disabled={savingEdit}
                    >
                      <X size={13} />
                      Hủy
                    </button>
                    <button
                      type="submit"
                      className="is-save"
                      disabled={savingEdit || !editDraft.trim()}
                    >
                      <Check size={13} />
                      {savingEdit ? "Đang lưu…" : "Lưu"}
                    </button>
                  </div>
                </form>
              ) : (
                <p className="zmsg-text">
                  {isRecalled
                    ? "Tin nhắn đã được thu hồi"
                    : renderFormattedText(
                        message.content,
                        searchQuery,
                        mentionNames,
                      )}
                </p>
              ))}

            {!isRecalled && message.type === "attachment" && (
              <MessageAttachments
                messageId={message._id}
                token={token}
                onOpen={onOpenImage}
              />
            )}

            {!isRecalled &&
              message.type === "poll" &&
              message.pollId &&
              typeof message.pollId === "object" && (() => {
                const poll = message.pollId;
                const isClosed = Boolean(poll.closedAt);
                const totalVotes = (poll.options || []).reduce(
                  (sum, opt) => sum + (opt.count || 0),
                  0,
                );
                const canClose =
                  !isClosed &&
                  (String(poll.creatorId) === String(currentUserId) ||
                    canManagePolls);

                const handleToggleOption = async (optId) => {
                  if (isClosed || votingPoll || !onVotePoll) return;
                  const currentVoted = (poll.options || [])
                    .filter((o) => o.voted)
                    .map((o) => o.id);
                  let nextIds;
                  if (poll.allowMultiple) {
                    nextIds = currentVoted.includes(optId)
                      ? currentVoted.filter((id) => id !== optId)
                      : [...currentVoted, optId];
                  } else {
                    nextIds = currentVoted.includes(optId) ? [] : [optId];
                  }
                  setVotingPoll(true);
                  try {
                    await onVotePoll(poll._id, nextIds, message._id);
                  } finally {
                    setVotingPoll(false);
                  }
                };

                return (
                  <div className="zpoll-card">
                    <div className="zpoll-header">
                      <span className="zpoll-badge">
                        <BarChart3 size={12} />
                        Bình chọn
                      </span>
                      {poll.allowMultiple && (
                        <span className="zpoll-meta-pill">Chọn nhiều</span>
                      )}
                      {poll.anonymous && (
                        <span className="zpoll-meta-pill">Ẩn danh</span>
                      )}
                      {isClosed && (
                        <span className="zpoll-meta-pill is-closed">
                          <Lock size={10} />
                          Đã đóng
                        </span>
                      )}
                    </div>
                    <h4 className="zpoll-question">{poll.question}</h4>
                    <div className="zpoll-options">
                      {(poll.options || []).map((opt) => {
                        const pct =
                          totalVotes > 0
                            ? Math.round(((opt.count || 0) / totalVotes) * 100)
                            : 0;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            className={`zpoll-option ${opt.voted ? "is-voted" : ""}`}
                            disabled={isClosed || votingPoll}
                            onClick={() => handleToggleOption(opt.id)}
                          >
                            <span
                              className="zpoll-bar"
                              style={{ width: `${pct}%` }}
                              aria-hidden="true"
                            />
                            <span className="zpoll-option-content">
                              <span className="zpoll-option-check">
                                {opt.voted && <Check size={12} />}
                              </span>
                              <span className="zpoll-option-text">
                                {opt.text}
                              </span>
                              <span className="zpoll-option-stat">
                                {opt.count || 0}
                                {totalVotes > 0 ? ` (${pct}%)` : ""}
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    <div className="zpoll-footer">
                      <span>{poll.totalVoters || 0} người đã bình chọn</span>
                      {canClose && onClosePoll && (
                        <button
                          type="button"
                          className="zpoll-close-btn"
                          disabled={votingPoll}
                          onClick={async () => {
                            setVotingPoll(true);
                            try {
                              await onClosePoll(poll._id, message._id);
                            } finally {
                              setVotingPoll(false);
                            }
                          }}
                        >
                          Đóng bình chọn
                        </button>
                      )}
                    </div>
                  </div>
                );
              })()}

            <div className="zmsg-footer-meta">
              {isPinned && !isRecalled && (
                <span className="zmsg-pin-tag" title="Tin nhắn đã ghim">
                  <Pin size={10} />
                </span>
              )}
              {message.editedAt && !isRecalled && (
                <span className="zmsg-edited-btn">Đã chỉnh sửa</span>
              )}
              <time className="zmsg-time">
                {new Date(message.createdAt).toLocaleTimeString("vi-VN", {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </time>
            </div>

            {/* Nút thả cảm xúc nổi góc dưới bong bóng giống Zalo */}
            {!isRecalled && !isPending && !isFailed && (
              <div className={`zmsg-react-trigger ${pickerOpen ? "is-open" : ""}`}>
                <button
                  type="button"
                  className="zmsg-react-btn"
                  title="Thả cảm xúc"
                  aria-label="Thả cảm xúc"
                  onClick={(e) => {
                    e.stopPropagation();
                    setPickerOpen((v) => !v);
                  }}
                >
                  <SmilePlus size={14} />
                </button>
                {pickerOpen && (
                  <div className="zmsg-react-picker" role="menu">
                    {QUICK_REACTIONS.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setPickerOpen(false);
                          onReact(message, emoji);
                        }}
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Thanh hiển thị các cảm xúc đã thả */}
            {reactionSummary.length > 0 && (
              <div className="zmsg-reactions-bar">
                {reactionSummary.map((item) => (
                  <button
                    key={item.emoji}
                    type="button"
                    className={`zmsg-reaction-pill ${item.mine ? "is-mine" : ""}`}
                    onClick={() => onReact(message, item.emoji)}
                    title="Nhấn để thả hoặc bỏ cảm xúc"
                  >
                    <span>{item.emoji}</span>
                    {item.count > 1 && <b>{item.count}</b>}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Báo lỗi gửi thất bại + nút Thử lại */}
        {isFailed && (
          <div className="zmsg-failed-bar">
            <AlertCircle size={13} />
            <span>Gửi thất bại</span>
            <button type="button" onClick={() => onRetry?.(message)}>
              <RotateCw size={12} />
              Thử lại
            </button>
          </div>
        )}

        {/* Trạng thái tin nhắn (Đang gửi / Đã gửi / Đã nhận / Đã xem) kiểu Zalo */}
        {isMine && statusLabel && !isFailed && (
          <div className="zmsg-status-row">
            {statusLabel === "sending" && (
              <span className="zmsg-status-pill">
                <Clock size={11} />
                Đang gửi…
              </span>
            )}
            {statusLabel === "sent" && (
              <span className="zmsg-status-pill">
                <Check size={12} />
                Đã gửi
              </span>
            )}
            {statusLabel === "delivered" && (
              <span className="zmsg-status-pill">
                <CheckCheck size={12} />
                Đã nhận
              </span>
            )}
            {statusLabel === "seen" && (
              <span className="zmsg-status-pill is-seen">
                {seenUsers?.length > 0 ? (
                  <span className="zmsg-seen-avatars">
                    {seenUsers.slice(0, 3).map((u) => {
                      const tone = getAvatarTone(u._id || u.displayName);
                      return (
                        <span
                          key={u._id}
                          className="zmsg-seen-mini"
                          style={{ background: tone.bg, color: tone.fg }}
                          title={`Đã xem bởi ${u.displayName}`}
                        >
                          {getInitials(u.displayName)}
                          {u.avatarKey && (
                            <ProtectedImage
                              path={`/users/${u._id}/avatar?v=${u.avatarKey}`}
                              token={token}
                              alt={u.displayName}
                            />
                          )}
                        </span>
                      );
                    })}
                    <span>Đã xem</span>
                  </span>
                ) : (
                  <>
                    <CheckCheck size={12} />
                    Đã xem
                  </>
                )}
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
