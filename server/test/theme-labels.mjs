import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import mongoose from "mongoose";
import { createServer } from "node:http";

process.env.JWT_SECRET = randomBytes(48).toString("hex");
const { connectDatabase } = await import("../src/infrastructure/mongodb.js");
const database = "chatweb_theme_labels_test_" + Date.now();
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
  const email = `theme_lbl_${index}@example.test`;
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
      displayName: `Theme User ${index}`,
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
  const [a, b] = [await createUser(1), await createUser(2)];

  // 1. Default settings include light theme and 4 default chatLabels
  const me1 = await request("GET", "/users/me", null, a.accessToken);
  assert.equal(me1.settings.theme, "light");
  assert.equal(me1.settings.chatLabels.length, 4);

  // 2. Update theme to dark + reject invalid theme
  await request("PATCH", "/users/me", { theme: "neon" }, a.accessToken, 422);
  const meDark = await request(
    "PATCH",
    "/users/me",
    { theme: "dark" },
    a.accessToken,
  );
  assert.equal(meDark.settings.theme, "dark");

  // 3. Customize chatLabels
  const meLabels = await request(
    "PATCH",
    "/users/me",
    {
      chatLabels: [
        { id: "do-an", name: "Đồ án VIP", color: "#0f9d58" },
        { id: "vip", name: "Ưu tiên", color: "#dc2626" },
      ],
    },
    a.accessToken,
  );
  assert.equal(meLabels.settings.chatLabels.length, 2);

  // 4. Assign labels per user on conversation (isolated per member)
  const chat = await request(
    "POST",
    "/conversations",
    { type: "direct", userId: b.user._id },
    a.accessToken,
    201,
  );
  const pref = await request(
    "PATCH",
    `/conversations/${chat._id}/preferences`,
    { labelIds: ["do-an", "vip", "do-an"] },
    a.accessToken,
  );
  assert.deepEqual(pref.labelIds, ["do-an", "vip"]);

  // Assigning > 2 labels to a single conversation is rejected (422)
  await request(
    "PATCH",
    `/conversations/${chat._id}/preferences`,
    { labelIds: ["do-an", "vip", "ban-be"] },
    a.accessToken,
    422,
  );

  // Filter by labelId returns chat for A, but NOT for B (B has no labels)
  const listA = await request(
    "GET",
    "/conversations?labelId=vip",
    null,
    a.accessToken,
  );
  assert.equal(listA.length, 1);
  assert.deepEqual(listA[0].labelIds, ["do-an", "vip"]);

  const listB = await request(
    "GET",
    "/conversations?labelId=vip",
    null,
    b.accessToken,
  );
  assert.equal(listB.length, 0);

  console.log(
    "PASS Slice 7 (Dark Mode & Chat Labels): theme persistence, custom labels, per-member label isolation and filtering.",
  );
} finally {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  await new Promise((resolve) => io.close(resolve));
}
