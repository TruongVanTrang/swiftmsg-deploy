import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { createServer } from "node:http";

process.env.JWT_SECRET = randomBytes(48).toString("hex");
const { connectDatabase } = await import("../src/infrastructure/mongodb.js");
const database = "chatweb_vector_rag_test_" + Date.now();
await connectDatabase(
  `mongodb://127.0.0.1:27018/${database}?replicaSet=rs0&directConnection=true`,
);

const { createApp } = await import("../src/app.js");
const { createAuthRouter } =
  await import("../src/features/auth/auth.routes.js");
const { createRealtime } = await import("../src/realtime/index.js");
const { setEmbeddingProvider, setLlmProvider, cosineSimilarity } =
  await import("../src/features/ai/llm.service.js");
const { indexGroupDocument } =
  await import("../src/features/ai/document-indexer.service.js");
const { setAiEnqueuer } = await import("../src/features/ai/ai.queue.js");
const { DocumentChunk } = await import("../src/models.js");

// Unit check cosineSimilarity
assert.equal(Math.round(cosineSimilarity([1, 0, 0], [1, 0, 0]) * 100), 100);
assert.equal(Math.round(cosineSimilarity([1, 0, 0], [0, 1, 0]) * 100), 0);
assert.equal(cosineSimilarity([], [1, 2]), 0);

// Semantic embedding mock: maps "chi phí / ngân sách / tiền" to axis 0, "bảo mật / mật khẩu" to axis 1
setEmbeddingProvider(async ({ text }) => {
  const lower = text.toLowerCase();
  const finance =
    lower.includes("ngân sách") ||
    lower.includes("chi phí") ||
    lower.includes("triệu đồng") ||
    lower.includes("giá tiền")
      ? 0.95
      : 0.05;
  const security =
    lower.includes("bảo mật") ||
    lower.includes("mật khẩu") ||
    lower.includes("jwt")
      ? 0.95
      : 0.05;
  const infra =
    lower.includes("mongodb") || lower.includes("redis") ? 0.95 : 0.05;
  return [finance, security, infra];
});

setLlmProvider(async ({ fallbackText }) => `[VectorMock] ${fallbackText}`);
setAiEnqueuer(async (_name, data) => indexGroupDocument(data));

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
  const email = `vrag_u_${index}@example.test`;
  const phone = `093300000${index}`;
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
      displayName: `VRAG User ${index}`,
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

async function makeFriends(a, b) {
  const fr = await request(
    "POST",
    "/friendships",
    { userId: b.user._id },
    a.accessToken,
    201,
  );
  await request(
    "PATCH",
    `/friendships/${fr._id}`,
    { status: "accepted" },
    b.accessToken,
    200,
  );
}

try {
  const [u1, u2, u3] = [
    await createUser(1),
    await createUser(2),
    await createUser(3),
  ];
  await makeFriends(u1, u2);
  await makeFriends(u1, u3);

  const group = await request(
    "POST",
    "/conversations",
    {
      type: "group",
      name: "Nhóm Hybrid RAG",
      aiEnabled: true,
      memberIds: [u2.user._id, u3.user._id],
    },
    u1.accessToken,
    201,
  );

  // Upload 2 distinct documents: one about budget ("triệu đồng"), one about security ("JWT")
  async function uploadDoc(name, text) {
    const form = new FormData();
    form.append("file", new Blob([text], { type: "text/plain" }), name);
    const up = await fetch(`${base}/attachments?conversationId=${group._id}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${u1.accessToken}` },
      body: form,
    });
    assert.equal(up.status, 201);
    const att = await up.json();
    const msg = await request(
      "POST",
      `/conversations/${group._id}/messages`,
      { attachmentId: att._id, clientMessageId: randomUUID() },
      u1.accessToken,
      201,
    );
    return { att, msg };
  }

  const d1 = await uploadDoc(
    "ke-hoach-tai-chinh.txt",
    "Dự án dự kiến cần 15 triệu đồng cho hạ tầng cloud và tên miền trong năm đầu.",
  );
  const d2 = await uploadDoc(
    "quy-chuan-bao-mat.txt",
    "Hệ thống dùng JWT access token và mã hóa mật khẩu bằng bcryptjs.",
  );

  // Wait briefly for fire-and-forget enqueuer promises to finish indexing
  for (let i = 0; i < 20; i++) {
    const cnt = await DocumentChunk.countDocuments({
      groupId: group._id,
      status: "ready",
    });
    if (cnt >= 2) break;
    await new Promise((r) => setTimeout(r, 100));
  }

  // 1. Verify embeddings were persisted in MongoDB DocumentChunk
  const chunks = await DocumentChunk.find({ groupId: group._id }).lean();
  assert.equal(chunks.length, 2);
  assert.ok(chunks.every((c) => Array.isArray(c.embedding) && c.embedding.length === 3));

  // 2. Verify AI status reports hybrid mode with 2/2 embedded chunks
  const status = await request(
    "GET",
    `/groups/${group._id}/ai/status`,
    null,
    u1.accessToken,
    200,
  );
  assert.equal(status.retrievalMode, "hybrid");
  assert.equal(status.embeddedChunks, 2);
  assert.equal(status.totalChunks, 2);

  // 3. Semantic query with ZERO exact keyword overlap ("ngân sách" vs "triệu đồng")
  const askRes = await request(
    "POST",
    `/groups/${group._id}/ai/documents/ask`,
    { question: "Ngân sách và giá tiền dự kiến?" },
    u1.accessToken,
    201,
  );
  assert.equal(askRes.found, true);
  assert.equal(askRes.retrievalMode, "hybrid");
  assert.ok(askRes.request.sourceIds.length >= 1);
  assert.ok(
    askRes.request.sourceIds[0].label.includes("ke-hoach-tai-chinh.txt"),
    `Expected finance doc ranked #1, got: ${askRes.request.sourceIds[0].label}`,
  );
  assert.ok(askRes.request.sourceIds[0].label.includes("%"));

  // 4. Reject selecting > 3 documents (422)
  await request(
    "POST",
    `/groups/${group._id}/ai/documents/ask`,
    {
      question: "So sánh các file",
      fileIds: ["id1", "id2", "id3", "id4"],
    },
    u1.accessToken,
    422,
  );

  // 5. Select 2 specific documents + shareToChat: true -> balanced sources & AI message posted to group
  const compareRes = await request(
    "POST",
    `/groups/${group._id}/ai/documents/ask`,
    {
      question: "So sánh ngắn gọn và gợi ý hành động",
      fileIds: [d1.att._id, d2.att._id],
      shareToChat: true,
    },
    u1.accessToken,
    201,
  );
  assert.equal(compareRes.found, true);
  assert.ok(compareRes.message, "Expected AI message to be posted to group chat");
  assert.equal(compareRes.message.type, "ai");
  const sourceLabels = compareRes.request.sourceIds.map((s) => s.label).join(" ");
  assert.ok(sourceLabels.includes("ke-hoach-tai-chinh.txt"));
  assert.ok(sourceLabels.includes("quy-chuan-bao-mat.txt"));

  console.log("ai-vector-rag test passed!");
} finally {
  setEmbeddingProvider(null);
  setLlmProvider(null);
  setAiEnqueuer(null);
  io.close();
  server.close();
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
}
