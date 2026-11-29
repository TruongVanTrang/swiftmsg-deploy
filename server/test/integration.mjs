import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import mongoose from "mongoose";
import { createServer } from "node:http";
import { io as connectSocket } from "socket.io-client";
process.env.JWT_SECRET = randomBytes(48).toString("hex");
const { connectDatabase } = await import("../src/infrastructure/mongodb.js");
const database = "chatweb_test_" + Date.now();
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
try {
  const users = [];
  for (let i = 1; i <= 4; i++) {
    const email = `integration${i}@example.test`;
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
        displayName: `Integration ${i}`,
        phone: `090000000${i}`,
        email: `integration${i}@example.test`,
        password: "ValidPassword12!",
        confirmPassword: "ValidPassword12!",
        registrationToken: proof.registrationToken,
      },
      null,
      201,
    );
    users.push(
      await request(
        "POST",
        "/auth/sessions",
        { phone: `090000000${i}`, password: "ValidPassword12!" },
        null,
        201,
      ),
    );
  }
  const [a, b, c, d] = users;
  await request("GET", "/conversations", null, null, 401);
  const chat = await request(
    "POST",
    "/conversations",
    { type: "direct", userId: b.user._id },
    a.accessToken,
    201,
  );
  assert.equal(
    (await request("GET", "/conversations", null, a.accessToken))[0].stranger,
    true,
  );
  const socket = connectSocket(base.replace("/api", ""), {
    auth: { token: b.accessToken },
    transports: ["websocket"],
  });
  sockets.push(socket);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(Error("Socket connect timeout")),
      4000,
    );
    socket.once("connect", () => {
      clearTimeout(timer);
      resolve();
    });
    socket.once("connect_error", reject);
  });
  const received = new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(Error("Message event timeout")),
      4000,
    );
    socket.once("message.created", (m) => {
      clearTimeout(timer);
      resolve(m);
    });
  });
  const body = { content: "Hello test", clientMessageId: "test-1" };
  const message = await request(
    "POST",
    `/conversations/${chat._id}/messages`,
    body,
    a.accessToken,
    201,
  );
  assert.equal((await received)._id, message._id);
  const duplicate = await request(
    "POST",
    `/conversations/${chat._id}/messages`,
    body,
    a.accessToken,
    201,
  );
  assert.equal(message._id, duplicate._id);
  await request(
    "GET",
    `/conversations/${chat._id}/messages`,
    null,
    c.accessToken,
    403,
  );
  const friend = await request(
    "POST",
    "/friendships",
    { userId: b.user._id },
    a.accessToken,
    201,
  );
  await request(
    "PATCH",
    `/friendships/${friend._id}`,
    { status: "accepted" },
    b.accessToken,
  );
  assert.equal(
    (await request("GET", "/conversations", null, a.accessToken))[0].stranger,
    false,
  );
  const selfRecallMsg = await request(
    "POST",
    `/conversations/${chat._id}/messages`,
    { content: "Chỉ ẩn phía tôi", clientMessageId: "self-recall-1" },
    a.accessToken,
    201,
  );
  await request(
    "PATCH",
    `/messages/${selfRecallMsg._id}`,
    { scope: "self" },
    a.accessToken,
  );
  const aMessagesAfterSelf = await request(
    "GET",
    `/conversations/${chat._id}/messages`,
    null,
    a.accessToken,
  );
  assert.ok(!aMessagesAfterSelf.some((m) => m._id === selfRecallMsg._id));
  const bMessagesAfterSelf = await request(
    "GET",
    `/conversations/${chat._id}/messages`,
    null,
    b.accessToken,
  );
  assert.ok(bMessagesAfterSelf.some((m) => m._id === selfRecallMsg._id));
  await request(
    "PATCH",
    `/messages/${message._id}`,
    { recalled: true },
    b.accessToken,
    403,
  );
  await request(
    "PATCH",
    `/messages/${message._id}`,
    { recalled: true },
    a.accessToken,
  );
  assert.equal(
    (
      await request(
        "GET",
        `/conversations/${chat._id}/messages`,
        null,
        b.accessToken,
      )
    )[0].content,
    "",
  );
  const friendD = await request(
    "POST",
    "/friendships",
    { userId: d.user._id },
    a.accessToken,
    201,
  );
  await request(
    "PATCH",
    `/friendships/${friendD._id}`,
    { status: "accepted" },
    d.accessToken,
  );
  const group = await request(
    "POST",
    "/conversations",
    {
      type: "group",
      name: "Integration Group",
      groupType: "normal",
      memberIds: [b.user._id, d.user._id],
    },
    a.accessToken,
    201,
  );
  const join = await request(
    "POST",
    `/conversations/${group._id}/join-requests`,
    { candidateId: c.user._id },
    a.accessToken,
    201,
  );
  await request(
    "GET",
    `/conversations/${group._id}/messages`,
    null,
    c.accessToken,
    403,
  );
  await request(
    "PATCH",
    `/join-requests/${join._id}`,
    { status: "approved" },
    a.accessToken,
  );
  await request(
    "GET",
    `/conversations/${group._id}/messages`,
    null,
    c.accessToken,
  );

  const form = new FormData();
  form.append(
    "file",
    new Blob(["integration attachment"], { type: "text/plain" }),
    "check.txt",
  );
  const uploaded = await fetch(
    base + "/attachments?conversationId=" + chat._id,
    {
      method: "POST",
      headers: { Authorization: "Bearer " + a.accessToken },
      body: form,
    },
  );
  assert.equal(uploaded.status, 201);
  const attachment = await uploaded.json();
  const attached = await request(
    "POST",
    "/conversations/" + chat._id + "/messages",
    { attachmentId: attachment._id, clientMessageId: "attachment-1" },
    a.accessToken,
    201,
  );
  assert.equal(
    (
      await fetch(base + "/attachments/" + attachment._id + "/content", {
        headers: { Authorization: "Bearer " + b.accessToken },
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await fetch(base + "/attachments/" + attachment._id + "/content", {
        headers: { Authorization: "Bearer " + c.accessToken },
      })
    ).status,
    403,
  );
  const forwarded = await request(
    "POST",
    "/messages/" + attached._id + "/forwards",
    { conversationId: chat._id, clientMessageId: "forward-file-1" },
    a.accessToken,
    201,
  );
  const forwardedFiles = await request(
    "GET",
    "/messages/" + forwarded._id + "/attachments",
    null,
    b.accessToken,
  );
  assert.equal(forwardedFiles.length, 1);
  const forwardRepeat = await request(
    "POST",
    "/messages/" + attached._id + "/forwards",
    { conversationId: chat._id, clientMessageId: "forward-file-1" },
    a.accessToken,
    201,
  );
  assert.equal(forwardRepeat._id, forwarded._id);
  const { unlink: removeFile } = await import("node:fs/promises");
  await removeFile(
    new URL("../uploads/" + forwardedFiles[0].objectKey, import.meta.url),
  );
  await request(
    "PUT",
    "/messages/" + attached._id + "/pin",
    null,
    b.accessToken,
  );
  assert.equal(
    (
      await request(
        "GET",
        "/conversations/" + chat._id + "/pins",
        null,
        b.accessToken,
      )
    ).length,
    1,
  );
  await request(
    "PATCH",
    "/messages/" + attached._id,
    { recalled: true },
    a.accessToken,
  );
  assert.equal(
    (
      await fetch(base + "/attachments/" + attachment._id + "/content", {
        headers: { Authorization: "Bearer " + b.accessToken },
      })
    ).status,
    410,
  );
  const { unlink } = await import("node:fs/promises");
  await unlink(new URL("../uploads/" + attachment.objectKey, import.meta.url));
  await request("DELETE", "/auth/sessions/current", null, a.accessToken, 204);
  await request("GET", "/users/me", null, a.accessToken, 401);
  console.log(
    "PASS: registration, JWT session, stranger classification, friendship, idempotent send, authorization, recall, group approval, protected files, file forwarding, Socket.IO, logout",
  );
} finally {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  sockets.forEach((s) => s.disconnect());
  await new Promise((resolve) => io.close(resolve));
}
