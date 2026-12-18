import { useEffect, useMemo, useState } from "react";
import {
  X,
  UsersRound,
  Sparkles,
  Search,
  Check,
  LoaderCircle,
  UserPlus,
} from "lucide-react";
import { api } from "../../shared/api";

const normalize = (value) =>
  (value || "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .trim();

export default function CreateGroupDialog({
  user,
  onClose,
  onCreated,
  onOpenFriends,
  renderAvatar,
}) {
  const [name, setName] = useState("");
  const [groupType, setGroupType] = useState("normal");
  const [friends, setFriends] = useState([]);
  const [selectedIds, setSelectedIds] = useState([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let mounted = true;
    api
      .get("/friendships")
      .then((rows) => {
        if (!mounted) return;
        const accepted = rows
          .filter((r) => r.status === "accepted" && r.userLowId && r.userHighId)
          .map((r) =>
            String(r.userLowId._id) === String(user._id)
              ? r.userHighId
              : r.userLowId,
          )
          .filter(Boolean);
        setFriends(accepted);
      })
      .catch((e) => {
        if (mounted) setError(e.message);
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    const onKeyDown = (e) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      mounted = false;
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose, user._id]);

  const filteredFriends = useMemo(() => {
    const term = normalize(search);
    if (!term) return friends;
    return friends.filter(
      (f) =>
        normalize(f.displayName).includes(term) ||
        (f.phone || "").includes(term),
    );
  }, [friends, search]);

  const toggleMember = (id) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const canSubmit = name.trim().length > 0 && selectedIds.length >= 2 && !busy;

  const submit = async (e) => {
    e.preventDefault();
    if (!name.trim()) {
      setError("Vui lòng nhập tên nhóm");
      return;
    }
    if (selectedIds.length < 2) {
      setError("Nhóm cần tối thiểu 3 thành viên (chọn ít nhất 2 bạn bè)");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const created = await api.post("/conversations", {
        type: "group",
        name: name.trim(),
        groupType,
        memberIds: selectedIds,
      });
      await onCreated(created);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-group-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form className="dialog create-group-dialog" onSubmit={submit}>
        <header>
          <h2 id="create-group-title">Tạo nhóm trò chuyện mới</h2>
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
          {error && (
            <div className="error auth-alert" role="alert">
              {error}
            </div>
          )}

          <label className="create-group-field">
            <span>Tên nhóm</span>
            <input
              className="create-group-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ví dụ: Nhóm đồ án CSDL Phi Quan Hệ"
              maxLength={100}
              autoFocus
              required
            />
          </label>

          <div className="create-group-field">
            <span>Loại nhóm</span>
            <div
              className="group-type-grid"
              role="radiogroup"
              aria-label="Loại nhóm"
            >
              <button
                type="button"
                role="radio"
                aria-checked={groupType === "normal"}
                className={`group-type-option ${groupType === "normal" ? "selected" : ""}`}
                onClick={() => setGroupType("normal")}
              >
                <UsersRound size={18} className="group-type-icon" />
                <div>
                  <strong>Nhóm thường</strong>
                  <small>Nhắn tin, gửi tệp, ghim tin và duyệt thành viên.</small>
                </div>
              </button>

              <button
                type="button"
                role="radio"
                aria-checked={groupType === "ai"}
                className={`group-type-option ${groupType === "ai" ? "selected" : ""}`}
                onClick={() => setGroupType("ai")}
              >
                <Sparkles size={18} className="group-type-icon" />
                <div>
                  <strong>Nhóm tích hợp AI</strong>
                  <small>
                    Hỗ trợ tóm tắt tin chưa đọc, trích xuất đầu việc và hỏi tài liệu.
                  </small>
                </div>
              </button>
            </div>
          </div>

          <div className="create-group-field">
            <div className="create-group-members-head">
              <span>Chọn bạn bè (tối thiểu 2 người)</span>
              <small>
                Tổng thành viên: <b>{selectedIds.length + 1}</b> / tối thiểu 3
              </small>
            </div>

            <div className="create-group-search">
              <Search size={16} />
              <input
                placeholder="Tìm bạn theo tên hoặc số điện thoại…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <div className="create-group-member-list">
              {loading ? (
                <div className="create-group-empty">
                  <LoaderCircle size={18} className="spin" />
                  Đang tải danh sách bạn bè…
                </div>
              ) : friends.length < 2 ? (
                <div className="create-group-empty">
                  <p>
                    Bạn hiện có {friends.length} bạn bè. Cần ít nhất 2 bạn bè để
                    tạo nhóm tối thiểu 3 người.
                  </p>
                  {onOpenFriends && (
                    <button
                      type="button"
                      className="ghost"
                      onClick={() => {
                        onClose();
                        onOpenFriends();
                      }}
                    >
                      <UserPlus size={15} />
                      Tìm và kết bạn ngay
                    </button>
                  )}
                </div>
              ) : filteredFriends.length === 0 ? (
                <div className="create-group-empty">
                  Không tìm thấy bạn bè phù hợp.
                </div>
              ) : (
                filteredFriends.map((friend) => {
                  const checked = selectedIds.includes(friend._id);
                  return (
                    <button
                      type="button"
                      key={friend._id}
                      className={`create-group-member-row ${checked ? "selected" : ""}`}
                      onClick={() => toggleMember(friend._id)}
                    >
                      <span className="avatar">
                        {friend.displayName?.slice(0, 1)}
                        {renderAvatar?.(friend)}
                      </span>
                      <span className="create-group-member-meta">
                        <b>{friend.displayName}</b>
                        <small>{friend.phone}</small>
                      </span>
                      <span
                        className={`create-group-check ${checked ? "checked" : ""}`}
                      >
                        {checked && <Check size={14} />}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>

        <div className="card-footer create-group-footer">
          <button type="button" onClick={onClose} disabled={busy}>
            Hủy
          </button>
          <button type="submit" className="primary" disabled={!canSubmit}>
            {busy ? (
              <>
                <LoaderCircle size={15} className="spin" />
                Đang tạo…
              </>
            ) : (
              "Tạo nhóm"
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
