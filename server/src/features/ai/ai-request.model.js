import { make, ref } from "../../shared/model.js";

export const AiRequest = make(
  "AiRequest",
  "ai_requests",
  {
    groupId: ref("Conversation"),
    requesterId: ref("User"),
    kind: {
      type: String,
      enum: ["summary", "decision_search", "document_ask", "inline_chat", "call_summary"],
      required: true,
    },
    prompt: { type: String, maxlength: 2000, default: "" },
    status: {
      type: String,
      enum: ["queued", "processing", "completed", "failed"],
      default: "queued",
    },
    sourceIds: [
      {
        type: { type: String, enum: ["message", "document"], required: true },
        refId: { type: String, required: true },
        messageId: { type: String, default: "" },
        label: { type: String, default: "" },
      },
    ],
    result: { type: String, default: "" },
    error: { type: String, default: "" },
    completedAt: Date,
  },
  [[{ groupId: 1, createdAt: -1 }, {}]],
);
