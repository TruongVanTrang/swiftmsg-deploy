import { useEffect, useState } from "react";
import {
  ArrowLeft,
  Mail,
  ShieldCheck,
  Eye,
  EyeOff,
  LoaderCircle,
  KeyRound,
  Check,
  Sparkles,
  Zap,
  FileText,
  Send,
} from "lucide-react";
import { api } from "../../shared/api";
import { pushToast } from "../../shared/toastBus";
import GoogleButton from "./GoogleButton";
import SwiftMsgLogo, { SwiftMsgMark } from "../../shared/SwiftMsgLogo";

function validateStrongPassword(pw, confirmPw) {
  if (
    !pw ||
    pw.length < 8 ||
    new TextEncoder().encode(pw).length > 72 ||
    /\s/.test(pw) ||
    !/[A-Z]/.test(pw) ||
    !/[a-z]/.test(pw) ||
    !/[0-9]/.test(pw) ||
    !/[\p{P}\p{S}]/u.test(pw)
  ) {
    throw Object.assign(Error("Mật khẩu chưa đạt yêu cầu"), {
      fields: {
        password:
          "Có chữ hoa, chữ thường, số, ký tự đặc biệt và không có khoảng trắng",
      },
    });
  }
  if (pw !== confirmPw) {
    throw Object.assign(Error("Mật khẩu xác nhận không khớp"), {
      fields: { confirmPassword: "Nhập lại mật khẩu trùng khớp" },
    });
  }
}

export default function AuthPage({ onAuthenticated }) {
  const [mode, setMode] = useState("login"),
    [step, setStep] = useState("email"),
    [email, setEmail] = useState(""),
    [identifier, setIdentifier] = useState(""),
    [loginPhone, setLoginPhone] = useState(""),
    [verification, setVerification] = useState(null),
    [resetChallenge, setResetChallenge] = useState(null),
    [proof, setProof] = useState(null),
    [google, setGoogle] = useState(null),
    [seconds, setSeconds] = useState(0),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [fields, setFields] = useState({}),
    [showPassword, setShowPassword] = useState(false);

  useEffect(() => {
    if (seconds <= 0) return;
    const timer = setInterval(
      () => setSeconds((v) => Math.max(0, v - 1)),
      1000,
    );
    return () => clearInterval(timer);
  }, [seconds]);

  const run = async (fn) => {
    setError("");
    setFields({});
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError(e.message);
      setFields(e.fields || {});
    } finally {
      setBusy(false);
    }
  };

  const reset = (next) => {
    setMode(next);
    setStep("email");
    setEmail("");
    setIdentifier("");
    setVerification(null);
    setResetChallenge(null);
    setProof(null);
    setGoogle(null);
    setSeconds(0);
    setFields({});
    setError("");
  };

  const sendCode = () =>
    run(async () => {
      const result = await api.post("/auth/email-verifications", { email });
      setVerification(result);
      setEmail(result.email);
      setStep("otp");
      setSeconds(result.resendAfter);
      pushToast(`Đã gửi mã OTP xác minh tới ${result.email}`, "info");
    });

  const sendResetCode = () =>
    run(async () => {
      const result = await api.post("/auth/password-resets", { identifier });
      setResetChallenge(result);
      setStep("otp");
      setSeconds(result.resendAfter);
      pushToast(
        `Đã gửi mã đặt lại mật khẩu tới ${result.maskedEmail || "email của bạn"}`,
        "info",
      );
    });

  const googleSuccess = (data) => {
    if (data.onboardingToken) {
      setGoogle(data);
      setMode("register");
      setEmail(data.email);
      setProof(null);
      setStep(data.requiresEmailOtp ? "email" : "details");
      setError("");
      pushToast(
        "Hãy hoàn tất thông tin để tạo tài khoản SwiftMsg của bạn.",
        "info",
      );
    } else onAuthenticated(data);
  };

  const submit = (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget));

    if (mode === "login") {
      return run(async () =>
        onAuthenticated(await api.post("/auth/sessions", data)),
      );
    }

    if (mode === "forgot") {
      if (step === "email") return sendResetCode();
      if (step === "otp") {
        return run(async () => {
          const result = await api.post(
            `/auth/password-resets/${resetChallenge.resetId}/confirmations`,
            { code: data.code },
          );
          setProof(result.resetToken);
          setStep("details");
        });
      }
      return run(async () => {
        validateStrongPassword(data.password, data.confirmPassword);
        await api.post(
          `/auth/password-resets/${resetChallenge.resetId}/completions`,
          {
            resetToken: proof,
            password: data.password,
            confirmPassword: data.confirmPassword,
          },
        );
        const savedPhone = !identifier.includes("@") ? identifier.trim() : "";
        reset("login");
        if (savedPhone) setLoginPhone(savedPhone);
        pushToast(
          "Đặt lại mật khẩu thành công! Bạn có thể đăng nhập bằng mật khẩu mới.",
          "success",
          4200,
        );
      });
    }

    if (step === "email") return sendCode();
    if (step === "otp") {
      return run(async () => {
        const result = await api.post(
          `/auth/email-verifications/${verification.verificationId}/confirmations`,
          { email, code: data.code },
        );
        setProof(result.registrationToken);
        setStep("details");
      });
    }
    run(async () => {
      if (!google) {
        validateStrongPassword(data.password, data.confirmPassword);
      }
      const result = await api.post(
        google ? "/auth/google-registrations" : "/auth/registrations",
        {
          ...data,
          email,
          registrationToken: proof,
          ...(google ? { onboardingToken: google.onboardingToken } : {}),
        },
      );
      if (google) return onAuthenticated(result);
      reset("login");
      pushToast(
        "Đăng ký thành công! Bạn có thể đăng nhập vào SwiftMsg.",
        "success",
        4200,
      );
    });
  };

  const fieldError = (key) =>
    fields[key] && (
      <small className="error" role="alert">
        {fields[key]}
      </small>
    );

  const cardHeading =
    mode === "login"
      ? null
      : mode === "forgot"
        ? step === "email"
          ? "Khôi phục mật khẩu"
          : step === "otp"
            ? "Nhập mã đặt lại"
            : "Tạo mật khẩu mới"
        : step === "email"
          ? "Đăng ký tài khoản"
          : step === "otp"
            ? "Xác minh mã OTP"
            : "Hoàn tất hồ sơ";

  const cardSubtitle =
    mode === "login"
      ? null
      : mode === "forgot"
        ? step === "email"
          ? "Nhập số điện thoại hoặc email đã đăng ký để nhận mã OTP."
          : step === "otp"
            ? `Mã OTP đặt lại mật khẩu đã gửi tới ${resetChallenge?.maskedEmail || "email của bạn"}`
            : "Đặt mật khẩu mới mạnh để bảo vệ tài khoản SwiftMsg."
        : step === "otp"
          ? `Mã OTP 6 chữ số đã được gửi đến ${email}`
          : step === "email"
            ? "Xác minh email để tạo tài khoản SwiftMsg miễn phí."
            : "Điền thông tin để bắt đầu sử dụng SwiftMsg.";

  const submitLabel =
    mode === "login"
      ? "Đăng nhập"
      : mode === "forgot"
        ? step === "email"
          ? "Gửi mã đặt lại mật khẩu"
          : step === "otp"
            ? "Xác nhận OTP"
            : "Đặt lại mật khẩu"
        : step === "email"
          ? "Gửi mã xác minh"
          : step === "otp"
            ? "Xác nhận OTP"
            : "Tạo tài khoản";

  return (
    <div className="swift-auth-page">
      {/* CỘT TRÁI (50%): Nền sáng tinh gọn, Logo giữa trên Card đăng nhập trắng */}
      <section className="swift-auth-left">
        <div className="swift-auth-left-inner">
          <div className="swift-auth-brand-top">
            <SwiftMsgLogo size={54} layout="vertical" />
          </div>

          <form className="swift-auth-card" onSubmit={submit}>
            {cardHeading && (
              <div className="swift-card-head">
                <h2>{cardHeading}</h2>
                <p>{cardSubtitle}</p>
              </div>
            )}

            {(mode === "register" || mode === "forgot") && (
              <div className="auth-steps swift-auth-steps">
                {(mode === "forgot"
                  ? ["Tài khoản", "OTP", "Mật khẩu mới"]
                  : ["Email", "OTP", "Thông tin"]
                ).map((s, i) => (
                  <span
                    key={s}
                    className={
                      ["email", "otp", "details"].indexOf(step) >= i
                        ? "done"
                        : ""
                    }
                  >
                    {i + 1}. {s}
                  </span>
                ))}
              </div>
            )}

            {error && (
              <div className="error auth-alert" role="alert">
                {error}
              </div>
            )}

            {/* Bước 1 Quên mật khẩu */}
            {mode === "forgot" && step === "email" ? (
              <label className="swift-field">
                <span>Số điện thoại hoặc Email</span>
                <input
                  type="text"
                  name="identifier"
                  autoComplete="username"
                  placeholder="09xxxxxxxx hoặc email@example.com"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  required
                  autoFocus
                  maxLength={254}
                />
                {fieldError("identifier") ||
                  fieldError("email") ||
                  fieldError("phone")}
                <small>
                  Mã OTP 6 chữ số sẽ được gửi tới email liên kết với tài khoản.
                </small>
              </label>
            ) : /* Bước 1 Đăng ký */
            mode === "register" && step === "email" ? (
              <label className="swift-field">
                <span>Email</span>
                <input
                  type="email"
                  autoComplete="email"
                  placeholder="ban@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  readOnly={!!google}
                  required
                  autoFocus
                  maxLength={254}
                />
                {fieldError("email")}
              </label>
            ) : /* Bước 2 OTP */
            (mode === "register" || mode === "forgot") && step === "otp" ? (
              <>
                <label className="swift-field">
                  <span>Mã xác minh (OTP)</span>
                  <input
                    className="otp-input"
                    name="code"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="[0-9]{6}"
                    minLength={6}
                    maxLength={6}
                    required
                    autoFocus
                    placeholder="6 chữ số"
                  />
                  {fieldError("code")}
                </label>
                <div className="otp-actions">
                  <button
                    type="button"
                    className="ghost"
                    disabled={busy || seconds > 0}
                    onClick={mode === "forgot" ? sendResetCode : sendCode}
                  >
                    {seconds > 0 ? `Gửi lại sau ${seconds}s` : "Gửi lại mã"}
                  </button>
                  {!google && (
                    <button
                      type="button"
                      className="ghost"
                      disabled={busy}
                      onClick={() => {
                        setStep("email");
                        setVerification(null);
                        setResetChallenge(null);
                        setProof(null);
                        setError("");
                      }}
                    >
                      {mode === "forgot" ? "Đổi tài khoản" : "Đổi email"}
                    </button>
                  )}
                </div>
                <small>Mã có hiệu lực 5 phút. Kiểm tra cả thư mục Spam.</small>
              </>
            ) : /* Bước 3 Quên mật khẩu */
            mode === "forgot" && step === "details" ? (
              <>
                <div className="verified-email">
                  <KeyRound size={16} />
                  <span>{resetChallenge?.maskedEmail || identifier}</span>
                  <ShieldCheck size={16} />
                </div>
                <label className="swift-field">
                  <span>Mật khẩu mới</span>
                  <div className="password-input">
                    <input
                      name="password"
                      type={showPassword ? "text" : "password"}
                      minLength={8}
                      required
                      autoFocus
                      autoComplete="new-password"
                    />
                    <button
                      type="button"
                      className="icon-button"
                      aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                      onClick={() => setShowPassword(!showPassword)}
                    >
                      {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                    </button>
                  </div>
                  <small>
                    Tối thiểu 8 ký tự, gồm chữ hoa, thường, số và ký tự đặc biệt.
                  </small>
                  {fieldError("password")}
                </label>
                <label className="swift-field">
                  <span>Xác nhận mật khẩu mới</span>
                  <input
                    name="confirmPassword"
                    type={showPassword ? "text" : "password"}
                    required
                    autoComplete="new-password"
                  />
                  {fieldError("confirmPassword")}
                </label>
              </>
            ) : (
              /* Đăng nhập hoặc Bước 3 Đăng ký */
              <>
                {mode === "register" && (
                  <>
                    <label className="swift-field">
                      <span>Tên hiển thị</span>
                      <input
                        name="displayName"
                        defaultValue={google?.displayName || ""}
                        minLength={2}
                        maxLength={50}
                        autoComplete="name"
                        required
                        autoFocus
                      />
                      {fieldError("displayName")}
                    </label>
                    <div className="verified-email">
                      <Mail size={16} />
                      <span>{email}</span>
                      <ShieldCheck size={16} />
                    </div>
                  </>
                )}

                <label className="swift-field">
                  <span>Số điện thoại</span>
                  <input
                    key={mode === "login" ? "phone-login" : "phone-register"}
                    name="phone"
                    type="tel"
                    autoComplete="tel"
                    placeholder="09xxxxxxxx"
                    value={mode === "login" ? loginPhone : undefined}
                    onChange={
                      mode === "login"
                        ? (e) => setLoginPhone(e.target.value)
                        : undefined
                    }
                    required
                    autoFocus={mode === "login"}
                    pattern="(?:0[35789][0-9]{8}|\+84[35789][0-9]{8})"
                  />
                  {fieldError("phone")}
                </label>

                {!google && (
                  <>
                    <label className="swift-field">
                      <span>Mật khẩu</span>
                      <div className="password-input">
                        <input
                          name="password"
                          type={showPassword ? "text" : "password"}
                          minLength={mode === "register" ? 8 : undefined}
                          required
                          autoComplete={
                            mode === "login"
                              ? "current-password"
                              : "new-password"
                          }
                        />
                        <button
                          type="button"
                          className="icon-button"
                          aria-label={
                            showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"
                          }
                          onClick={() => setShowPassword(!showPassword)}
                        >
                          {showPassword ? (
                            <EyeOff size={17} />
                          ) : (
                            <Eye size={17} />
                          )}
                        </button>
                      </div>
                      {mode === "register" && (
                        <small>
                          Tối thiểu 8 ký tự, có chữ hoa, thường, số &amp; ký tự
                          đặc biệt.
                        </small>
                      )}
                      {fieldError("password")}
                    </label>

                    {mode === "register" && (
                      <label className="swift-field">
                        <span>Xác nhận mật khẩu</span>
                        <input
                          name="confirmPassword"
                          type={showPassword ? "text" : "password"}
                          required
                          autoComplete="new-password"
                        />
                        {fieldError("confirmPassword")}
                      </label>
                    )}
                  </>
                )}
              </>
            )}

            <button className="primary swift-submit-btn" disabled={busy}>
              {busy ? (
                <>
                  <LoaderCircle size={17} className="spin" />
                  Đang xử lý…
                </>
              ) : (
                submitLabel
              )}
            </button>

            {mode === "login" && (
              <>
                <div className="auth-divider swift-auth-divider">hoặc</div>
                <GoogleButton
                  onSuccess={googleSuccess}
                  onError={(e) => setError(e.message)}
                />
                <div className="swift-card-links">
                  <button
                    type="button"
                    className="swift-text-link"
                    disabled={busy}
                    onClick={() => {
                      const prefill = loginPhone.trim();
                      reset("forgot");
                      if (prefill) setIdentifier(prefill);
                    }}
                  >
                    Quên mật khẩu?
                  </button>
                  <button
                    type="button"
                    className="swift-text-link"
                    disabled={busy}
                    onClick={() => reset("register")}
                  >
                    Xác minh email mới
                  </button>
                </div>
              </>
            )}

            {mode === "register" && step === "details" && !google && (
              <button
                type="button"
                className="ghost swift-back-btn"
                disabled={busy}
                onClick={() => {
                  setStep("email");
                  setProof(null);
                }}
              >
                <ArrowLeft size={15} />
                Xác minh email khác
              </button>
            )}

            {mode === "register" && step === "details" && google && (
              <button
                type="button"
                className="ghost swift-back-btn"
                disabled={busy}
                onClick={() => reset("login")}
              >
                <ArrowLeft size={15} />
                Quay lại đăng nhập
              </button>
            )}
          </form>

          {/* Dòng CTA dưới Card y hệt bố cục mẫu */}
          <div className="swift-auth-switch">
            {mode === "login" ? (
              <>
                <span>Chưa có tài khoản?</span>
                <button
                  type="button"
                  className="swift-outline-btn"
                  disabled={busy}
                  onClick={() => reset("register")}
                >
                  Đăng ký miễn phí
                </button>
              </>
            ) : (
              <>
                <span>Đã có tài khoản SwiftMsg?</span>
                <button
                  type="button"
                  className="swift-outline-btn"
                  disabled={busy}
                  onClick={() => reset("login")}
                >
                  Đăng nhập ngay
                </button>
              </>
            )}
          </div>
        </div>

        <footer className="swift-auth-footer">
          © 2026 SwiftMsg. Bảo mật OTP &amp; Truyền tải siêu tốc.
        </footer>
      </section>

      {/* CỘT PHẢI (50%): Bố cục giới thiệu tính năng + sóng xanh da trời + minh họa app */}
      <aside className="swift-auth-right" aria-label="Giới thiệu SwiftMsg">
        <div className="swift-promo-top">
          <h1>
            Nhắn tin siêu tốc.
            <br />
            Truyền tệp &amp; cộng tác AI không độ trễ.
          </h1>
          <p className="swift-promo-lead">
            Mở trình duyệt và kết nối ngay cùng SwiftMsg:
          </p>
          <ul className="swift-promo-list">
            <li>
              <Check size={17} />
              <span>
                Nhắn tin thời gian thực, trạng thái Đã xem &amp; Thả cảm xúc tức
                thì
              </span>
            </li>
            <li>
              <Check size={17} />
              <span>
                Gửi ảnh, tệp kéo thả &amp; dán ảnh Ctrl+V bảo mật theo hội thoại
              </span>
            </li>
            <li>
              <Check size={17} />
              <span>
                Trợ lý AI nhóm: Tóm tắt tin chưa đọc, tìm quyết định &amp; hỏi
                tài liệu
              </span>
            </li>
            <li>
              <Check size={17} />
              <span>
                Tìm kiếm tiếng Việt không dấu, xác minh OTP &amp; đăng nhập
                Google
              </span>
            </li>
          </ul>
          <button
            type="button"
            className="swift-promo-cta"
            onClick={() => reset("register")}
          >
            BẮT ĐẦU MIỄN PHÍ
          </button>
        </div>

        {/* Sóng cong xanh da trời + Minh họa ứng dụng SwiftMsg */}
        <div className="swift-promo-visual">
          <div className="swift-sky-wave" aria-hidden="true" />
          <div className="swift-sky-circle is-left" aria-hidden="true" />
          <div className="swift-sky-circle is-right" aria-hidden="true" />

          <div className="swift-mockup-stage">
            {/* Khung màn hình desktop SwiftMsg */}
            <div className="swift-mockup-window">
              <div className="swift-mockup-topbar">
                <i />
                <i />
                <i />
                <span>SwiftMsg Desktop</span>
              </div>
              <div className="swift-mockup-body">
                <div className="swift-mockup-rail">
                  <SwiftMsgMark size={20} variant="white" />
                  <span className="is-on" />
                  <span />
                  <span />
                </div>
                <div className="swift-mockup-sidebar">
                  <div className="swift-mk-search" />
                  <div className="swift-mk-row is-active">
                    <i />
                    <div>
                      <b />
                      <small />
                    </div>
                  </div>
                  <div className="swift-mk-row">
                    <i />
                    <div>
                      <b />
                      <small />
                    </div>
                  </div>
                  <div className="swift-mk-row">
                    <i />
                    <div>
                      <b />
                      <small />
                    </div>
                  </div>
                </div>
                <div className="swift-mockup-feed">
                  <div className="swift-mk-bubble is-other" />
                  <div className="swift-mk-bubble is-mine" />
                  <div className="swift-mk-file">
                    <FileText size={13} />
                    <span>BaoCao_HeThong_v2.pdf · 4.2 MB</span>
                    <Zap size={12} />
                  </div>
                  <div className="swift-mk-composer">
                    <span>Nhập tin nhắn siêu tốc…</span>
                    <Send size={12} />
                  </div>
                </div>
              </div>
            </div>

            {/* Thẻ nổi 1: Trợ lý AI SwiftMsg (giống vị trí Einstein Alerts trong ảnh mẫu) */}
            <div className="swift-float-card is-ai">
              <div className="swift-float-head">
                <Sparkles size={13} />
                <span>SwiftMsg AI · Tóm tắt nhóm</span>
              </div>
              <div className="swift-float-body">
                <div className="swift-float-highlight">
                  <Zap size={15} />
                  <span>Đã chốt lịch triển khai bản mới lúc 14:00 Thứ 6!</span>
                </div>
              </div>
            </div>

            {/* Thẻ nổi 2: Bong bóng tin nhắn realtime */}
            <div className="swift-float-card is-msg">
              <div className="swift-float-msg-row">
                <span className="swift-float-av is-sky">MA</span>
                <div>
                  <b>
                    Minh Anh <small>vừa xong</small>
                  </b>
                  <p>
                    <em>@Hoàng</em> Mình vừa gửi file thiết kế mới rồi nhé!
                  </p>
                </div>
              </div>
              <div className="swift-float-msg-row">
                <span className="swift-float-av is-teal">HĐ</span>
                <div>
                  <b>
                    Hoàng Đức <small>Đã xem</small>
                  </b>
                  <p>Nhận siêu nhanh luôn, mở xem ngay đây! 👍</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}
