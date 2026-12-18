import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import mongoose from "mongoose";
import { createServer } from "node:http";

process.env.JWT_SECRET = randomBytes(48).toString("hex");
const { connectDatabase } = await import("../src/infrastructure/mongodb.js");
const database = "chatweb_edit_msg_test_" + Date.now();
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
  const email = `edit_msg_${index}@example.test`;
  const phone = `097700000${index}`;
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
      displayName: `Edit User ${index}`,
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

try {
  const [a, b] = [await createUser(1), await createUser(2)];
  const chat = await request(
    "POST",
    "/conversations",
    { type: "direct", userId: b.user._id },
    a.accessToken,
    201,
  );

  const msg = await request(
    "POST",
    `/conversations/${chat._id}/messages`,
    { content: "Họp nhóm lúc 14h nhé", clientMessageId: "edit-1" },
    a.accessToken,
    201,
  );

  // 1. Other user cannot edit -> 403
  await request(
    "PATCH",
    `/messages/${msg._id}`,
    { content: "Sửa lén" },
    b.accessToken,
    403,
  );

  // 2. Empty content -> 422
  await request(
    "PATCH",
    `/messages/${msg._id}`,
    { content: "   " },
    a.accessToken,
    422,
  );

  // 3. Sender edits within 15m -> 200, updates content + normalizedContent + editHistory
  const edited1 = await request(
    "PATCH",
    `/messages/${msg._id}`,
    { content: "Đổi lịch họp sang 16h chiều" },
    a.accessToken,
  );
  assert.equal(edited1.content, "Đổi lịch họp sang 16h chiều");
  assert.ok(edited1.editedAt);
  assert.equal(edited1.editHistory.length, 1);
  assert.equal(edited1.editHistory[0].content, "Họp nhóm lúc 14h nhé");

  // Search accent-insensitive matches new text, not old text
  const searchNew = await request(
    "GET",
    `/conversations/${chat._id}/messages?q=${encodeURIComponent("doi lich hop")}`,
    null,
    b.accessToken,
  );
  assert.equal(searchNew.length, 1);
  assert.equal(searchNew[0]._id, msg._id);

  // 4. Editing after 15 minutes -> 403
  await Message.collection.updateOne(
    { _id: new mongoose.Types.ObjectId(msg._id) },
    { $set: { createdAt: new Date(Date.now() - 16 * 60 * 1000) } },
  );
  await request(
    "PATCH",
    `/messages/${msg._id}`,
    { content: "Quá hạn 15 phút" },
    a.accessToken,
    403,
  );

  // 5. Editing recalled message -> 409
  const msg2 = await request(
    "POST",
    `/conversations/${chat._id}/messages`,
    { content: "Tin sẽ thu hồi", clientMessageId: "edit-2" },
    a.accessToken,
    201,
  );
  await request(
    "PATCH",
    `/messages/${msg2._id}`,
    { recalled: true },
    a.accessToken,
  );
  await request(
    "PATCH",
    `/messages/${msg2._id}`,
    { content: "Sửa sau thu hồi" },
    a.accessToken,
    409,
  );

  console.log(
    "PASS Slice 8 (Edit Message): sender-only edit, 15m window, editHistory, search re-indexing and recall protection.",
  );
} finally {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  await new Promise((resolve) => io.close(resolve));
}
