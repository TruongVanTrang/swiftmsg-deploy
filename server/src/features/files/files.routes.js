import { Router } from "express";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { Message, Attachment } from "../../models.js";
import { fail, same, membership } from "../../shared/chat-access.js";
import { upload } from "../../shared/uploads.js";
import { storage } from "../../infrastructure/storage.service.js";

export const router = Router();

async function ensureReadableAttachment(attachmentId, userId) {
  const a = await Attachment.findById(attachmentId);
  if (!a) fail(404, "Not found");
  await membership(a.conversationId, userId);
  if (!a.messageId && !same(a.uploadedBy, userId)) fail(403, "Not attached");
  if (
    a.messageId &&
    (await Message.exists({ _id: a.messageId, recalledAt: { $ne: null } }))
  )
    fail(410, "Message recalled");
  return a;
}

router.post(
  "/attachments",
  async (req, res, next) => {
    try {
      await membership(req.query.conversationId, req.user._id);
      next();
    } catch (e) {
      next(e);
    }
  },
  upload.single("file"),
  async (req, res) => {
    if (!req.file) fail(422, "File required");
    const rawDuration = Number(req.body?.durationSeconds ?? req.query?.durationSeconds ?? 0);
    const durationSeconds =
      Number.isFinite(rawDuration) && rawDuration > 0
        ? Math.min(3600, Math.round(rawDuration * 10) / 10)
        : 0;
    let waveform = [];
    const rawWaveform = req.body?.waveform;
    if (typeof rawWaveform === "string" && rawWaveform.trim()) {
      try {
        const parsed = JSON.parse(rawWaveform);
        if (Array.isArray(parsed)) {
          waveform = parsed
            .slice(0, 64)
            .map((n) => Math.max(5, Math.min(100, Math.round(Number(n) || 0))));
        }
      } catch {
        waveform = [];
      }
    }
    const objectKey = randomUUID();
    await storage.putObject({
      key: objectKey,
      body: req.file.buffer,
      contentType: req.file.mimetype,
    });
    try {
      const created = await Attachment.create({
        uploadedBy: req.user._id,
        conversationId: req.query.conversationId,
        purpose: "message",
        objectKey,
        originalName: path.basename(req.file.originalname),
        mimeType: req.file.mimetype,
        sizeBytes: req.file.size,
        durationSeconds,
        waveform,
      });
      res.status(201).json(created);
    } catch (err) {
      await storage.deleteObject(objectKey);
      throw err;
    }
  },
);

router.get("/attachments/:id/content", async (req, res) => {
  const a = await ensureReadableAttachment(req.params.id, req.user._id);
  await storage.streamObjectToResponse({
    key: a.objectKey,
    res,
    contentType: a.mimeType,
    downloadName: a.originalName,
  });
});

router.get("/attachments/:id/download-url", async (req, res) => {
  const a = await ensureReadableAttachment(req.params.id, req.user._id);
  const driver = storage.getDriver();
  if (driver === "r2") {
    const url = await storage.getPresignedDownloadUrl({
      key: a.objectKey,
      downloadName: a.originalName,
      expiresInSeconds: 300,
    });
    return res.json({ driver: "r2", url, expiresIn: 300 });
  }
  res.json({
    driver: "local",
    url: `/api/attachments/${a._id}/content`,
    expiresIn: null,
  });
});
