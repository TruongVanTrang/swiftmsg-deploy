import { make, ref } from "../../shared/model.js";
export const User = make("User", "users", {
  phone: { type: String, unique: true, required: true },
  email: {
    type: String,
    unique: true,
    required: true,
    lowercase: true,
    trim: true,
  },
  displayName: { type: String, required: true, trim: true, maxlength: 50 },
  passwordHash: { type: String, select: false },
  emailVerifiedAt: Date,
  avatarKey: String,
  settings: { notificationsEnabled: { type: Boolean, default: true } },
});
