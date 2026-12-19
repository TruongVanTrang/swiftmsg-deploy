import { createReadStream } from "node:fs";
import { writeFile, readFile, copyFile, unlink, stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import mongoose from "mongoose";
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
  const raw = (env.STORAGE_DRIVER || "local").toLowerCase();
  if (raw === "r2") return "r2";
  if (raw === "gridfs") return "gridfs";
  return "local";
}

function getGridFsBucket() {
  const db = mongoose.connection?.db;
  if (!db) {
    const err = new Error("MongoDB chưa kết nối để sử dụng GridFS");
    err.statusCode = 503;
    throw err;
  }
  return new mongoose.mongo.GridFSBucket(db, { bucketName: "uploads" });
}

async function gridFsFindByKey(bucket, key) {
  const rows = await bucket.find({ filename: key }).sort({ uploadDate: -1 }).limit(1).toArray();
  return rows[0] || null;
}

async function gridFsDeleteByKey(bucket, key) {
  const rows = await bucket.find({ filename: key }).toArray();
  for (const doc of rows) {
    await bucket.delete(doc._id).catch(() => {});
  }
}

async function gridFsPutObject({ key, body, contentType }) {
  const bucket = getGridFsBucket();
  await gridFsDeleteByKey(bucket, key);
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(body);
  await new Promise((resolve, reject) => {
    const uploadStream = bucket.openUploadStream(key, {
      metadata: { contentType: contentType || "application/octet-stream" },
    });
    uploadStream.on("finish", resolve);
    uploadStream.on("error", reject);
    Readable.from([buf]).pipe(uploadStream);
  });
}

async function gridFsGetBuffer(key) {
  const bucket = getGridFsBucket();
  const doc = await gridFsFindByKey(bucket, key);
  if (!doc) {
    const err = new Error("Không tìm thấy tệp trong GridFS");
    err.statusCode = 404;
    throw err;
  }
  return new Promise((resolve, reject) => {
    const chunks = [];
    const stream = bucket.openDownloadStream(doc._id);
    stream.on("data", (chunk) => chunks.push(chunk));
    stream.on("error", reject);
    stream.on("end", () => resolve(Buffer.concat(chunks)));
  });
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
      const activeDriver = resolveDriver();
      if (activeDriver === "r2") {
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
      if (activeDriver === "gridfs") {
        await gridFsPutObject({ key, body, contentType });
        return;
      }
      await writeFile(path.join(localDir, key), body);
    },

    async copyObject({ sourceKey, destinationKey }) {
      const activeDriver = resolveDriver();
      if (activeDriver === "r2") {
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
      if (activeDriver === "gridfs") {
        const bucket = getGridFsBucket();
        const srcDoc = await gridFsFindByKey(bucket, sourceKey);
        if (!srcDoc) {
          const err = new Error("Không tìm thấy tệp gốc trong GridFS");
          err.statusCode = 404;
          throw err;
        }
        const buf = await gridFsGetBuffer(sourceKey);
        await gridFsPutObject({
          key: destinationKey,
          body: buf,
          contentType: srcDoc.metadata?.contentType,
        });
        return;
      }
      await copyFile(
        path.join(localDir, sourceKey),
        path.join(localDir, destinationKey),
      );
    },

    async deleteObject(key) {
      if (!key) return;
      const activeDriver = resolveDriver();
      if (activeDriver === "r2") {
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
      if (activeDriver === "gridfs") {
        await gridFsDeleteByKey(getGridFsBucket(), key).catch(() => {});
        return;
      }
      await unlink(path.join(localDir, key)).catch(() => {});
    },

    async getObjectBuffer(key) {
      const activeDriver = resolveDriver();
      if (activeDriver === "r2") {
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
      if (activeDriver === "gridfs") {
        return gridFsGetBuffer(key);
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

      const activeDriver = resolveDriver();
      if (activeDriver === "r2") {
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

      if (activeDriver === "gridfs") {
        const bucket = getGridFsBucket();
        const doc = await gridFsFindByKey(bucket, key);
        if (!doc) {
          const err = new Error("Tệp không tồn tại");
          err.statusCode = 404;
          throw err;
        }
        if (!contentType && doc.metadata?.contentType) {
          res.set("Content-Type", doc.metadata.contentType);
        }
        res.set("Content-Length", String(doc.length));
        bucket.openDownloadStream(doc._id).pipe(res);
        return;
      }

      const fullPath = path.join(localDir, key);
      let info;
      try {
        info = await stat(fullPath);
      } catch (err) {
        if (err?.code === "ENOENT") {
          const notFound = new Error("Tệp không tồn tại");
          notFound.statusCode = 404;
          throw notFound;
        }
        throw err;
      }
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
