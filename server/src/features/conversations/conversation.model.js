import { make, ref } from "../../shared/model.js";
export const Conversation = make(
  "Conversation",
  "conversations",
  {
    type: { type: String, enum: ["direct", "group"], required: true },
    directKey: String,
    name: { type: String, maxlength: 100, trim: true },
    avatarKey: String,
    aiEnabled: { type: Boolean, default: false },
    aiEnabledAt: Date,
    createdBy: ref("User"),
    nextSeq: { type: Number, default: 0 },
    lastMessageId: ref("Message", false),
    lastMessageAt: Date,
  },
  [
    [
      { directKey: 1 },
      { unique: true, partialFilterExpression: { type: "direct" } },
    ],
  ],
);
