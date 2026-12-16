import { Router } from "express";
import mongoose from "mongoose";
import {
  User,
  Conversation,
  GroupJoinRequest,
  Attachment,
  ConversationMember as Member,
} from "../../models.js";
import { randomUUID } from "node:crypto";
import { fail, same, membership, notify } from "../../shared/chat-access.js";
import { upload } from "../../shared/uploads.js";
import { storage } from "../../infrastructure/storage.service.js";
export const router = Router();
router.get("/conversations/:id/members", async (req, res) => {
  await membership(req.params.id, req.user._id);
  res.json(
    await Member.find({
      conversationId: req.params.id,
      status: "active",
    }).populate("userId", "displayName avatarKey"),
  );
});

router.get("/conversations/:id/join-requests", async (req, res) => {
  await membership(req.params.id, req.user._id, "manager");
  res.json(
    await GroupJoinRequest.find({
      conversationId: req.params.id,
      status: "pending",
    }).populate("candidateId proposedBy", "displayName"),
  );
});

router.post("/conversations/:id/join-requests", async (req, res) => {
  await membership(req.params.id, req.user._id);
  const c = await Conversation.findById(req.params.id);
  if (c.type !== "group" || !(await User.exists({ _id: req.body.candidateId })))
    fail(422, "Invalid group or candidate");
  if (
    await Member.exists({
      conversationId: c._id,
      userId: req.body.candidateId,
      status: "active",
    })
  )
    fail(409, "Already a member");
  const created = await GroupJoinRequest.create({
    conversationId: c._id,
    candidateId: req.body.candidateId,
    proposedBy: req.user._id,
  });
  const managers = await Member.find({
    conversationId: c._id,
    role: { $in: ["owner", "deputy"] },
    status: "active",
  }).lean();
  for (const mgr of managers) {
    req.app
      .get("io")
      ?.to("user:" + mgr.userId)
      .emit("group.member-requested", {
        conversationId: c._id,
        requestId: created._id,
      });
  }
  res.status(201).json(created);
});

router.patch("/join-requests/:id", async (req, res) => {
  let result;
  await mongoose.connection.transaction(async (session) => {
    const request = await GroupJoinRequest.findById(req.params.id).session(
      session,
    );
    if (!request || request.status !== "pending")
      fail(404, "Pending request not found");
    await membership(request.conversationId, req.user._id, "manager");
    if (!["approved", "rejected"].includes(req.body.status))
      fail(422, "Invalid status");
    request.status = req.body.status;
    request.reviewedBy = req.user._id;
    request.reviewedAt = new Date();
    await request.save({ session });
    if (request.status === "approved")
      await Member.updateOne(
        { conversationId: request.conversationId, userId: request.candidateId },
        {
          $set: { status: "active", role: "member", joinedAt: new Date() },
          $unset: { leftAt: 1 },
        },
        { upsert: true, session },
      );
    result = request;
  });
  if (result.status === "approved") {
    await notify(req, result.conversationId, "group.member-added", {
      conversationId: result.conversationId,
      userId: result.candidateId,
    });
  }
  await notify(req, result.conversationId, "conversation.updated", {
    conversationId: result.conversationId,
  });
  res.json(result);
});

router.put("/conversations/:id/owner", async (req, res) => {
  await membership(req.params.id, req.user._id, true);
  await membership(req.params.id, req.body.userId);
  if (same(req.user._id, req.body.userId)) return res.sendStatus(204);
  await mongoose.connection.transaction(async (session) => {
    await Member.updateOne(
      { conversationId: req.params.id, userId: req.user._id, role: "owner" },
      { $set: { role: "member" } },
      { session },
    );
    await Member.updateOne(
      {
        conversationId: req.params.id,
        userId: req.body.userId,
        status: "active",
      },
      { $set: { role: "owner" } },
      { session },
    );
  });
  await notify(req, req.params.id, "conversation.updated", {
    conversationId: req.params.id,
  });
  res.sendStatus(204);
});

router.put("/conversations/:id/deputy", async (req, res) => {
  await membership(req.params.id, req.user._id, true);
  const c = await Conversation.findById(req.params.id);
  if (!c || c.type !== "group") fail(422, "Chỉ áp dụng cho hội thoại nhóm");
  const targetId = req.body?.userId;
  if (!targetId) {
    await Member.updateMany(
      { conversationId: c._id, role: "deputy", status: "active" },
      { $set: { role: "member" } },
    );
    await notify(req, c._id, "conversation.updated", { conversationId: c._id });
    return res.json({ conversationId: c._id, deputyId: null });
  }
  if (
    typeof targetId !== "string" ||
    !mongoose.isObjectIdOrHexString(targetId)
  )
    fail(422, "Thành viên được chọn không hợp lệ");
  if (same(req.user._id, targetId))
    fail(422, "Trưởng nhóm không thể tự chọn mình làm phó nhóm");
  await membership(c._id, targetId);

  await mongoose.connection.transaction(async (session) => {
    await Member.updateMany(
      {
        conversationId: c._id,
        role: "deputy",
        status: "active",
        userId: { $ne: targetId },
      },
      { $set: { role: "member" } },
      { session },
    );
    await Member.updateOne(
      { conversationId: c._id, userId: targetId, status: "active" },
      { $set: { role: "deputy" } },
      { session },
    );
  });
  await notify(req, c._id, "conversation.updated", { conversationId: c._id });
  res.json({ conversationId: c._id, deputyId: targetId });
});

router.delete("/conversations/:id/deputy", async (req, res) => {
  await membership(req.params.id, req.user._id, true);
  const c = await Conversation.findById(req.params.id);
  if (!c || c.type !== "group") fail(422, "Chỉ áp dụng cho hội thoại nhóm");
  await Member.updateMany(
    { conversationId: c._id, role: "deputy", status: "active" },
    { $set: { role: "member" } },
  );
  await notify(req, c._id, "conversation.updated", { conversationId: c._id });
  res.sendStatus(204);
});

router.delete("/conversations/:id/members/me", async (req, res) => {
  const member = await membership(req.params.id, req.user._id);
  const c = await Conversation.findById(req.params.id);
  if (c.type !== "group" || member.role === "owner")
    fail(409, "Transfer ownership before leaving");
  member.status = "left";
  member.role = "member";
  member.leftAt = new Date();
  await member.save();
  await req.app
    .get("io")
    ?.in(String(c._id))
    .fetchSockets()
    .then((sockets) =>
      Promise.all(
        sockets
          .filter((s) => same(s.data.userId, req.user._id))
          .map((s) => s.leave(String(c._id))),
      ),
    );
  await notify(req, c._id, "conversation.updated", { conversationId: c._id });
  res.sendStatus(204);
});

router.delete("/conversations/:id/members/:userId", async (req, res) => {
  await membership(req.params.id, req.user._id, true);
  const c = await Conversation.findById(req.params.id);
  if (!c || c.type !== "group") fail(422, "Chỉ áp dụng cho hội thoại nhóm");
  const targetId = req.params.userId;
  if (!mongoose.isObjectIdOrHexString(targetId))
    fail(422, "ID thành viên không hợp lệ");
  if (same(req.user._id, targetId))
    fail(422, "Trưởng nhóm không thể tự xóa chính mình khỏi nhóm");

  const targetMember = await Member.findOne({
    conversationId: c._id,
    userId: targetId,
    status: "active",
  });
  if (!targetMember) fail(404, "Không tìm thấy thành viên trong nhóm");

  targetMember.status = "left";
  targetMember.role = "member";
  targetMember.leftAt = new Date();
  await targetMember.save();

  const io = req.app.get("io");
  if (io) {
    const sockets = await io.in(String(c._id)).fetchSockets();
    await Promise.all(
      sockets
        .filter((s) => same(s.data.userId, targetId))
        .map((s) => s.leave(String(c._id))),
    );
    io.to("user:" + targetId).emit("conversation.updated", {
      conversationId: c._id,
    });
  }
  await notify(req, c._id, "conversation.updated", { conversationId: c._id });
  res.sendStatus(204);
});

router.post(
  "/conversations/:id/avatar",
  async (req, res, next) => {
    try {
      await membership(req.params.id, req.user._id, true);
      next();
    } catch (e) {
      next(e);
    }
  },
  upload.single("file"),
  async (req, res) => {
    if (
      !req.file ||
      !["image/jpeg", "image/png", "image/webp"].includes(req.file.mimetype) ||
      req.file.size > 5 * 1024 * 1024
    )
      fail(422, "JPG/PNG/WebP up to 5 MB");
    const objectKey = randomUUID();
    await storage.putObject({
      key: objectKey,
      body: req.file.buffer,
      contentType: req.file.mimetype,
    });
    try {
      const a = await Attachment.create({
        uploadedBy: req.user._id,
        conversationId: req.params.id,
        purpose: "avatar",
        objectKey,
        mimeType: req.file.mimetype,
        originalName: "group-avatar",
        sizeBytes: req.file.size,
      });
      const updated = await Conversation.findByIdAndUpdate(
        req.params.id,
        { $set: { avatarKey: String(a._id) } },
        { returnDocument: "after" },
      );
      await notify(req, req.params.id, "conversation.updated", {
        conversationId: req.params.id,
      });
      res.json(updated);
    } catch (err) {
      await storage.deleteObject(objectKey);
      throw err;
    }
  },
);

router.get("/conversations/:id/avatar", async (req, res) => {
  await membership(req.params.id, req.user._id);
  const c = await Conversation.findById(req.params.id);
  const a = c.avatarKey && (await Attachment.findById(c.avatarKey));
  if (!a) fail(404, "No group avatar");
  await storage.streamObjectToResponse({
    key: a.objectKey,
    res,
    contentType: a.mimeType,
    cacheControl: "private, max-age=60",
  });
});
