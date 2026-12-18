import { Router } from "express";
import mongoose from "mongoose";
import {
  Conversation,
  Attachment,
  Message,
  ConversationMember as Member,
} from "../../models.js";
import { fail, membership, notify } from "../../shared/chat-access.js";
import {
  conversationList,
  conversationFilters,
  openDirectConversation,
  createGroupConversation,
} from "./conversations.service.js";
export const router = Router();
router.post("/conversations", async (req, res) => {
  if (!req.body || !["direct", "group"].includes(req.body.type))
    fail(422, "Loại hội thoại không hợp lệ");
  if (req.body.type === "direct") {
    if (
      ["memberIds", "name", "groupType", "aiEnabled"].some(
        (key) => key in req.body,
      )
    )
      fail(422, "Chat riêng chỉ nhận một người đích");
    const { conversation, created } = await openDirectConversation(
      req.user._id,
      req.body.userId,
    );
    if (created)
      for (const id of [
        req.user._id,
        new mongoose.Types.ObjectId(req.body.userId).toHexString(),
      ])
        req.app
          .get("io")
          ?.to("user:" + id)
          .emit("conversation.updated", { conversationId: conversation._id });
    return res.status(created ? 201 : 200).json(conversation);
  }
  const { conversation, participantIds } = await createGroupConversation(
    req.user._id,
    req.body,
  );
  for (const id of participantIds)
    req.app
      .get("io")
      ?.to("user:" + id)
      .emit("conversation.updated", { conversationId: conversation._id });
  res.status(201).json(conversation);
});

router.get("/conversations", async (req, res) =>
  res.json(
    await conversationList(req.user._id, conversationFilters(req.query)),
  ),
);
router.get("/conversations/:id", async (req, res) => {
  await membership(req.params.id, req.user._id);
  const [conversation] = await conversationList(req.user._id, {
    conversationId: req.params.id,
  });
  if (!conversation) fail(404, "Không tìm thấy hội thoại");
  res.json(conversation);
});

router.put("/conversations/:id/read-position", async (req, res) => {
  const member = await membership(req.params.id, req.user._id),
    conversation = await Conversation.findById(req.params.id);
  const seq = req.body?.lastReadSeq;
  if (!Number.isSafeInteger(seq) || seq < 0 || seq > conversation.nextSeq)
    fail(422, "Mốc đọc không hợp lệ");
  await Member.updateOne(
    { _id: member._id, status: "active" },
    { $max: { lastReadSeq: seq }, $set: { lastReadAt: new Date() } },
  );
  if (seq > member.lastReadSeq)
    await notify(req, conversation._id, "conversation.read", {
      conversationId: conversation._id,
      userId: req.user._id,
      lastReadSeq: seq,
    });
  res.sendStatus(204);
});

router.patch("/conversations/:id/preferences", async (req, res) => {
  const member = await membership(req.params.id, req.user._id);
  const patch = {};
  const unset = {};
  if ("pinned" in req.body) {
    if (typeof req.body.pinned !== "boolean")
      fail(422, "Giá trị ghim hội thoại không hợp lệ");
    if (req.body.pinned) patch.pinnedAt = new Date();
    else unset.pinnedAt = 1;
  }
  if ("muted" in req.body) {
    if (typeof req.body.muted !== "boolean")
      fail(422, "Giá trị tắt thông báo không hợp lệ");
    patch.muted = req.body.muted;
  }
  if ("labelIds" in req.body) {
    if (!Array.isArray(req.body.labelIds))
      fail(422, "Danh sách nhãn không hợp lệ");
    const unique = [];
    for (const id of req.body.labelIds) {
      if (typeof id !== "string" || !/^[a-z0-9_-]{1,32}$/i.test(id.trim()))
        fail(422, "Mã nhãn không hợp lệ");
      const clean = id.trim();
      if (!unique.includes(clean)) unique.push(clean);
    }
    if (unique.length > 2)
      fail(422, "Chỉ được chọn tối đa 2 thẻ phân loại cho mỗi hội thoại");
    patch.labelIds = unique;
  }
  if (!Object.keys(patch).length && !Object.keys(unset).length)
    fail(422, "Chưa có tùy chọn nào để cập nhật");
  const update = {};
  if (Object.keys(patch).length) update.$set = patch;
  if (Object.keys(unset).length) update.$unset = unset;
  const updated = await Member.findByIdAndUpdate(member._id, update, {
    returnDocument: "after",
  }).lean();
  req.app
    .get("io")
    ?.to("user:" + req.user._id)
    .emit("conversation.updated", { conversationId: req.params.id });
  res.json({
    conversationId: req.params.id,
    pinnedAt: updated.pinnedAt || null,
    muted: Boolean(updated.muted),
    labelIds: updated.labelIds || [],
  });
});

router.patch("/conversations/:id", async (req, res) => {
  await membership(req.params.id, req.user._id, true);
  const c = await Conversation.findById(req.params.id);
  if (c.type !== "group") fail(422, "Group required");
  if (typeof req.body.name !== "string" || !req.body.name.trim())
    fail(422, "Name required");
  c.name = req.body.name.trim();
  await c.save();
  await notify(req, c._id, "conversation.updated", { conversationId: c._id });
  res.json(c);
});

router.get("/conversations/:id/attachments", async (req, res) => {
  await membership(req.params.id, req.user._id);
  const files = await Attachment.find({
    conversationId: req.params.id,
    status: "attached",
  })
    .sort({ createdAt: -1 })
    .limit(100)
    .populate({ path: "messageId", match: { recalledAt: null } });
  res.json(files.filter((f) => f.messageId));
});

const URL_REGEX = /https?:\/\/[^\s<>()]+/gi;

router.get("/conversations/:id/links", async (req, res) => {
  await membership(req.params.id, req.user._id);
  const rows = await Message.find({
    conversationId: req.params.id,
    type: "text",
    recalledAt: null,
    deletedForUserIds: { $ne: req.user._id },
    content: { $regex: /https?:\/\//i },
  })
    .sort({ seq: -1 })
    .limit(60)
    .populate("senderId", "displayName")
    .lean();

  const links = [];
  for (const msg of rows) {
    const matches = msg.content.match(URL_REGEX) || [];
    for (const raw of matches) {
      const url = raw.replace(/[.,!?;:)\]]+$/, "");
      try {
        const parsed = new URL(url);
        links.push({
          url: parsed.href,
          host: parsed.hostname.replace(/^www\./, ""),
          messageId: msg._id,
          senderName: msg.senderId?.displayName || "Thành viên",
          createdAt: msg.createdAt,
        });
      } catch {
        // Bỏ qua URL không hợp lệ
      }
    }
  }
  res.json(links.slice(0, 60));
});
