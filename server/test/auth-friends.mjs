import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { unlink } from "node:fs/promises";
import mongoose from "mongoose";
import sharp from "sharp";
process.env.JWT_SECRET = randomBytes(48).toString("hex");
process.env.GOOGLE_CLIENT_ID = "integration-client";
const { connectDatabase } = await import("../src/infrastructure/mongodb.js");
await connectDatabase(
  `mongodb://127.0.0.1:27018/chatweb_auth_test_${Date.now()}?replicaSet=rs0&directConnection=true`,
);
const { User, EmailVerification, Attachment, OAuthIdentity } =
  await import("../src/models.js");
const { createApp } = await import("../src/app.js");
const { createAuthRouter } =
  await import("../src/features/auth/auth.routes.js");
const mail = new Map();
let googlePayload;
const app = createApp({
  authRouter: createAuthRouter({
    sendEmail: async ({ to, code }) => mail.set(to, code),
    verifyGoogle: async (credential) => {
      if (credential !== "valid-test-credential")
        throw Object.assign(Error("Invalid token"), { statusCode: 401 });
      return googlePayload;
    },
  }),
});
app.set("io", { to: () => ({ emit() {} }), fetchSockets: async () => [] });
const server = createServer(app);
server.listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/api`;
async function request(method, path, body, status = 200, token, cookie) {
  const response = await fetch(base + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = response.status === 204 ? null : await response.json();
  assert.equal(response.status, status, JSON.stringify(data));
  return { data, cookie: response.headers.get("set-cookie")?.split(";")[0] };
}
async function verify(email) {
  const { data: c } = await request(
    "POST",
    "/auth/email-verifications",
    { email },
    201,
  );
  assert.match(mail.get(email), /^\d{6}$/);
  const { data: p } = await request(
    "POST",
    `/auth/email-verifications/${c.verificationId}/confirmations`,
    { email, code: mail.get(email) },
    201,
  );
  return p.registrationToken;
}
async function register(email, phone, name) {
  const registrationToken = await verify(email);
  const body = {
    email,
    phone,
    displayName: name,
    password: "StrongPassword1!",
    confirmPassword: "StrongPassword1!",
    registrationToken,
  };
  await request("POST", "/auth/registrations", body, 201);
  return body;
}
try {
  const email = "auth1@example.test";
  const body = {
    email,
    phone: "0912345601",
    displayName: "Thư kiểm thử",
    password: "StrongPassword1!",
    confirmPassword: "StrongPassword1!",
  };
  await request("POST", "/auth/registrations", body, 422);
  assert.equal(await User.countDocuments(), 0);
  await request("POST", "/auth/email-verifications", { email: "invalid" }, 422);
  const { data: challenge } = await request(
    "POST",
    "/auth/email-verifications",
    { email },
    201,
  );
  assert.equal(await User.countDocuments(), 0);
  assert.equal("code" in challenge, false);
  await request("POST", "/auth/email-verifications", { email }, 429);
  const wrong = mail.get(email) === "000000" ? "999999" : "000000";
  await request(
    "POST",
    `/auth/email-verifications/${challenge.verificationId}/confirmations`,
    { email, code: wrong },
    422,
  );
  const { data: proof } = await request(
    "POST",
    `/auth/email-verifications/${challenge.verificationId}/confirmations`,
    { email, code: mail.get(email) },
    201,
  );
  await request(
    "POST",
    "/auth/registrations",
    {
      ...body,
      registrationToken: proof.registrationToken,
      password: "weak",
      confirmPassword: "weak",
    },
    422,
  );
  await request(
    "POST",
    "/auth/registrations",
    { ...body, registrationToken: proof.registrationToken, phone: "123" },
    422,
  );
  await request(
    "POST",
    "/auth/registrations",
    {
      ...body,
      registrationToken: proof.registrationToken,
      confirmPassword: "OtherPassword1!",
    },
    422,
  );
  await request(
    "POST",
    "/auth/registrations",
    {
      ...body,
      email: "other@example.test",
      registrationToken: proof.registrationToken,
    },
    422,
  );
  await request(
    "POST",
    "/auth/registrations",
    { ...body, registrationToken: proof.registrationToken },
    201,
  );
  await request(
    "POST",
    "/auth/registrations",
    {
      ...body,
      phone: "0912345699",
      registrationToken: proof.registrationToken,
    },
    422,
  );

  const expiredEmail = "expired@example.test";
  const { data: expired } = await request(
    "POST",
    "/auth/email-verifications",
    { email: expiredEmail },
    201,
  );
  await EmailVerification.updateOne(
    { _id: expired.verificationId },
    { $set: { codeExpiresAt: new Date(0) } },
  );
  await request(
    "POST",
    "/auth/email-verifications/" + expired.verificationId + "/confirmations",
    { email: expiredEmail, code: mail.get(expiredEmail) },
    422,
  );
  const lockedEmail = "locked@example.test";
  const { data: locked } = await request(
    "POST",
    "/auth/email-verifications",
    { email: lockedEmail },
    201,
  );
  const wrongCode = mail.get(lockedEmail) === "000000" ? "999999" : "000000";
  for (let i = 0; i < 5; i++)
    await request(
      "POST",
      "/auth/email-verifications/" + locked.verificationId + "/confirmations",
      { email: lockedEmail, code: wrongCode },
      422,
    );
  await request(
    "POST",
    "/auth/email-verifications/" + locked.verificationId + "/confirmations",
    { email: lockedEmail, code: mail.get(lockedEmail) },
    422,
  );
  const { data: a, cookie } = await request(
    "POST",
    "/auth/sessions",
    { phone: body.phone, password: body.password },
    201,
  );
  await request(
    "POST",
    "/auth/sessions",
    { phone: body.phone, password: "WrongPassword1!" },
    401,
  );
  const { data: refreshed, cookie: newCookie } = await request(
    "POST",
    "/auth/tokens",
    {},
    200,
    undefined,
    cookie,
  );
  await request("POST", "/auth/tokens", {}, 401, undefined, cookie);
  assert.ok(newCookie && refreshed.accessToken);
  const aToken = refreshed.accessToken;
  const { data: updated } = await request(
    "PATCH",
    "/users/me",
    { displayName: "Tên mới", notificationsEnabled: false },
    200,
    aToken,
  );
  assert.equal(updated.settings.notificationsEnabled, false);
  assert.equal("passwordHash" in updated, false);
  await request("PATCH", "/users/me", { phone: "0912345699" }, 422, aToken);
  await request(
    "PATCH",
    "/users/me",
    { displayName: " ", notificationsEnabled: "false" },
    422,
    aToken,
  );
  const invalidAvatar = new FormData();
  invalidAvatar.append(
    "file",
    new Blob(["not an image"], { type: "image/png" }),
    "fake.png",
  );
  assert.equal(
    (
      await fetch(base + "/users/me/avatar", {
        method: "POST",
        headers: { Authorization: "Bearer " + aToken },
        body: invalidAvatar,
      })
    ).status,
    422,
  );
  const png = await sharp({
    create: { width: 20, height: 20, channels: 3, background: "#0866d9" },
  })
    .png()
    .toBuffer();
  const avatarForm = new FormData();
  avatarForm.append(
    "file",
    new Blob([png], { type: "image/png" }),
    "avatar.png",
  );
  const avatarResponse = await fetch(base + "/users/me/avatar", {
    method: "POST",
    headers: { Authorization: "Bearer " + aToken },
    body: avatarForm,
  });
  assert.equal(avatarResponse.status, 201);
  assert.ok((await avatarResponse.json()).avatarKey);
  await register("auth2@example.test", "0912345602", "Trạng kiểm thử");
  await register("auth3@example.test", "0912345603", "Người thứ ba");
  const { data: b } = await request(
    "POST",
    "/auth/sessions",
    { phone: "0912345602", password: "StrongPassword1!" },
    201,
  );
  const { data: c } = await request(
    "POST",
    "/auth/sessions",
    { phone: "0912345603", password: "StrongPassword1!" },
    201,
  );
  const { data: lookup } = await request(
    "GET",
    "/users/phone-lookup?phone=0912345602",
    undefined,
    200,
    aToken,
  );
  assert.equal(lookup.displayName, "Trạng kiểm thử");
  assert.equal(lookup.phone, "+84912345602");
  assert.equal("email" in lookup, false);
  assert.equal("passwordHash" in lookup, false);
  await request("GET", "/users/phone-lookup?phone=123", undefined, 422, aToken);
  await request("GET", "/users/phone-lookup?phone=0912345602", undefined, 401);
  await request("POST", "/friendships", { userId: a.user._id }, 422, aToken);
  const { data: invite } = await request(
    "POST",
    "/friendships",
    { userId: b.user._id },
    201,
    aToken,
  );
  await request("POST", "/friendships", { userId: b.user._id }, 409, aToken);
  await request(
    "PATCH",
    "/friendships/" + invite._id,
    { status: "accepted" },
    409,
    aToken,
  );
  await request(
    "PATCH",
    "/friendships/" + invite._id,
    { status: "accepted" },
    409,
    c.accessToken,
  );
  await request(
    "PATCH",
    "/friendships/" + invite._id,
    { status: "accepted" },
    200,
    b.accessToken,
  );
  await request(
    "PATCH",
    "/friendships/" + invite._id,
    { status: "rejected" },
    409,
    b.accessToken,
  );
  const { data: second } = await request(
    "POST",
    "/friendships",
    { userId: c.user._id },
    201,
    aToken,
  );
  await request(
    "PATCH",
    "/friendships/" + second._id,
    { status: "cancelled" },
    200,
    aToken,
  );
  const { data: third } = await request(
    "POST",
    "/friendships",
    { userId: c.user._id },
    201,
    aToken,
  );
  await request(
    "PATCH",
    "/friendships/" + third._id,
    { status: "rejected" },
    200,
    c.accessToken,
  );
  const { data: cfg, cookie: nonceCookie } = await request(
    "GET",
    "/auth/google-configuration",
  );
  googlePayload = {
    sub: "google-integration-unique",
    email: "integration.google@gmail.com",
    email_verified: true,
    name: "Google User",
    nonce: cfg.nonce,
  };
  await request(
    "POST",
    "/auth/google-sessions",
    { credential: "valid-test-credential" },
    401,
    undefined,
    "googleNonce=incorrect",
  );
  const { data: onboard } = await request(
    "POST",
    "/auth/google-sessions",
    { credential: "valid-test-credential" },
    202,
    undefined,
    nonceCookie,
  );
  assert.equal(onboard.requiresEmailOtp, true);
  const { data: gChallenge } = await request(
    "POST",
    "/auth/email-verifications",
    { email: onboard.email },
    201,
  );
  const { data: gProof } = await request(
    "POST",
    `/auth/email-verifications/${gChallenge.verificationId}/confirmations`,
    { email: onboard.email, code: delivered.get(onboard.email) },
    201,
  );
  const { data: googleSession } = await request(
    "POST",
    "/auth/google-registrations",
    {
      onboardingToken: onboard.onboardingToken,
      registrationToken: gProof.registrationToken,
      phone: "0912345604",
      displayName: "Google User",
      password: "StrongPassword1!",
      confirmPassword: "StrongPassword1!",
    },
    201,
  );
  assert.ok(googleSession.accessToken);
  assert.equal(await OAuthIdentity.countDocuments(), 1);
  assert.ok(
    await User.findById(googleSession.user._id)
      .select("+passwordHash")
      .then((u) => u.passwordHash),
  );
  await request(
    "POST",
    "/auth/sessions",
    { phone: "0912345604", password: "StrongPassword1!" },
    201,
  );
  const { data: cfg2, cookie: nonce2 } = await request(
    "GET",
    "/auth/google-configuration",
  );
  googlePayload = {
    sub: "existing-email-google",
    email: body.email,
    email_verified: true,
    nonce: cfg2.nonce,
  };
  const { data: autoLinked } = await request(
    "POST",
    "/auth/google-sessions",
    { credential: "valid-test-credential" },
    201,
    undefined,
    nonce2,
  );
  assert.equal(autoLinked.user.email, body.email);
  assert.ok(autoLinked.accessToken);
  assert.equal(await OAuthIdentity.countDocuments(), 2);
  const { data: cfg3, cookie: nonce3 } = await request(
    "GET",
    "/auth/google-configuration",
  );
  googlePayload = {
    sub: "manual-link-google-b",
    email: b.user.email,
    email_verified: true,
    nonce: cfg3.nonce,
  };
  await request(
    "POST",
    "/auth/google-identities",
    { credential: "valid-test-credential" },
    201,
    b.accessToken,
    nonce3,
  );
  assert.equal(await OAuthIdentity.countDocuments(), 3);
  await request("DELETE", "/auth/sessions/current", undefined, 204, aToken);
  await request("GET", "/users/me", undefined, 401, aToken);
  console.log(
    "PASS UC01–UC14: OTP gate, validation, one-use proof, JWT/refresh/logout, profile, decoded avatar, settings, exact phone lookup, friendship transitions and Google onboarding/link contracts. External providers are injected only in tests.",
  );
} finally {
  for (const file of await Attachment.find({ purpose: "avatar" }))
    await unlink(
      new URL("../uploads/" + file.objectKey, import.meta.url),
    ).catch(() => {});
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  await new Promise((r) => server.close(r));
}
