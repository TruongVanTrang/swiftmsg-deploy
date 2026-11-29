import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { Readable } from "node:stream";
import mongoose from "mongoose";
import { createServer } from "node:http";
import {
  PutObjectCommand,
  GetObjectCommand,
  CopyObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";

process.env.JWT_SECRET = randomBytes(48).toString("hex");
const { connectDatabase } = await import("../src/infrastructure/mongodb.js");
const database = "chatweb_r2_storage_test_" + Date.now();
await connectDatabase(
  `mongodb://127.0.0.1:27018/${database}?replicaSet=rs0&directConnection=true`,
);

const { createStorageService, setActiveStorage } =
  await import("../src/infrastructure/storage.service.js");

// In-memory S3/R2 mock client
const r2Store = new Map();
const mockS3Client = {
  config: {
    region: async () => "auto",
    endpoint: async () => ({
      protocol: "https:",
      hostname: "mock-account.r2.cloudflarestorage.com",
      path: "/",
    }),
    credentials: async () => ({
      accessKeyId: "test_access_key",
      secretAccessKey: "test_secret_key",
    }),
  },
  async send(command) {
    if (command instanceof PutObjectCommand) {
      const { Key, Body, ContentType } = command.input;
      r2Store.set(Key, { body: Buffer.from(Body), contentType: ContentType });
      return {};
    }
    if (command instanceof GetObjectCommand) {
      const entry = r2Store.get(command.input.Key);
      if (!entry) {
        const err = new Error("NoSuchKey");
        err.statusCode = 404;
        throw err;
      }
      return {
        ContentLength: entry.body.length,
        ContentType: entry.contentType,
        Body: Readable.from(entry.body),
      };
    }
    if (command instanceof CopyObjectCommand) {
      const [, ...keyParts] = command.input.CopySource.split("/");
      const sourceKey = decodeURIComponent(keyParts.join("/"));
      const entry = r2Store.get(sourceKey);
      if (!entry) throw new Error("Copy source missing");
      r2Store.set(command.input.Key, {
        body: Buffer.from(entry.body),
        contentType: entry.contentType,
      });
      return {};
    }
    if (command instanceof DeleteObjectCommand) {
      r2Store.delete(command.input.Key);
      return {};
    }
    throw new Error("Unsupported S3 command: " + command.constructor.name);
  },
};

setActiveStorage(
  createStorageService({
    driver: "r2",
    s3Client: mockS3Client,
    bucket: "chatweb-test-bucket",
  }),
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
  const email = `r2_user${index}@example.test`;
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
      displayName: `R2 User ${index}`,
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
  // 1. Health reports storage driver = r2
  const health = await request("GET", "/health");
  assert.equal(health.storage, "r2");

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

  // 2. Upload file goes to R2 store (not local disk)
  const payloadText = "Nội dung tệp lưu trên Cloudflare R2";
  const form = new FormData();
  form.append(
    "file",
    new Blob([payloadText], { type: "text/plain" }),
    "Tài liệu R2.txt",
  );
  const uploadRes = await fetch(
    base + "/attachments?conversationId=" + chat._id,
    {
      method: "POST",
      headers: { Authorization: "Bearer " + a.accessToken },
      body: form,
    },
  );
  assert.equal(uploadRes.status, 201);
  const attachment = await uploadRes.json();
  assert.equal(attachment.originalName, "Tài liệu R2.txt");
  assert.ok(r2Store.has(attachment.objectKey));

  // Attach to message
  const msg = await request(
    "POST",
    `/conversations/${chat._id}/messages`,
    { attachmentId: attachment._id, clientMessageId: "r2-msg-1" },
    a.accessToken,
    201,
  );

  // 3. Member B can stream content from R2; outsider gets 403
  const downloadB = await fetch(
    base + `/attachments/${attachment._id}/content`,
    { headers: { Authorization: "Bearer " + b.accessToken } },
  );
  assert.equal(downloadB.status, 200);
  assert.equal(await downloadB.text(), payloadText);

  const downloadOutsider = await fetch(
    base + `/attachments/${attachment._id}/content`,
    { headers: { Authorization: "Bearer " + outsider.accessToken } },
  );
  assert.equal(downloadOutsider.status, 403);

  // 4. Forward message copies object in R2
  const forwarded = await request(
    "POST",
    `/messages/${msg._id}/forwards`,
    { conversationId: chat._id, clientMessageId: "r2-fwd-1" },
    a.accessToken,
    201,
  );
  const forwardedFiles = await request(
    "GET",
    `/messages/${forwarded._id}/attachments`,
    null,
    b.accessToken,
  );
  assert.equal(forwardedFiles.length, 1);
  assert.notEqual(forwardedFiles[0].objectKey, attachment.objectKey);
  assert.ok(r2Store.has(forwardedFiles[0].objectKey));

  // 5. Recalled message blocks download with 410
  await request(
    "PATCH",
    `/messages/${msg._id}`,
    { recalled: true },
    a.accessToken,
  );
  const afterRecall = await fetch(
    base + `/attachments/${attachment._id}/content`,
    { headers: { Authorization: "Bearer " + b.accessToken } },
  );
  assert.equal(afterRecall.status, 410);

  console.log(
    "PASS R2 Storage: PutObject, GetObject stream, CopyObject forward, access control (403), recall block (410) and UTF-8 filenames.",
  );
} finally {
  setActiveStorage(null);
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  await new Promise((resolve) => io.close(resolve));
}
