import path from "node:path";
import { inflateRawSync, inflateSync } from "node:zlib";
import sharp from "sharp";
import { Attachment, Conversation, DocumentChunk } from "../../models.js";
import { storage } from "../../infrastructure/storage.service.js";
import { normalizeVietnamese } from "../../shared/text.js";
import { embedText, extractTextFromImage } from "./llm.service.js";

const TEXT_EXTENSIONS = new Set([".txt", ".md", ".csv", ".json", ".log"]);
const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif"]);
const TEXT_MIMES = new Set([
  "text/plain",
  "text/markdown",
  "text/csv",
  "application/json",
]);

function isSupportedImage(originalName = "", mimeType = "") {
  const ext = path.extname(originalName).toLowerCase();
  return IMAGE_EXTENSIONS.has(ext) || Boolean(mimeType && mimeType.startsWith("image/"));
}

function extractZipEntry(buffer, targetName) {
  // Tìm End of Central Directory (signature 0x06054b50)
  let eocdOffset = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65557); i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) return null;

  const cdOffset = buffer.readUInt32LE(eocdOffset + 16);
  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  let offset = cdOffset;

  for (let i = 0; i < totalEntries; i++) {
    if (offset + 46 > buffer.length || buffer.readUInt32LE(offset) !== 0x02014b50) {
      break;
    }
    const compressionMethod = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const nameLen = buffer.readUInt16LE(offset + 28);
    const extraLen = buffer.readUInt16LE(offset + 30);
    const commentLen = buffer.readUInt16LE(offset + 32);
    const localHeaderOffset = buffer.readUInt32LE(offset + 42);
    const fileName = buffer.toString("utf8", offset + 46, offset + 46 + nameLen);

    if (fileName === targetName) {
      const localNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
      const localExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
      const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
      const compressed = buffer.subarray(dataStart, dataStart + compressedSize);
      if (compressionMethod === 0) return compressed;
      if (compressionMethod === 8) return inflateRawSync(compressed);
      return null;
    }
    offset += 46 + nameLen + extraLen + commentLen;
  }
  return null;
}

function extractDocxText(buffer) {
  const xmlBuf = extractZipEntry(buffer, "word/document.xml");
  if (!xmlBuf) return "";
  const xml = xmlBuf.toString("utf8");
  return xml
    .replace(/<\/w:p>/g, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function decodePdfString(raw) {
  return raw
    .replace(/\\n/g, "\n")
    .replace(/\\r/g, "\r")
    .replace(/\\t/g, "\t")
    .replace(/\\\(/g, "(")
    .replace(/\\\)/g, ")")
    .replace(/\\\\/g, "\\");
}

function extractPdfTextFromStream(str) {
  const pieces = [];
  const tjMatches = str.matchAll(/\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*Tj/g);
  for (const m of tjMatches) pieces.push(decodePdfString(m[1]));
  const tjArrayMatches = str.matchAll(/\[([\s\S]*?)\]\s*TJ/g);
  for (const m of tjArrayMatches) {
    const inner = [];
    for (const s of m[1].matchAll(/\(([^()\\]*(?:\\.[^()\\]*)*)\)/g)) {
      inner.push(decodePdfString(s[1]));
    }
    if (inner.length) pieces.push(inner.join(""));
  }
  return pieces.join(" ").replace(/\s+/g, " ").trim();
}

function extractPdfText(buffer) {
  const latin = buffer.toString("latin1");
  const texts = [];
  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match;
  while ((match = streamRegex.exec(latin)) !== null) {
    const rawBytes = Buffer.from(match[1], "latin1");
    let decoded = "";
    try {
      decoded = inflateSync(rawBytes).toString("latin1");
    } catch {
      decoded = match[1];
    }
    const text = extractPdfTextFromStream(decoded);
    if (text) texts.push(text);
  }
  if (!texts.length) {
    const fallback = extractPdfTextFromStream(latin);
    if (fallback) texts.push(fallback);
  }
  return texts.join("\n").trim();
}

export function extractDocumentText(buffer, { originalName = "", mimeType = "" }) {
  const ext = path.extname(originalName).toLowerCase();
  if (TEXT_EXTENSIONS.has(ext) || TEXT_MIMES.has(mimeType)) {
    return buffer.toString("utf8").trim();
  }
  if (
    ext === ".docx" ||
    mimeType ===
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  ) {
    return extractDocxText(buffer);
  }
  if (ext === ".pdf" || mimeType === "application/pdf") {
    return extractPdfText(buffer);
  }
  return null;
}

export function splitTextIntoChunks(text, chunkSize = 800, overlap = 120) {
  const cleaned = text.replace(/\r\n/g, "\n").trim();
  if (!cleaned) return [];
  const chunks = [];
  let start = 0;
  while (start < cleaned.length) {
    let end = Math.min(cleaned.length, start + chunkSize);
    if (end < cleaned.length) {
      const lastBreak = Math.max(
        cleaned.lastIndexOf("\n", end),
        cleaned.lastIndexOf(" ", end),
      );
      if (lastBreak > start + Math.floor(chunkSize * 0.5)) {
        end = lastBreak;
      }
    }
    const slice = cleaned.slice(start, end).trim();
    if (slice) chunks.push(slice);
    if (end >= cleaned.length) break;
    start = Math.max(end - overlap, start + 1);
  }
  return chunks;
}

export async function indexGroupDocument({ groupId, fileId, messageId }) {
  const [group, file] = await Promise.all([
    Conversation.findById(groupId).lean(),
    Attachment.findById(fileId),
  ]);
  if (!group || group.type !== "group" || !group.aiEnabled || !file) {
    return { skipped: true };
  }

  file.aiIndexStatus = "processing";
  file.aiIndexError = "";
  await file.save();

  try {
    const buffer = await storage.getObjectBuffer(file.objectKey);
    let extracted = extractDocumentText(buffer, {
      originalName: file.originalName,
      mimeType: file.mimeType,
    });

    if (
      extracted === null &&
      isSupportedImage(file.originalName, file.mimeType)
    ) {
      // Thu gọn ảnh quá lớn (tối đa 1600px) trước khi gửi sang Gemini Vision cho nhanh & nhẹ
      let visionBuf = buffer;
      let visionMime = file.mimeType || "image/png";
      if (buffer.length > 2 * 1024 * 1024) {
        visionBuf = await sharp(buffer)
          .resize(1600, 1600, { fit: "inside", withoutEnlargement: true })
          .jpeg({ quality: 85 })
          .toBuffer();
        visionMime = "image/jpeg";
      }
      extracted = await extractTextFromImage({
        buffer: visionBuf,
        mimeType: visionMime,
        originalName: file.originalName,
      });
    }

    if (extracted === null) {
      file.aiIndexStatus = "failed";
      file.aiIndexError =
        "Định dạng chưa hỗ trợ trích xuất tự động (hỗ trợ .txt, .md, .csv, .json, .docx, .pdf và ảnh .png, .jpg, .webp)";
      file.aiChunkCount = 0;
      await file.save();
      return { status: "failed", reason: file.aiIndexError };
    }

    const pieces = splitTextIntoChunks(extracted);
    if (!pieces.length) {
      file.aiIndexStatus = "failed";
      file.aiIndexError = "Tệp không có nội dung văn bản để lập chỉ mục";
      file.aiChunkCount = 0;
      await file.save();
      return { status: "failed", reason: file.aiIndexError };
    }

    await DocumentChunk.deleteMany({ groupId: group._id, fileId: file._id });
    const docsToInsert = [];
    let embeddedCount = 0;
    const BATCH_SIZE = 4;
    for (let i = 0; i < pieces.length; i += BATCH_SIZE) {
      const batch = pieces.slice(i, i + BATCH_SIZE);
      const vectors = await Promise.all(
        batch.map((text) =>
          embedText(text, { taskType: "RETRIEVAL_DOCUMENT" }).catch(() => []),
        ),
      );
      batch.forEach((text, offset) => {
        const idx = i + offset;
        const embedding = Array.isArray(vectors[offset]) ? vectors[offset] : [];
        if (embedding.length) embeddedCount += 1;
        docsToInsert.push({
          groupId: group._id,
          fileId: file._id,
          messageId: messageId || file.messageId || undefined,
          fileName: file.originalName,
          chunkIndex: idx,
          page: Math.floor(idx / 3) + 1,
          text,
          normalizedText: normalizeVietnamese(text),
          embedding,
          status: "ready",
        });
      });
    }
    await DocumentChunk.insertMany(docsToInsert);

    file.aiIndexStatus = "ready";
    file.aiIndexError = "";
    file.aiChunkCount = pieces.length;
    file.aiIndexedAt = new Date();
    await file.save();

    return { status: "ready", chunkCount: pieces.length, embeddedCount };
  } catch (err) {
    file.aiIndexStatus = "failed";
    file.aiIndexError = err.message || "Lỗi xử lý tài liệu";
    file.aiChunkCount = 0;
    await file.save();
    return { status: "failed", reason: file.aiIndexError };
  }
}
