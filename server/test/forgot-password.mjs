import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import mongoose from "mongoose";
import { createServer } from "node:http";

process.env.JWT_SECRET = randomBytes(48).toString("hex");
const { connectDatabase } = await import("../src/infrastructure/mongodb.js");
const database = "chatweb_forgot_pw_test_" + Date.now();
await connectDatabase(
  `mongodb://127.0.0.1:27018/${database}?replicaSet=rs0&directConnection=true`,
);

const { createApp } = await import("../src/app.js");
const { createAuthRouter } = await import(
  "../src/features/auth/auth.routes.js"
);
const { createRealtime } = await import("../src/realtime/index.js");

const delivered = new Map();
const app = createApp({
  authRouter: createAuthRouter({
    sendEmail: async ({ to, code, purpose }) =>
      delivered.set(`${purpose || "register"}:${to}`, code),
  }),
});
const server = createServer(app);
const io = createRealtime(server, app);
server.listen(0, "127.0.0.1");
await new Promise((resolve) => server.once("listening", resolve));
const base = `http://127.0.0.1:${server.address().port}/api`;

async function request(method, path, body, { token, cookie } = {}, status = 200) {
  const r = await fetch(base + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = r.status === 204 ? null : await r.json();
  assert.equal(r.status, status, JSON.stringify(data));
  return { data, setCookie: r.headers.get("set-cookie") };
}

try {
  // 1. Đăng ký tài khoản gốc
  const email = "forgot_user@example.test";
  const phone = "0966123456";
  const oldPassword = "OldPassword12!";
  const newPassword = "NewPassword99@";

  const ch = await request(
    "POST",
    "/auth/email-verifications",
    { email },
    {},
    201,
  );
  const pr = await request(
    "POST",
    `/auth/email-verifications/${ch.data.verificationId}/confirmations`,
    { email, code: delivered.get(`register:${email}`) },
    {},
    201,
  );
  await request(
    "POST",
    "/auth/registrations",
    {
      displayName: "Người Dùng Quên MK",
      phone,
      email,
      password: oldPassword,
      confirmPassword: oldPassword,
      registrationToken: pr.data.registrationToken,
    },
    {},
    201,
  );

  // Đăng nhập bằng mật khẩu cũ để lấy phiên đang hoạt động
  const oldSession = await request(
    "POST",
    "/auth/sessions",
    { phone, password: oldPassword },
    {},
    201,
  );
  const oldRefreshCookie = oldSession.setCookie?.split(";")[0];
  assert.ok(oldRefreshCookie?.startsWith("refreshToken="));

  // 2. Tài khoản không tồn tại -> 404
  await request(
    "POST",
    "/auth/password-resets",
    { identifier: "0999999999" },
    {},
    404,
  );

  // 3. Yêu cầu OTP bằng Số điện thoại -> 201 + maskedEmail
  const resetReq = await request(
    "POST",
    "/auth/password-resets",
    { identifier: phone },
    {},
    201,
  );
  assert.ok(resetReq.data.resetId);
  assert.equal(resetReq.data.maskedEmail, "fo***@example.test");
  const resetCode = delivered.get(`password-reset:${email}`);
  assert.match(resetCode, /^\d{6}$/);

  // 4. Cooldown 60s -> gửi lại ngay lập tức bị 429
  await request(
    "POST",
    "/auth/password-resets",
    { identifier: email },
    {},
    429,
  );

  // 5. Sai mã OTP -> 422
  const wrongCode = resetCode === "000000" ? "111111" : "000000";
  await request(
    "POST",
    `/auth/password-resets/${resetReq.data.resetId}/confirmations`,
    { code: wrongCode },
    {},
    422,
  );

  // 6. Đúng mã OTP -> nhận resetToken
  const confirmed = await request(
    "POST",
    `/auth/password-resets/${resetReq.data.resetId}/confirmations`,
    { code: resetCode },
    {},
    201,
  );
  assert.equal(confirmed.data.resetToken.length, 96);

  // 7. Mật khẩu yếu / không khớp -> 422
  await request(
    "POST",
    `/auth/password-resets/${resetReq.data.resetId}/completions`,
    {
      resetToken: confirmed.data.resetToken,
      password: "weak",
      confirmPassword: "weak",
    },
    {},
    422,
  );
  await request(
    "POST",
    `/auth/password-resets/${resetReq.data.resetId}/completions`,
    {
      resetToken: confirmed.data.resetToken,
      password: newPassword,
      confirmPassword: "Mismatch99@",
    },
    {},
    422,
  );

  // 8. Hoàn tất đặt lại mật khẩu -> 200
  await request(
    "POST",
    `/auth/password-resets/${resetReq.data.resetId}/completions`,
    {
      resetToken: confirmed.data.resetToken,
      password: newPassword,
      confirmPassword: newPassword,
    },
    {},
    200,
  );

  // 9. Không thể tái sử dụng resetToken lần 2 -> 422
  await request(
    "POST",
    `/auth/password-resets/${resetReq.data.resetId}/completions`,
    {
      resetToken: confirmed.data.resetToken,
      password: "AnotherPassword1!",
      confirmPassword: "AnotherPassword1!",
    },
    {},
    422,
  );

  // 10. Phiên cũ và refresh token cũ đã bị thu hồi -> 401
  await request(
    "GET",
    "/users/me",
    null,
    { token: oldSession.data.accessToken },
    401,
  );
  await request(
    "POST",
    "/auth/tokens",
    {},
    { cookie: oldRefreshCookie },
    401,
  );

  // 11. Mật khẩu cũ không đăng nhập được (401), mật khẩu mới đăng nhập thành công (201)
  await request(
    "POST",
    "/auth/sessions",
    { phone, password: oldPassword },
    {},
    401,
  );
  const newLogin = await request(
    "POST",
    "/auth/sessions",
    { phone, password: newPassword },
    {},
    201,
  );
  assert.ok(newLogin.data.accessToken);

  console.log(
    "PASS Forgot Password: phone/email lookup, maskedEmail, OTP cooldown & validation, one-use resetToken, old session revocation, new password login.",
  );
} finally {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  await new Promise((resolve) => io.close(resolve));
}
