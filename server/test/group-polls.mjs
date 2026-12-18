import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { createServer } from "node:http";

process.env.JWT_SECRET = randomBytes(48).toString("hex");
const { connectDatabase } = await import("../src/infrastructure/mongodb.js");
const database = "chatweb_polls_test_" + Date.now();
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
  const email = `poll_u_${index}@example.test`;
  const phone = `096600000${index}`;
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
      displayName: `Poll User ${index}`,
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
  const owner = await createUser(1);
  const deputy = await createUser(2);
  const member = await createUser(3);
  const outsider = await createUser(4);

  await makeFriends(owner, deputy);
  await makeFriends(owner, member);

  // 1. Direct conversation cannot create polls
  const direct = await request(
    "POST",
    "/conversations",
    { type: "direct", userId: deputy.user._id },
    owner.accessToken,
    201,
  );
  await request(
    "POST",
    `/conversations/${direct._id}/polls`,
    { question: "Đi ăn gì?", options: ["Phở", "Bún"], clientMessageId: randomUUID() },
    owner.accessToken,
    422,
  );

  // Create group (owner + deputy + member)
  const group = await request(
    "POST",
    "/conversations",
    {
      type: "group",
      name: "Nhóm Bình Chọn",
      memberIds: [deputy.user._id, member.user._id],
    },
    owner.accessToken,
    201,
  );
  await request(
    "PUT",
    `/conversations/${group._id}/deputy`,
    { userId: deputy.user._id },
    owner.accessToken,
    200,
  );

  // 2. Validation: < 2 options rejected, outsider rejected
  await request(
    "POST",
    `/conversations/${group._id}/polls`,
    { question: "Chỉ có 1 lựa chọn?", options: ["Một"], clientMessageId: randomUUID() },
    owner.accessToken,
    422,
  );
  await request(
    "POST",
    `/conversations/${group._id}/polls`,
    { question: "Người ngoài tạo?", options: ["A", "B"], clientMessageId: randomUUID() },
    outsider.accessToken,
    403,
  );

  // 3. Single-choice poll created by member
  const singleRes = await request(
    "POST",
    `/conversations/${group._id}/polls`,
    {
      question: "Họp nhóm lúc mấy giờ?",
      options: ["19:00", "20:00", "21:00"],
      allowMultiple: false,
      anonymous: false,
      clientMessageId: randomUUID(),
    },
    member.accessToken,
    201,
  );
  const singlePoll = singleRes.poll;
  assert.equal(singleRes.message.type, "poll");
  assert.equal(singlePoll.options.length, 3);
  assert.equal(singlePoll.totalVoters, 0);

  const [opt19, opt20, opt21] = singlePoll.options;

  // Reject voting >1 option on single-choice poll
  await request(
    "POST",
    `/polls/${singlePoll._id}/votes`,
    { optionIds: [opt19.id, opt20.id] },
    owner.accessToken,
    422,
  );

  // Owner votes 19:00, then switches to 20:00
  const v1 = await request(
    "POST",
    `/polls/${singlePoll._id}/votes`,
    { optionIds: [opt19.id] },
    owner.accessToken,
    200,
  );
  assert.equal(v1.totalVoters, 1);
  assert.equal(v1.options.find((o) => o.id === opt19.id).count, 1);
  assert.equal(v1.options.find((o) => o.id === opt19.id).voted, true);

  const v2 = await request(
    "POST",
    `/polls/${singlePoll._id}/votes`,
    { optionIds: [opt20.id] },
    owner.accessToken,
    200,
  );
  assert.equal(v2.totalVoters, 1);
  assert.equal(v2.options.find((o) => o.id === opt19.id).count, 0);
  assert.equal(v2.options.find((o) => o.id === opt20.id).count, 1);
  assert.equal(v2.options.find((o) => o.id === opt20.id).voted, true);
  assert.deepEqual(v2.options.find((o) => o.id === opt20.id).voterIds, [owner.user._id]);

  // 4. Multi-choice + Anonymous poll created by owner
  const anonRes = await request(
    "POST",
    `/conversations/${group._id}/polls`,
    {
      question: "Chọn công nghệ muốn demo",
      options: ["MongoDB", "Redis", "Socket.IO"],
      allowMultiple: true,
      anonymous: true,
      clientMessageId: randomUUID(),
    },
    owner.accessToken,
    201,
  );
  const anonPoll = anonRes.poll;
  const [optM, optR] = anonPoll.options;

  const anonVote = await request(
    "POST",
    `/polls/${anonPoll._id}/votes`,
    { optionIds: [optM.id, optR.id] },
    member.accessToken,
    200,
  );
  assert.equal(anonVote.totalVoters, 1);
  assert.equal(anonVote.options[0].count, 1);
  assert.equal(anonVote.options[0].voted, true);
  assert.deepEqual(anonVote.options[0].voterIds, []); // anonymous hides voterIds

  // 5. GET /conversations/:id/messages populates & serializes pollId per viewer
  const ownerMessages = await request(
    "GET",
    `/conversations/${group._id}/messages`,
    null,
    owner.accessToken,
    200,
  );
  const anonMsgForOwner = ownerMessages.find((m) => m._id === anonRes.message._id);
  assert.ok(anonMsgForOwner.pollId);
  assert.equal(anonMsgForOwner.pollId.options[0].count, 1);
  assert.equal(anonMsgForOwner.pollId.options[0].voted, false); // owner did not vote
  assert.deepEqual(anonMsgForOwner.pollId.options[0].voterIds, []);

  // 6. Close poll permissions: regular member cannot close owner's poll (403)
  await request("PATCH", `/polls/${anonPoll._id}/close`, {}, member.accessToken, 403);

  // Deputy can close owner's poll (200)
  const closedAnon = await request(
    "PATCH",
    `/polls/${anonPoll._id}/close`,
    {},
    deputy.accessToken,
    200,
  );
  assert.ok(closedAnon.closedAt);

  // Creator (member) can close their own poll (200)
  const closedSingle = await request(
    "PATCH",
    `/polls/${singlePoll._id}/close`,
    {},
    member.accessToken,
    200,
  );
  assert.ok(closedSingle.closedAt);

  // Poll messages cannot be forwarded (422)
  await request(
    "POST",
    `/messages/${singleRes.message._id}/forwards`,
    { conversationId: direct._id, clientMessageId: randomUUID() },
    owner.accessToken,
    422,
  );

  // Voting after close returns 409
  await request(
    "POST",
    `/polls/${singlePoll._id}/votes`,
    { optionIds: [opt21.id] },
    deputy.accessToken,
    409,
  );

  console.log("group-polls test passed!");
} finally {
  io.close();
  server.close();
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
}
