import { make } from "../../shared/model.js";

export const DEFAULT_CHAT_LABELS = [
  { id: "do-an", name: "Đồ án", color: "#0f9d58" },
  { id: "cong-viec", name: "Công việc", color: "#0284c7" },
  { id: "ban-be", name: "Bạn bè", color: "#d97706" },
  { id: "quan-trong", name: "Quan trọng", color: "#dc2626" },
];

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
  settings: {
    notificationsEnabled: { type: Boolean, default: true },
    theme: {
      type: String,
      enum: ["light", "dark", "system"],
      default: "light",
    },
    chatLabels: {
      type: [
        {
          id: { type: String, required: true, maxlength: 32 },
          name: { type: String, required: true, trim: true, maxlength: 24 },
          color: { type: String, required: true, maxlength: 16 },
        },
      ],
      default: () => DEFAULT_CHAT_LABELS.map((l) => ({ ...l })),
    },
  },
});
