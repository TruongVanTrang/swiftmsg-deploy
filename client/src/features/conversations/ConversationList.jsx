import { useEffect, useState } from "react";
import {
  Search,
  UsersRound,
  UserPlus,
  Plus,
  MessageCircle,
  RefreshCw,
  X,
  Sparkles,
  Pin,
  PinOff,
  BellOff,
  Bell,
  MoreHorizontal,
  CheckCheck,
} from "lucide-react";
import { getAvatarTone, getInitials } from "../../shared/mediaUtils";
import { ConversationListSkeleton } from "../../shared/SwiftMsgLoader";

const normalize = (value) =>
  value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .trim();

function timestamp(value) {
  if (!value) return "";
  const date = new Date(value),
    today = new Date();
  return date.toDateString() === today.toDateString()
    ? date.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })
    : date.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" });
}

function preview(conversation, currentUserId) {
  const message = conversation.lastMessageId;
  if (!message) return "Chưa có tin nhắn";
  if (message.recalledAt) return "Tin nhắn đã được thu hồi";
  if (message.type === "ai") return `✨ AI: ${message.content}`;
  const senderId = String(message.senderId?._id || message.senderId || "");
  const isMine = currentUserId && senderId === String(currentUserId);
  const prefix = isMine
    ? "Bạn: "
    : conversation.type === "group" && conversation.lastSenderName
      ? `${conversation.lastSenderName.split(/\s+/).slice(-1)[0]}: `
      : "";
  if (message.type === "attachment") {
    if (message.content?.startsWith("Tin nhắn thoại")) {
      return `${prefix}🎤 ${message.content}`;
    }
    return `${prefix}[Tệp] ${message.content}`;
  }
  if (message.type === "poll") return `${prefix}📊 Bình chọn: ${message.content}`;
  return `${prefix}${message.content || "Tin nhắn hệ thống"}`;
}

export default function ConversationList({
  items,
  activeId,
  currentUserId,
  onlineUserIds,
  typingByConversation,
  strangers,
  onFolderChange,
  query,
  onQueryChange,
  unreadOnly,
  onUnreadChange,
  chatLabels = [],
  activeLabelId = "",
  onLabelChange,
  loading,
  error,
  onRetry,
  onCreateGroup,
  onFindUser,
  onSelect,
  onTogglePin,
  onToggleMute,
  onMarkRead,
  renderAvatar,
}) {
  const [menuOpenId, setMenuOpenId] = useState(null);

  useEffect(() => {
    if (!menuOpenId) return;
    const close = () => setMenuOpenId(null);
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, [menuOpenId]);

  const folderItems = items.filter((c) => c.stranger === strangers),
    term = normalize(query);
  const visible = folderItems.filter(
    (c) =>
      (!unreadOnly || c.unreadCount > 0) &&
      (!activeLabelId || (c.labelIds || []).includes(activeLabelId)) &&
      (!term || normalize(c.name || "").includes(term)),
  );
  const labelMap = new Map((chatLabels || []).map((l) => [l.id, l]));
  const totalUnread = (stranger) =>
    items
      .filter((c) => c.stranger === stranger)
      .reduce((n, c) => n + c.unreadCount, 0);

  return (
    <aside className="list zlist" aria-label="Danh sách hội thoại">
      <div className="list-search zlist-search">
        <div className="search-field">
          <Search size={16} />
          <input
            aria-label="Tìm kiếm hội thoại"
            placeholder="Tìm kiếm…"
            value={query}
            maxLength={100}
            onChange={(e) => onQueryChange(e.target.value)}
          />
          {query && (
            <button
              type="button"
              className="icon-button clear-search"
              aria-label="Xóa tìm kiếm"
              onClick={() => onQueryChange("")}
            >
              <X size={14} />
            </button>
          )}
        </div>
        <button
          type="button"
          className="icon-button"
          title="Tìm người bằng số điện thoại"
          aria-label="Tìm người bằng số điện thoại"
          onClick={onFindUser}
        >
          <UserPlus size={19} />
        </button>
        <button
          type="button"
          className="icon-button"
          title="Tạo nhóm trò chuyện mới"
          aria-label="Tạo nhóm"
          onClick={onCreateGroup}
        >
          <UsersRound size={19} />
          <Plus size={10} />
        </button>
      </div>

      <div className="zlist-filter-bar">
        <div className="tabs" role="tablist" aria-label="Phân loại hội thoại">
          {[
            [false, "Chat chính"],
            [true, "Người lạ"],
          ].map(([value, label]) => (
            <button
              type="button"
              role="tab"
              aria-selected={strangers === value}
              key={label}
              className={strangers === value ? "selected" : ""}
              onClick={() => onFolderChange(value)}
            >
              {label}
              {totalUnread(value) > 0 && (
                <span
                  className="tab-unread"
                  aria-label={`${totalUnread(value)} tin chưa đọc`}
                >
                  {totalUnread(value) > 99 ? "99+" : totalUnread(value)}
                </span>
              )}
            </button>
          ))}
        </div>

        <label className={`zunread-pill ${unreadOnly ? "is-active" : ""}`}>
          <input
            type="checkbox"
            checked={unreadOnly}
            onChange={(e) => onUnreadChange(e.target.checked)}
          />
          <span>Chưa đọc</span>
        </label>
      </div>

      {chatLabels.length > 0 && onLabelChange && (
        <div className="zlabel-filter-strip" aria-label="Lọc theo thẻ phân loại">
          <button
            type="button"
            className={`zlabel-chip ${!activeLabelId ? "is-active" : ""}`}
            onClick={() => onLabelChange("")}
          >
            Tất cả
          </button>
          {chatLabels.map((lbl) => (
            <button
              key={lbl.id}
              type="button"
              className={`zlabel-chip ${activeLabelId === lbl.id ? "is-active" : ""}`}
              style={{ "--zlabel-color": lbl.color }}
              onClick={() =>
                onLabelChange(activeLabelId === lbl.id ? "" : lbl.id)
              }
            >
              <span className="zlabel-dot" />
              {lbl.name}
            </button>
          ))}
        </div>
      )}

      {error && (
        <div className="conversation-list-error" role="alert">
          <p>{error}</p>
          <button type="button" onClick={onRetry}>
            <RefreshCw size={14} />
            Thử lại
          </button>
        </div>
      )}

      <div
        className="conversation-scroll"
        role="tabpanel"
        aria-label={strangers ? "Hội thoại người lạ" : "Hội thoại chính"}
        aria-busy={loading}
      >
        {loading && !items.length ? (
          <ConversationListSkeleton count={7} />
        ) : visible.length ? (
          visible.map((c) => {
            const tone = getAvatarTone(c._id || c.name);
            const isOnline =
              c.type === "direct" &&
              c.otherUser?._id &&
              onlineUserIds?.has(String(c.otherUser._id));
            const typingCount = typingByConversation?.[c._id]?.size || 0;
            const isMenuOpen = menuOpenId === c._id;

            return (
              <div
                key={c._id}
                className={`zconv-item-wrap ${isMenuOpen ? "is-menu-open" : ""}`}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setMenuOpenId((prev) => (prev === c._id ? null : c._id));
                }}
              >
                <button
                  type="button"
                  className={`conversation zconv-item ${activeId === c._id ? "selected" : ""} ${c.unreadCount > 0 ? "is-unread" : ""
                    }`}
                  aria-current={activeId === c._id ? "true" : undefined}
                  aria-label={`${c.name}${c.unreadCount > 0 ? `, ${c.unreadCount} tin chưa đọc` : ""}`}
                  onClick={() => onSelect(c)}
                >
                  <span
                    className="avatar zconv-avatar"
                    style={{ background: tone.bg, color: tone.fg }}
                  >
                    {c.type === "group" ? (
                      <UsersRound size={21} />
                    ) : (
                      getInitials(c.name)
                    )}
                    {renderAvatar(c)}
                    {isOnline && <i className="zonline-dot" />}
                  </span>

                  <span className="conversation-copy">
                    <span className="conversation-row-heading">
                      <span className="zconv-title-wrap">
                        <b title={c.name}>{c.name}</b>
                      </span>
                      <span className="conversation-row-meta">
                        {c.type === "group" && c.aiEnabled && (
                          <span className="zconv-ai-tag" title="Nhóm tích hợp AI">
                            <Sparkles size={10} />
                            AI
                          </span>
                        )}
                        {c.pinnedAt && (
                          <Pin size={12} className="zconv-pin-icon" title="Đã ghim" />
                        )}
                        {c.muted && (
                          <BellOff
                            size={12}
                            className="zconv-mute-icon"
                            title="Đã tắt thông báo"
                          />
                        )}
                        <time
                          dateTime={c.lastMessageAt || c.createdAt}
                          title={new Date(
                            c.lastMessageAt || c.createdAt,
                          ).toLocaleString("vi-VN")}
                        >
                          {timestamp(c.lastMessageAt || c.createdAt)}
                        </time>
                      </span>
                    </span>

                    <span className="conversation-row-preview">
                      {typingCount > 0 ? (
                        <small className="zconv-typing">Đang soạn tin…</small>
                      ) : (
                        <small>{preview(c, currentUserId)}</small>
                      )}
                      {c.unreadCount > 0 && (
                        <em className={c.muted ? "is-muted-badge" : ""}>
                          {c.unreadCount > 99 ? "99+" : c.unreadCount}
                        </em>
                      )}
                    </span>
                    {c.labelIds?.length > 0 && (
                      <span className="zconv-labels-row">
                        {c.labelIds
                          .map((id) => labelMap.get(id))
                          .filter(Boolean)
                          .slice(0, 3)
                          .map((lbl) => (
                            <span
                              key={lbl.id}
                              className="zconv-label-pill"
                              style={{ "--zlabel-color": lbl.color }}
                            >
                              {lbl.name}
                            </span>
                          ))}
                      </span>
                    )}
                  </span>
                </button>

                <button
                  type="button"
                  className="zconv-more-btn"
                  title="Tùy chọn hội thoại"
                  aria-label={`Tùy chọn cho ${c.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setMenuOpenId((prev) => (prev === c._id ? null : c._id));
                  }}
                >
                  <MoreHorizontal size={16} />
                </button>

                {isMenuOpen && (
                  <div
                    className="zconv-context-menu"
                    role="menu"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpenId(null);
                        onTogglePin?.(c);
                      }}
                    >
                      {c.pinnedAt ? <PinOff size={14} /> : <Pin size={14} />}
                      <span>{c.pinnedAt ? "Bỏ ghim hội thoại" : "Ghim hội thoại"}</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpenId(null);
                        onToggleMute?.(c);
                      }}
                    >
                      {c.muted ? <Bell size={14} /> : <BellOff size={14} />}
                      <span>{c.muted ? "Bật thông báo" : "Tắt thông báo"}</span>
                    </button>
                    {c.unreadCount > 0 && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMenuOpenId(null);
                          onMarkRead?.(c);
                        }}
                      >
                        <CheckCheck size={14} />
                        <span>Đánh dấu đã đọc</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })
        ) : (
          !error && (
            <div className="conversation-empty" role="status">
              <MessageCircle size={35} />
              <strong>
                {term
                  ? "Không tìm thấy hội thoại"
                  : unreadOnly
                    ? "Không có hội thoại chưa đọc"
                    : strangers
                      ? "Chưa có tin nhắn từ người lạ"
                      : "Chưa có cuộc trò chuyện"}
              </strong>
              <p>
                {term
                  ? "Thử từ khóa khác hoặc xóa tìm kiếm."
                  : unreadOnly
                    ? "Bạn có thể tắt bộ lọc để xem tất cả."
                    : strangers
                      ? "Hội thoại với người chưa kết bạn sẽ xuất hiện ở đây."
                      : "Bấm biểu tượng thêm bạn để tìm người bằng số điện thoại."}
              </p>
              {term && (
                <button type="button" onClick={() => onQueryChange("")}>
                  Xóa tìm kiếm
                </button>
              )}
            </div>
          )
        )}
      </div>
    </aside>
  );
}
