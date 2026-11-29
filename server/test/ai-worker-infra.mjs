import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import mongoose from "mongoose";
import { createServer } from "node:http";
import { unlink } from "node:fs/promises";

process.env.JWT_SECRET = randomBytes(48).toString("hex");
const { connectDatabase } = await import("../src/infrastructure/mongodb.js");
const database = "chatweb_ai_infra_test_" + Date.now();
await connectDatabase(
  `mongodb://127.0.0.1:27018/${database}?replicaSet=rs0&directConnection=true`,
);

const { setAiEnqueuer } = await import("../src/features/ai/ai.queue.js");
const { indexGroupDocument } =
  await import("../src/features/ai/document-indexer.service.js");
const { DocumentChunk, Attachment } = await import("../src/models.js");

const queuedJobs = [];
setAiEnqueuer(async (name, data) => {
  queuedJobs.push({ name, data });
  return { id: `mock-${queuedJobs.length}` };
});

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
  const email = `ai_infra_${index}@example.test`;
  const phone = `094400000${index}`;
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
      displayName: `AI Infra ${index}`,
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

async function uploadAndSend(token, conversationId, content, filename, mime, clientMessageId) {
  const form = new FormData();
  form.append("file", new Blob([content], { type: mime }), filename);
  const up = await fetch(base + "/attachments?conversationId=" + conversationId, {
    method: "POST",
    headers: { Authorization: "Bearer " + token },
    body: form,
  });
  assert.equal(up.status, 201);
  const att = await up.json();
  uploadedKeys.push(att.objectKey);
  const msg = await request(
    "POST",
    `/conversations/${conversationId}/messages`,
    { attachmentId: att._id, clientMessageId },
    token,
    201,
  );
  return { att, msg };
}

try {
  const [a, b, c, outsider] = [
    await createUser(1),
    await createUser(2),
    await createUser(3),
    await createUser(4),
  ];
  await befriend(a, b);
  await befriend(a, c);

  // Create 1 normal group & 1 AI group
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
      name: "Nhóm AI Dự Án",
      groupType: "ai",
      memberIds: [b.user._id, c.user._id],
    },
    a.accessToken,
    201,
  );

  // 1. Normal group must NOT trigger AI indexing & returns 403 on AI endpoints
  const normalUpload = await uploadAndSend(
    a.accessToken,
    normalGroup._id,
    "Tài liệu nhóm thường không được xử lý AI",
    "normal.txt",
    "text/plain",
    "normal-doc-1",
  );
  assert.equal(queuedJobs.length, 0);
  const normalAtt = await Attachment.findById(normalUpload.att._id).lean();
  assert.equal(normalAtt.aiIndexStatus, "none");
  await request(
    "GET",
    `/groups/${normalGroup._id}/ai/documents`,
    null,
    a.accessToken,
    403,
  );

  // 2. Outsider gets 403 on AI group endpoints
  await request(
    "GET",
    `/groups/${aiGroup._id}/ai/documents`,
    null,
    outsider.accessToken,
    403,
  );

  // 3. AI group upload .txt triggers BullMQ job -> indexGroupDocument creates chunks
  const longText =
    "Quyết định cuộc họp nhóm CSDL Phi Quan Hệ: Dùng MongoDB Atlas và Cloudflare R2.\n".repeat(
      20,
    );
  const aiTxt = await uploadAndSend(
    a.accessToken,
    aiGroup._id,
    longText,
    "Biên bản họp.txt",
    "text/plain",
    "ai-doc-1",
  );
  assert.equal(queuedJobs.length, 1);
  assert.equal(queuedJobs[0].name, "document.index");
  assert.equal(queuedJobs[0].data.fileId, aiTxt.att._id);

  const indexResult = await indexGroupDocument(queuedJobs[0].data);
  assert.equal(indexResult.status, "ready");
  assert.ok(indexResult.chunkCount >= 2);

  const chunks = await DocumentChunk.find({
    groupId: aiGroup._id,
    fileId: aiTxt.att._id,
  }).lean();
  assert.equal(chunks.length, indexResult.chunkCount);
  assert.ok(chunks[0].normalizedText.includes("quyet dinh cuoc hop"));

  // 4. AI group upload unsupported format (.png) marks failed with clear error
  const aiPng = await uploadAndSend(
    b.accessToken,
    aiGroup._id,
    new Uint8Array([137, 80, 78, 71]),
    "scan.png",
    "image/png",
    "ai-img-1",
  );
  assert.equal(queuedJobs.length, 2);
  const failResult = await indexGroupDocument(queuedJobs[1].data);
  assert.equal(failResult.status, "failed");

  const docs = await request(
    "GET",
    `/groups/${aiGroup._id}/ai/documents`,
    null,
    c.accessToken,
  );
  assert.equal(docs.length, 2);
  const readyDoc = docs.find((d) => d._id === aiTxt.att._id);
  const failedDoc = docs.find((d) => d._id === aiPng.att._id);
  assert.equal(readyDoc.aiIndexStatus, "ready");
  assert.equal(readyDoc.aiChunkCount, indexResult.chunkCount);
  assert.equal(failedDoc.aiIndexStatus, "failed");
  assert.ok(failedDoc.aiIndexError.length > 0);

  // 5. Reindex endpoint queues job again
  await request(
    "POST",
    `/groups/${aiGroup._id}/ai/documents/${aiTxt.att._id}/reindex`,
    {},
    b.accessToken,
    202,
  );
  assert.equal(queuedJobs.length, 3);

  // 6. Recalling attachment message removes its DocumentChunks
  await request(
    "PATCH",
    `/messages/${aiTxt.msg._id}`,
    { recalled: true },
    a.accessToken,
  );
  assert.equal(
    await DocumentChunk.countDocuments({ fileId: aiTxt.att._id }),
    0,
  );

  console.log(
    "PASS AI Worker Infra: normal group isolation, access control, BullMQ enqueue, UTF-8 chunking, unsupported format error, reindex and recall cleanup.",
  );
} finally {
  setAiEnqueuer(null);
  for (const key of uploadedKeys) {
    await unlink(new URL("../uploads/" + key, import.meta.url)).catch(() => {});
  }
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  await new Promise((resolve) => io.close(resolve));
}
