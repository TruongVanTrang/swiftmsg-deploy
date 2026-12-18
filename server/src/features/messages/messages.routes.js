import { Router } from "express";
import mongoose from "mongoose";
import {
  Conversation,
  Message,
  MessagePin,
  Attachment,
  DocumentChunk,
} from "../../models.js";
import { fail, same, membership, notify } from "../../shared/chat-access.js";
import { normalizeVietnamese, escapeRegex } from "../../shared/text.js";
import { storage } from "../../infrastructure/storage.service.js";
import { enqueueDocumentIndex } from "../ai/ai.queue.js";
import { serializePoll } from "../polls/polls.routes.js";
import { randomUUID } from "node:crypto";
export const router = Router();

function formatMessageWithPoll(doc, userId) {
  if (!doc) return doc;
  const obj = typeof doc.toObject === "function" ? doc.toObject() : doc;
  if (obj.pollId && typeof obj.pollId === "object" && obj.pollId.question) {
    obj.pollId = serializePoll(obj.pollId, userId);
  }
  return obj;
}
router.get("/conversations/:id/messages", async (req, res) => {
  await membership(req.params.id, req.user._id);
  const query = {
    conversationId: req.params.id,
    deletedForUserIds: { $ne: req.user._id },
  };
  if (req.query.around) {
    const seq = Number(req.query.around);
    if (!Number.isFinite(seq)) fail(422, "Invalid cursor");
    query.seq = { $gte: Math.max(1, seq - 24), $lte: seq + 25 };
  }
  if (req.query.before) query.seq = { $lt: Number(req.query.before) };
  if (req.query.q !== undefined) {
    const raw = String(req.query.q);
    if (raw.length > 100) fail(422, "Từ khóa tìm kiếm tối đa 100 ký tự");
    const term = normalizeVietnamese(raw);
    if (!term) return res.json([]);
    const regex = new RegExp(escapeRegex(term));
    const candidates = await Message.find({
      conversationId: req.params.id,
      recalledAt: null,
      deletedForUserIds: { $ne: req.user._id },
      $or: [
        { normalizedContent: { $regex: regex } },
        { normalizedContent: { $exists: false } },
      ],
    })
      .sort({ seq: -1 })
      .limit(100)
      .populate("senderId", "displayName avatarKey")
      .populate("pollId")
      .populate({
        path: "replyToId",
        select: "content recalledAt type senderId",
        populate: { path: "senderId", select: "displayName" },
      });
    const matched = candidates
      .filter((m) => {
        const norm = m.normalizedContent || normalizeVietnamese(m.content);
        return norm.includes(term);
      })
      .slice(0, 50)
      .reverse()
      .map((m) => formatMessageWithPoll(m, req.user._id));
    return res.json(matched);
  }
  const rows = (
    await Message.find(query)
      .sort({ seq: -1 })
      .limit(50)
      .populate("senderId", "displayName avatarKey")
      .populate("pollId")
      .populate({
        path: "replyToId",
        select: "content recalledAt type senderId",
        populate: { path: "senderId", select: "displayName" },
      })
  )
    .reverse()
    .map((m) => formatMessageWithPoll(m, req.user._id));
  res.json(rows);
});

router.post("/conversations/:id/messages", async (req, res, next) => {
  if (req.body.attachmentId) return next();
  await membership(req.params.id, req.user._id);
  if (
    typeof req.body.content !== "string" ||
    !req.body.content.trim() ||
    typeof req.body.clientMessageId !== "string"
  )
    fail(422, "Content and clientMessageId required");
  let msg;
  await mongoose.connection.transaction(async (session) => {
    msg = await Message.findOne({
      conversationId: req.params.id,
      senderId: req.user._id,
      clientMessageId: req.body.clientMessageId,
    }).session(session);
    if (msg) return;
    const c = await Conversation.findByIdAndUpdate(
      req.params.id,
      { $inc: { nextSeq: 1 } },
      { returnDocument: "after", session },
    );
    if (
      req.body.replyToId &&
      !(await Message.exists({
        _id: req.body.replyToId,
        conversationId: c._id,
        recalledAt: null,
      }).session(session))
    )
      fail(422, "Invalid reply");
    const content = req.body.content.trim();
    const mentions = Array.isArray(req.body.mentions)
      ? [
          ...new Set(
            req.body.mentions.filter(
              (id) => typeof id === "string" && mongoose.isObjectIdOrHexString(id),
            ),
          ),
        ].slice(0, 30)
      : [];
    [msg] = await Message.create(
      [
        {
          conversationId: c._id,
          senderId: req.user._id,
          seq: c.nextSeq,
          content,
          normalizedContent: normalizeVietnamese(content),
          clientMessageId: req.body.clientMessageId,
          replyToId: req.body.replyToId,
          ...(mentions.length ? { mentions } : {}),
        },
      ],
      { session, ordered: true },
    );
    await Conversation.updateOne(
      { _id: c._id },
      { $set: { lastMessageId: msg._id, lastMessageAt: msg.createdAt } },
      { session },
    );
  });
  await notify(req, req.params.id, "message.created", msg);
  res.status(201).json(msg);
});

router.patch("/messages/:id", async (req, res) => {
  const m = await Message.findById(req.params.id);
  if (!m) fail(404, "Not found");
  await membership(m.conversationId, req.user._id);

  // Thu hồi / xóa chỉ ở phía người dùng hiện tại
  if (req.body.scope === "self" || req.body.deleteForMe === true) {
    if (!same(m.senderId, req.user._id) && req.body.scope === "self") {
      fail(403, "Access denied");
    }
    const updated = await Message.findByIdAndUpdate(
      m._id,
      { $addToSet: { deletedForUserIds: req.user._id } },
      { returnDocument: "after" },
    );
    return res.json(updated);
  }

  // Chỉnh sửa nội dung tin nhắn văn bản (trong vòng 15 phút)
  if ("content" in req.body) {
    if (!same(m.senderId, req.user._id))
      fail(403, "Chỉ người gửi mới có thể chỉnh sửa tin nhắn");
    if (m.recalledAt) fail(409, "Không thể chỉnh sửa tin nhắn đã thu hồi");
    if (m.type !== "text")
      fail(422, "Chỉ hỗ trợ chỉnh sửa tin nhắn văn bản");
    const elapsedMs = Date.now() - new Date(m.createdAt).getTime();
    if (elapsedMs > 15 * 60 * 1000)
      fail(403, "Chỉ có thể chỉnh sửa tin nhắn trong vòng 15 phút sau khi gửi");
    if (
      typeof req.body.content !== "string" ||
      !req.body.content.trim() ||
      req.body.content.trim().length > 10000
    )
      fail(422, "Nội dung tin nhắn phải từ 1 đến 10.000 ký tự");
    const nextContent = req.body.content.trim();
    if (nextContent === m.content) return res.json(m);
    const now = new Date();
    m.editHistory = [
      ...(m.editHistory || []).slice(-19),
      { content: m.content, editedAt: now },
    ];
    m.content = nextContent;
    m.normalizedContent = normalizeVietnamese(nextContent);
    m.editedAt = now;
    await m.save();
    await notify(req, m.conversationId, "message.updated", m);
    return res.json(m);
  }

  // Thu hồi với cả hai bên (chỉ người gửi)
  if (!same(m.senderId, req.user._id) || req.body.recalled !== true)
    fail(403, "Access denied");
  m.content = "";
  m.normalizedContent = "";
  m.recalledAt = new Date();
  await m.save();
  await MessagePin.deleteMany({ messageId: m._id });
  await DocumentChunk.deleteMany({ messageId: m._id });
  await notify(req, m.conversationId, "message.updated", m);
  res.json(m);
});

router.get("/conversations/:id/pins", async (req, res) => {
  await membership(req.params.id, req.user._id);
  res.json(
    await MessagePin.find({ conversationId: req.params.id }).populate(
      "messageId",
    ),
  );
});

router.put("/messages/:id/pin", async (req, res) => {
  const m = await Message.findById(req.params.id);
  if (!m || m.recalledAt) fail(404, "Message not found");
  await membership(m.conversationId, req.user._id);
  const pin = await MessagePin.findOneAndUpdate(
    { messageId: m._id },
    {
      $setOnInsert: {
        conversationId: m.conversationId,
        pinnedBy: req.user._id,
      },
    },
    { upsert: true, returnDocument: "after" },
  );
  await notify(req, m.conversationId, "message.updated", m);
  res.json(pin);
});

router.delete("/messages/:id/pin", async (req, res) => {
  const m = await Message.findById(req.params.id);
  if (!m) fail(404, "Not found");
  await membership(m.conversationId, req.user._id);
  await MessagePin.deleteOne({ messageId: m._id });
  await notify(req, m.conversationId, "message.updated", m);
  res.sendStatus(204);
});

const ALLOWED_REACTIONS = new Set(["👍", "❤️", "😂", "😮", "😢", "😡"]);

router.put("/messages/:id/reactions", async (req, res) => {
  const m = await Message.findById(req.params.id);
  if (!m || m.recalledAt) fail(404, "Message not found");
  await membership(m.conversationId, req.user._id);
  const emoji = typeof req.body?.emoji === "string" ? req.body.emoji.trim() : "";
  if (!ALLOWED_REACTIONS.has(emoji)) {
    fail(422, "Biểu cảm không được hỗ trợ");
  }
  const existingIdx = (m.reactions || []).findIndex(
    (r) => same(r.userId, req.user._id) && r.emoji === emoji,
  );
  if (existingIdx >= 0) {
    m.reactions.splice(existingIdx, 1);
  } else {
    // Mỗi người dùng giữ tối đa 1 cảm xúc gần nhất trên mỗi tin nhắn (hoặc đổi cảm xúc kiểu Zalo)
    const prevIdx = (m.reactions || []).findIndex((r) =>
      same(r.userId, req.user._id),
    );
    if (prevIdx >= 0) {
      m.reactions[prevIdx].emoji = emoji;
    } else {
      m.reactions.push({ emoji, userId: req.user._id });
    }
  }
  await m.save();
  await notify(req, m.conversationId, "message.updated", m);
  res.json(m);
});

router.post("/conversations/:id/messages", async (req, res) => {
  await membership(req.params.id, req.user._id);
  let msg;
  let shouldIndexFileId = null;
  await mongoose.connection.transaction(async (session) => {
    msg = await Message.findOne({
      conversationId: req.params.id,
      senderId: req.user._id,
      clientMessageId: req.body.clientMessageId,
    }).session(session);
    if (msg) return;
    const a = await Attachment.findOne({
      _id: req.body.attachmentId,
      uploadedBy: req.user._id,
      conversationId: req.params.id,
      status: "ready",
    }).session(session);
    if (!a) fail(422, "Attachment not ready");
    const c = await Conversation.findByIdAndUpdate(
      req.params.id,
      { $inc: { nextSeq: 1 } },
      { returnDocument: "after", session },
    );
    const isAudio = Boolean(a.mimeType && a.mimeType.startsWith("audio/"));
    const isVoice = isAudio && (req.body.voice === true || a.durationSeconds > 0);
    let displayContent = a.originalName;
    if (isVoice) {
      const totalSec = Math.max(1, Math.round(a.durationSeconds || 0));
      const mm = Math.floor(totalSec / 60);
      const ss = String(totalSec % 60).padStart(2, "0");
      displayContent = `Tin nhắn thoại (${mm}:${ss})`;
    }
    [msg] = await Message.create(
      [
        {
          conversationId: c._id,
          senderId: req.user._id,
          seq: c.nextSeq,
          type: "attachment",
          content: displayContent,
          normalizedContent: normalizeVietnamese(displayContent),
          clientMessageId: req.body.clientMessageId,
          ...(req.body.replyToId ? { replyToId: req.body.replyToId } : {}),
        },
      ],
      { session, ordered: true },
    );
    a.messageId = msg._id;
    a.status = "attached";
    if (c.type === "group" && c.aiEnabled && !isAudio) {
      a.aiIndexStatus = "pending";
      shouldIndexFileId = a._id;
    }
    await a.save({ session });
    await Conversation.updateOne(
      { _id: c._id },
      { $set: { lastMessageId: msg._id, lastMessageAt: msg.createdAt } },
      { session },
    );
  });
  if (shouldIndexFileId) {
    enqueueDocumentIndex(
      {
        groupId: req.params.id,
        fileId: shouldIndexFileId,
        messageId: msg._id,
      },
      {
        onIndexed: ({ groupId, fileId, result }) =>
          notify(req, groupId, "ai.document.indexed", {
            groupId,
            fileId,
            status: result?.status || "ready",
          }),
      },
    ).catch(async () => {
      await Attachment.updateOne(
        { _id: shouldIndexFileId, aiIndexStatus: "pending" },
        {
          $set: {
            aiIndexStatus: "failed",
            aiIndexError: "Hàng đợi AI (Redis) chưa sẵn sàng",
          },
        },
      );
    });
  }
  await notify(req, req.params.id, "message.created", msg);
  res.status(201).json(msg);
});

router.get("/messages/:id/attachments", async (req, res) => {
  const m = await Message.findById(req.params.id);
  if (!m) fail(404, "Not found");
  await membership(m.conversationId, req.user._id);
  res.json(m.recalledAt ? [] : await Attachment.find({ messageId: m._id }));
});

router.post("/messages/:id/forwards", async (req, res) => {
  const source = await Message.findById(req.params.id);
  if (!source || source.recalledAt) fail(404, "Not found");
  if (source.type === "poll") {
    fail(422, "Không thể chuyển tiếp tin nhắn bình chọn");
  }
  await membership(source.conversationId, req.user._id);
  await membership(req.body.conversationId, req.user._id);

  let msg;
  await mongoose.connection.transaction(async (session) => {
    msg = await Message.findOne({
      conversationId: req.body.conversationId,
      senderId: req.user._id,
      clientMessageId: req.body.clientMessageId,
    }).session(session);
    if (msg) return;
    const c = await Conversation.findByIdAndUpdate(
      req.body.conversationId,
      { $inc: { nextSeq: 1 } },
      { returnDocument: "after", session },
    );
    [msg] = await Message.create(
      [
        {
          conversationId: c._id,
          senderId: req.user._id,
          seq: c.nextSeq,
          type: source.type,
          content: source.content,
          normalizedContent: normalizeVietnamese(source.content),
          forwardedFromId: source._id,
          clientMessageId: req.body.clientMessageId,
        },
      ],
      { session, ordered: true },
    );
    const files = await Attachment.find({ messageId: source._id }).session(
      session,
    );
    for (const file of files) {
      const objectKey = randomUUID();
      await storage.copyObject({
        sourceKey: file.objectKey,
        destinationKey: objectKey,
      });
      await Attachment.create(
        [
          {
            uploadedBy: req.user._id,
            conversationId: c._id,
            messageId: msg._id,
            purpose: "message",
            objectKey,
            originalName: file.originalName,
            mimeType: file.mimeType,
            sizeBytes: file.sizeBytes,
            status: "attached",
          },
        ],
        { session, ordered: true },
      );
    }
    await Conversation.updateOne(
      { _id: c._id },
      { $set: { lastMessageId: msg._id, lastMessageAt: msg.createdAt } },
      { session },
    );
  });
  await notify(req, msg.conversationId, "message.created", msg);
  res.status(201).json(msg);
});
router.get("/messages/:id", async (req, res) => {
  const message = await Message.findById(req.params.id);
  if (!message) fail(404, "Not found");
  await membership(message.conversationId, req.user._id);
  res.json(message);
});
