import { make, ref } from "../../shared/model.js";

export const PasswordReset = make(
  "PasswordReset",
  "password_resets",
  {
    userId: { ...ref("User"), unique: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    codeHash: { type: String, required: true, select: false },
    codeExpiresAt: { type: Date, required: true },
    attemptCount: { type: Number, default: 0 },
    resendCount: { type: Number, default: 0 },
    windowStartedAt: Date,
    lastSentAt: Date,
    verifiedAt: Date,
    resetTokenHash: { type: String, select: false },
    proofExpiresAt: Date,
    consumedAt: Date,
    expiresAt: { type: Date, required: true },
  },
  [[{ expiresAt: 1 }, { expireAfterSeconds: 0 }]],
);
