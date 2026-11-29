import { make, ref } from "../../shared/model.js";
export const Message = make(
  "Message",
  "messages",
  {
    conversationId: ref("Conversation"),
    senderId: ref("User"),
    seq: { type: Number, required: true },
    clientMessageId: { type: String, required: true, maxlength: 100 },
    type: {
      type: String,
      enum: ["text", "attachment", "system"],
      default: "text",
    },
    content: { type: String, maxlength: 10000, default: "" },
    normalizedContent: { type: String, maxlength: 10000, default: "" },
    replyToId: ref("Message", false),
    forwardedFromId: ref("Message", false),
    recalledAt: Date,
    deletedForUserIds: { type: [ref("User", false)], default: [] },
  },
  [
    [{ conversationId: 1, seq: 1 }, { unique: true }],
    [{ conversationId: 1, senderId: 1, clientMessageId: 1 }, { unique: true }],
    [{ conversationId: 1, recalledAt: 1, seq: -1 }, {}],
    [{ content: "text" }, {}],
  ],
);
