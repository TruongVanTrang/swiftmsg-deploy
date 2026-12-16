import GoogleButton from "../auth/GoogleButton";
import { pushToast } from "../../shared/toastBus";
import { useState } from "react";
import {
  UserRound,
  Bell,
  ShieldCheck,
  LogOut,
  Camera,
  Check,
  Mail,
  Phone,
  LoaderCircle,
  RotateCcw,
  Save,
  Settings,
  ChevronRight,
} from "lucide-react";
export default function ProfilePage({
  user,
  onSave,
  onAvatar,
  onLogout,
  renderAvatar,
  onPermission,
}) {
  const [linked, setLinked] = useState(!!user.googleLinked),
    [section, setSection] = useState("profile"),
    [name, setName] = useState(user.displayName),
    [enabled, setEnabled] = useState(
      user.settings?.notificationsEnabled !== false,
    ),
    [busy, setBusy] = useState(false),
    [uploading, setUploading] = useState(false);
  const menus = [
    ["profile", UserRound, "Hồ sơ cá nhân"],
    ["notifications", Bell, "Thông báo & Âm thanh"],
    ["security", ShieldCheck, "Quyền riêng tư & Bảo mật"],
    ["account", LogOut, "Tài khoản & Đăng xuất"],
  ];
  const save = async (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      await onSave({ displayName: name.trim(), notificationsEnabled: enabled });
      pushToast("Đã lưu thay đổi hồ sơ thành công!", "success");
    } catch (e) {
      pushToast(e.message || "Không thể lưu thay đổi", "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="profile-layout">
      <aside className="settings-menu">
        <div className="settings-menu-title">
          <Settings size={22} />
          <strong>Cài đặt hệ thống</strong>
        </div>
        {menus.map(([key, Icon, title]) => (
          <button
            key={key}
            className={section === key ? "current" : ""}
            onClick={() => {
              setSection(key);
            }}
          >
            <Icon size={20} />
            <span>{title}</span>
            <ChevronRight size={14} />
          </button>
        ))}
      </aside>
      <main className="profile-content">
        <div className="profile-content-inner">
          {section === "profile" ? (
            <form className="profile-card" onSubmit={save}>
              <div className="card-title-row">
                <h1>Thông tin hồ sơ cá nhân</h1>
                <span className="tag">Tài khoản của bạn</span>
              </div>
              <p className="muted card-description">
                Quản lý thông tin hiển thị, ảnh đại diện và thông tin liên hệ
                của bạn trên SwiftMsg.
              </p>
              <div className="avatar-editor">
                <div className="profile-avatar">
                  {renderAvatar || <UserRound size={42} />}
                  <label className="camera-button" title="Đổi ảnh đại diện">
                    <Camera size={17} />
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      disabled={uploading}
                      onChange={async (e) => {
                        const file = e.target.files[0];
                        if (!file) return;
                        setUploading(true);
                        try {
                          await onAvatar(file);
                          pushToast("Đã cập nhật ảnh đại diện thành công!", "success");
                        } catch (e) {
                          pushToast(e.message || "Cập nhật ảnh thất bại", "error");
                        } finally {
                          setUploading(false);
                          e.target.value = "";
                        }
                      }}
                    />
                  </label>
                </div>
                <div>
                  <div className="avatar-editor-title">
                    <strong>Ảnh đại diện tài khoản</strong>
                    <span className="tag">PNG / JPG / WebP</span>
                  </div>
                  <p className="muted">
                    Hỗ trợ định dạng JPG, PNG, WebP dung lượng dưới 5MB.
                    <br />
                    Kích thước khuyến nghị tối thiểu 400×400px.
                  </p>
                  {uploading && (
                    <span className="upload-status">
                      <LoaderCircle size={16} className="spin" />
                      Đang tải ảnh lên…
                    </span>
                  )}
                </div>
              </div>
              <label className="field">
                <span className="field-heading">
                  Tên hiển thị <span className="required">*</span>
                  <small>{name.length}/50 ký tự</small>
                </span>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  maxLength={50}
                />
              </label>
              <div className="profile-fields">
                <label className="field">
                  <span>Số điện thoại liên kết</span>
                  <div className="readonly-field">
                    <Phone size={17} />
                    <input value={user.phone} readOnly />
                    <span className="field-badge">
                      <Check size={12} />
                      Đăng nhập
                    </span>
                  </div>
                  <small>Số điện thoại sử dụng để đăng nhập tài khoản.</small>
                </label>
                <label className="field">
                  <span>Địa chỉ Email</span>
                  <div className="readonly-field">
                    <Mail size={17} />
                    <input value={user.email} readOnly />
                    <span className="field-badge">Đã liên kết</span>
                  </div>
                  <small>Email được cung cấp khi đăng ký tài khoản.</small>
                </label>
              </div>
              <div className="card-footer">
                <button
                  type="button"
                  className="ghost"
                  onClick={() => {
                    setName(user.displayName);
                  }}
                >
                  <RotateCcw size={16} />
                  Hủy thay đổi
                </button>
                <button
                  className="primary"
                  disabled={busy || name.trim() === user.displayName}
                >
                  {busy ? (
                    <LoaderCircle className="spin" size={16} />
                  ) : (
                    <Save size={16} />
                  )}
                  Lưu thay đổi
                </button>
              </div>
            </form>
          ) : section === "notifications" ? (
            <form className="profile-card" onSubmit={save}>
              <h1>Thông báo & Âm thanh</h1>
              <p className="muted">
                Quản lý cách SwiftMsg thông báo khi có tin nhắn mới.
              </p>
              <label className="toggle-row">
                <div>
                  <strong>Thông báo tin nhắn</strong>
                  <small>Hiển thị thông báo khi bạn nhận được tin nhắn.</small>
                </div>
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={(e) => setEnabled(e.target.checked)}
                />
              </label>
              <div className="permission-card">
                <Bell size={24} />
                <div>
                  <strong>Thông báo trên trình duyệt</strong>
                  <p className="muted">
                    Cho phép trình duyệt thông báo khi bạn đang xem cửa sổ khác.
                  </p>
                </div>
                <button type="button" onClick={onPermission}>
                  Cấp quyền
                </button>
              </div>
              <div className="card-footer">
                <button className="primary" disabled={busy}>
                  Lưu cài đặt
                </button>
              </div>
            </form>
          ) : section === "security" ? (
            <section className="profile-card">
              <h1>Quyền riêng tư & Bảo mật</h1>
              <div className="security-item">
                <ShieldCheck size={26} />
                <div>
                  <strong>Phiên đăng nhập được bảo vệ</strong>
                  <p className="muted">
                    Nội dung trò chuyện và tệp chỉ được truy cập bởi thành viên
                    có quyền.
                  </p>
                </div>
              </div>
              <div className="security-item">
                <UserRound size={26} />
                <div>
                  <strong>Tin nhắn từ người lạ</strong>
                  <p className="muted">
                    Hội thoại ở mục Người lạ cho đến khi bạn chấp nhận kết bạn.
                  </p>
                </div>
              </div>
            </section>
          ) : (
            <section className="profile-card">
              <h1>Tài khoản & Đăng xuất</h1>
              <p className="muted">
                Bạn đang đăng nhập với tài khoản {user.displayName}.
              </p>
              <div className="google-link">
                <strong>Đăng nhập bằng Google</strong>
                <p className="muted">
                  Liên kết Google có cùng email với tài khoản này để đăng nhập
                  nhanh.
                </p>
                {linked || user.googleLinked ? (
                  <span className="friend-status">
                    <Check size={16} />
                    Đã liên kết Google
                  </span>
                ) : (
                  <GoogleButton
                    link
                    onSuccess={() => {
                      setLinked(true);
                      pushToast("Đã liên kết tài khoản Google thành công!", "success");
                    }}
                    onError={(e) => pushToast(e.message || "Liên kết Google thất bại", "error")}
                  />
                )}
              </div>
              <button className="danger" onClick={onLogout}>
                <LogOut size={18} />
                Đăng xuất tài khoản
              </button>
            </section>
          )}
        </div>
      </main>
    </div>
  );
}
