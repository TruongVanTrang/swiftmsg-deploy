import nodemailer from "nodemailer";
import { OAuth2Client } from "google-auth-library";
import { fail } from "./validation.js";
export async function sendOtpEmail({ to, code, purpose = "register" }) {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, SMTP_FROM, MAIL_FROM } =
    process.env;
  const fromAddress = SMTP_FROM || MAIL_FROM || SMTP_USER;
  if (!SMTP_HOST || !SMTP_PORT || !SMTP_USER || !SMTP_PASSWORD || !fromAddress)
    fail(503, "Chưa cấu hình dịch vụ email. Vui lòng liên hệ quản trị viên.");
  const port = Number(SMTP_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    fail(503, "Cấu hình SMTP không hợp lệ");
  const transport = nodemailer.createTransport({
    host: SMTP_HOST,
    port,
    secure: port === 465,
    requireTLS: port !== 465,
    auth: { user: SMTP_USER, pass: SMTP_PASSWORD },
    connectionTimeout: 10000,
    socketTimeout: 15000,
  });
  const isReset = purpose === "password-reset";
  try {
    const result = await transport.sendMail({
      from: fromAddress,
      to,
      subject: isReset
        ? "Mã đặt lại mật khẩu SwiftMsg"
        : "Mã xác minh đăng ký SwiftMsg",
      text: isReset
        ? `Mã xác minh đặt lại mật khẩu SwiftMsg của bạn là ${code}. Mã có hiệu lực 5 phút. Không chia sẻ mã này với bất kỳ ai. Nếu bạn không yêu cầu đặt lại mật khẩu, hãy bỏ qua email này.`
        : `Mã xác minh SwiftMsg của bạn là ${code}. Mã có hiệu lực 5 phút. Không chia sẻ mã này với người khác. Nếu không yêu cầu đăng ký, hãy bỏ qua email này.`,
    });
    if (!result.accepted?.length) throw Error("Rejected recipient");
  } catch (err) {
    console.error("[SMTP] Lỗi gửi email OTP:", err?.message || err);
    fail(503, "Không gửi được email. Vui lòng thử lại sau.");
  } finally {
    transport.close();
  }
}
export async function verifyGoogleToken(credential) {
  if (!process.env.GOOGLE_CLIENT_ID)
    fail(503, "Chưa cấu hình đăng nhập Google");
  try {
    const ticket = await new OAuth2Client(
      process.env.GOOGLE_CLIENT_ID,
    ).verifyIdToken({
      idToken: credential,
      audience: process.env.GOOGLE_CLIENT_ID,
    });
    const payload = ticket.getPayload();
    if (!payload?.sub || !payload.email || payload.email_verified !== true)
      throw Error();
    return payload;
  } catch {
    fail(401, "Không xác minh được tài khoản Google. Vui lòng đăng nhập lại.");
  }
}
