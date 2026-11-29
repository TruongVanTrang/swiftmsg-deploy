import { createReadStream } from "node:fs";
import { writeFile, readFile, copyFile, unlink, stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  CopyObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { uploads } from "../shared/uploads.js";

function encodeContentDisposition(filename) {
  const safeAscii = (filename || "file").replace(/[^\x20-\x7E]/g, "_").replace(/["\\]/g, "_");
  const encoded = encodeURIComponent(filename || "file");
  return `attachment; filename="${safeAscii}"; filename*=UTF-8''${encoded}`;
}

export function isR2Configured(env = process.env) {
  const {
    R2_ACCOUNT_ID,
    R2_ACCESS_KEY_ID,
    R2_SECRET_ACCESS_KEY,
    R2_BUCKET_NAME,
  } = env;
  return Boolean(
    R2_ACCOUNT_ID &&
      R2_ACCESS_KEY_ID &&
      R2_SECRET_ACCESS_KEY &&
      R2_BUCKET_NAME &&
      !R2_ACCOUNT_ID.startsWith("your_"),
  );
}

export function getStorageDriver(env = process.env) {
  return (env.STORAGE_DRIVER || "local").toLowerCase() === "r2"
    ? "r2"
    : "local";
}

let cachedR2Client = null;
let cachedR2Fingerprint = "";

function getR2Client(env = process.env) {
  if (!isR2Configured(env)) {
    const err = new Error(
      "Cloudflare R2 chưa được cấu hình đầy đủ (R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME)",
    );
    err.statusCode = 503;
    throw err;
  }
  const fingerprint = `${env.R2_ACCOUNT_ID}:${env.R2_ACCESS_KEY_ID}:${env.R2_BUCKET_NAME}`;
  if (!cachedR2Client || cachedR2Fingerprint !== fingerprint) {
    cachedR2Client = new S3Client({
      region: "auto",
      endpoint: `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId: env.R2_ACCESS_KEY_ID,
        secretAccessKey: env.R2_SECRET_ACCESS_KEY,
      },
    });
    cachedR2Fingerprint = fingerprint;
  }
  return cachedR2Client;
}

export function createStorageService({
  driver,
  s3Client,
  bucket,
  localDir = uploads,
  env = process.env,
} = {}) {
  const resolveDriver = () => driver || getStorageDriver(env);
  const resolveClient = () => s3Client || getR2Client(env);
  const resolveBucket = () => bucket || env.R2_BUCKET_NAME;

  return {
    getDriver: resolveDriver,

    async putObject({ key, body, contentType }) {
      if (resolveDriver() === "r2") {
        await resolveClient().send(
          new PutObjectCommand({
            Bucket: resolveBucket(),
            Key: key,
            Body: body,
            ContentType: contentType || "application/octet-stream",
          }),
        );
        return;
      }
      await writeFile(path.join(localDir, key), body);
    },

    async copyObject({ sourceKey, destinationKey }) {
      if (resolveDriver() === "r2") {
        const b = resolveBucket();
        await resolveClient().send(
          new CopyObjectCommand({
            Bucket: b,
            CopySource: `${b}/${encodeURIComponent(sourceKey)}`,
            Key: destinationKey,
          }),
        );
        return;
      }
      await copyFile(
        path.join(localDir, sourceKey),
        path.join(localDir, destinationKey),
      );
    },

    async deleteObject(key) {
      if (!key) return;
      if (resolveDriver() === "r2") {
        await resolveClient()
          .send(
            new DeleteObjectCommand({
              Bucket: resolveBucket(),
              Key: key,
            }),
          )
          .catch(() => {});
        return;
      }
      await unlink(path.join(localDir, key)).catch(() => {});
    },

    async getObjectBuffer(key) {
      if (resolveDriver() === "r2") {
        const output = await resolveClient().send(
          new GetObjectCommand({
            Bucket: resolveBucket(),
            Key: key,
          }),
        );
        const body = output.Body;
        if (body && typeof body.transformToByteArray === "function") {
          return Buffer.from(await body.transformToByteArray());
        }
        const chunks = [];
        const stream =
          body instanceof ReadableStream ? Readable.fromWeb(body) : body;
        for await (const chunk of stream) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }
        return Buffer.concat(chunks);
      }
      return readFile(path.join(localDir, key));
    },

    async getPresignedDownloadUrl({ key, downloadName, expiresInSeconds = 300 }) {
      if (resolveDriver() !== "r2") return null;
      const command = new GetObjectCommand({
        Bucket: resolveBucket(),
        Key: key,
        ...(downloadName
          ? { ResponseContentDisposition: encodeContentDisposition(downloadName) }
          : {}),
      });
      return getSignedUrl(resolveClient(), command, {
        expiresIn: expiresInSeconds,
      });
    },

    async streamObjectToResponse({
      key,
      res,
      contentType,
      downloadName,
      cacheControl,
    }) {
      res.set("X-Content-Type-Options", "nosniff");
      if (contentType) res.set("Content-Type", contentType);
      if (cacheControl) res.set("Cache-Control", cacheControl);
      if (downloadName) {
        res.set("Content-Disposition", encodeContentDisposition(downloadName));
      }

      if (resolveDriver() === "r2") {
        const output = await resolveClient().send(
          new GetObjectCommand({
            Bucket: resolveBucket(),
            Key: key,
          }),
        );
        if (output.ContentLength != null) {
          res.set("Content-Length", String(output.ContentLength));
        }
        const body = output.Body;
        if (body && typeof body.pipe === "function") {
          body.pipe(res);
          return;
        }
        if (body && typeof body.transformToByteArray === "function") {
          const bytes = await body.transformToByteArray();
          res.end(Buffer.from(bytes));
          return;
        }
        if (body instanceof ReadableStream) {
          Readable.fromWeb(body).pipe(res);
          return;
        }
        res.end();
        return;
      }

      const fullPath = path.join(localDir, key);
      const info = await stat(fullPath);
      res.set("Content-Length", String(info.size));
      createReadStream(fullPath).pipe(res);
    },
  };
}

let activeStorage = createStorageService();

export const storage = {
  getDriver: () => activeStorage.getDriver(),
  putObject: (args) => activeStorage.putObject(args),
  copyObject: (args) => activeStorage.copyObject(args),
  deleteObject: (key) => activeStorage.deleteObject(key),
  getObjectBuffer: (key) => activeStorage.getObjectBuffer(key),
  getPresignedDownloadUrl: (args) => activeStorage.getPresignedDownloadUrl(args),
  streamObjectToResponse: (args) => activeStorage.streamObjectToResponse(args),
};

export function setActiveStorage(customStorage) {
  activeStorage = customStorage || createStorageService();
}
