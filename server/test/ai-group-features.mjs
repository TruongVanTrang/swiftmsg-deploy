import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import mongoose from "mongoose";
import { createServer } from "node:http";
import { unlink } from "node:fs/promises";

process.env.JWT_SECRET = randomBytes(48).toString("hex");
const { connectDatabase } = await import("../src/infrastructure/mongodb.js");
const database = "chatweb_ai_features_test_" + Date.now();
await connectDatabase(
  `mongodb://127.0.0.1:27018/${database}?replicaSet=rs0&directConnection=true`,
);

const { setAiEnqueuer } = await import("../src/features/ai/ai.queue.js");
const { indexGroupDocument } =
  await import("../src/features/ai/document-indexer.service.js");
const { setLlmProvider } = await import("../src/features/ai/llm.service.js");

const pendingIndexes = [];
setAiEnqueuer(async (name, data) => {
  if (name === "document.index") {
    const p = indexGroupDocument(data);
    pendingIndexes.push(p);
    await p;
  }
  return { id: "sync-test-job" };
});

setLlmProvider(async ({ kind, fallbackText }) => `[LLM:${kind}]\n${fallbackText}`);

const { createApp } = await import("../src/app.js");
const { createAuthRouter } =
  await import("../src/features/auth/auth.routes.js");
const { createRealtime } = await import("../src/realtime/index.js");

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
  const email = `ai_feat_${index}@example.test`;
  const phone = `095500000${index}`;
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
      displayName: `AI User ${index}`,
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

const uploadedKeys = [];

try {
  const [a, b, c, outsider] = [
    await createUser(1),
    await createUser(2),
    await createUser(3),
    await createUser(4),
  ];
  await befriend(a, b);
  await befriend(a, c);
  await befriend(outsider, b);
  await befriend(outsider, c);

  const normalGroup = await request(
    "POST",
    "/conversations",
    {
      type: "group",
      name: "Nhóm Thường",
      groupType: "normal",
      memberIds: [b.user._id, c.user._id],
    },
    a.accessToken,
    201,
  );
  const aiGroup = await request(
    "POST",
    "/conversations",
    {
      type: "group",
      name: "Nhóm AI Chính",
      groupType: "ai",
      memberIds: [b.user._id, c.user._id],
    },
    a.accessToken,
    201,
  );
  const otherAiGroup = await request(
    "POST",
    "/conversations",
    {
      type: "group",
      name: "Nhóm AI Khác",
      groupType: "ai",
      memberIds: [b.user._id, c.user._id],
    },
    outsider.accessToken,
    201,
  );

  // 1. Access control: normal group & outsider receive 403
  await request(
    "POST",
    `/groups/${normalGroup._id}/ai/summaries`,
    {},
    a.accessToken,
    403,
  );
  await request(
    "POST",
    `/groups/${aiGroup._id}/ai/decisions/search`,
    { question: "chốt gì?" },
    outsider.accessToken,
    403,
  );
  await request(
    "POST",
    `/groups/${aiGroup._id}/ai/documents/ask`,
    { question: "tài liệu nói gì?" },
    outsider.accessToken,
    403,
  );

  // 2. Send messages in aiGroup
  const m1 = await request(
    "POST",
    `/conversations/${aiGroup._id}/messages`,
    {
      content: "Mọi người ơi, chiều nay thống nhất kiến trúc dự án nhé.",
      clientMessageId: "ai-m1",
    },
    a.accessToken,
    201,
  );
  const m2 = await request(
    "POST",
    `/conversations/${aiGroup._id}/messages`,
    {
      content:
        "Nhóm đã chốt dùng MongoDB Atlas cho database và Cloudflare R2 cho lưu trữ tệp.",
      clientMessageId: "ai-m2",
    },
    b.accessToken,
    201,
  );
  const mRecalled = await request(
    "POST",
    `/conversations/${aiGroup._id}/messages`,
    {
      content: "Quyết định nháp về MySQL sẽ bị thu hồi",
      clientMessageId: "ai-m3",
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

  // Mark A read up to seq 3, while C has lastReadSeq = 0
  await request(
    "PUT",
    `/conversations/${aiGroup._id}/read-position`,
    { lastReadSeq: mRecalled.seq },
    a.accessToken,
    204,
  );

  // Summary for A -> 0 unread (no AiRequest card persisted; toast message returned)
  const sumA = await request(
    "POST",
    `/groups/${aiGroup._id}/ai/summaries`,
    {},
    a.accessToken,
    201,
  );
  assert.equal(sumA.unreadCount, 0);
  assert.equal(sumA.request, null);
  assert.ok(sumA.message.includes("Bạn đã đọc hết tin nhắn"));

  // Summary for C -> 2 unread (m1, m2; excludes recalled m3)
  const sumC = await request(
    "POST",
    `/groups/${aiGroup._id}/ai/summaries`,
    {},
    c.accessToken,
    201,
  );
  assert.equal(sumC.unreadCount, 2);
  assert.ok(sumC.request.result.includes("[LLM:summary]"));
  assert.ok(sumC.request.sourceIds.some((s) => s.refId === m2._id));
  assert.ok(!sumC.request.sourceIds.some((s) => s.refId === mRecalled._id));

  // 3. Decision search
  const decFound = await request(
    "POST",
    `/groups/${aiGroup._id}/ai/decisions/search`,
    { question: "nhom chot dung database nao?" },
    c.accessToken,
    201,
  );
  assert.equal(decFound.found, true);
  assert.ok(decFound.request.result.includes("MongoDB Atlas"));
  assert.ok(decFound.request.sourceIds.some((s) => s.refId === m2._id));

  const decMissing = await request(
    "POST",
    `/groups/${aiGroup._id}/ai/decisions/search`,
    { question: "du lich da lat ngay nao?" },
    c.accessToken,
    201,
  );
  assert.equal(decMissing.found, false);
  assert.equal(decMissing.request.sourceIds.length, 0);

  // 4. Document QA (upload secret doc to otherAiGroup + real doc to aiGroup)
  const formOther = new FormData();
  formOther.append(
    "file",
    new Blob(["Ngân sách bí mật của nhóm khác là 999 tỷ."], {
      type: "text/plain",
    }),
    "secret-other.txt",
  );
  const upOther = await fetch(
    base + "/attachments?conversationId=" + otherAiGroup._id,
    {
      method: "POST",
      headers: { Authorization: "Bearer " + outsider.accessToken },
      body: formOther,
    },
  );
  const attOther = await upOther.json();
  uploadedKeys.push(attOther.objectKey);
  await request(
    "POST",
    `/conversations/${otherAiGroup._id}/messages`,
    { attachmentId: attOther._id, clientMessageId: "other-doc-1" },
    outsider.accessToken,
    201,
  );

  const formMain = new FormData();
  formMain.append(
    "file",
    new Blob(
      [
        "Báo cáo cuối kỳ môn Cơ sở dữ liệu phi quan hệ nộp hạn chót ngày 15 tháng 12. Nhóm gồm 2 thành viên triển khai React và Express.",
      ],
      { type: "text/plain" },
    ),
    "Ke_hoach_nop_bai.txt",
  );
  const upMain = await fetch(
    base + "/attachments?conversationId=" + aiGroup._id,
    {
      method: "POST",
      headers: { Authorization: "Bearer " + a.accessToken },
      body: formMain,
    },
  );
  const attMain = await upMain.json();
  uploadedKeys.push(attMain.objectKey);
  const docMsg = await request(
    "POST",
    `/conversations/${aiGroup._id}/messages`,
    { attachmentId: attMain._id, clientMessageId: "main-doc-1" },
    a.accessToken,
    201,
  );
  await Promise.all(pendingIndexes);

  const qaMain = await request(
    "POST",
    `/groups/${aiGroup._id}/ai/documents/ask`,
    { question: "han chot nop bao cao la ngay nao?" },
    b.accessToken,
    201,
  );
  assert.equal(qaMain.found, true);
  assert.ok(qaMain.request.result.includes("15 tháng 12"));
  assert.equal(qaMain.request.sourceIds[0].type, "document");
  assert.equal(qaMain.request.sourceIds[0].refId, attMain._id);
  assert.equal(qaMain.request.sourceIds[0].messageId, docMsg._id);
  assert.ok(qaMain.request.sourceIds[0].label.includes("Ke_hoach_nop_bai.txt"));

  // Cross-group isolation: asking about otherAiGroup's secret doc must NOT find it
  const qaCross = await request(
    "POST",
    `/groups/${aiGroup._id}/ai/documents/ask`,
    { question: "ngan sach bi mat 999 ty" },
    b.accessToken,
    201,
  );
  assert.equal(qaCross.found, false);

  // 5. History stored in ai_requests (summaries are private per user)
  const reqHistoryA = await request(
    "GET",
    `/groups/${aiGroup._id}/ai/requests`,
    null,
    a.accessToken,
  );
  assert.equal(
    reqHistoryA.filter((r) => r.kind === "summary").length,
    0,
    "A must not see C's private summary",
  );
  assert.ok(reqHistoryA.length >= 4);

  const reqHistoryC = await request(
    "GET",
    `/groups/${aiGroup._id}/ai/requests`,
    null,
    c.accessToken,
  );
  assert.equal(
    reqHistoryC.filter((r) => r.kind === "summary").length,
    1,
    "C must see their own summary",
  );

  console.log(
    "PASS Group AI Features: per-user unread summary, decision search with evidence, document RAG with citations, cross-group isolation and history.",
  );
} finally {
  setAiEnqueuer(null);
  setLlmProvider(null);
  for (const key of uploadedKeys) {
    await unlink(new URL("../uploads/" + key, import.meta.url)).catch(() => {});
  }
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  await new Promise((resolve) => io.close(resolve));
}
