import { Router } from "express";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import {
  randomBytes,
  randomInt,
  createHash,
  createHmac,
  timingSafeEqual,
} from "node:crypto";
import { rateLimit } from "express-rate-limit";
import {
  User,
  Session,
  EmailVerification,
  PasswordReset,
  OAuthIdentity,
} from "../../models.js";
import { requireAuth } from "../../shared/middleware/auth.js";
import {
  emailValue,
  phoneValue,
  nameValue,
  passwordValue,
  fail,
} from "./validation.js";
import { sendOtpEmail, verifyGoogleToken } from "./providers.js";
const hash = (value) => createHash("sha256").update(value).digest("hex");
const cookie = (res, key, value, maxAge) =>
  res.cookie(key, value, {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    path: "/api/auth",
    maxAge,
  });
const otpHash = (email, code) =>
  createHmac("sha256", process.env.OTP_SECRET || process.env.JWT_SECRET)
    .update(email + ":" + code)
    .digest("hex");
const maskEmail = (email) => {
  const [local = "", domain = ""] = String(email).split("@");
  if (!domain) return email;
  const visible = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${visible}***@${domain}`;
};
const publicUser = (u) => ({
  _id: u._id,
  phone: u.phone,
  email: u.email,
  emailVerifiedAt: u.emailVerifiedAt,
  displayName: u.displayName,
  avatarKey: u.avatarKey,
  settings: u.settings,
});
async function openSession(res, user) {
  const raw = randomBytes(48).toString("hex"),
    maxAge = 7 * 86400000;
  const session = await Session.create({
    userId: user._id,
    refreshTokenHash: hash(raw),
    expiresAt: new Date(Date.now() + maxAge),
  });
  cookie(res, "refreshToken", raw, maxAge);
  res
    .status(201)
    .json({
      accessToken: accessToken(user._id, session._id),
      user: publicUser(user),
    });
}
const accessToken = (userId, sessionId) =>
  jwt.sign({ sid: String(sessionId) }, process.env.JWT_SECRET, {
    subject: String(userId),
    algorithm: "HS256",
    expiresIn: "15m",
  });
const cookieValue = (req, key) =>
  req.headers.cookie
    ?.split(";")
    .map((v) => v.trim())
    .find((v) => v.startsWith(key + "="))
    ?.slice(key.length + 1);
const verifyPurpose = (raw, purpose) => {
  try {
    const payload = jwt.verify(raw, process.env.JWT_SECRET, {
      algorithms: ["HS256"],
      audience: purpose,
      issuer: "chatweb",
    });
    return payload;
  } catch {
    fail(401, "Yêu cầu xác thực đã hết hạn. Vui lòng thử lại.");
  }
};
export function createAuthRouter({
  sendEmail = sendOtpEmail,
  verifyGoogle = verifyGoogleToken,
} = {}) {
  const router = Router();
  router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    const origin = req.get("origin");
    if (origin) {
      const normalized = origin.replace(/\/+$/, "");
      const selfOrigin = `${req.protocol}://${req.get("host")}`.replace(
        /\/+$/,
        "",
      );
      const allowed = new Set(
        [
          ...(process.env.CLIENT_ORIGIN
            ? process.env.CLIENT_ORIGIN.split(",")
            : []),
          process.env.RENDER_EXTERNAL_URL || "",
          process.env.NODE_ENV !== "production" ? "http://localhost:5173" : "",
          selfOrigin,
        ]
          .map((s) => s.trim().replace(/\/+$/, ""))
          .filter(Boolean),
      );
      if (!allowed.has(normalized)) {
        return res.status(403).json({ message: "Origin không được phép" });
      }
    }
    if (req.method === "POST" && !req.is("application/json"))
      return res
        .status(415)
        .json({ message: "Content-Type phải là application/json" });
    next();
  });
  const loginLimit = rateLimit({
    windowMs: 15 * 60000,
    limit: 40,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { message: "Bạn đã thử quá nhiều lần. Vui lòng thử lại sau." },
  });
  const otpLimit = rateLimit({
    windowMs: 60 * 60000,
    limit: 30,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { message: "Vượt giới hạn gửi mã. Vui lòng thử lại sau." },
  });
  router.post("/email-verifications", otpLimit, async (req, res) => {
    const email = emailValue(req.body.email),
      now = new Date();
    if (await User.exists({ email }))
      fail(409, "Email đã được sử dụng", {
        email: "Đăng nhập bằng tài khoản đã có",
      });
    const previous = await EmailVerification.findOne({ email });
    const freshWindow =
      !previous?.windowStartedAt || now - previous.windowStartedAt >= 3600000;
    if (previous?.lastSentAt && now - previous.lastSentAt < 60000) {
      res.set(
        "Retry-After",
        String(Math.ceil((60000 - (now - previous.lastSentAt)) / 1000)),
      );
      fail(429, "Vui lòng chờ 60 giây trước khi gửi lại mã");
    }
    if (!freshWindow && previous.resendCount >= 5)
      fail(429, "Email này đã đạt giới hạn 5 mã mỗi giờ");
    const code = String(randomInt(0, 1000000)).padStart(6, "0");
    let challenge;
    try {
      challenge = await EmailVerification.findOneAndUpdate(
        {
          email,
          $or: [
            { lastSentAt: { $lte: new Date(now - 60000) } },
            { lastSentAt: { $exists: false } },
          ],
        },
        {
          $set: {
            codeHash: otpHash(email, code),
            codeExpiresAt: new Date(+now + 300000),
            lastSentAt: now,
            attemptCount: 0,
            windowStartedAt: freshWindow ? now : previous.windowStartedAt,
            resendCount: freshWindow ? 1 : previous.resendCount + 1,
            expiresAt: new Date(+now + 3600000),
          },
          $unset: {
            verifiedAt: 1,
            verificationTokenHash: 1,
            proofExpiresAt: 1,
            consumedAt: 1,
            userId: 1,
          },
        },
        { upsert: true, returnDocument: "after" },
      );
    } catch (e) {
      if (e.code === 11000)
        fail(429, "Một yêu cầu khác đang gửi mã. Vui lòng chờ rồi thử lại.");
      throw e;
    }
    try {
      await sendEmail({ to: email, code });
    } catch (e) {
      await EmailVerification.updateOne(
        { _id: challenge._id, lastSentAt: now },
        { $set: { codeExpiresAt: new Date(0) } },
      );
      throw e;
    }
    res
      .status(201)
      .json({
        verificationId: challenge._id,
        email,
        expiresIn: 300,
        resendAfter: 60,
        message: "Mã xác minh đã được gửi đến email của bạn",
      });
  });
  router.post(
    "/email-verifications/:id/confirmations",
    loginLimit,
    async (req, res) => {
      if (typeof req.body.code !== "string" || !/^\d{6}$/.test(req.body.code))
        fail(422, "Nhập mã OTP gồm 6 chữ số", { code: "OTP phải có 6 chữ số" });
      const email = emailValue(req.body.email),
        now = new Date();
      const challenge = await EmailVerification.findOneAndUpdate(
        {
          _id: req.params.id,
          email,
          verifiedAt: null,
          consumedAt: null,
          codeExpiresAt: { $gt: now },
          attemptCount: { $lt: 5 },
        },
        { $inc: { attemptCount: 1 } },
        { returnDocument: "after" },
      ).select("+codeHash");
      if (!challenge)
        fail(
          422,
          "Mã không hợp lệ, hết hạn hoặc đã vượt số lần thử. Vui lòng gửi mã mới.",
        );
      const expected = Buffer.from(challenge.codeHash, "hex"),
        actual = Buffer.from(otpHash(email, req.body.code), "hex");
      if (
        expected.length !== actual.length ||
        !timingSafeEqual(expected, actual)
      )
        fail(422, "Mã xác minh không đúng", {
          code: "Kiểm tra mã trong email",
        });
      const registrationToken = randomBytes(48).toString("hex");
      const verified = await EmailVerification.findOneAndUpdate(
        { _id: challenge._id, verifiedAt: null, codeHash: challenge.codeHash },
        {
          $set: {
            verifiedAt: now,
            verificationTokenHash: hash(registrationToken),
            proofExpiresAt: new Date(+now + 900000),
            expiresAt: new Date(Math.max(+challenge.expiresAt, +now + 900000)),
          },
        },
        { returnDocument: "after" },
      );
      if (!verified)
        fail(409, "Mã đã được xác nhận trước đó. Vui lòng bắt đầu lại.");
      res.status(201).json({ registrationToken, email, expiresIn: 900 });
    },
  );
  async function consumeProof(email, raw, session) {
    if (typeof raw !== "string" || raw.length !== 96)
      fail(422, "Bạn cần xác minh email trước khi đăng ký", {
        email: "Hãy gửi và xác nhận OTP",
      });
    const proof = await EmailVerification.findOneAndUpdate(
      {
        email,
        verificationTokenHash: hash(raw),
        verifiedAt: { $ne: null },
        consumedAt: null,
        proofExpiresAt: { $gt: new Date() },
      },
      { $set: { consumedAt: new Date() } },
      { returnDocument: "after", session },
    );
    if (!proof)
      fail(
        422,
        "Xác minh email không hợp lệ hoặc đã hết hạn. Vui lòng gửi mã mới.",
      );
    return proof;
  }
  router.post("/registrations", loginLimit, async (req, res) => {
    const email = emailValue(req.body.email),
      phone = phoneValue(req.body.phone),
      displayName = nameValue(req.body.displayName),
      password = passwordValue(req.body.password, req.body.confirmPassword);
    const passwordHash = await bcrypt.hash(password, 12);
    let user;
    await mongoose.connection.transaction(async (session) => {
      const proof = await consumeProof(
        email,
        req.body.registrationToken,
        session,
      );
      [user] = await User.create(
        [
          {
            email,
            phone,
            displayName,
            passwordHash,
            emailVerifiedAt: proof.verifiedAt,
          },
        ],
        { session, ordered: true },
      );
      await EmailVerification.updateOne(
        { _id: proof._id },
        { $set: { userId: user._id } },
        { session },
      );
    });
    res
      .status(201)
      .json({
        user: publicUser(user),
        message: "Đăng ký thành công. Bạn có thể đăng nhập.",
      });
  });
  router.post("/sessions", loginLimit, async (req, res) => {
    const phone = phoneValue(req.body.phone);
    if (
      typeof req.body.password !== "string" ||
      Buffer.byteLength(req.body.password) > 72
    )
      fail(422, "Nhập mật khẩu hợp lệ");
    const user = await User.findOne({ phone }).select("+passwordHash");
    if (
      !user?.passwordHash ||
      !(await bcrypt.compare(req.body.password, user.passwordHash))
    )
      fail(401, "Số điện thoại hoặc mật khẩu không đúng");
    await openSession(res, user);
  });
  router.get("/google-configuration", loginLimit, (req, res) => {
    if (!process.env.GOOGLE_CLIENT_ID)
      fail(503, "Chưa cấu hình đăng nhập Google");
    const nonce = randomBytes(32).toString("hex");
    cookie(res, "googleNonce", nonce, 10 * 60000);
    res.json({ clientId: process.env.GOOGLE_CLIENT_ID, nonce });
  });
  async function googlePayload(req, res) {
    if (
      typeof req.body.credential !== "string" ||
      req.body.credential.length > 20000
    )
      fail(422, "Thiếu thông tin đăng nhập Google");
    const payload = await verifyGoogle(req.body.credential);
    const nonce = cookieValue(req, "googleNonce");
    if (!nonce || payload.nonce !== nonce)
      fail(401, "Yêu cầu Google không hợp lệ. Vui lòng thử lại.");
    cookie(res, "googleNonce", "", 0);
    return { ...payload, email: emailValue(payload.email) };
  }
  router.post("/google-sessions", loginLimit, async (req, res) => {
    const payload = await googlePayload(req, res);
    const identity = await OAuthIdentity.findOne({
      provider: "google",
      providerSubject: payload.sub,
    });
    if (identity) {
      const user = await User.findById(identity.userId);
      if (!user) fail(401, "Tài khoản không tồn tại");
      return openSession(res, user);
    }
    const existingUser = await User.findOne({ email: payload.email });
    if (existingUser) {
      if (payload.email_verified !== true)
        fail(
          401,
          "Email Google chưa được xác minh. Vui lòng dùng tài khoản Google hợp lệ.",
        );
      if (!existingUser.emailVerifiedAt) {
        existingUser.emailVerifiedAt = new Date();
        await existingUser.save();
      }
      await OAuthIdentity.findOneAndUpdate(
        { userId: existingUser._id, provider: "google" },
        {
          $set: {
            providerSubject: payload.sub,
            providerEmail: payload.email,
          },
          $setOnInsert: {
            userId: existingUser._id,
            provider: "google",
          },
        },
        { upsert: true },
      );
      return openSession(res, existingUser);
    }
    const requiresEmailOtp = true;
    const onboardingToken = jwt.sign(
      {
        providerSubject: payload.sub,
        email: payload.email,
        displayName: payload.name || "",
        requiresEmailOtp,
      },
      process.env.JWT_SECRET,
      {
        algorithm: "HS256",
        audience: "google-onboarding",
        issuer: "chatweb",
        expiresIn: "15m",
      },
    );
    res
      .status(202)
      .json({
        onboardingToken,
        email: payload.email,
        displayName: payload.name || "",
        requiresEmailOtp,
      });
  });
  router.post("/google-registrations", loginLimit, async (req, res) => {
    const payload = verifyPurpose(
        req.body.onboardingToken,
        "google-onboarding",
      ),
      phone = phoneValue(req.body.phone),
      displayName = nameValue(req.body.displayName),
      password = passwordValue(req.body.password, req.body.confirmPassword),
      passwordHash = await bcrypt.hash(password, 12);
    let user;
    await mongoose.connection.transaction(async (session) => {
      let proof;
      if (payload.requiresEmailOtp)
        proof = await consumeProof(
          payload.email,
          req.body.registrationToken,
          session,
        );
      [user] = await User.create(
        [
          {
            email: payload.email,
            phone,
            displayName,
            passwordHash,
            emailVerifiedAt: proof?.verifiedAt || new Date(),
          },
        ],
        { session, ordered: true },
      );
      await OAuthIdentity.create(
        [
          {
            userId: user._id,
            provider: "google",
            providerSubject: payload.providerSubject,
            providerEmail: payload.email,
          },
        ],
        { session, ordered: true },
      );
      if (proof)
        await EmailVerification.updateOne(
          { _id: proof._id },
          { $set: { userId: user._id } },
          { session },
        );
    });
    await openSession(res, user);
  });
  router.post("/google-identities", requireAuth, async (req, res) => {
    const payload = await googlePayload(req, res),
      user = await User.findById(req.user._id);
    if (user.email !== payload.email)
      fail(422, "Email Google phải trùng email tài khoản hiện tại");
    await OAuthIdentity.create({
      userId: user._id,
      provider: "google",
      providerSubject: payload.sub,
      providerEmail: payload.email,
    });
    res.status(201).json({ message: "Đã liên kết tài khoản Google" });
  });
  router.post("/tokens", async (req, res) => {
    const raw = cookieValue(req, "refreshToken");
    if (!raw) fail(401, "Phiên đăng nhập không tồn tại");
    const token = randomBytes(48).toString("hex");
    const session = await Session.findOneAndUpdate(
      {
        refreshTokenHash: hash(raw),
        revokedAt: null,
        expiresAt: { $gt: new Date() },
      },
      { $set: { refreshTokenHash: hash(token) } },
      { returnDocument: "after" },
    );
    if (!session) fail(401, "Phiên đăng nhập đã hết hạn");
    const user = await User.findById(session.userId);
    if (!user) fail(401, "Tài khoản không tồn tại");
    cookie(
      res,
      "refreshToken",
      token,
      Math.max(0, session.expiresAt - Date.now()),
    );
    res.json({
      accessToken: accessToken(user._id, session._id),
      user: publicUser(user),
    });
  });
  router.post("/password-resets", otpLimit, async (req, res) => {
    const raw =
      typeof req.body?.identifier === "string"
        ? req.body.identifier.trim()
        : typeof req.body?.email === "string"
          ? req.body.email.trim()
          : typeof req.body?.phone === "string"
            ? req.body.phone.trim()
            : "";
    if (!raw)
      fail(422, "Vui lòng nhập số điện thoại hoặc email", {
        identifier: "Nhập số điện thoại hoặc email đã đăng ký",
      });

    let user;
    if (raw.includes("@")) {
      const email = emailValue(raw);
      user = await User.findOne({ email }).select("_id email phone").lean();
    } else {
      let phone;
      try {
        phone = phoneValue(raw);
      } catch {
        fail(422, "Số điện thoại hoặc email không hợp lệ", {
          identifier: "Nhập số điện thoại Việt Nam (10 số) hoặc email hợp lệ",
        });
      }
      user = await User.findOne({ phone }).select("_id email phone").lean();
    }

    if (!user)
      fail(404, "Không tìm thấy tài khoản với số điện thoại hoặc email này", {
        identifier: "Kiểm tra lại thông tin tài khoản",
      });

    const now = new Date();
    const previous = await PasswordReset.findOne({ userId: user._id });
    const freshWindow =
      !previous?.windowStartedAt || now - previous.windowStartedAt >= 3600000;
    if (previous?.lastSentAt && now - previous.lastSentAt < 60000) {
      res.set(
        "Retry-After",
        String(Math.ceil((60000 - (now - previous.lastSentAt)) / 1000)),
      );
      fail(429, "Vui lòng chờ 60 giây trước khi gửi lại mã");
    }
    if (!freshWindow && previous.resendCount >= 5)
      fail(429, "Tài khoản này đã đạt giới hạn 5 mã mỗi giờ");

    const code = String(randomInt(0, 1000000)).padStart(6, "0");
    let challenge;
    try {
      challenge = await PasswordReset.findOneAndUpdate(
        {
          userId: user._id,
          $or: [
            { lastSentAt: { $lte: new Date(now - 60000) } },
            { lastSentAt: { $exists: false } },
          ],
        },
        {
          $set: {
            email: user.email,
            codeHash: otpHash("reset:" + user.email, code),
            codeExpiresAt: new Date(+now + 300000),
            lastSentAt: now,
            attemptCount: 0,
            windowStartedAt: freshWindow ? now : previous.windowStartedAt,
            resendCount: freshWindow ? 1 : previous.resendCount + 1,
            expiresAt: new Date(+now + 3600000),
          },
          $unset: {
            verifiedAt: 1,
            resetTokenHash: 1,
            proofExpiresAt: 1,
            consumedAt: 1,
          },
        },
        { upsert: true, returnDocument: "after" },
      );
    } catch (e) {
      if (e.code === 11000)
        fail(429, "Một yêu cầu khác đang gửi mã. Vui lòng chờ rồi thử lại.");
      throw e;
    }

    try {
      await sendEmail({ to: user.email, code, purpose: "password-reset" });
    } catch (e) {
      await PasswordReset.updateOne(
        { _id: challenge._id, lastSentAt: now },
        { $set: { codeExpiresAt: new Date(0) } },
      );
      throw e;
    }

    res.status(201).json({
      resetId: challenge._id,
      maskedEmail: maskEmail(user.email),
      expiresIn: 300,
      resendAfter: 60,
      message: "Mã xác minh đặt lại mật khẩu đã được gửi đến email của bạn",
    });
  });

  router.post(
    "/password-resets/:id/confirmations",
    loginLimit,
    async (req, res) => {
      if (!mongoose.isObjectIdOrHexString(req.params.id))
        fail(422, "Yêu cầu đặt lại mật khẩu không hợp lệ");
      if (typeof req.body.code !== "string" || !/^\d{6}$/.test(req.body.code))
        fail(422, "Nhập mã OTP gồm 6 chữ số", { code: "OTP phải có 6 chữ số" });

      const now = new Date();
      const challenge = await PasswordReset.findOneAndUpdate(
        {
          _id: req.params.id,
          verifiedAt: null,
          consumedAt: null,
          codeExpiresAt: { $gt: now },
          attemptCount: { $lt: 5 },
        },
        { $inc: { attemptCount: 1 } },
        { returnDocument: "after" },
      ).select("+codeHash");

      if (!challenge)
        fail(
          422,
          "Mã không hợp lệ, hết hạn hoặc đã vượt số lần thử. Vui lòng gửi mã mới.",
        );

      const expected = Buffer.from(challenge.codeHash, "hex"),
        actual = Buffer.from(
          otpHash("reset:" + challenge.email, req.body.code),
          "hex",
        );
      if (
        expected.length !== actual.length ||
        !timingSafeEqual(expected, actual)
      )
        fail(422, "Mã xác minh không đúng", {
          code: "Kiểm tra lại mã 6 chữ số trong email",
        });

      const resetToken = randomBytes(48).toString("hex");
      const verified = await PasswordReset.findOneAndUpdate(
        { _id: challenge._id, verifiedAt: null, codeHash: challenge.codeHash },
        {
          $set: {
            verifiedAt: now,
            resetTokenHash: hash(resetToken),
            proofExpiresAt: new Date(+now + 900000),
            expiresAt: new Date(Math.max(+challenge.expiresAt, +now + 900000)),
          },
        },
        { returnDocument: "after" },
      );
      if (!verified)
        fail(409, "Mã đã được xác nhận trước đó. Vui lòng bắt đầu lại.");

      res.status(201).json({
        resetToken,
        maskedEmail: maskEmail(challenge.email),
        expiresIn: 900,
      });
    },
  );

  router.post(
    "/password-resets/:id/completions",
    loginLimit,
    async (req, res) => {
      if (!mongoose.isObjectIdOrHexString(req.params.id))
        fail(422, "Yêu cầu đặt lại mật khẩu không hợp lệ");
      const rawToken = req.body?.resetToken;
      if (typeof rawToken !== "string" || rawToken.length !== 96)
        fail(422, "Phiên xác minh đặt lại mật khẩu không hợp lệ");
      const password = passwordValue(
        req.body?.password,
        req.body?.confirmPassword,
      );
      const passwordHash = await bcrypt.hash(password, 12);
      const now = new Date();
      let targetUserId;

      await mongoose.connection.transaction(async (session) => {
        const proof = await PasswordReset.findOneAndUpdate(
          {
            _id: req.params.id,
            resetTokenHash: hash(rawToken),
            verifiedAt: { $ne: null },
            consumedAt: null,
            proofExpiresAt: { $gt: now },
          },
          { $set: { consumedAt: now } },
          { returnDocument: "after", session },
        );
        if (!proof)
          fail(
            422,
            "Phiên đặt lại mật khẩu không hợp lệ hoặc đã hết hạn. Vui lòng gửi mã mới.",
          );

        const updatedUser = await User.findByIdAndUpdate(
          proof.userId,
          { $set: { passwordHash } },
          { returnDocument: "after", session },
        );
        if (!updatedUser) fail(404, "Tài khoản không tồn tại");
        targetUserId = String(updatedUser._id);

        // Thu hồi toàn bộ phiên đăng nhập cũ để bảo vệ tài khoản sau khi đổi mật khẩu
        await Session.updateMany(
          { userId: updatedUser._id, revokedAt: null },
          { $set: { revokedAt: now } },
          { session },
        );
      });

      const sockets = await req.app.get("io")?.fetchSockets?.();
      for (const socket of sockets || []) {
        if (String(socket.data.userId) === targetUserId) {
          socket.disconnect(true);
        }
      }

      res.json({
        message:
          "Đặt lại mật khẩu thành công. Bạn có thể đăng nhập bằng mật khẩu mới.",
      });
    },
  );

  router.delete("/sessions/current", requireAuth, async (req, res) => {
    await Session.updateOne(
      { _id: req.sessionId },
      { $set: { revokedAt: new Date() } },
    );
    cookie(res, "refreshToken", "", 0);
    const sockets = await req.app.get("io")?.fetchSockets?.();
    for (const socket of sockets || [])
      if (socket.data.sessionId === req.sessionId) socket.disconnect(true);
    res.sendStatus(204);
  });
  return router;
}
export const authRouter = createAuthRouter();
