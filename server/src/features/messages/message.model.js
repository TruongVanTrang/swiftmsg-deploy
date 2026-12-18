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
      enum: ["text", "attachment", "system", "ai", "poll"],
      default: "text",
    },
    content: { type: String, maxlength: 10000, default: "" },
    normalizedContent: { type: String, maxlength: 10000, default: "" },
    pollId: ref("Poll", false),
    aiMeta: {
      kind: String,
      prompt: String,
      mode: String,
      sources: [
        {
          type: { type: String },
          refId: String,
          messageId: String,
          label: String,
        },
      ],
    },
    replyToId: ref("Message", false),
    forwardedFromId: ref("Message", false),
    recalledAt: Date,
    editedAt: Date,
    editHistory: {
      type: [
        {
          content: { type: String, required: true, maxlength: 10000 },
          editedAt: { type: Date, required: true },
        },
      ],
      default: [],
    },
    deletedForUserIds: { type: [ref("User", false)], default: [] },
    mentions: { type: [ref("User", false)], default: [] },
    reactions: {
      type: [
        {
          emoji: { type: String, required: true, maxlength: 16 },
          userId: ref("User"),
        },
      ],
      default: [],
    },
  },
  [
    [{ conversationId: 1, seq: 1 }, { unique: true }],
    [{ conversationId: 1, senderId: 1, clientMessageId: 1 }, { unique: true }],
    [{ conversationId: 1, recalledAt: 1, seq: -1 }, {}],
    [{ content: "text" }, {}],
  ],
);
