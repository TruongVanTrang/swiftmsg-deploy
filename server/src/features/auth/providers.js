import nodemailer from "nodemailer";
import { OAuth2Client } from "google-auth-library";
import { fail } from "./validation.js";
async function sendViaWebhook({ url, secret, to, subject, text }) {
  const res = await fetch(url, {
    method: "POST",
    redirect: "follow",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ to, subject, text, secret: secret || "" }),
  });
  const body = await res.text().catch(() => "");
  if (!res.ok) {
    throw new Error(`Mail Webhook ${res.status}: ${body.slice(0, 200)}`);
  }
  if (body.trim().startsWith("<")) {
    throw new Error(
      "Mail Webhook trả về HTML (hãy kiểm tra Google Apps Script đã chọn Who has access = Anyone chưa)",
    );
  }
  try {
    const parsed = JSON.parse(body);
    if (parsed && parsed.ok === false) {
      throw new Error(parsed.error || "Mail Webhook trả về ok=false");
    }
  } catch (err) {
    if (err instanceof SyntaxError) return;
    throw err;
  }
}

async function sendViaBrevo({ apiKey, fromEmail, to, subject, text }) {
  const match = fromEmail.match(/^(.*?)<([^>]+)>$/);
  const sender = match
    ? {
        name: match[1].trim().replace(/^["']|["']$/g, "") || "SwiftMsg",
        email: match[2].trim(),
      }
    : { name: "SwiftMsg", email: fromEmail.trim() };

  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "api-key": apiKey,
    },
    body: JSON.stringify({
      sender,
      to: [{ email: to }],
      subject,
      textContent: text,
    }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Brevo API ${res.status}: ${body.slice(0, 200)}`);
  }
}

async function sendViaResend({ apiKey, fromEmail, to, subject, text }) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      from: fromEmail,
      to: [to],
      subject,
      text,
    }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Resend API ${res.status}: ${body.slice(0, 200)}`);
  }
}

export async function sendOtpEmail({ to, code, purpose = "register" }) {
  const {
    MAIL_WEBHOOK_URL,
    MAIL_WEBHOOK_SECRET,
    BREVO_API_KEY,
    RESEND_API_KEY,
    SMTP_HOST,
    SMTP_PORT,
    SMTP_USER,
    SMTP_PASSWORD,
    SMTP_FROM,
    MAIL_FROM,
  } = process.env;
  const fromAddress = SMTP_FROM || MAIL_FROM || SMTP_USER;
  const isReset = purpose === "password-reset";
  const subject = isReset
    ? "Mã đặt lại mật khẩu SwiftMsg"
    : "Mã xác minh đăng ký SwiftMsg";
  const text = isReset
    ? `Mã xác minh đặt lại mật khẩu SwiftMsg của bạn là ${code}. Mã có hiệu lực 5 phút. Không chia sẻ mã này với bất kỳ ai. Nếu bạn không yêu cầu đặt lại mật khẩu, hãy bỏ qua email này.`
    : `Mã xác minh SwiftMsg của bạn là ${code}. Mã có hiệu lực 5 phút. Không chia sẻ mã này với người khác. Nếu không yêu cầu đăng ký, hãy bỏ qua email này.`;

  // Ưu tiên Google Apps Script / HTTP Mail Webhook (cổng 443 HTTPS — miễn phí, không bị Render chặn)
  if (MAIL_WEBHOOK_URL) {
    try {
      await sendViaWebhook({
        url: MAIL_WEBHOOK_URL,
        secret: MAIL_WEBHOOK_SECRET,
        to,
        subject,
        text,
      });
      return;
    } catch (err) {
      console.error("[MailWebhook] Lỗi gửi email OTP:", err?.message || err);
      fail(503, "Không gửi được email. Vui lòng thử lại sau.");
    }
  }

  // Ưu tiên HTTP Email API (cổng 443 HTTPS — không bị chặn trên Render Free)
  if (BREVO_API_KEY) {
    if (!fromAddress)
      fail(503, "Chưa cấu hình SMTP_FROM cho Brevo Email.");
    try {
      await sendViaBrevo({
        apiKey: BREVO_API_KEY,
        fromEmail: fromAddress,
        to,
        subject,
        text,
      });
      return;
    } catch (err) {
      console.error("[Brevo] Lỗi gửi email OTP:", err?.message || err);
      fail(503, "Không gửi được email. Vui lòng thử lại sau.");
    }
  }

  if (RESEND_API_KEY) {
    if (!fromAddress)
      fail(503, "Chưa cấu hình SMTP_FROM cho Resend Email.");
    try {
      await sendViaResend({
        apiKey: RESEND_API_KEY,
        fromEmail: fromAddress,
        to,
        subject,
        text,
      });
      return;
    } catch (err) {
      console.error("[Resend] Lỗi gửi email OTP:", err?.message || err);
      fail(503, "Không gửi được email. Vui lòng thử lại sau.");
    }
  }

  // Fallback SMTP (chạy local / VPS có mở cổng 587/465)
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
  try {
    const result = await transport.sendMail({
      from: fromAddress,
      to,
      subject,
      text,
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
