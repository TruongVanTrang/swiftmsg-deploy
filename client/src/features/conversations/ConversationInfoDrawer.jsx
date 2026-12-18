import { useEffect, useState } from "react";
import {
  X,
  Bell,
  BellOff,
  Pin,
  PinOff,
  UserPlus,
  UsersRound,
  Sparkles,
  Image as ImageIcon,
  FileText,
  Link2,
  ChevronDown,
  ChevronRight,
  Crown,
  Shield,
  ShieldOff,
  UserMinus,
  MoreHorizontal,
  Pencil,
  ArrowRightLeft,
  LogOut,
  ExternalLink,
  Download,
  Camera,
  Check,
  Tag,
  Clock,
  Trash2,
} from "lucide-react";
import { ProtectedImage } from "../../shared/ProtectedImage";
import {
  formatFileSize,
  getFileMeta,
  getAvatarTone,
  getInitials,
  isImageMime,
} from "../../shared/mediaUtils";

function AccordionSection({ title, count, icon: Icon, defaultOpen = true, children }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="zinfo-section">
      <button
        type="button"
        className="zinfo-section-head"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        <span className="zinfo-section-title">
          {Icon && <Icon size={16} />}
          <span>{title}</span>
          {typeof count === "number" && (
            <em className="zinfo-count">{count}</em>
          )}
        </span>
        {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
      </button>
      {open && <div className="zinfo-section-body">{children}</div>}
    </section>
  );
}

export default function ConversationInfoDrawer({
  active,
  user,
  token,
  isOwner,
  isDeputy,
  onlineUserIds,
  files,
  links,
  requests,
  scheduledItems = [],
  onCancelScheduled,
  onOpenSchedule,
  onClose,
  onTogglePin,
  onToggleMute,
  chatLabels = [],
  onToggleLabel,
  onOpenAiPanel,
  onSendFriendRequest,
  onFindPeople,
  onReviewRequest,
  onRenameGroup,
  onChangeGroupAvatar,
  onTransferOwner,
  onAssignOwnerDirect,
  onSetDeputy,
  onRemoveDeputy,
  onKickMember,
  onLeaveGroup,
  onDownloadFile,
  onOpenImage,
}) {
  const [memberMenuId, setMemberMenuId] = useState(null);

  useEffect(() => {
    if (!memberMenuId) return;
    const close = () => setMemberMenuId(null);
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, [memberMenuId]);

  const isGroup = active.type === "group";
  const other = active.otherUser;
  const isOtherOnline =
    !isGroup && other?._id && onlineUserIds.has(String(other._id));
  const tone = getAvatarTone(active._id || active.name);

  const imageFiles = (files || []).filter((f) => isImageMime(f.mimeType));
  const docFiles = (files || []).filter((f) => !isImageMime(f.mimeType));

  const onlineMembersCount = isGroup
    ? (active.members || []).filter(
        (m) => m.userId && onlineUserIds.has(String(m.userId._id)),
      ).length
    : 0;

  const ROLE_ORDER = { owner: 0, deputy: 1, member: 2 };
  const sortedMembers = isGroup
    ? [...(active.members || [])]
        .filter((m) => m.userId)
        .sort(
          (a, b) =>
            (ROLE_ORDER[a.role] ?? 2) - (ROLE_ORDER[b.role] ?? 2) ||
            (a.userId.displayName || "").localeCompare(
              b.userId.displayName || "",
              "vi",
            ),
        )
    : [];

  return (
    <aside className="info zinfo-drawer" aria-label="Thông tin hội thoại">
      <div className="info-title zinfo-header">
        <h3>{isGroup ? "Thông tin nhóm" : "Thông tin hội thoại"}</h3>
        <button
          type="button"
          className="icon-button"
          title="Đóng bảng thông tin"
          aria-label="Đóng thông tin"
          onClick={onClose}
        >
          <X size={18} />
        </button>
      </div>

      <div className="zinfo-scroll">
        {/* Khối nhận diện & 4 nút nhanh kiểu Zalo PC */}
        <div className="zinfo-identity">
          <div className="zinfo-avatar-wrap">
            <span
              className="group-avatar zinfo-avatar"
              style={{ background: tone.bg, color: tone.fg }}
            >
              {isGroup ? (
                <UsersRound size={32} />
              ) : (
                getInitials(active.name)
              )}
              {isGroup && active.avatarKey ? (
                <ProtectedImage
                  path={`/conversations/${active._id}/avatar?v=${active.avatarKey}`}
                  token={token}
                  alt={active.name}
                />
              ) : !isGroup && other?.avatarKey ? (
                <ProtectedImage
                  path={`/users/${other._id}/avatar?v=${other.avatarKey}`}
                  token={token}
                  alt={active.name}
                />
              ) : null}
            </span>
            {isOtherOnline && <span className="zonline-dot is-lg" title="Đang hoạt động" />}
            {isGroup && isOwner && (
              <label className="zinfo-cam-btn" title="Đổi ảnh nhóm">
                <Camera size={14} />
                <input
                  type="file"
                  hidden
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) onChangeGroupAvatar(file);
                  }}
                />
              </label>
            )}
          </div>

          <div className="zinfo-name-row">
            <h2>{active.name}</h2>
            {isGroup && isOwner && (
              <button
                type="button"
                className="icon-button zinfo-rename-btn"
                title="Đổi tên nhóm"
                aria-label="Đổi tên nhóm"
                onClick={onRenameGroup}
              >
                <Pencil size={14} />
              </button>
            )}
          </div>

          <small className="zinfo-subtitle">
            {isGroup
              ? `${active.members?.length || 0} thành viên${
                  onlineMembersCount > 0 ? ` · ${onlineMembersCount} đang hoạt động` : ""
                }${active.aiEnabled ? " · Nhóm AI" : ""}`
              : active.stranger
                ? "Người lạ · Chưa kết bạn"
                : isOtherOnline
                  ? "Đang hoạt động"
                  : "Cuộc trò chuyện riêng"}
          </small>

          <div className="zinfo-quick-grid">
            <button
              type="button"
              className={`zinfo-quick-btn ${active.muted ? "is-active" : ""}`}
              onClick={onToggleMute}
            >
              <span>{active.muted ? <BellOff size={18} /> : <Bell size={18} />}</span>
              <small>{active.muted ? "Bật thông báo" : "Tắt thông báo"}</small>
            </button>

            <button
              type="button"
              className={`zinfo-quick-btn ${active.pinnedAt ? "is-active" : ""}`}
              onClick={onTogglePin}
            >
              <span>{active.pinnedAt ? <PinOff size={18} /> : <Pin size={18} />}</span>
              <small>{active.pinnedAt ? "Bỏ ghim" : "Ghim hội thoại"}</small>
            </button>

            {isGroup ? (
              <button
                type="button"
                className="zinfo-quick-btn"
                onClick={onFindPeople}
              >
                <span>
                  <UserPlus size={18} />
                </span>
                <small>Thêm thành viên</small>
              </button>
            ) : active.stranger && other?._id ? (
              <button
                type="button"
                className="zinfo-quick-btn is-primary-quick"
                onClick={() => onSendFriendRequest(other._id)}
              >
                <span>
                  <UserPlus size={18} />
                </span>
                <small>Kết bạn</small>
              </button>
            ) : null}

            {isGroup && active.aiEnabled && (
              <button
                type="button"
                className="zinfo-quick-btn is-ai-quick"
                onClick={onOpenAiPanel}
              >
                <span>
                  <Sparkles size={18} />
                </span>
                <small>Trợ lý AI</small>
              </button>
            )}
          </div>
        </div>

        {/* Thẻ phân loại hội thoại (Chat Labels) */}
        {chatLabels.length > 0 && onToggleLabel && (
          <AccordionSection
            title="Thẻ phân loại (tối đa 2)"
            count={(active.labelIds || []).length}
            icon={Tag}
            defaultOpen={true}
          >
            <div className="zinfo-label-grid">
              {chatLabels.map((lbl) => {
                const selectedIds = active.labelIds || [];
                const selected = selectedIds.includes(lbl.id);
                const disabled = !selected && selectedIds.length >= 2;
                return (
                  <button
                    key={lbl.id}
                    type="button"
                    disabled={disabled}
                    title={
                      disabled
                        ? "Chỉ được chọn tối đa 2 thẻ phân loại"
                        : lbl.name
                    }
                    className={`zinfo-label-toggle ${selected ? "is-selected" : ""}`}
                    style={{ "--zlabel-color": lbl.color }}
                    onClick={() => onToggleLabel(active, lbl.id)}
                  >
                    <span className="zlabel-dot" />
                    <span>{lbl.name}</span>
                    {selected && <Check size={13} />}
                  </button>
                );
              })}
            </div>
          </AccordionSection>
        )}

        {/* Lịch hẹn & Tin chờ gửi */}
        <AccordionSection
          title="Lịch hẹn & Tin chờ gửi"
          count={scheduledItems.length}
          icon={Clock}
          defaultOpen={scheduledItems.length > 0}
        >
          {scheduledItems.length === 0 ? (
            <div className="zsched-empty">
              <span>Chưa có tin nhắn hẹn giờ hoặc nhắc hẹn nào.</span>
              {onOpenSchedule && (
                <button
                  type="button"
                  className="zsched-add-inline"
                  onClick={onOpenSchedule}
                >
                  + Đặt lịch hẹn mới
                </button>
              )}
            </div>
          ) : (
            <div className="zsched-list">
              {scheduledItems.map((item) => {
                const isCreator =
                  String(item.senderId?._id || item.senderId) ===
                  String(user._id);
                const canCancel =
                  isCreator ||
                  (item.kind === "reminder" && (isOwner || isDeputy));
                return (
                  <div key={item._id} className="zsched-item">
                    <div className="zsched-item-top">
                      <span
                        className={`zsched-badge ${item.kind === "reminder" ? "is-reminder" : ""}`}
                      >
                        {item.kind === "reminder" ? "Nhắc hẹn" : "Hẹn giờ"}
                      </span>
                      <time>
                        {new Date(item.scheduledAt).toLocaleString("vi-VN", {
                          day: "2-digit",
                          month: "2-digit",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </time>
                      {canCancel && onCancelScheduled && (
                        <button
                          type="button"
                          className="icon-button zsched-del-btn"
                          title="Hủy lịch hẹn"
                          aria-label="Hủy lịch hẹn"
                          onClick={() => onCancelScheduled(item._id)}
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                    <p className="zsched-item-text">{item.content}</p>
                  </div>
                );
              })}
            </div>
          )}
        </AccordionSection>

        {/* Thành viên nhóm & Đề xuất chờ duyệt */}
        {isGroup && (
          <AccordionSection
            title="Thành viên nhóm"
            count={active.members?.length || 0}
            icon={UsersRound}
            defaultOpen={true}
          >
            <div className="zinfo-member-list">
              {sortedMembers.map((m) => {
                const mTone = getAvatarTone(m.userId._id || m.userId.displayName);
                const mOnline = onlineUserIds.has(String(m.userId._id));
                const isSelf = String(m.userId._id) === String(user._id);
                const canManageThisMember = isOwner && !isSelf;
                const isMenuOpen = memberMenuId === m.userId._id;

                return (
                  <div
                    key={m._id}
                    className={`zinfo-member-row ${isMenuOpen ? "is-menu-open" : ""}`}
                  >
                    <span
                      className="zinfo-member-avatar"
                      style={{ background: mTone.bg, color: mTone.fg }}
                    >
                      {getInitials(m.userId.displayName)}
                      {m.userId.avatarKey && (
                        <ProtectedImage
                          path={`/users/${m.userId._id}/avatar?v=${m.userId.avatarKey}`}
                          token={token}
                          alt={m.userId.displayName}
                        />
                      )}
                      {mOnline && <i className="zonline-dot is-xs" />}
                    </span>
                    <div className="zinfo-member-meta">
                      <b>
                        {m.userId.displayName}
                        {isSelf ? " (Bạn)" : ""}
                      </b>
                      {m.role === "owner" && (
                        <small className="zinfo-owner-tag">
                          <Crown size={11} />
                          Trưởng nhóm
                        </small>
                      )}
                      {m.role === "deputy" && (
                        <small
                          className="zinfo-deputy-tag"
                          title="Được phép duyệt yêu cầu vào nhóm"
                        >
                          <Shield size={11} />
                          Phó nhóm
                        </small>
                      )}
                    </div>

                    {canManageThisMember && (
                      <div className="zinfo-member-actions">
                        <button
                          type="button"
                          className="zinfo-member-more"
                          title={`Quản lý ${m.userId.displayName}`}
                          aria-label={`Quản lý ${m.userId.displayName}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setMemberMenuId((prev) =>
                              prev === m.userId._id ? null : m.userId._id,
                            );
                          }}
                        >
                          <MoreHorizontal size={16} />
                        </button>

                        {isMenuOpen && (
                          <div
                            className="zinfo-member-menu"
                            role="menu"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {m.role === "deputy" ? (
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setMemberMenuId(null);
                                  onRemoveDeputy?.();
                                }}
                              >
                                <ShieldOff size={14} />
                                <span>Gỡ quyền Phó nhóm</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setMemberMenuId(null);
                                  onSetDeputy?.(m.userId);
                                }}
                              >
                                <Shield size={14} />
                                <span>Bổ nhiệm Phó nhóm</span>
                              </button>
                            )}
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setMemberMenuId(null);
                                onAssignOwnerDirect?.(m.userId);
                              }}
                            >
                              <Crown size={14} />
                              <span>Ủy quyền Trưởng nhóm</span>
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              className="is-danger"
                              onClick={() => {
                                setMemberMenuId(null);
                                onKickMember?.(m.userId);
                              }}
                            >
                              <UserMinus size={14} />
                              <span>Xóa khỏi nhóm</span>
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {(isOwner || isDeputy) && requests?.length > 0 && (
              <div className="zinfo-requests">
                <div className="zinfo-subhead">
                  Đề xuất chờ duyệt ({requests.length})
                </div>
                {requests.map((r) => (
                  <div key={r._id} className="zinfo-request-card">
                    <span>{r.candidateId?.displayName}</span>
                    <div className="zinfo-request-actions">
                      <button
                        type="button"
                        className="primary"
                        onClick={() => onReviewRequest(r._id, "approved")}
                      >
                        <Check size={13} />
                        Duyệt
                      </button>
                      <button
                        type="button"
                        onClick={() => onReviewRequest(r._id, "rejected")}
                      >
                        Từ chối
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <button
              type="button"
              className="zinfo-full-btn"
              onClick={onFindPeople}
            >
              <UserPlus size={15} />
              Đề xuất thêm thành viên
            </button>
          </AccordionSection>
        )}

        {/* Kho Ảnh đã chia sẻ (lưới 3 cột chuẩn Zalo) */}
        <AccordionSection
          title="Ảnh đã chia sẻ"
          count={imageFiles.length}
          icon={ImageIcon}
          defaultOpen={true}
        >
          {imageFiles.length === 0 ? (
            <p className="zinfo-empty">Chưa có hình ảnh nào được chia sẻ.</p>
          ) : (
            <div className="zinfo-photo-grid">
              {imageFiles.slice(0, 12).map((img) => (
                <div key={img._id} className="zinfo-photo-tile">
                  <ProtectedImage
                    path={`/attachments/${img._id}/content`}
                    token={token}
                    onOpen={onOpenImage}
                    className="protected-image zinfo-thumb"
                    alt={img.originalName}
                  />
                </div>
              ))}
            </div>
          )}
        </AccordionSection>

        {/* Kho Tệp đã chia sẻ */}
        <AccordionSection
          title="Tệp đã chia sẻ"
          count={docFiles.length}
          icon={FileText}
          defaultOpen={true}
        >
          {docFiles.length === 0 ? (
            <p className="zinfo-empty">Chưa có tệp nào được chia sẻ.</p>
          ) : (
            <div className="zinfo-file-list">
              {docFiles.slice(0, 15).map((f) => {
                const meta = getFileMeta(f.originalName, f.mimeType);
                const Icon = meta.Icon;
                return (
                  <button
                    key={f._id}
                    type="button"
                    className="zinfo-file-row"
                    onClick={() => onDownloadFile({ _id: f.messageId._id || f.messageId })}
                    title={`Tải ${f.originalName}`}
                  >
                    <span className={`zfile-icon is-${meta.tone} is-sm`}>
                      <Icon size={16} />
                    </span>
                    <span className="zinfo-file-copy">
                      <b>{f.originalName}</b>
                      <small>
                        {formatFileSize(f.sizeBytes)} ·{" "}
                        {new Date(f.createdAt).toLocaleDateString("vi-VN")}
                      </small>
                    </span>
                    <Download size={14} className="zinfo-file-dl" />
                  </button>
                );
              })}
            </div>
          )}
        </AccordionSection>

        {/* Kho Liên kết đã chia sẻ */}
        <AccordionSection
          title="Liên kết"
          count={links?.length || 0}
          icon={Link2}
          defaultOpen={false}
        >
          {!links?.length ? (
            <p className="zinfo-empty">Chưa có liên kết nào được chia sẻ.</p>
          ) : (
            <div className="zinfo-link-list">
              {links.slice(0, 15).map((item, idx) => (
                <a
                  key={`${item.messageId}-${idx}`}
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="zinfo-link-row"
                >
                  <span className="zinfo-link-icon">
                    <Link2 size={15} />
                  </span>
                  <span className="zinfo-link-copy">
                    <b>{item.host}</b>
                    <small>{item.url}</small>
                  </span>
                  <ExternalLink size={13} />
                </a>
              ))}
            </div>
          )}
        </AccordionSection>

        {/* Thiết lập nhóm */}
        {isGroup && (
          <section className="zinfo-section zinfo-danger-zone">
            {isOwner && (
              <button
                type="button"
                className="zinfo-action-row"
                onClick={onTransferOwner}
              >
                <ArrowRightLeft size={16} />
                <span>Chuyển quyền trưởng nhóm</span>
              </button>
            )}
            <button
              type="button"
              className="zinfo-action-row is-danger"
              onClick={onLeaveGroup}
            >
              <LogOut size={16} />
              <span>Rời khỏi nhóm</span>
            </button>
          </section>
        )}
      </div>
    </aside>
  );
}
