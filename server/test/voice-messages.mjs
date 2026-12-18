import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { createServer } from "node:http";

process.env.JWT_SECRET = randomBytes(48).toString("hex");
const { connectDatabase } = await import("../src/infrastructure/mongodb.js");
const database = "chatweb_voice_test_" + Date.now();
await connectDatabase(
  `mongodb://127.0.0.1:27018/${database}?replicaSet=rs0&directConnection=true`,
);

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
  const email = `voice_u_${index}@example.test`;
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
      displayName: `Voice User ${index}`,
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

  // 1. Upload audio/webm with durationSeconds and waveform
  const fakeAudio = Buffer.from("OggS-fake-voice-payload-1234567890");
  const form = new FormData();
  form.append(
    "file",
    new Blob([fakeAudio], { type: "audio/webm" }),
    "voice-123.webm",
  );
  form.append("durationSeconds", "12.4");
  form.append("waveform", JSON.stringify([20, 45, 80, 60, 30, 95]));

  const uploadRes = await fetch(
    `${base}/attachments?conversationId=${chat._id}`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${a.accessToken}` },
      body: form,
    },
  );
  assert.equal(uploadRes.status, 201);
  const attachment = await uploadRes.json();
  assert.equal(attachment.mimeType, "audio/webm");
  assert.equal(attachment.durationSeconds, 12.4);
  assert.deepEqual(attachment.waveform, [20, 45, 80, 60, 30, 95]);

  // 2. Attach as voice message -> formatted content "Tin nhắn thoại (0:12)", aiIndexStatus stays "none"
  const msg = await request(
    "POST",
    `/conversations/${chat._id}/messages`,
    {
      attachmentId: attachment._id,
      voice: true,
      clientMessageId: randomUUID(),
    },
    a.accessToken,
    201,
  );
  assert.equal(msg.type, "attachment");
  assert.equal(msg.content, "Tin nhắn thoại (0:12)");

  // 3. Recipient fetches message attachments -> gets durationSeconds & waveform
  const msgAttachments = await request(
    "GET",
    `/messages/${msg._id}/attachments`,
    null,
    b.accessToken,
    200,
  );
  assert.equal(msgAttachments.length, 1);
  assert.equal(msgAttachments[0].durationSeconds, 12.4);
  assert.equal(msgAttachments[0].aiIndexStatus, "none");

  // 4. Recipient can stream audio content; outsider is blocked (403)
  const contentRes = await fetch(
    `${base}/attachments/${attachment._id}/content`,
    { headers: { Authorization: `Bearer ${b.accessToken}` } },
  );
  assert.equal(contentRes.status, 200);
  const downloaded = Buffer.from(await contentRes.arrayBuffer());
  assert.equal(downloaded.toString(), fakeAudio.toString());

  const outsiderRes = await fetch(
    `${base}/attachments/${attachment._id}/content`,
    { headers: { Authorization: `Bearer ${outsider.accessToken}` } },
  );
  assert.equal(outsiderRes.status, 403);

  // 5. After recalling message, audio content returns 410
  await request(
    "PATCH",
    `/messages/${msg._id}`,
    { recalled: true },
    a.accessToken,
    200,
  );
  const recalledRes = await fetch(
    `${base}/attachments/${attachment._id}/content`,
    { headers: { Authorization: `Bearer ${b.accessToken}` } },
  );
  assert.equal(recalledRes.status, 410);

  console.log("voice-messages test passed!");
} finally {
  io.close();
  server.close();
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
}
