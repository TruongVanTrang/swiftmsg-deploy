import { useEffect, useState } from "react";
import {
  ArrowLeft,
  Mail,
  ShieldCheck,
  Eye,
  EyeOff,
  LoaderCircle,
  MessageCircle,
} from "lucide-react";
import { api } from "../../shared/api";
import GoogleButton from "./GoogleButton";
export default function AuthPage({ onAuthenticated }) {
  const [mode, setMode] = useState("login"),
    [step, setStep] = useState("email"),
    [email, setEmail] = useState(""),
    [verification, setVerification] = useState(null),
    [proof, setProof] = useState(null),
    [google, setGoogle] = useState(null),
    [seconds, setSeconds] = useState(0),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [fields, setFields] = useState({}),
    [success, setSuccess] = useState(""),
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
    setVerification(null);
    setProof(null);
    setGoogle(null);
    setFields({});
    setError("");
    setSuccess("");
  };
  const sendCode = () =>
    run(async () => {
      const result = await api.post("/auth/email-verifications", { email });
      setVerification(result);
      setEmail(result.email);
      setStep("otp");
      setSeconds(result.resendAfter);
    });
  const googleSuccess = (data) => {
    if (data.onboardingToken) {
      setGoogle(data);
      setMode("register");
      setEmail(data.email);
      setProof(null);
      setStep(data.requiresEmailOtp ? "email" : "details");
      setError("");
      setSuccess("Hãy hoàn tất thông tin để tạo tài khoản Google của bạn.");
    } else onAuthenticated(data);
  };
  const submit = (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget));
    if (mode === "login")
      return run(async () =>
        onAuthenticated(await api.post("/auth/sessions", data)),
      );
    if (step === "email") return sendCode();
    if (step === "otp")
      return run(async () => {
        const result = await api.post(
          `/auth/email-verifications/${verification.verificationId}/confirmations`,
          { email, code: data.code },
        );
        setProof(result.registrationToken);
        setStep("details");
      });
    run(async () => {
      if (!google) {
        const pw = data.password;
        if (
          !pw ||
          pw.length < 8 ||
          new TextEncoder().encode(pw).length > 72 ||
          /\s/.test(pw) ||
          !/[A-Z]/.test(pw) ||
          !/[a-z]/.test(pw) ||
          !/[0-9]/.test(pw) ||
          !/[\p{P}\p{S}]/u.test(pw)
        )
          throw Object.assign(Error("Mật khẩu chưa đạt yêu cầu"), {
            fields: {
              password:
                "Có chữ hoa, chữ thường, số, ký tự đặc biệt và không có khoảng trắng",
            },
          });
        if (pw !== data.confirmPassword)
          throw Object.assign(Error("Mật khẩu xác nhận không khớp"), {
            fields: { confirmPassword: "Nhập lại mật khẩu trùng khớp" },
          });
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
      setSuccess("Đăng ký thành công. Bạn có thể đăng nhập.");
    });
  };
  const fieldError = (key) =>
    fields[key] && (
      <small className="error" role="alert">
        {fields[key]}
      </small>
    );
  return (
    <div className="auth">
      <section className="brand">
        <div className="brand-symbol">
          <MessageCircle size={45} />
        </div>
        <h1>ChatWeb</h1>
        <p>Kết nối bạn bè và nhóm của bạn.</p>
        <div className="auth-assurance">
          <ShieldCheck size={20} />
          <span>Xác minh email để bảo vệ tài khoản</span>
        </div>
      </section>
      <form className="auth-form" onSubmit={submit}>
        <div>
          <h2>
            {mode === "login"
              ? "Chào mừng trở lại"
              : step === "email"
                ? "Xác minh email"
                : step === "otp"
                  ? "Nhập mã xác minh"
                  : "Hoàn tất đăng ký"}
          </h2>
          <p className="muted">
            {mode === "login"
              ? "Đăng nhập để tiếp tục cuộc trò chuyện."
              : step === "otp"
                ? `Mã OTP đã được gửi đến ${email}`
                : step === "email"
                  ? "Xác minh email trước khi tạo tài khoản."
                  : "Điền thông tin để bắt đầu sử dụng ChatWeb."}
          </p>
        </div>
        {mode === "register" && (
          <div className="auth-steps">
            {["Email", "OTP", "Thông tin"].map((s, i) => (
              <span
                key={s}
                className={
                  ["email", "otp", "details"].indexOf(step) >= i ? "done" : ""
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
        {success && (
          <div className="auth-success" role="status">
            {success}
          </div>
        )}
        {mode === "register" && step === "email" ? (
          <label>
            Email
            <input
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              readOnly={!!google}
              required
              maxLength={254}
            />
            {fieldError("email")}
          </label>
        ) : mode === "register" && step === "otp" ? (
          <>
            <label>
              Mã xác minh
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
                onClick={sendCode}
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
                    setProof(null);
                    setError("");
                  }}
                >
                  Đổi email
                </button>
              )}
            </div>
            <small>Mã có hiệu lực 5 phút. Kiểm tra cả thư mục Spam.</small>
          </>
        ) : (
          <>
            {mode === "register" && (
              <>
                <label>
                  Tên hiển thị
                  <input
                    name="displayName"
                    defaultValue={google?.displayName || ""}
                    minLength={2}
                    maxLength={50}
                    autoComplete="name"
                    required
                  />
                  {fieldError("displayName")}
                </label>
                <div className="verified-email">
                  <Mail size={17} />
                  {email}
                  <ShieldCheck size={16} />
                </div>
              </>
            )}
            <label>
              Số điện thoại
              <input
                name="phone"
                type="tel"
                autoComplete="tel"
                placeholder="Số điện thoại di động Việt Nam"
                required
                pattern="(?:0[35789][0-9]{8}|\+84[35789][0-9]{8})"
              />
              {fieldError("phone")}
            </label>
            {!google && (
              <>
                <label>
                  Mật khẩu
                  <div className="password-input">
                    <input
                      name="password"
                      type={showPassword ? "text" : "password"}
                      minLength={mode === "register" ? 8 : undefined}
                      required
                      autoComplete={
                        mode === "login" ? "current-password" : "new-password"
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
                      {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </div>
                  {mode === "register" && (
                    <small>
                      Tối thiểu 8 ký tự, có chữ hoa, chữ thường, số và ký tự đặc
                      biệt. Không có khoảng trắng, tối đa 72 byte.
                    </small>
                  )}
                  {fieldError("password")}
                </label>
                {mode === "register" && (
                  <label>
                    Xác nhận mật khẩu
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
        <button className="primary" disabled={busy}>
          {busy ? (
            <>
              <LoaderCircle size={17} className="spin" />
              Đang xử lý…
            </>
          ) : mode === "login" ? (
            "Đăng nhập"
          ) : step === "email" ? (
            "Gửi mã xác minh"
          ) : step === "otp" ? (
            "Xác nhận OTP"
          ) : (
            "Tạo tài khoản"
          )}
        </button>
        {mode === "login" && (
          <>
            <div className="auth-divider">hoặc</div>
            <GoogleButton
              onSuccess={googleSuccess}
              onError={(e) => setError(e.message)}
            />
          </>
        )}
        <button
          type="button"
          className="ghost"
          disabled={busy}
          onClick={() => reset(mode === "login" ? "register" : "login")}
        >
          {mode === "login"
            ? "Chưa có tài khoản? Đăng ký"
            : "Đã có tài khoản? Đăng nhập"}
        </button>
        {mode === "register" && step === "details" && !google && (
          <button
            type="button"
            className="ghost"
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
      </form>
    </div>
  );
}
