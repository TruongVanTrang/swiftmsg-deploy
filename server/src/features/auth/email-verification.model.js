import { make, ref } from "../../shared/model.js";
export const EmailVerification = make(
  "EmailVerification",
  "email_verifications",
  {
    email: { type: String, required: true, unique: true },
    codeHash: { type: String, required: true, select: false },
    codeExpiresAt: { type: Date, required: true },
    attemptCount: { type: Number, default: 0 },
    resendCount: { type: Number, default: 0 },
    windowStartedAt: Date,
    lastSentAt: Date,
    verifiedAt: Date,
    verificationTokenHash: { type: String, select: false },
    proofExpiresAt: Date,
    consumedAt: Date,
    userId: ref("User", false),
    expiresAt: { type: Date, required: true },
  },
  [[{ expiresAt: 1 }, { expireAfterSeconds: 0 }]],
);
