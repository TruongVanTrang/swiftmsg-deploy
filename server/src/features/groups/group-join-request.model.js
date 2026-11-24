import { make, ref } from "../../shared/model.js";
export const GroupJoinRequest = make(
  "GroupJoinRequest",
  "group_join_requests",
  {
    conversationId: ref("Conversation"),
    candidateId: ref("User"),
    proposedBy: ref("User"),
    reviewedBy: ref("User", false),
    reviewedAt: Date,
    status: {
      type: String,
      enum: ["pending", "approved", "rejected"],
      default: "pending",
    },
  },
  [
    [
      { conversationId: 1, candidateId: 1 },
      { unique: true, partialFilterExpression: { status: "pending" } },
    ],
  ],
);
