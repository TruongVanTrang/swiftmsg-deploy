import assert from "node:assert/strict";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { io as connectSocket } from "socket.io-client";
process.env.JWT_SECRET = randomBytes(48).toString("hex");
const { connectDatabase } = await import("../src/infrastructure/mongodb.js");
await connectDatabase(
  `mongodb://127.0.0.1:27018/chatweb_conversations_test_${Date.now()}?replicaSet=rs0&directConnection=true`,
);
const { User, Conversation, ConversationMember } =
  await import("../src/models.js");
const { createApp } = await import("../src/app.js");
const { createRealtime } = await import("../src/realtime/index.js");
const app = createApp(),
  server = createServer(app),
  io = createRealtime(server, app),
  sockets = [];
server.listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/api`;
async function request(method, path, body, token, status = 200) {
  const response = await fetch(base + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = response.status === 204 ? null : await response.json();
  assert.equal(response.status, status, JSON.stringify(data));
  return data;
}
async function open(target, who, status = 201) {
  return request(
    "POST",
    "/conversations",
    { type: "direct", userId: target },
    who,
    status,
  );
}
async function message(id, who, content) {
  return request(
    "POST",
    `/conversations/${id}/messages`,
    { content, clientMessageId: randomBytes(16).toString("hex") },
    who,
    201,
  );
}
try {
  const hash = await bcrypt.hash("ConversationTest1!", 4);
  const users = await User.create(
    ["Thư Phạm", "Trạng Nguyễn", "Đức Anh", "Người ngoài"].map(
      (displayName, i) => ({
        displayName,
        phone: `+8491234570${i}`,
        email: `conversations${i}@example.test`,
        emailVerifiedAt: new Date(),
        passwordHash: hash,
      }),
    ),
    { ordered: true },
  );
  const signed = [];
  for (const u of users)
    signed.push(
      await request(
        "POST",
        "/auth/sessions",
        { phone: u.phone, password: "ConversationTest1!" },
        undefined,
        201,
      ),
    );
  const [a, b, c, d] = signed;
  await request("GET", "/conversations", undefined, undefined, 401);
  const races = await Promise.all(
    [
      [a, b],
      [b, a],
      [a, b],
    ].map(async ([from, to]) => {
      const response = await fetch(base + "/conversations", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + from.accessToken,
        },
        body: JSON.stringify({
          type: "direct",
          userId: to.user._id.toUpperCase(),
        }),
      });
      return { status: response.status, data: await response.json() };
    }),
  );
  assert.equal(
    races.filter((r) => r.status === 201).length,
    1,
    JSON.stringify(races),
  );
  assert.ok(races.every((r) => [200, 201].includes(r.status)));
  assert.equal(new Set(races.map((r) => r.data._id)).size, 1);
  const ab = races[0].data;
  assert.equal(await Conversation.countDocuments({ type: "direct" }), 1);
  assert.equal(
    await ConversationMember.countDocuments({ conversationId: ab._id }),
    2,
  );
  await open(a.user._id, a.accessToken, 422);
  await open("invalid", a.accessToken, 422);
  await open("000000000000000000000000", a.accessToken, 404);
  await request(
    "POST",
    "/conversations",
    { type: "direct", userId: b.user._id, memberIds: [c.user._id] },
    a.accessToken,
    422,
  );
  assert.deepEqual(
    await request("GET", "/conversations", undefined, d.accessToken),
    [],
  );
  const detail = await request(
    "GET",
    `/conversations/${ab._id}`,
    undefined,
    a.accessToken,
  );
  assert.equal(detail.name, "Trạng Nguyễn");
  assert.equal(detail.stranger, true);
  assert.equal(detail.members.length, 2);
  assert.equal(detail.otherUser.email, undefined);
  await request(
    "GET",
    `/conversations/${ab._id}`,
    undefined,
    d.accessToken,
    403,
  );
  const socket = connectSocket(base.replace("/api", ""), {
    auth: { token: b.accessToken },
    transports: ["websocket"],
  });
  sockets.push(socket);
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(Error("Socket timeout")), 5000);
    socket.once("connect", () => {
      clearTimeout(t);
      resolve();
    });
    socket.once("connect_error", reject);
  });
  const event = new Promise((resolve, reject) => {
    const t = setTimeout(
      () => reject(Error("Conversation event missing")),
      5000,
    );
    socket.once("conversation.updated", (data) => {
      clearTimeout(t);
      resolve(data);
    });
  });
  const bc = await open(b.user._id, c.accessToken);
  assert.equal((await event).conversationId, bc._id);
  const ac = await open(c.user._id, a.accessToken);
  await message(ac._id, c.accessToken, "Tin ở chat khác");
  const first = await message(ab._id, a.accessToken, "Tin chưa đọc");
  let rows = await request(
    "GET",
    "/conversations?folder=strangers&unreadOnly=true",
    undefined,
    b.accessToken,
  );
  assert.equal(rows.find((row) => row._id === ab._id).unreadCount, 1);
  assert.equal(
    (await request("GET", `/conversations/${ab._id}`, undefined, a.accessToken))
      .unreadCount,
    0,
  );
  await message(ab._id, b.accessToken, "Trả lời vẫn là người lạ");
  assert.equal(
    (await request("GET", `/conversations/${ab._id}`, undefined, b.accessToken))
      .stranger,
    true,
  );
  const newest = await message(
    ab._id,
    a.accessToken,
    "Tin mới đến sau khi lấy lịch sử",
  );
  await request(
    "PUT",
    `/conversations/${ab._id}/read-position`,
    { lastReadSeq: first.seq },
    b.accessToken,
    204,
  );
  let current = await request(
    "GET",
    `/conversations/${ab._id}`,
    undefined,
    b.accessToken,
  );
  assert.equal(current.unreadCount, 1);
  assert.equal(current.lastReadSeq, first.seq);
  await request(
    "PUT",
    `/conversations/${ab._id}/read-position`,
    { lastReadSeq: 0 },
    b.accessToken,
    204,
  );
  assert.equal(
    (await request("GET", `/conversations/${ab._id}`, undefined, b.accessToken))
      .lastReadSeq,
    first.seq,
  );
  await request(
    "PUT",
    `/conversations/${ab._id}/read-position`,
    { lastReadSeq: newest.seq + 1 },
    b.accessToken,
    422,
  );
  await request(
    "PUT",
    `/conversations/${ab._id}/read-position`,
    { lastReadSeq: "1" },
    b.accessToken,
    422,
  );
  await request(
    "PUT",
    `/conversations/${ab._id}/read-position`,
    { lastReadSeq: newest.seq },
    d.accessToken,
    403,
  );
  rows = await request("GET", "/conversations", undefined, a.accessToken);
  assert.equal(rows[0]._id, ab._id);
  assert.equal(rows[0].lastMessageId.content, newest.content);
  rows = await request(
    "GET",
    "/conversations?folder=strangers&q=" + encodeURIComponent("TRANG NGUYEN"),
    undefined,
    a.accessToken,
  );
  assert.deepEqual(
    rows.map((r) => r._id),
    [ab._id],
  );
  assert.deepEqual(
    await request("GET", "/conversations?q=.*", undefined, a.accessToken),
    [],
  );
  await request(
    "GET",
    "/conversations?unreadOnly=invalid",
    undefined,
    a.accessToken,
    422,
  );
  await request(
    "GET",
    "/conversations?folder=invalid",
    undefined,
    a.accessToken,
    422,
  );
  const friendship = await request(
    "POST",
    "/friendships",
    { userId: b.user._id },
    a.accessToken,
    201,
  );
  await request(
    "PATCH",
    "/friendships/" + friendship._id,
    { status: "accepted" },
    b.accessToken,
  );
  assert.equal(
    (await request("GET", `/conversations/${ab._id}`, undefined, a.accessToken))
      .stranger,
    false,
  );
  assert.equal(
    (await request("GET", `/conversations/${ab._id}`, undefined, b.accessToken))
      .stranger,
    false,
  );
  assert.ok(
    !(
      await request(
        "GET",
        "/conversations?folder=strangers",
        undefined,
        a.accessToken,
      )
    ).some((row) => row._id === ab._id),
  );
  assert.ok(
    (
      await request(
        "GET",
        "/conversations?folder=main&unreadOnly=true",
        undefined,
        b.accessToken,
      )
    ).some((row) => row._id === ab._id),
  );
  await request(
    "PUT",
    `/conversations/${ab._id}/read-position`,
    { lastReadSeq: newest.seq },
    b.accessToken,
    204,
  );
  assert.deepEqual(
    await request(
      "GET",
      "/conversations?folder=main&unreadOnly=true",
      undefined,
      b.accessToken,
    ),
    [],
  );

  const group = await Conversation.create({
    type: "group",
    name: "Nhóm Đồ án",
    createdBy: a.user._id,
  });
  await ConversationMember.create(
    [
      { conversationId: group._id, userId: a.user._id, role: "owner" },
      { conversationId: group._id, userId: b.user._id },
      { conversationId: group._id, userId: c.user._id },
    ],
    { ordered: true },
  );
  assert.ok(
    (
      await request(
        "GET",
        "/conversations?folder=main&q=" + encodeURIComponent("do an"),
        undefined,
        a.accessToken,
      )
    ).some((r) => r._id === String(group._id)),
  );
  assert.ok(
    !(
      await request(
        "GET",
        "/conversations?folder=strangers",
        undefined,
        a.accessToken,
      )
    ).some((r) => r._id === String(group._id)),
  );
  await ConversationMember.updateOne(
    { conversationId: group._id, userId: c.user._id },
    { $set: { status: "left" } },
  );
  assert.ok(
    !(await request("GET", "/conversations", undefined, c.accessToken)).some(
      (r) => r._id === String(group._id),
    ),
  );
  await request(
    "GET",
    "/conversations/" + group._id,
    undefined,
    c.accessToken,
    403,
  );
  const reopened = await open(a.user._id, b.accessToken, 200);
  assert.equal(reopened._id, ab._id);
  assert.equal(
    await ConversationMember.countDocuments({ conversationId: ab._id }),
    2,
  );
  await request(
    "GET",
    "/conversations?q=" + encodeURIComponent("Trạng"),
    undefined,
    d.accessToken,
  ).then((rows) => assert.deepEqual(rows, []));
  console.log(
    "PASS UC15–UC19: concurrent/idempotent direct opening, two-member invariant, scoped lists/details, strangers after reply, friendship reclassification, accent-insensitive search, last-message sorting, unread filters and monotonic read position.",
  );
} finally {
  sockets.forEach((s) => s.disconnect());
  await new Promise((r) => io.close(r));
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
}
