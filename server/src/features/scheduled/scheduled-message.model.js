import { make, ref } from "../../shared/model.js";

export const ScheduledMessage = make(
  "ScheduledMessage",
  "scheduled_messages",
  {
    conversationId: ref("Conversation"),
    senderId: ref("User"),
    kind: {
      type: String,
      enum: ["message", "reminder"],
      default: "message",
    },
    content: { type: String, required: true, maxlength: 4000 },
    scheduledAt: { type: Date, required: true },
    status: {
      type: String,
      enum: ["pending", "processing", "sent", "cancelled", "failed"],
      default: "pending",
    },
    jobId: String,
    sentMessageId: ref("Message", false),
    sentAt: Date,
    error: String,
  },
  [
    [{ conversationId: 1, status: 1, scheduledAt: 1 }],
    [{ status: 1, scheduledAt: 1 }],
  ],
);
