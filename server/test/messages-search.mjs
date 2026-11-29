import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import mongoose from "mongoose";
import { createServer } from "node:http";
import { unlink } from "node:fs/promises";

process.env.JWT_SECRET = randomBytes(48).toString("hex");
const { connectDatabase } = await import("../src/infrastructure/mongodb.js");
const database = "chatweb_message_search_test_" + Date.now();
await connectDatabase(
  `mongodb://127.0.0.1:27018/${database}?replicaSet=rs0&directConnection=true`,
);

const { createApp } = await import("../src/app.js");
const { createAuthRouter } =
  await import("../src/features/auth/auth.routes.js");
const { createRealtime } = await import("../src/realtime/index.js");
const { Message } = await import("../src/models.js");

const delivered = new Map();
const app = createApp({
  authRouter: createAuthRouter({
    sendEmail: async ({ to, code }) => delivered.set(to, code),
  }),
});
const server = createServer(app);
const io = createRealtime(server, app);
server.listen(0, "127.0.0.1");
await new Promise((resolve) => server.once("listening", resolve));
const base = `http://127.0.0.1:${server.address().port}/api`;

async function request(method, path, body, token, status = 200) {
  const r = await fetch(base + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = r.status === 204 ? null : await r.json();
  assert.equal(r.status, status, JSON.stringify(data));
  return data;
}

async function createUser(index) {
  const email = `search_user${index}@example.test`;
  const phone = `092200000${index}`;
  const challenge = await request(
    "POST",
    "/auth/email-verifications",
    { email },
    null,
    201,
  );
  const proof = await request(
    "POST",
    `/auth/email-verifications/${challenge.verificationId}/confirmations`,
    { email, code: delivered.get(email) },
    null,
    201,
  );
  await request(
    "POST",
    "/auth/registrations",
    {
      displayName: `Search User ${index}`,
      phone,
      email,
      password: "ValidPassword12!",
      confirmPassword: "ValidPassword12!",
      registrationToken: proof.registrationToken,
    },
    null,
    201,
  );
  return request(
    "POST",
    "/auth/sessions",
    { phone, password: "ValidPassword12!" },
    null,
    201,
  );
}

let uploadedObjectKey = null;

try {
  const [a, b, outsider] = [
    await createUser(1),
    await createUser(2),
    await createUser(3),
  ];

  const chatAB = await request(
    "POST",
    "/conversations",
    { type: "direct", userId: b.user._id },
    a.accessToken,
    201,
  );
  const chatAC = await request(
    "POST",
    "/conversations",
    { type: "direct", userId: outsider.user._id },
    a.accessToken,
    201,
  );

  // Send Vietnamese messages
  const m1 = await request(
    "POST",
    `/conversations/${chatAB._id}/messages`,
    {
      content: "Chiều nay họp nhóm đồ án Cơ sở dữ liệu lúc 15h nhé!",
      clientMessageId: "search-m1",
    },
    a.accessToken,
    201,
  );
  const m2 = await request(
    "POST",
    `/conversations/${chatAB._id}/messages`,
    {
      content: "Đã chốt đề tài web chat (phiên bản 2.0).",
      clientMessageId: "search-m2",
    },
    b.accessToken,
    201,
  );
  const mRecalled = await request(
    "POST",
    `/conversations/${chatAB._id}/messages`,
    {
      content: "Tin nhắn họp nhóm sẽ bị thu hồi",
      clientMessageId: "search-m3",
    },
    a.accessToken,
    201,
  );
  await request(
    "PATCH",
    `/messages/${mRecalled._id}`,
    { recalled: true },
    a.accessToken,
  );

  // Message in another conversation must NOT leak
  await request(
    "POST",
    `/conversations/${chatAC._id}/messages`,
    {
      content: "Họp nhóm bí mật ở hội thoại khác",
      clientMessageId: "search-other",
    },
    a.accessToken,
    201,
  );

  // Legacy message without normalizedContent field (backward compatibility)
  await Message.updateOne(
    { _id: m2._id },
    { $unset: { normalizedContent: 1 } },
  );

  // Attachment with Vietnamese filename
  const form = new FormData();
  form.append(
    "file",
    new Blob(["noi dung bao cao"], { type: "text/plain" }),
    "Báo cáo Đồ án.txt",
  );
  const uploadRes = await fetch(
    base + "/attachments?conversationId=" + chatAB._id,
    {
      method: "POST",
      headers: { Authorization: "Bearer " + a.accessToken },
      body: form,
    },
  );
  assert.equal(uploadRes.status, 201);
  const attachment = await uploadRes.json();
  uploadedObjectKey = attachment.objectKey;
  const mFile = await request(
    "POST",
    `/conversations/${chatAB._id}/messages`,
    { attachmentId: attachment._id, clientMessageId: "search-file-1" },
    a.accessToken,
    201,
  );

  // 1. Accent-insensitive search ("hop nhom" -> m1 only, excludes recalled & other chat)
  const r1 = await request(
    "GET",
    `/conversations/${chatAB._id}/messages?q=${encodeURIComponent("hop nhom")}`,
    null,
    b.accessToken,
  );
  assert.equal(r1.length, 1);
  assert.equal(r1[0]._id, m1._id);

  // 2. Uppercase + Vietnamese diacritics + đ/d normalization ("ĐỒ ÁN" -> m1 + mFile)
  const r2 = await request(
    "GET",
    `/conversations/${chatAB._id}/messages?q=${encodeURIComponent("ĐỒ ÁN")}`,
    null,
    a.accessToken,
  );
  assert.deepEqual(
    r2.map((m) => m._id),
    [m1._id, mFile._id],
  );

  // 3. Backward compatibility on legacy message without normalizedContent ("da chot de tai")
  const r3 = await request(
    "GET",
    `/conversations/${chatAB._id}/messages?q=${encodeURIComponent("da chot de tai")}`,
    null,
    a.accessToken,
  );
  assert.equal(r3.length, 1);
  assert.equal(r3[0]._id, m2._id);

  // 4. Regex metacharacters treated literally (no ReDoS / wildcard matching)
  const rWildcard = await request(
    "GET",
    `/conversations/${chatAB._id}/messages?q=${encodeURIComponent(".*")}`,
    null,
    a.accessToken,
  );
  assert.equal(rWildcard.length, 0);

  const rParen = await request(
    "GET",
    `/conversations/${chatAB._id}/messages?q=${encodeURIComponent("(phien ban 2.0)")}`,
    null,
    a.accessToken,
  );
  assert.equal(rParen.length, 1);
  assert.equal(rParen[0]._id, m2._id);

  // 5. Query > 100 chars rejected with 422
  await request(
    "GET",
    `/conversations/${chatAB._id}/messages?q=${"a".repeat(101)}`,
    null,
    a.accessToken,
    422,
  );

  // 6. Outsider gets 403
  await request(
    "GET",
    `/conversations/${chatAB._id}/messages?q=hop`,
    null,
    outsider.accessToken,
    403,
  );

  console.log(
    "PASS Vietnamese message search: accent-insensitive, d/đ, filename, legacy fallback, literal regex safety, recalled exclusion and access control.",
  );
} finally {
  if (uploadedObjectKey) {
    await unlink(
      new URL("../uploads/" + uploadedObjectKey, import.meta.url),
    ).catch(() => {});
  }
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  await new Promise((resolve) => io.close(resolve));
}
