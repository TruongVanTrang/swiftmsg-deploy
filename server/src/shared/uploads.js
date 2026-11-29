import multer from "multer";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";

export const uploads = fileURLToPath(
  new URL("../../uploads/", import.meta.url),
);
await mkdir(uploads, { recursive: true });
export const upload = multer({
  defParamCharset: "utf8",
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024, files: 1 },
});
