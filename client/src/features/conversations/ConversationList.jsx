import {
  Search,
  UsersRound,
  UserPlus,
  Plus,
  MessageCircle,
  RefreshCw,
  X,
  LoaderCircle,
  Sparkles,
} from "lucide-react";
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
function preview(message) {
  if (!message) return "Chưa có tin nhắn";
  if (message.recalledAt) return "Tin nhắn đã được thu hồi";
  if (message.type === "attachment") return "Tệp: " + message.content;
  return message.content || "Tin nhắn hệ thống";
}
export default function ConversationList({
  items,
  activeId,
  strangers,
  onFolderChange,
  query,
  onQueryChange,
  unreadOnly,
  onUnreadChange,
  loading,
  error,
  onRetry,
  onCreateGroup,
  onFindUser,
  onSelect,
  renderAvatar,
}) {
  const folderItems = items.filter((c) => c.stranger === strangers),
    term = normalize(query);
  const visible = folderItems.filter(
    (c) =>
      (!unreadOnly || c.unreadCount > 0) &&
      (!term || normalize(c.name || "").includes(term)),
  );
  const totalUnread = (stranger) =>
    items
      .filter((c) => c.stranger === stranger)
      .reduce((n, c) => n + c.unreadCount, 0);
  return (
    <aside className="list" aria-label="Danh sách hội thoại">
      <div className="list-search">
        <div className="search-field">
          <Search size={17} />
          <input
            aria-label="Tìm kiếm hội thoại"
            placeholder="Tìm kiếm hội thoại…"
            value={query}
            maxLength={100}
            onChange={(e) => onQueryChange(e.target.value)}
          />
          {query && (
            <button
              className="icon-button clear-search"
              aria-label="Xóa tìm kiếm"
              onClick={() => onQueryChange("")}
            >
              <X size={14} />
            </button>
          )}
        </div>
        <button
          className="icon-button"
          title="Tạo nhóm trò chuyện mới"
          aria-label="Tạo nhóm"
          onClick={onCreateGroup}
        >
          <UsersRound size={21} />
          <Plus size={10} />
        </button>
        <button
          className="icon-button"
          title="Tìm người bằng số điện thoại"
          aria-label="Tìm người bằng số điện thoại"
          onClick={onFindUser}
        >
          <UserPlus size={21} />
        </button>
      </div>
      <div className="tabs" role="tablist" aria-label="Phân loại hội thoại">
        {[
          [false, "Chat chính"],
          [true, "Người lạ"],
        ].map(([value, label]) => (
          <button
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
      <label className="unread-filter">
        <input
          type="checkbox"
          checked={unreadOnly}
          onChange={(e) => onUnreadChange(e.target.checked)}
        />
        Chỉ chưa đọc
      </label>
      {error && (
        <div className="conversation-list-error" role="alert">
          <p>{error}</p>
          <button onClick={onRetry}>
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
          <div className="conversation-loading" role="status">
            <LoaderCircle size={22} className="spin" />
            Đang tải hội thoại…
          </div>
        ) : visible.length ? (
          visible.map((c) => (
            <button
              key={c._id}
              className={`conversation ${activeId === c._id ? "selected" : ""} ${c.unreadCount > 0 ? "is-unread" : ""}`}
              aria-current={activeId === c._id ? "true" : undefined}
              aria-label={`${c.name}${c.unreadCount > 0 ? `, ${c.unreadCount} tin chưa đọc` : ""}`}
              onClick={() => onSelect(c)}
            >
              <span className="avatar">
                {c.type === "group" ? (
                  <UsersRound size={23} />
                ) : (
                  c.name?.slice(0, 1)
                )}
                {renderAvatar(c)}
              </span>
              <span className="conversation-copy">
                <span className="conversation-row-heading">
                  <b>{c.name}</b>
                  <span className="conversation-row-meta">
                    <time
                      dateTime={c.lastMessageAt || c.createdAt}
                      title={new Date(
                        c.lastMessageAt || c.createdAt,
                      ).toLocaleString("vi-VN")}
                    >
                      {timestamp(c.lastMessageAt || c.createdAt)}
                    </time>
                    {c.type === "group" && c.aiEnabled && (
                      <span className="ai-badge" title="Nhóm tích hợp AI">
                        <Sparkles size={10} />
                        AI
                      </span>
                    )}
                  </span>
                </span>
                <span className="conversation-row-preview">
                  <small>{preview(c.lastMessageId)}</small>
                  {c.unreadCount > 0 && (
                    <em>{c.unreadCount > 99 ? "99+" : c.unreadCount}</em>
                  )}
                </span>
              </span>
            </button>
          ))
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
                <button onClick={() => onQueryChange("")}>Xóa tìm kiếm</button>
              )}
            </div>
          )
        )}
      </div>
    </aside>
  );
}
