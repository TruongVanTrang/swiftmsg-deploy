import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import mongoose from "mongoose";
import { createServer } from "node:http";

process.env.JWT_SECRET = randomBytes(48).toString("hex");
const { connectDatabase } = await import("../src/infrastructure/mongodb.js");
const database = "chatweb_scheduled_test_" + Date.now();
await connectDatabase(
  `mongodb://127.0.0.1:27018/${database}?replicaSet=rs0&directConnection=true`,
);

const { createApp } = await import("../src/app.js");
const { createAuthRouter } =
  await import("../src/features/auth/auth.routes.js");
const { createRealtime } = await import("../src/realtime/index.js");
const { closeAiQueue } = await import("../src/features/ai/ai.queue.js");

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
  const email = `sched_u_${index}@example.test`;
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
      displayName: `Sched User ${index}`,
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
  const [a, b, outsider] = [
    await createUser(1),
    await createUser(2),
    await createUser(3),
  ];

  const chat = await request(
    "POST",
    "/conversations",
    { type: "direct", userId: b.user._id },
    a.accessToken,
    201,
  );

  // 1. Validation: past time -> 422, empty content -> 422, outsider -> 403
  await request(
    "POST",
    `/conversations/${chat._id}/scheduled`,
    {
      content: "Quá khứ",
      kind: "message",
      scheduledAt: new Date(Date.now() - 5000).toISOString(),
    },
    a.accessToken,
    422,
  );
  await request(
    "POST",
    `/conversations/${chat._id}/scheduled`,
    {
      content: "   ",
      kind: "message",
      scheduledAt: new Date(Date.now() + 60000).toISOString(),
    },
    a.accessToken,
    422,
  );
  await request(
    "POST",
    `/conversations/${chat._id}/scheduled`,
    {
      content: "Người ngoài",
      kind: "reminder",
      scheduledAt: new Date(Date.now() + 60000).toISOString(),
    },
    outsider.accessToken,
    403,
  );

  // 2. Schedule a private message (visible to A only) + cancel test
  const futureMsg = await request(
    "POST",
    `/conversations/${chat._id}/scheduled`,
    {
      content: "Tin nhắn sẽ hủy",
      kind: "message",
      scheduledAt: new Date(Date.now() + 60000).toISOString(),
    },
    a.accessToken,
    201,
  );
  const listA1 = await request(
    "GET",
    `/conversations/${chat._id}/scheduled`,
    null,
    a.accessToken,
    200,
  );
  assert.equal(listA1.length, 1);

  const listB1 = await request(
    "GET",
    `/conversations/${chat._id}/scheduled`,
    null,
    b.accessToken,
    200,
  );
  assert.equal(listB1.length, 0); // private scheduled message hidden from B

  // B cannot cancel A's scheduled message (403)
  await request("DELETE", `/scheduled/${futureMsg._id}`, null, b.accessToken, 403);

  // A cancels it (200), then re-cancelling returns 409
  const cancelled = await request(
    "DELETE",
    `/scheduled/${futureMsg._id}`,
    null,
    a.accessToken,
    200,
  );
  assert.equal(cancelled.status, "cancelled");
  await request("DELETE", `/scheduled/${futureMsg._id}`, null, a.accessToken, 409);

  // 3. Schedule a short-delay reminder (600ms) -> visible to B & auto-dispatched!
  const reminder = await request(
    "POST",
    `/conversations/${chat._id}/scheduled`,
    {
      content: "Họp demo đồ án",
      kind: "reminder",
      scheduledAt: new Date(Date.now() + 600).toISOString(),
    },
    a.accessToken,
    201,
  );
  assert.equal(reminder.kind, "reminder");

  const listB2 = await request(
    "GET",
    `/conversations/${chat._id}/scheduled`,
    null,
    b.accessToken,
    200,
  );
  assert.equal(listB2.length, 1); // reminder visible to all members

  // Wait for timer dispatch (~1.2s)
  await new Promise((r) => setTimeout(r, 1200));

  const messages = await request(
    "GET",
    `/conversations/${chat._id}/messages`,
    null,
    b.accessToken,
    200,
  );
  const dispatched = messages.find((m) => m.content === "⏰ Nhắc hẹn: Họp demo đồ án");
  assert.ok(dispatched, "Expected reminder message to be auto-dispatched");

  // Pending list is now empty
  const listAfter = await request(
    "GET",
    `/conversations/${chat._id}/scheduled`,
    null,
    a.accessToken,
    200,
  );
  assert.equal(listAfter.length, 0);

  console.log("scheduled-reminders test passed!");
} finally {
  await closeAiQueue();
  io.close();
  server.close();
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
}
