import { Router } from "express";
import mongoose from "mongoose";
import { rateLimit } from "express-rate-limit";
import { User, Friendship } from "../../models.js";
import { fail } from "../auth/validation.js";
export const router = Router();
const emit = (req, item) => {
  for (const userId of [item.userLowId, item.userHighId])
    req.app
      .get("io")
      ?.to("user:" + userId)
      .emit("friendship.updated", { _id: item._id, status: item.status });
};
router.get("/friendships", async (req, res) => {
  const query = {
    $or: [{ userLowId: req.user._id }, { userHighId: req.user._id }],
  };
  if (req.query.status) {
    if (
      !["pending", "accepted", "rejected", "cancelled"].includes(
        req.query.status,
      )
    )
      fail(422, "Trạng thái không hợp lệ");
    query.status = req.query.status;
  }
  const rows = await Friendship.find(query)
    .sort({ updatedAt: -1 })
    .populate("userLowId userHighId", "displayName avatarKey");
  res.json(rows.filter((r) => r.userLowId && r.userHighId));
});
router.post(
  "/friendships",
  rateLimit({
    windowMs: 60000,
    limit: 20,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { message: "Bạn đã gửi quá nhiều lời mời. Vui lòng chờ." },
  }),
  async (req, res) => {
    if (
      typeof req.body.userId !== "string" ||
      !mongoose.isObjectIdOrHexString(req.body.userId)
    )
      fail(422, "Người nhận không hợp lệ");
    if (req.body.userId === req.user._id)
      fail(422, "Không thể kết bạn với chính mình");
    if (!(await User.exists({ _id: req.body.userId })))
      fail(404, "Người dùng không tồn tại");
    const [userLowId, userHighId] = [req.user._id, req.body.userId].sort();
    let item;
    try {
      item = await Friendship.findOneAndUpdate(
        { userLowId, userHighId, status: { $nin: ["pending", "accepted"] } },
        {
          $set: {
            requestedBy: req.user._id,
            status: "pending",
            requestedAt: new Date(),
          },
          $unset: { respondedAt: 1 },
        },
        { upsert: true, returnDocument: "after", runValidators: true },
      );
    } catch (e) {
      if (e.code === 11000)
        fail(409, "Đã là bạn bè hoặc đang có lời mời chờ xử lý");
      throw e;
    }
    emit(req, item);
    res.status(201).json(item);
  },
);
router.patch("/friendships/:id", async (req, res) => {
  const status = req.body.status;
  if (!["accepted", "rejected", "cancelled"].includes(status))
    fail(422, "Thao tác không hợp lệ");
  const item = await Friendship.findOneAndUpdate(
    {
      _id: req.params.id,
      status: "pending",
      $or: [{ userLowId: req.user._id }, { userHighId: req.user._id }],
      requestedBy:
        status === "cancelled" ? req.user._id : { $ne: req.user._id },
    },
    { $set: { status, respondedAt: new Date() } },
    { returnDocument: "after" },
  );
  if (!item) fail(409, "Lời mời không còn chờ hoặc bạn không có quyền xử lý");
  emit(req, item);
  res.json(item);
});
