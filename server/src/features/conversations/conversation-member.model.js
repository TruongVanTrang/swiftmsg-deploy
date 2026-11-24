import { make, ref } from "../../shared/model.js";
export const ConversationMember = make(
  "ConversationMember",
  "conversation_members",
  {
    conversationId: ref("Conversation"),
    userId: ref("User"),
    role: { type: String, enum: ["owner", "member"], default: "member" },
    status: { type: String, enum: ["active", "left"], default: "active" },
    joinedAt: { type: Date, default: Date.now },
    leftAt: Date,
    lastReadSeq: { type: Number, default: 0 },
    lastReadAt: Date,
  },
  [
    [{ conversationId: 1, userId: 1 }, { unique: true }],
    [
      { conversationId: 1 },
      {
        unique: true,
        partialFilterExpression: { role: "owner", status: "active" },
      },
    ],
    [{ userId: 1, status: 1 }, {}],
  ],
);
