import { Router } from "express";
import multer from "multer";
import sharp from "sharp";
import { randomUUID } from "node:crypto";
import { writeFile, unlink } from "node:fs/promises";
import path from "node:path";
import mongoose from "mongoose";
import { rateLimit } from "express-rate-limit";
import { User, Attachment, OAuthIdentity, Friendship } from "../../models.js";
import { fail, nameValue, phoneValue } from "../auth/validation.js";
import { uploads } from "../../shared/uploads.js";
export const router = Router();
const avatarUpload = multer({
  storage: multer.memoryStorage(),
  limits: { files: 1, fileSize: 5 * 1024 * 1024 },
});
router.get("/users/me", async (req, res) => {
  const user = await User.findById(req.user._id).lean();
  if (!user) fail(404, "Tài khoản không tồn tại");
  res.json({
    ...user,
    googleLinked: !!(await OAuthIdentity.exists({
      userId: user._id,
      provider: "google",
    })),
  });
});
router.patch("/users/me", async (req, res) => {
  const allowed = ["displayName", "notificationsEnabled"];
  for (const key of Object.keys(req.body))
    if (!allowed.includes(key))
      fail(422, "Trường không được phép cập nhật", {
        [key]: "Không thể thay đổi trường này",
      });
  const patch = {};
  if ("displayName" in req.body)
    patch.displayName = nameValue(req.body.displayName);
  if ("notificationsEnabled" in req.body) {
    if (typeof req.body.notificationsEnabled !== "boolean")
      fail(422, "Cài đặt thông báo không hợp lệ", {
        notificationsEnabled: "Giá trị phải là true hoặc false",
      });
    patch["settings.notificationsEnabled"] = req.body.notificationsEnabled;
  }
  if (!Object.keys(patch).length) fail(422, "Chưa có dữ liệu cập nhật");
  const user = await User.findByIdAndUpdate(
    req.user._id,
    { $set: patch },
    { returnDocument: "after", runValidators: true },
  );
  if (!user) fail(404, "Tài khoản không tồn tại");
  res.json({...user.toObject(), googleLinked:!!await OAuthIdentity.exists({userId:user._id,provider:'google'})});
});
router.get(
  "/users/phone-lookup",
  rateLimit({
    windowMs: 60000,
    limit: 20,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { message: "Bạn đã tìm quá nhiều lần. Vui lòng thử lại sau." },
  }),
  async (req, res) => {
    const phone = phoneValue(req.query.phone);
    const user = await User.findOne({ phone })
      .select("_id displayName phone avatarKey")
      .lean();
    if (!user) fail(404, "Không tìm thấy người dùng với số điện thoại này");
    if (String(user._id) === req.user._id)
      return res.json({ ...user, relationshipStatus: "self" });
    const [userLowId, userHighId] = [req.user._id, String(user._id)].sort();
    const relationship = await Friendship.findOne({ userLowId, userHighId });
    const relationshipStatus =
      relationship?.status === "accepted"
        ? "friends"
        : relationship?.status === "pending"
          ? String(relationship.requestedBy) === req.user._id
            ? "outgoing"
            : "incoming"
          : "none";
    res.json({ ...user, relationshipStatus, friendshipId: relationship?._id });
  },
);
// Internal chooser remains available for member proposals; global navigation uses phone lookup.
router.get("/users", async (req, res) => {
  const q = String(req.query.q || "").trim();
  if (q.length < 2) return res.json([]);
  const term = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  res.json(
    await User.find({
      _id: { $ne: req.user._id },
      $or: [{ displayName: { $regex: term, $options: "i" } }, { phone: q }],
    })
      .select("_id displayName avatarKey")
      .limit(30),
  );
});
router.post(
  "/users/me/avatar",
  avatarUpload.single("file"),
  async (req, res) => {
    if (!req.file) fail(422, "Hãy chọn ảnh đại diện");
    let output;
    try {
      const source = sharp(req.file.buffer, {
        limitInputPixels: 25000000,
        animated: false,
      });
      const meta = await source.metadata();
      if (!["jpeg", "png", "webp"].includes(meta.format) || meta.pages > 1)
        throw Error();
      output = await source
        .rotate()
        .resize(1024, 1024, { fit: "inside", withoutEnlargement: true })
        .webp({ quality: 85 })
        .toBuffer();
    } catch {
      fail(
        422,
        "Chỉ chấp nhận nội dung ảnh JPG, PNG hoặc WebP hợp lệ, tối đa 25 triệu pixel",
      );
    }
    const objectKey = randomUUID() + ".webp";
    await writeFile(path.join(uploads, objectKey), output);
    let user;
    try {
      await mongoose.connection.transaction(async (session) => {
        const [attachment] = await Attachment.create(
          [
            {
              uploadedBy: req.user._id,
              purpose: "avatar",
              objectKey,
              originalName: "avatar.webp",
              mimeType: "image/webp",
              sizeBytes: output.length,
            },
          ],
          { session, ordered: true },
        );
        user = await User.findByIdAndUpdate(
          req.user._id,
          { $set: { avatarKey: String(attachment._id) } },
          { returnDocument: "after", session },
        );
        if (!user) fail(404, "Tài khoản không tồn tại");
      });
    } catch (e) {
      await unlink(path.join(uploads, objectKey)).catch(() => {});
      throw e;
    }
    res.status(201).json({...user.toObject(), googleLinked:!!await OAuthIdentity.exists({userId:user._id,provider:'google'})});
  },
);
router.get("/users/:id/avatar", async (req, res) => {
  const user = await User.findById(req.params.id);
  if (!user?.avatarKey) fail(404, "Chưa có ảnh đại diện");
  const file = await Attachment.findOne({
    _id: user.avatarKey,
    purpose: "avatar",
    uploadedBy: user._id,
  });
  if (!file) fail(404, "Không tìm thấy ảnh");
  res
    .set("Content-Type", file.mimeType)
    .set("X-Content-Type-Options", "nosniff")
    .set("Cache-Control", "private, max-age=60");
  res.sendFile(path.join(uploads, file.objectKey));
});
