import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import mongoose from "mongoose";
import { createServer } from "node:http";
import { io as connectSocket } from "socket.io-client";

process.env.JWT_SECRET = randomBytes(48).toString("hex");
const { connectDatabase } = await import("../src/infrastructure/mongodb.js");
const database = "chatweb_zalo_ux_test_" + Date.now();
await connectDatabase(
  `mongodb://127.0.0.1:27018/${database}?replicaSet=rs0&directConnection=true`,
);

const { extractDocumentText } = await import(
  "../src/features/ai/document-indexer.service.js"
);
const { createApp } = await import("../src/app.js");
const { createAuthRouter } = await import(
  "../src/features/auth/auth.routes.js"
);
const { createRealtime } = await import("../src/realtime/index.js");

const delivered = new Map();
const app = createApp({
  authRouter: createAuthRouter({
    sendEmail: async ({ to, code }) => delivered.set(to, code),
  }),
});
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

async function createUser(idx) {
  const email = `zaloux_${idx}@example.test`;
  const phone = `095500000${idx}`;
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
      displayName: `Zalo User ${idx}`,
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
  const [a, b, c] = [
    await createUser(1),
    await createUser(2),
    await createUser(3),
  ];
  await befriend(a, b);
  await befriend(a, c);

  // 1. Direct & Group chats
  const directAB = await request(
    "POST",
    "/conversations",
    { type: "direct", userId: b.user._id },
    a.accessToken,
    201,
  );
  const aiGroup = await request(
    "POST",
    "/conversations",
    {
      type: "group",
      name: "Nhóm Sản Phẩm AI",
      groupType: "ai",
      memberIds: [b.user._id, c.user._id],
    },
    a.accessToken,
    201,
  );

  // 2. Mentions & Links
  const msg = await request(
    "POST",
    `/conversations/${aiGroup._id}/messages`,
    {
      content: "Chào @Zalo User 2 xem tài liệu tại https://example.com/docs/spec nhé!",
      mentions: [b.user._id],
      clientMessageId: "zalo-msg-1",
    },
    a.accessToken,
    201,
  );
  assert.deepEqual(msg.mentions, [b.user._id]);

  const links = await request(
    "GET",
    `/conversations/${aiGroup._id}/links`,
    null,
    b.accessToken,
  );
  assert.equal(links.length, 1);
  assert.equal(links[0].url, "https://example.com/docs/spec");
  assert.equal(links[0].host, "example.com");

  // 3. Reactions: add, switch, toggle off, reject invalid
  const r1 = await request(
    "PUT",
    `/messages/${msg._id}/reactions`,
    { emoji: "👍" },
    b.accessToken,
  );
  assert.equal(r1.reactions.length, 1);
  assert.equal(r1.reactions[0].emoji, "👍");

  const r2 = await request(
    "PUT",
    `/messages/${msg._id}/reactions`,
    { emoji: "❤️" },
    b.accessToken,
  );
  assert.equal(r2.reactions.length, 1);
  assert.equal(r2.reactions[0].emoji, "❤️");

  const r3 = await request(
    "PUT",
    `/messages/${msg._id}/reactions`,
    { emoji: "❤️" },
    b.accessToken,
  );
  assert.equal(r3.reactions.length, 0);

  await request(
    "PUT",
    `/messages/${msg._id}/reactions`,
    { emoji: "💩" },
    b.accessToken,
    422,
  );

  // 4. Pin & Mute conversation preferences + Pin sort order
  await request(
    "PATCH",
    `/conversations/${directAB._id}/preferences`,
    { pinned: true, muted: true },
    a.accessToken,
  );
  const convList = await request("GET", "/conversations", null, a.accessToken);
  assert.equal(convList[0]._id, directAB._id, "Pinned conversation should appear first");
  assert.equal(convList[0].muted, true);
  assert.ok(convList[0].pinnedAt);

  // 5. Socket.IO Presence, Typing & Read Receipt broadcast
  const sockA = connectSocket(base.replace("/api", ""), {
    auth: { token: a.accessToken },
    transports: ["websocket"],
  });
  const sockB = connectSocket(base.replace("/api", ""), {
    auth: { token: b.accessToken },
    transports: ["websocket"],
  });
  sockets.push(sockA, sockB);

  const presencePromise = new Promise((resolve) => {
    sockA.on("presence.snapshot", (p) => {
      if (p.onlineUserIds.includes(a.user._id)) resolve(p);
    });
  });

  await Promise.all([
    new Promise((resolve) => sockA.once("connect", resolve)),
    new Promise((resolve) => sockB.once("connect", resolve)),
  ]);
  const snap = await presencePromise;
  assert.ok(snap.onlineUserIds.includes(a.user._id));

  await new Promise((resolve) =>
    sockA.emit("conversation.join", aiGroup._id, resolve),
  );
  await new Promise((resolve) =>
    sockB.emit("conversation.join", aiGroup._id, resolve),
  );

  const typingReceived = new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("Typing timeout")), 3000);
    sockA.once("typing.update", (payload) => {
      clearTimeout(t);
      resolve(payload);
    });
  });
  sockB.emit("typing.start", { conversationId: aiGroup._id });
  const typingPayload = await typingReceived;
  assert.equal(typingPayload.userId, b.user._id);
  assert.equal(typingPayload.typing, true);

  // Read receipt broadcast to sender A when B reads
  const readReceived = new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("Read receipt timeout")), 3000);
    sockA.once("conversation.read", (payload) => {
      clearTimeout(t);
      resolve(payload);
    });
  });
  await request(
    "PUT",
    `/conversations/${aiGroup._id}/read-position`,
    { lastReadSeq: msg.seq },
    b.accessToken,
    204,
  );
  const readPayload = await readReceived;
  assert.equal(String(readPayload.userId), b.user._id);
  assert.equal(readPayload.lastReadSeq, msg.seq);

  // 6. AI status endpoint & PDF text extraction
  const aiStatus = await request(
    "GET",
    `/groups/${aiGroup._id}/ai/status`,
    null,
    a.accessToken,
  );
  assert.ok(["gemini", "openai", "extractive", "custom"].includes(aiStatus.llmMode));
  assert.ok(["bullmq", "inline"].includes(aiStatus.workerMode));

  const samplePdf = Buffer.from(
    "%PDF-1.4\n1 0 obj\n<< /Length 44 >>\nstream\nBT (ChatWeb PDF Report) Tj ET\nendstream\nendobj\n%%EOF",
    "latin1",
  );
  const extractedPdf = extractDocumentText(samplePdf, {
    originalName: "report.pdf",
    mimeType: "application/pdf",
  });
  assert.ok(extractedPdf.includes("ChatWeb PDF Report"));

  // 7. Group roles: Deputy (max 1), Deputy can approve join requests but CANNOT remove members, Owner can remove & delegate
  const d = await createUser(4);
  const e = await createUser(5);

  // Member C cannot assign deputy -> 403
  await request(
    "PUT",
    `/conversations/${aiGroup._id}/deputy`,
    { userId: b.user._id },
    c.accessToken,
    403,
  );
  // Owner A assigns B as Deputy
  await request(
    "PUT",
    `/conversations/${aiGroup._id}/deputy`,
    { userId: b.user._id },
    a.accessToken,
  );
  // Deputy B can view & approve join request for D
  const joinReqD = await request(
    "POST",
    `/conversations/${aiGroup._id}/join-requests`,
    { candidateId: d.user._id },
    c.accessToken,
    201,
  );
  const pendingReqs = await request(
    "GET",
    `/conversations/${aiGroup._id}/join-requests`,
    null,
    b.accessToken,
  );
  assert.equal(pendingReqs.length, 1);
  await request(
    "PATCH",
    `/join-requests/${joinReqD._id}`,
    { status: "approved" },
    b.accessToken,
  );
  // Deputy B CANNOT remove member D -> 403
  await request(
    "DELETE",
    `/conversations/${aiGroup._id}/members/${d.user._id}`,
    null,
    b.accessToken,
    403,
  );
  // Switching Deputy from B to C replaces old deputy (strictly max 1 deputy)
  await request(
    "PUT",
    `/conversations/${aiGroup._id}/deputy`,
    { userId: c.user._id },
    a.accessToken,
  );
  const membersAfterSwitch = await request(
    "GET",
    `/conversations/${aiGroup._id}/members`,
    null,
    a.accessToken,
  );
  const deputies = membersAfterSwitch.filter((m) => m.role === "deputy");
  assert.equal(deputies.length, 1);
  assert.equal(deputies[0].userId._id, c.user._id);

  // Old deputy B can no longer view join requests -> 403
  await request(
    "GET",
    `/conversations/${aiGroup._id}/join-requests`,
    null,
    b.accessToken,
    403,
  );

  // Owner A can remove member D -> 204, D loses access -> 403
  await request(
    "DELETE",
    `/conversations/${aiGroup._id}/members/${d.user._id}`,
    null,
    a.accessToken,
    204,
  );
  await request(
    "GET",
    `/conversations/${aiGroup._id}/messages`,
    null,
    d.accessToken,
    403,
  );
  // Owner A removes deputy role from C -> 204
  await request(
    "DELETE",
    `/conversations/${aiGroup._id}/deputy`,
    null,
    a.accessToken,
    204,
  );
  // Owner A delegates ownership to B -> 204, then B can remove C
  await request(
    "PUT",
    `/conversations/${aiGroup._id}/owner`,
    { userId: b.user._id },
    a.accessToken,
    204,
  );
  await request(
    "POST",
    `/conversations/${aiGroup._id}/join-requests`,
    { candidateId: e.user._id },
    a.accessToken,
    201,
  );
  await request(
    "DELETE",
    `/conversations/${aiGroup._id}/members/${c.user._id}`,
    null,
    b.accessToken,
    204,
  );

  // 8. Inline AI Chat & Group Call Signaling + AI Call Summary
  const inlineAi = await request(
    "POST",
    `/groups/${aiGroup._id}/ai/chat`,
    { question: "Nhóm vừa trao đổi link tài liệu nào?" },
    a.accessToken,
    201,
  );
  assert.equal(inlineAi.message.type, "ai");
  assert.ok(inlineAi.message.content.length > 0);
  assert.equal(inlineAi.request.kind, "inline_chat");

  const incomingPromise = new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("call.incoming timeout")), 3000);
    sockB.once("call.incoming", (p) => {
      clearTimeout(t);
      resolve(p);
    });
  });
  await new Promise((resolve) =>
    sockA.emit(
      "call.start",
      { conversationId: aiGroup._id, callType: "video", micOn: true, camOn: true, noiseSuppression: true },
      (res) => {
        assert.equal(res.ok, true);
        resolve();
      },
    ),
  );
  const incoming = await incomingPromise;
  assert.equal(incoming.conversationId, aiGroup._id);
  assert.equal(incoming.callType, "video");
  sockA.emit("call.leave", { conversationId: aiGroup._id });

  const callSummary = await request(
    "POST",
    `/groups/${aiGroup._id}/ai/call-summary`,
    {
      durationSeconds: 185,
      participants: ["Zalo User 1", "Zalo User 2"],
      transcriptLines: [
        { speaker: "Zalo User 1", text: "Hôm nay mình chốt ngày phát hành SwiftMsg bản 2.0 vào Thứ 6 nhé.", time: "20:10" },
        { speaker: "Zalo User 2", text: "Đồng ý, mình sẽ phụ trách kiểm thử phần gọi video và khử tiếng ồn.", time: "20:11" },
      ],
    },
    a.accessToken,
    201,
  );
  assert.equal(callSummary.message.type, "ai");
  assert.equal(callSummary.request.kind, "call_summary");
  assert.ok(callSummary.message.content.length > 10);

  // Kiểm tra API cấp ICE/TURN servers cho cuộc gọi production (cả TURN tĩnh và METERED_TURN_URL có chữ thừa "text\n")
  process.env.TURN_URLS = "turn:global.relay.metered.ca:80,turns:global.relay.metered.ca:443?transport=tcp";
  process.env.TURN_USERNAME = "test-user";
  process.env.TURN_CREDENTIAL = "test-pass";
  const iceData = await request("GET", "/calls/ice-servers", null, a.accessToken, 200);
  assert.equal(iceData.hasTurn, true);
  assert.ok(Array.isArray(iceData.iceServers) && iceData.iceServers.length >= 2);
  delete process.env.TURN_URLS;
  delete process.env.TURN_USERNAME;
  delete process.env.TURN_CREDENTIAL;

  // Kiểm tra tự động lọc URL khi dán nhầm "text\nhttps://..." vào METERED_TURN_URL
  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (url, opts) => {
      if (String(url) === "https://mock.metered.live/api/v1/turn/credentials?apiKey=demo123") {
        return new Response(
          JSON.stringify([
            { urls: "stun:stun.relay.metered.ca:80" },
            { urls: "turn:global.relay.metered.ca:80", username: "u", credential: "p" },
            { urls: "turns:global.relay.metered.ca:443?transport=tcp", username: "u", credential: "p" },
          ]),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return origFetch(url, opts);
    };
    process.env.METERED_TURN_URL =
      "text\nhttps://mock.metered.live/api/v1/turn/credentials?apiKey=demo123";
    const meteredIce = await request("GET", "/calls/ice-servers", null, a.accessToken, 200);
    assert.equal(meteredIce.hasTurn, true);
    assert.equal(meteredIce.iceServers.length, 3);
  } finally {
    globalThis.fetch = origFetch;
    delete process.env.METERED_TURN_URL;
  }

  // Kiểm tra upload bản ghi âm cuộc gọi (multipart/form-data) để AI phân tích & tóm tắt gửi vào nhóm
  const audioForm = new FormData();
  audioForm.append(
    "audio",
    new Blob([Buffer.alloc(2048, 0x1a)], { type: "audio/webm" }),
    "call-recording.webm",
  );
  audioForm.append("durationSeconds", "95");
  audioForm.append("participants", JSON.stringify(["Zalo User 1", "Zalo User 2"]));
  audioForm.append(
    "transcriptLines",
    JSON.stringify([
      {
        speaker: "Zalo User 1",
        text: "Nhóm thống nhất sẽ hoàn thành phần kiểm thử WebRTC trước Thứ 6.",
        time: "21:00",
      },
    ]),
  );
  const audioSummaryRes = await fetch(
    base + `/groups/${aiGroup._id}/ai/call-summary`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${a.accessToken}` },
      body: audioForm,
    },
  );
  const audioSummary = await audioSummaryRes.json();
  assert.equal(audioSummaryRes.status, 201, JSON.stringify(audioSummary));
  assert.equal(audioSummary.usedAudio, true);
  assert.equal(audioSummary.message.type, "ai");
  assert.ok(audioSummary.message.content.length > 20);

  console.log(
    "PASS Zalo UX Features: reactions, mentions, pin/mute, links, presence, typing, read receipts, AI status, PDF, deputy/kick/delegation, inline AI chat, WebRTC ICE/TURN signaling & multimodal AI call summary.",
  );
} finally {
  for (const s of sockets) s.close();
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  await new Promise((resolve) => io.close(resolve));
}
