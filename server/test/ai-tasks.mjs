import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { createServer } from "node:http";

process.env.JWT_SECRET = randomBytes(48).toString("hex");
const { connectDatabase } = await import("../src/infrastructure/mongodb.js");
const database = "chatweb_ai_tasks_test_" + Date.now();
await connectDatabase(
  `mongodb://127.0.0.1:27018/${database}?replicaSet=rs0&directConnection=true`,
);

const { createApp } = await import("../src/app.js");
const { createAuthRouter } =
  await import("../src/features/auth/auth.routes.js");
const { createRealtime } = await import("../src/realtime/index.js");
const { setLlmProvider } = await import("../src/features/ai/llm.service.js");

// Mock LLM returning structured JSON action items
setLlmProvider(async ({ kind }) => {
  if (kind === "task_extract") {
    return JSON.stringify([
      {
        title: "Hoàn thiện slide báo cáo CSDL Phi Quan Hệ",
        assigneeName: "Task User 2",
        dueText: "tối thứ 6",
        seq: 1,
      },
      {
        title: "Kiểm tra lại kịch bản demo MongoDB Replica Set",
        assigneeName: "Task User 3",
        dueText: "sáng thứ 7",
        seq: 2,
      },
    ]);
  }
  return "ok";
});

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
  const email = `task_u_${index}@example.test`;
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
      displayName: `Task User ${index}`,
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

  const normalGroup = await request(
    "POST",
    "/conversations",
    {
      type: "group",
      name: "Nhóm Thường",
      aiEnabled: false,
      memberIds: [u2.user._id, u3.user._id],
    },
    u1.accessToken,
    201,
  );

  // Non-AI group is rejected (403)
  await request("GET", `/groups/${normalGroup._id}/ai/tasks`, null, u1.accessToken, 403);

  const aiGroup = await request(
    "POST",
    "/conversations",
    {
      type: "group",
      name: "Nhóm AI Tasks",
      aiEnabled: true,
      memberIds: [u2.user._id, u3.user._id],
    },
    u1.accessToken,
    201,
  );

  // Post 2 action-item messages
  const m1 = await request(
    "POST",
    `/conversations/${aiGroup._id}/messages`,
    {
      content: "Nhờ bạn 2 hoàn thiện slide báo cáo trước tối thứ 6 nhé",
      clientMessageId: randomUUID(),
    },
    u1.accessToken,
    201,
  );
  await request(
    "POST",
    `/conversations/${aiGroup._id}/messages`,
    {
      content: "Bạn 3 kiểm tra lại kịch bản demo MongoDB Replica Set trước sáng thứ 7",
      clientMessageId: randomUUID(),
    },
    u2.accessToken,
    201,
  );

  // 1. Extract tasks via AI
  const extracted = await request(
    "POST",
    `/groups/${aiGroup._id}/ai/tasks/extract`,
    {},
    u1.accessToken,
    201,
  );
  assert.equal(extracted.created.length, 2);
  assert.equal(extracted.tasks.length, 2);
  const firstTask = extracted.created[0];
  assert.equal(firstTask.extractedByAi, true);
  assert.equal(String(firstTask.sourceMessageId), String(m1._id));

  // 2. Re-extracting does not create duplicates (even after marking a task done)
  await request(
    "PATCH",
    `/groups/${aiGroup._id}/ai/tasks/${firstTask._id}`,
    { status: "done" },
    u1.accessToken,
    200,
  );
  const extractedAgain = await request(
    "POST",
    `/groups/${aiGroup._id}/ai/tasks/extract`,
    {},
    u1.accessToken,
    201,
  );
  assert.equal(extractedAgain.created.length, 0);

  // 3. Manual task creation + toggle status + delete
  const manual = await request(
    "POST",
    `/groups/${aiGroup._id}/ai/tasks`,
    { title: "Chuẩn bị máy chiếu phòng bảo vệ", dueText: "Thứ 2" },
    u2.accessToken,
    201,
  );
  assert.equal(manual.extractedByAi, false);
  assert.equal(manual.status, "todo");

  const doneTask = await request(
    "PATCH",
    `/groups/${aiGroup._id}/ai/tasks/${manual._id}`,
    { status: "done" },
    u3.accessToken,
    200,
  );
  assert.equal(doneTask.status, "done");

  await request(
    "DELETE",
    `/groups/${aiGroup._id}/ai/tasks/${manual._id}`,
    null,
    u1.accessToken,
    204,
  );

  const remaining = await request(
    "GET",
    `/groups/${aiGroup._id}/ai/tasks`,
    null,
    u1.accessToken,
    200,
  );
  assert.equal(remaining.length, 2);

  console.log("ai-tasks test passed!");
} finally {
  setLlmProvider(null);
  io.close();
  server.close();
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
}
