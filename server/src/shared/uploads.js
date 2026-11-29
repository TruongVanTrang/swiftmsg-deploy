import multer from "multer";
import { randomUUID } from "node:crypto";
import { mkdir, copyFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const uploads = fileURLToPath(
  new URL("../../uploads/", import.meta.url),
);
await mkdir(uploads, { recursive: true });
export const upload = multer({
  defParamCharset: "utf8",
  storage: multer.diskStorage({
    destination: uploads,
    filename: (req, file, cb) => cb(null, randomUUID()),
  }),
  limits: { fileSize: 20 * 1024 * 1024, files: 1 },
});
