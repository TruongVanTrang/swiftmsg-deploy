import { Router } from "express";
import mongoose from "mongoose";
import {
  Conversation,
  Attachment,
  ConversationMember as Member,
} from "../../models.js";
import { fail, membership } from "../../shared/chat-access.js";
import {
  conversationList,
  conversationFilters,
  openDirectConversation,
} from "./conversations.service.js";
export const router = Router();
router.post("/conversations", async (req, res) => {
  if (!req.body || !["direct", "group"].includes(req.body.type))
    fail(422, "Loại hội thoại không hợp lệ");
  if (req.body.type === "direct") {
    if (["memberIds", "name", "groupType"].some((key) => key in req.body))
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
  let result;
  await mongoose.connection.transaction(async (session) => {
    if (req.body.type === "group") {
      if (typeof req.body.name !== "string" || !req.body.name.trim())
        fail(422, "Group name required");
      [result] = await Conversation.create(
        [
          {
            type: "group",
            name: req.body.name.trim(),
            createdBy: req.user._id,
          },
        ],
        { session, ordered: true },
      );
      await Member.create(
        [{ conversationId: result._id, userId: req.user._id, role: "owner" }],
        { session, ordered: true },
      );
    } else fail(422, "Invalid conversation type");
  });
  res.status(201).json(result);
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
    req.app
      .get("io")
      ?.to("user:" + req.user._id)
      .emit("conversation.read", {
        conversationId: conversation._id,
        lastReadSeq: seq,
      });
  res.sendStatus(204);
});

router.patch("/conversations/:id", async (req, res) => {
  await membership(req.params.id, req.user._id, true);
  const c = await Conversation.findById(req.params.id);
  if (c.type !== "group") fail(422, "Group required");
  if (typeof req.body.name !== "string" || !req.body.name.trim())
    fail(422, "Name required");
  c.name = req.body.name.trim();
  await c.save();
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
