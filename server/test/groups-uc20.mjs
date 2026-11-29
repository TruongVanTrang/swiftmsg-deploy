import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import mongoose from "mongoose";
import { createServer } from "node:http";
import { io as connectSocket } from "socket.io-client";

process.env.JWT_SECRET = randomBytes(48).toString("hex");
const { connectDatabase } = await import("../src/infrastructure/mongodb.js");
const database = "chatweb_groups_uc20_test_" + Date.now();
await connectDatabase(
  `mongodb://127.0.0.1:27018/${database}?replicaSet=rs0&directConnection=true`,
);

const { createApp } = await import("../src/app.js");
const { createAuthRouter } =
  await import("../src/features/auth/auth.routes.js");
const delivered = new Map();
const app = createApp({
  authRouter: createAuthRouter({
    sendEmail: async ({ to, code }) => delivered.set(to, code),
  }),
});
const { createRealtime } = await import("../src/realtime/index.js");
const server = createServer(app);
const io = createRealtime(server, app);
const sockets = [];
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
  const email = `uc20_user${index}@example.test`;
  const phone = `091100000${index}`;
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
      displayName: `UC20 User ${index}`,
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

async function befriend(u1, u2) {
  const f = await request(
    "POST",
    "/friendships",
    { userId: u2.user._id },
    u1.accessToken,
    201,
  );
  await request(
    "PATCH",
    `/friendships/${f._id}`,
    { status: "accepted" },
    u2.accessToken,
  );
}

try {
  const [a, b, c, stranger] = [
    await createUser(1),
    await createUser(2),
    await createUser(3),
    await createUser(4),
  ];

  await befriend(a, b);
  await befriend(a, c);

  // 1. Direct chat must reject aiEnabled
  await request(
    "POST",
    "/conversations",
    { type: "direct", userId: b.user._id, aiEnabled: true },
    a.accessToken,
    422,
  );

  // 2. Reject missing or < 2 friends
  await request(
    "POST",
    "/conversations",
    { type: "group", name: "Thiếu thành viên" },
    a.accessToken,
    422,
  );
  await request(
    "POST",
    "/conversations",
    { type: "group", name: "Chỉ 2 người", memberIds: [b.user._id] },
    a.accessToken,
    422,
  );

  // 3. Reject duplicate / self IDs reducing total below 3
  await request(
    "POST",
    "/conversations",
    {
      type: "group",
      name: "Trùng ID",
      memberIds: [b.user._id, b.user._id, a.user._id],
    },
    a.accessToken,
    422,
  );

  // 4. Reject non-friend member
  await request(
    "POST",
    "/conversations",
    {
      type: "group",
      name: "Có người lạ",
      memberIds: [b.user._id, stranger.user._id],
    },
    a.accessToken,
    403,
  );

  // 5. Reject invalid groupType
  await request(
    "POST",
    "/conversations",
    {
      type: "group",
      name: "Sai loại nhóm",
      groupType: "super_ai",
      memberIds: [b.user._id, c.user._id],
    },
    a.accessToken,
    422,
  );

  // 6. Create normal group (3 members)
  const normalGroup = await request(
    "POST",
    "/conversations",
    {
      type: "group",
      name: "Nhóm Thường UC20",
      groupType: "normal",
      memberIds: [b.user._id, c.user._id],
    },
    a.accessToken,
    201,
  );
  assert.equal(normalGroup.aiEnabled, false);
  assert.equal(normalGroup.aiEnabledAt, undefined);

  const normalDetail = await request(
    "GET",
    `/conversations/${normalGroup._id}`,
    null,
    b.accessToken,
  );
  assert.equal(normalDetail.members.length, 3);
  assert.equal(normalDetail.aiEnabled, false);
  assert.equal(
    normalDetail.members.find((m) => m.userId._id === a.user._id).role,
    "owner",
  );
  assert.equal(
    normalDetail.members.find((m) => m.userId._id === b.user._id).role,
    "member",
  );

  // 7. Create AI group + verify realtime notification to member
  const socketB = connectSocket(base.replace("/api", ""), {
    auth: { token: b.accessToken },
    transports: ["websocket"],
  });
  sockets.push(socketB);
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(Error("Socket connect timeout")), 4000);
    socketB.once("connect", () => {
      clearTimeout(t);
      resolve();
    });
    socketB.once("connect_error", reject);
  });

  const notified = new Promise((resolve, reject) => {
    const t = setTimeout(
      () => reject(Error("conversation.updated timeout")),
      4000,
    );
    socketB.once("conversation.updated", (payload) => {
      clearTimeout(t);
      resolve(payload);
    });
  });

  const aiGroup = await request(
    "POST",
    "/conversations",
    {
      type: "group",
      name: "Nhóm AI Đồ Án",
      groupType: "ai",
      memberIds: [b.user._id, c.user._id],
    },
    a.accessToken,
    201,
  );
  assert.equal(aiGroup.aiEnabled, true);
  assert.ok(aiGroup.aiEnabledAt);

  const eventPayload = await notified;
  assert.equal(eventPayload.conversationId, aiGroup._id);

  const listC = await request("GET", "/conversations", null, c.accessToken);
  const foundAi = listC.find((item) => item._id === aiGroup._id);
  assert.ok(foundAi);
  assert.equal(foundAi.aiEnabled, true);
  assert.equal(foundAi.members.length, 3);

  console.log(
    "PASS UC20: minimum 3 members, friend-only initial members, normal/AI group types, owner/member roles and realtime sync.",
  );
} finally {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  sockets.forEach((s) => s.disconnect());
  await new Promise((resolve) => io.close(resolve));
}
