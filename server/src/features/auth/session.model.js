import { make, ref } from "../../shared/model.js";
export const Session = make(
  "Session",
  "sessions",
  {
    userId: ref("User"),
    refreshTokenHash: { type: String, unique: true, required: true },
    expiresAt: { type: Date, required: true },
    revokedAt: Date,
  },
  [[{ expiresAt: 1 }, { expireAfterSeconds: 0 }]],
);
