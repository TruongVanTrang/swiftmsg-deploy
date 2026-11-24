import { make, ref } from "../../shared/model.js";
export const MessagePin = make("MessagePin", "message_pins", {
  conversationId: ref("Conversation"),
  messageId: { ...ref("Message"), unique: true },
  pinnedBy: ref("User"),
  pinnedAt: { type: Date, default: Date.now },
});
