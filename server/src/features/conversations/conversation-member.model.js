import { make, ref } from "../../shared/model.js";
export const ConversationMember = make(
  "ConversationMember",
  "conversation_members",
  {
    conversationId: ref("Conversation"),
    userId: ref("User"),
    role: {
      type: String,
      enum: ["owner", "deputy", "member"],
      default: "member",
    },
    status: { type: String, enum: ["active", "left"], default: "active" },
    joinedAt: { type: Date, default: Date.now },
    leftAt: Date,
    lastReadSeq: { type: Number, default: 0 },
    lastReadAt: Date,
    pinnedAt: Date,
    muted: { type: Boolean, default: false },
    labelIds: { type: [String], default: [] },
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
    [
      { conversationId: 1, role: 1 },
      {
        name: "unique_active_deputy_per_conversation",
        unique: true,
        partialFilterExpression: { role: "deputy", status: "active" },
      },
    ],
    [{ userId: 1, status: 1 }, {}],
  ],
);
