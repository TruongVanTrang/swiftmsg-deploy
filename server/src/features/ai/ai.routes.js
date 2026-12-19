import { Router } from "express";
import {
  Attachment,
  Conversation,
  AiRequest,
  DocumentChunk,
  GroupTask,
  Message,
} from "../../models.js";
import { fail, membership, notify } from "../../shared/chat-access.js";
import { upload } from "../../shared/uploads.js";
import { enqueueDocumentIndex } from "./ai.queue.js";
import { getLlmMode, getEmbeddingMode } from "./llm.service.js";
import { checkRedisHealth } from "../../infrastructure/redis.js";
import { storage } from "../../infrastructure/storage.service.js";
import {
  summarizeUnreadMessages,
  searchGroupDecisions,
  askGroupDocuments,
  chatWithGroupAi,
  summarizeGroupCall,
  extractGroupTasks,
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
  const [redis, embeddedChunks, totalChunks] = await Promise.all([
    checkRedisHealth(),
    DocumentChunk.countDocuments({
      groupId: req.params.id,
      status: "ready",
      "embedding.0": { $exists: true },
    }),
    DocumentChunk.countDocuments({
      groupId: req.params.id,
      status: "ready",
    }),
  ]);
  const embeddingMode = getEmbeddingMode();
  res.json({
    llmMode: getLlmMode(),
    embeddingMode,
    retrievalMode:
      embeddingMode !== "none" && embeddedChunks > 0 ? "hybrid" : "keyword",
    embeddedChunks,
    totalChunks,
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
    aiExcluded: { $ne: true },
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

router.post("/groups/:id/ai/documents/remove", async (req, res) => {
  await requireAiGroup(req.params.id, req.user._id);
  const rawIds = Array.isArray(req.body?.fileIds) ? req.body.fileIds : [];
  const fileIds = [
    ...new Set(rawIds.map((id) => String(id).trim()).filter(Boolean)),
  ].slice(0, 100);
  if (!fileIds.length) {
    fail(422, "Vui lòng chọn ít nhất 1 tài liệu để xóa khỏi trợ lý AI");
  }
  const matched = await Attachment.find({
    _id: { $in: fileIds },
    conversationId: req.params.id,
    purpose: "message",
  })
    .select("_id")
    .lean();
  const validIds = matched.map((f) => f._id);
  if (validIds.length) {
    await Promise.all([
      Attachment.updateMany(
        { _id: { $in: validIds } },
        {
          $set: {
            aiExcluded: true,
            aiIndexStatus: "none",
            aiIndexError: "",
            aiChunkCount: 0,
          },
        },
      ),
      DocumentChunk.deleteMany({
        groupId: req.params.id,
        fileId: { $in: validIds },
      }),
    ]);
  }
  res.json({
    removedCount: validIds.length,
    removedIds: validIds.map(String),
  });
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
  const rows = await AiRequest.find({
    groupId: req.params.id,
    $or: [
      { kind: { $ne: "summary" } },
      { kind: "summary", requesterId: req.user._id },
    ],
  })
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
  const rawFileIds = req.body?.fileIds;
  let fileIds = [];
  if (rawFileIds !== undefined) {
    if (!Array.isArray(rawFileIds)) {
      fail(422, "Danh sách tài liệu chọn không hợp lệ");
    }
    fileIds = [...new Set(rawFileIds.map((id) => String(id).trim()).filter(Boolean))];
    if (fileIds.length > 3) {
      fail(422, "Chỉ được chọn tối đa 3 tài liệu cùng lúc");
    }
  }
  const shareToChat = Boolean(req.body?.shareToChat);
  const output = await askGroupDocuments({
    groupId: req.params.id,
    userId: req.user._id,
    question,
    fileIds,
    shareToChat,
  });
  if (output.message) {
    await notify(req, req.params.id, "message.created", output.message);
  }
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

const optionalCallAudioUpload = (req, res, next) => {
  if (req.is("multipart/form-data")) {
    return upload.single("audio")(req, res, next);
  }
  return next();
};

function parseJsonField(value, fallback) {
  if (Array.isArray(value)) return value;
  if (typeof value === "string" && value.trim()) {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : fallback;
    } catch {
      return fallback;
    }
  }
  return fallback;
}

router.post(
  "/groups/:id/ai/call-summary",
  optionalCallAudioUpload,
  async (req, res) => {
    await membership(req.params.id, req.user._id);
    const group = await Conversation.findById(req.params.id).lean();
    if (!group || group.type !== "group") {
      fail(404, "Không tìm thấy nhóm");
    }
    const durationSeconds = Math.max(
      0,
      Math.min(86400, Number(req.body?.durationSeconds) || 0),
    );
    const participants = parseJsonField(req.body?.participants, []);
    const transcriptLines = parseJsonField(req.body?.transcriptLines, []);
    const audioFile = req.file || null;
    const output = await summarizeGroupCall({
      groupId: req.params.id,
      userId: req.user._id,
      durationSeconds,
      participants,
      transcriptLines,
      audioBuffer: audioFile?.buffer || null,
      audioMimeType: audioFile?.mimetype || "audio/webm",
    });
    await notify(req, req.params.id, "message.created", output.message);
    res.status(201).json(output);
  },
);

router.get("/groups/:id/ai/tasks", async (req, res) => {
  await requireAiGroup(req.params.id, req.user._id);
  const rows = await GroupTask.find({ groupId: req.params.id })
    .sort({ status: 1, createdAt: -1 })
    .limit(100)
    .lean();
  res.json(rows);
});

router.post("/groups/:id/ai/tasks/extract", async (req, res) => {
  await requireAiGroup(req.params.id, req.user._id);
  const output = await extractGroupTasks({
    groupId: req.params.id,
    userId: req.user._id,
  });
  res.status(201).json(output);
});

router.post("/groups/:id/ai/tasks", async (req, res) => {
  await requireAiGroup(req.params.id, req.user._id);
  const title =
    typeof req.body?.title === "string" ? req.body.title.trim() : "";
  if (!title || title.length > 300) {
    fail(422, "Tên đầu việc phải từ 1 đến 300 ký tự");
  }
  const assigneeName =
    typeof req.body?.assigneeName === "string"
      ? req.body.assigneeName.trim().slice(0, 120)
      : "";
  const dueText =
    typeof req.body?.dueText === "string"
      ? req.body.dueText.trim().slice(0, 120)
      : "";
  const created = await GroupTask.create({
    groupId: req.params.id,
    createdBy: req.user._id,
    title,
    assigneeName,
    dueText,
    status: "todo",
    extractedByAi: false,
  });
  res.status(201).json(created);
});

router.patch("/groups/:id/ai/tasks/:taskId", async (req, res) => {
  await requireAiGroup(req.params.id, req.user._id);
  const task = await GroupTask.findOne({
    _id: req.params.taskId,
    groupId: req.params.id,
  });
  if (!task) fail(404, "Không tìm thấy đầu việc");
  if (req.body?.status === "todo" || req.body?.status === "done") {
    task.status = req.body.status;
  }
  if (typeof req.body?.title === "string" && req.body.title.trim()) {
    task.title = req.body.title.trim().slice(0, 300);
  }
  if (typeof req.body?.assigneeName === "string") {
    task.assigneeName = req.body.assigneeName.trim().slice(0, 120);
  }
  if (typeof req.body?.dueText === "string") {
    task.dueText = req.body.dueText.trim().slice(0, 120);
  }
  await task.save();
  res.json(task);
});

router.delete("/groups/:id/ai/tasks/:taskId", async (req, res) => {
  await requireAiGroup(req.params.id, req.user._id);
  const deleted = await GroupTask.findOneAndDelete({
    _id: req.params.taskId,
    groupId: req.params.id,
  });
  if (!deleted) fail(404, "Không tìm thấy đầu việc");
  res.sendStatus(204);
});
