import { Router } from "express";
import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { Conversation, Message, Poll } from "../../models.js";
import { fail, same, membership, notify } from "../../shared/chat-access.js";
import { normalizeVietnamese } from "../../shared/text.js";

export const router = Router();

export function serializePoll(pollDoc, currentUserId) {
  if (!pollDoc) return null;
  const poll = typeof pollDoc.toObject === "function" ? pollDoc.toObject() : pollDoc;
  const uid = String(currentUserId || "");
  const uniqueVoters = new Set();
  const options = (poll.options || []).map((opt) => {
    const voters = (opt.voterIds || []).map((v) => String(v));
    for (const v of voters) uniqueVoters.add(v);
    const entry = {
      id: opt.id,
      text: opt.text,
      count: voters.length,
      voterIds: poll.anonymous ? [] : voters,
    };
    if (uid) {
      entry.voted = voters.includes(uid);
    }
    return entry;
  });
  return {
    _id: poll._id,
    conversationId: poll.conversationId,
    messageId: poll.messageId,
    creatorId: poll.creatorId,
    question: poll.question,
    allowMultiple: Boolean(poll.allowMultiple),
    anonymous: Boolean(poll.anonymous),
    closedAt: poll.closedAt || null,
    totalVoters: uniqueVoters.size,
    options,
  };
}

router.post("/conversations/:id/polls", async (req, res) => {
  await membership(req.params.id, req.user._id);
  const c = await Conversation.findById(req.params.id).lean();
  if (!c || c.type !== "group")
    fail(422, "Chỉ có thể tạo bình chọn trong hội thoại nhóm");

  const question =
    typeof req.body?.question === "string" ? req.body.question.trim() : "";
  if (!question || question.length > 300)
    fail(422, "Câu hỏi bình chọn phải từ 1 đến 300 ký tự");

  const rawOptions = Array.isArray(req.body?.options) ? req.body.options : [];
  const cleanedOptions = [];
  for (const item of rawOptions) {
    const text =
      typeof item === "string"
        ? item.trim()
        : typeof item?.text === "string"
          ? item.text.trim()
          : "";
    if (text) {
      if (text.length > 120)
        fail(422, "Mỗi phương án tối đa 120 ký tự");
      cleanedOptions.push({
        id: randomUUID().slice(0, 8),
        text,
        voterIds: [],
      });
    }
  }
  if (cleanedOptions.length < 2 || cleanedOptions.length > 10)
    fail(422, "Bình chọn cần từ 2 đến 10 phương án");

  const allowMultiple = req.body?.allowMultiple === true;
  const anonymous = req.body?.anonymous === true;
  const clientMessageId =
    typeof req.body?.clientMessageId === "string" && req.body.clientMessageId.trim()
      ? req.body.clientMessageId.trim()
      : `poll-${randomUUID()}`;

  let poll;
  let msg;
  await mongoose.connection.transaction(async (session) => {
    const conv = await Conversation.findByIdAndUpdate(
      req.params.id,
      { $inc: { nextSeq: 1 } },
      { returnDocument: "after", session },
    );
    [poll] = await Poll.create(
      [
        {
          conversationId: conv._id,
          creatorId: req.user._id,
          question,
          options: cleanedOptions,
          allowMultiple,
          anonymous,
        },
      ],
      { session, ordered: true },
    );
    [msg] = await Message.create(
      [
        {
          conversationId: conv._id,
          senderId: req.user._id,
          seq: conv.nextSeq,
          type: "poll",
          content: question,
          normalizedContent: normalizeVietnamese(question),
          pollId: poll._id,
          clientMessageId,
        },
      ],
      { session, ordered: true },
    );
    poll.messageId = msg._id;
    await poll.save({ session });
    await Conversation.updateOne(
      { _id: conv._id },
      { $set: { lastMessageId: msg._id, lastMessageAt: msg.createdAt } },
      { session },
    );
  });

  const serializedPoll = serializePoll(poll, req.user._id);
  const broadcastPoll = serializePoll(poll, null);
  const payload = { ...msg.toObject(), pollId: serializedPoll };
  await notify(req, req.params.id, "message.created", {
    ...msg.toObject(),
    pollId: broadcastPoll,
  });
  res.status(201).json({ message: payload, poll: serializedPoll });
});

router.post("/polls/:id/votes", async (req, res) => {
  const poll = await Poll.findById(req.params.id);
  if (!poll) fail(404, "Không tìm thấy bình chọn");
  await membership(poll.conversationId, req.user._id);
  if (poll.closedAt) fail(409, "Bình chọn đã đóng");

  if (!Array.isArray(req.body?.optionIds))
    fail(422, "Danh sách phương án bình chọn không hợp lệ");

  const validOptionIds = new Set(poll.options.map((o) => o.id));
  const selected = [];
  for (const id of req.body.optionIds) {
    if (typeof id !== "string" || !validOptionIds.has(id))
      fail(422, "Phương án bình chọn không tồn tại");
    if (!selected.includes(id)) selected.push(id);
  }
  if (!poll.allowMultiple && selected.length > 1)
    fail(422, "Bình chọn này chỉ cho phép chọn tối đa 1 phương án");

  const uid = String(req.user._id);
  for (const opt of poll.options) {
    const others = (opt.voterIds || []).filter((v) => String(v) !== uid);
    if (selected.includes(opt.id)) {
      others.push(req.user._id);
    }
    opt.voterIds = others;
  }
  await poll.save();

  const serialized = serializePoll(poll, req.user._id);
  await notify(req, poll.conversationId, "message.updated", {
    _id: poll.messageId,
    conversationId: poll.conversationId,
    pollId: serializePoll(poll, null),
  });
  res.json(serialized);
});

router.patch("/polls/:id/close", async (req, res) => {
  const poll = await Poll.findById(req.params.id);
  if (!poll) fail(404, "Không tìm thấy bình chọn");
  const member = await membership(poll.conversationId, req.user._id);
  const canClose =
    same(poll.creatorId, req.user._id) ||
    member.role === "owner" ||
    member.role === "deputy";
  if (!canClose)
    fail(403, "Chỉ người tạo hoặc Trưởng/Phó nhóm mới được đóng bình chọn");

  if (!poll.closedAt) {
    poll.closedAt = new Date();
    await poll.save();
  }
  const serialized = serializePoll(poll, req.user._id);
  await notify(req, poll.conversationId, "message.updated", {
    _id: poll.messageId,
    conversationId: poll.conversationId,
    pollId: serializePoll(poll, null),
  });
  res.json(serialized);
});
