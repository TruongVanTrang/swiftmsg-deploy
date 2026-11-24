import { Router } from "express";
import { Message, Attachment } from "../../models.js";
import { fail, same, membership } from "../../shared/chat-access.js";
import { upload, uploads } from "../../shared/uploads.js";
import path from "node:path";
export const router = Router();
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
    res.status(201).json(
      await Attachment.create({
        uploadedBy: req.user._id,
        conversationId: req.query.conversationId,
        purpose: "message",
        objectKey: req.file.filename,
        originalName: path.basename(req.file.originalname),
        mimeType: req.file.mimetype,
        sizeBytes: req.file.size,
      }),
    );
  },
);

router.get("/attachments/:id/content", async (req, res) => {
  const a = await Attachment.findById(req.params.id);
  if (!a) fail(404, "Not found");
  await membership(a.conversationId, req.user._id);
  if (!a.messageId && !same(a.uploadedBy, req.user._id))
    fail(403, "Not attached");
  if (
    a.messageId &&
    (await Message.exists({ _id: a.messageId, recalledAt: { $ne: null } }))
  )
    fail(410, "Message recalled");
  res.set("X-Content-Type-Options", "nosniff");
  res.download(path.join(uploads, a.objectKey), a.originalName);
});
