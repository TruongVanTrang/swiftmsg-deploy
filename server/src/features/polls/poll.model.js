import { make, ref } from "../../shared/model.js";

export const Poll = make(
  "Poll",
  "polls",
  {
    conversationId: ref("Conversation"),
    messageId: ref("Message", false),
    creatorId: ref("User"),
    question: { type: String, required: true, trim: true, maxlength: 300 },
    options: {
      type: [
        {
          id: { type: String, required: true },
          text: { type: String, required: true, trim: true, maxlength: 120 },
          voterIds: { type: [ref("User", false)], default: [] },
        },
      ],
      required: true,
    },
    allowMultiple: { type: Boolean, default: false },
    anonymous: { type: Boolean, default: false },
    closedAt: Date,
  },
  [[{ conversationId: 1, createdAt: -1 }, {}]],
);
