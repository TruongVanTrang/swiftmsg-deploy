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
  status: {
    type: String,
    enum: ["pending", "ready", "attached"],
    default: "ready",
  },
});
