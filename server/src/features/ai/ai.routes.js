import { Router } from "express";
import {
  Attachment,
  Conversation,
  AiRequest,
  Message,
} from "../../models.js";
import { fail, membership, notify } from "../../shared/chat-access.js";
import { enqueueDocumentIndex } from "./ai.queue.js";
import { getLlmMode } from "./llm.service.js";
import { checkRedisHealth } from "../../infrastructure/redis.js";
import { storage } from "../../infrastructure/storage.service.js";
import {
  summarizeUnreadMessages,
  searchGroupDecisions,
  askGroupDocuments,
  chatWithGroupAi,
  summarizeGroupCall,
} from "./ai.service.js";

export const router = Router();

async function requireAiGroup(groupId, userId) {
  await membership(groupId, userId);
  const group = await Conversation.findById(groupId).lean();
  if (!group || group.type !== "group") {
    fail(404, "Không tìm thấy nhóm");
  }
  if (!group.aiEnabled) {
    fail(403, "Nhóm này không bật tính năng AI");
  }
  return group;
}

router.get("/groups/:id/ai/status", async (req, res) => {
  await requireAiGroup(req.params.id, req.user._id);
  const redis = await checkRedisHealth();
  res.json({
    llmMode: getLlmMode(),
    workerMode: redis === "connected" ? "bullmq" : "inline",
    redis,
    storage: storage.getDriver(),
  });
});

router.get("/groups/:id/ai/documents", async (req, res) => {
  await requireAiGroup(req.params.id, req.user._id);
  const files = await Attachment.find({
    conversationId: req.params.id,
    purpose: "message",
    status: "attached",
  })
    .sort({ createdAt: -1 })
    .limit(100)
    .populate({ path: "messageId", match: { recalledAt: null }, select: "_id seq createdAt" })
    .lean();

  res.json(
    files
      .filter((f) => f.messageId)
      .map((f) => ({
        _id: f._id,
        originalName: f.originalName,
        mimeType: f.mimeType,
        sizeBytes: f.sizeBytes,
        messageId: f.messageId._id,
        aiIndexStatus: f.aiIndexStatus || "none",
        aiIndexError: f.aiIndexError || "",
        aiChunkCount: f.aiChunkCount || 0,
        aiIndexedAt: f.aiIndexedAt || null,
        createdAt: f.createdAt,
      })),
  );
});

router.post("/groups/:id/ai/documents/:fileId/reindex", async (req, res) => {
  await requireAiGroup(req.params.id, req.user._id);
  const file = await Attachment.findOne({
    _id: req.params.fileId,
    conversationId: req.params.id,
    purpose: "message",
    status: "attached",
  });
  if (!file || !file.messageId) {
    fail(404, "Không tìm thấy tài liệu trong nhóm");
  }
  if (await Message.exists({ _id: file.messageId, recalledAt: { $ne: null } })) {
    fail(410, "Tài liệu thuộc tin nhắn đã bị thu hồi");
  }

  file.aiIndexStatus = "pending";
  file.aiIndexError = "";
  await file.save();

  try {
    await enqueueDocumentIndex(
      {
        groupId: req.params.id,
        fileId: file._id,
        messageId: file.messageId,
      },
      {
        onIndexed: ({ groupId, fileId, result }) =>
          notify(req, groupId, "ai.document.indexed", {
            groupId,
            fileId,
            status: result?.status || "ready",
          }),
      },
    );
  } catch {
    file.aiIndexStatus = "failed";
    file.aiIndexError = "Không thể kết nối hàng đợi AI (Redis)";
    await file.save();
    fail(503, "Hàng đợi AI (Redis) hiện không sẵn sàng");
  }

  res.status(202).json({
    _id: file._id,
    aiIndexStatus: file.aiIndexStatus,
    message: "Đã đưa tài liệu vào hàng đợi lập chỉ mục AI",
  });
});

router.get("/groups/:id/ai/requests", async (req, res) => {
  await requireAiGroup(req.params.id, req.user._id);
  const rows = await AiRequest.find({ groupId: req.params.id })
    .sort({ createdAt: -1 })
    .limit(30)
    .populate("requesterId", "displayName")
    .lean();
  res.json(rows);
});

router.post("/groups/:id/ai/summaries", async (req, res) => {
  await requireAiGroup(req.params.id, req.user._id);
  const includeRecent = req.body?.includeRecent === true;
  const output = await summarizeUnreadMessages({
    groupId: req.params.id,
    userId: req.user._id,
    includeRecent,
  });
  res.status(201).json(output);
});

router.post("/groups/:id/ai/decisions/search", async (req, res) => {
  await requireAiGroup(req.params.id, req.user._id);
  const question =
    typeof req.body?.question === "string" ? req.body.question.trim() : "";
  if (!question || question.length > 500) {
    fail(422, "Vui lòng nhập câu hỏi từ 1 đến 500 ký tự");
  }
  const output = await searchGroupDecisions({
    groupId: req.params.id,
    userId: req.user._id,
    question,
  });
  res.status(201).json(output);
});

router.post("/groups/:id/ai/documents/ask", async (req, res) => {
  await requireAiGroup(req.params.id, req.user._id);
  const question =
    typeof req.body?.question === "string" ? req.body.question.trim() : "";
  if (!question || question.length > 500) {
    fail(422, "Vui lòng nhập câu hỏi từ 1 đến 500 ký tự");
  }
  const output = await askGroupDocuments({
    groupId: req.params.id,
    userId: req.user._id,
    question,
  });
  res.status(201).json(output);
});

router.post("/groups/:id/ai/chat", async (req, res) => {
  await requireAiGroup(req.params.id, req.user._id);
  const question =
    typeof req.body?.question === "string" ? req.body.question.trim() : "";
  const attachmentId =
    typeof req.body?.attachmentId === "string" ? req.body.attachmentId : null;
  if (!question && !attachmentId) {
    fail(422, "Vui lòng nhập câu hỏi hoặc đính kèm tệp để AI trả lời");
  }
  if (question.length > 1000) {
    fail(422, "Câu hỏi tối đa 1000 ký tự");
  }
  const output = await chatWithGroupAi({
    groupId: req.params.id,
    userId: req.user._id,
    question,
    attachmentId,
  });
  await notify(req, req.params.id, "message.created", output.message);
  res.status(201).json(output);
});

router.post("/groups/:id/ai/call-summary", async (req, res) => {
  await membership(req.params.id, req.user._id);
  const group = await Conversation.findById(req.params.id).lean();
  if (!group || group.type !== "group") {
    fail(404, "Không tìm thấy nhóm");
  }
  const durationSeconds = Math.max(
    0,
    Math.min(86400, Number(req.body?.durationSeconds) || 0),
  );
  const output = await summarizeGroupCall({
    groupId: req.params.id,
    userId: req.user._id,
    durationSeconds,
    participants: req.body?.participants || [],
    transcriptLines: req.body?.transcriptLines || [],
  });
  await notify(req, req.params.id, "message.created", output.message);
  res.status(201).json(output);
});
