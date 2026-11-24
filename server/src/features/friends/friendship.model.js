import { make, ref } from "../../shared/model.js";
export const Friendship = make(
  "Friendship",
  "friendships",
  {
    userLowId: ref("User"),
    userHighId: ref("User"),
    requestedBy: ref("User"),
    status: {
      type: String,
      enum: ["pending", "accepted", "rejected", "cancelled"],
      required: true,
    },
    requestedAt: { type: Date, default: Date.now },
    respondedAt: Date,
  },
  [[{ userLowId: 1, userHighId: 1 }, { unique: true }]],
);
