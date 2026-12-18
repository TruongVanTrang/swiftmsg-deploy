import { make, ref } from "../../shared/model.js";

export const GroupTask = make(
  "GroupTask",
  "group_tasks",
  {
    groupId: ref("Conversation"),
    createdBy: ref("User"),
    title: { type: String, required: true, maxlength: 300 },
    assigneeName: { type: String, default: "", maxlength: 120 },
    assigneeId: ref("User", false),
    dueText: { type: String, default: "", maxlength: 120 },
    status: {
      type: String,
      enum: ["todo", "done"],
      default: "todo",
    },
    sourceMessageId: ref("Message", false),
    extractedByAi: { type: Boolean, default: false },
  },
  [[{ groupId: 1, status: 1, createdAt: -1 }]],
);
