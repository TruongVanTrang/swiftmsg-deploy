import { make, ref } from "../../shared/model.js";

export const DocumentChunk = make(
  "DocumentChunk",
  "document_chunks",
  {
    groupId: ref("Conversation"),
    fileId: ref("Attachment"),
    messageId: ref("Message", false),
    fileName: { type: String, required: true },
    chunkIndex: { type: Number, required: true },
    page: { type: Number, default: 1 },
    text: { type: String, required: true, maxlength: 4000 },
    normalizedText: { type: String, default: "", maxlength: 4000 },
    embedding: { type: [Number], default: [] },
    status: { type: String, enum: ["ready", "failed"], default: "ready" },
  },
  [
    [{ groupId: 1, fileId: 1, chunkIndex: 1 }, { unique: true }],
    [{ groupId: 1, status: 1 }, {}],
  ],
);
