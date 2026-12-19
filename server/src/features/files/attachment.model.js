import { make, ref } from "../../shared/model.js";
export const Attachment = make("Attachment", "attachments", {
  uploadedBy: ref("User"),
  conversationId: ref("Conversation", false),
  messageId: ref("Message", false),
  purpose: { type: String, enum: ["message", "avatar"], required: true },
  objectKey: { type: String, unique: true, required: true },
  originalName: String,
  mimeType: String,
  sizeBytes: Number,
  durationSeconds: { type: Number, default: 0 },
  waveform: { type: [Number], default: [] },
  status: {
    type: String,
    enum: ["pending", "ready", "attached"],
    default: "ready",
  },
  aiIndexStatus: {
    type: String,
    enum: ["none", "pending", "processing", "ready", "failed"],
    default: "none",
  },
  aiIndexError: String,
  aiChunkCount: { type: Number, default: 0 },
  aiIndexedAt: Date,
  aiExcluded: { type: Boolean, default: false },
});
