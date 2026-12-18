import { Router } from "express";
import { ScheduledMessage } from "../../models.js";
import { fail, same, membership } from "../../shared/chat-access.js";
import {
  scheduleDispatch,
  cancelScheduledDispatch,
} from "./scheduled.service.js";

export const router = Router();

router.get("/conversations/:id/scheduled", async (req, res) => {
  await membership(req.params.id, req.user._id);
  const rows = await ScheduledMessage.find({
    conversationId: req.params.id,
    status: "pending",
    $or: [{ kind: "reminder" }, { senderId: req.user._id }],
  })
    .sort({ scheduledAt: 1 })
    .limit(50)
    .populate("senderId", "displayName avatarKey")
    .lean();
  res.json(rows);
});

router.post("/conversations/:id/scheduled", async (req, res) => {
  await membership(req.params.id, req.user._id);
  const content =
    typeof req.body?.content === "string" ? req.body.content.trim() : "";
  if (!content || content.length > 4000) {
    fail(422, "Nội dung hẹn giờ phải từ 1 đến 4000 ký tự");
  }
  const kind = req.body?.kind === "reminder" ? "reminder" : "message";
  const scheduledAt = new Date(req.body?.scheduledAt);
  if (Number.isNaN(scheduledAt.getTime())) {
    fail(422, "Thời gian hẹn giờ không hợp lệ");
  }
  const now = Date.now();
  if (scheduledAt.getTime() <= now) {
    fail(422, "Thời gian hẹn giờ phải ở trong tương lai");
  }
  if (scheduledAt.getTime() - now > 365 * 24 * 60 * 60 * 1000) {
    fail(422, "Thời gian hẹn giờ tối đa là 365 ngày");
  }

  const created = await ScheduledMessage.create({
    conversationId: req.params.id,
    senderId: req.user._id,
    kind,
    content,
    scheduledAt,
    status: "pending",
  });

  await scheduleDispatch(created, { io: req.app.get("io") });
  const populated = await ScheduledMessage.findById(created._id)
    .populate("senderId", "displayName avatarKey")
    .lean();
  res.status(201).json(populated);
});

router.delete("/scheduled/:id", async (req, res) => {
  const item = await ScheduledMessage.findById(req.params.id);
  if (!item) fail(404, "Không tìm thấy lịch hẹn");
  const member = await membership(item.conversationId, req.user._id);
  const isCreator = same(item.senderId, req.user._id);
  const canCancel =
    isCreator ||
    (item.kind === "reminder" &&
      (member.role === "owner" || member.role === "deputy"));
  if (!canCancel) {
    fail(403, "Bạn không có quyền hủy lịch hẹn này");
  }
  if (item.status !== "pending") {
    fail(409, "Lịch hẹn đã được xử lý hoặc đã hủy trước đó");
  }
  item.status = "cancelled";
  await item.save();
  await cancelScheduledDispatch(item);
  res.json({ _id: item._id, status: item.status });
});
