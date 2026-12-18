import { EmailVerification } from "./features/auth/email-verification.model.js";
import { PasswordReset } from "./features/auth/password-reset.model.js";
import { OAuthIdentity } from "./features/auth/oauth-identity.model.js";
export { EmailVerification, PasswordReset, OAuthIdentity };
export { User } from "./features/users/user.model.js";
export { Session } from "./features/auth/session.model.js";
export { Friendship } from "./features/friends/friendship.model.js";
export { Conversation } from "./features/conversations/conversation.model.js";
export { ConversationMember } from "./features/conversations/conversation-member.model.js";
export { GroupJoinRequest } from "./features/groups/group-join-request.model.js";
export { Message } from "./features/messages/message.model.js";
export { Attachment } from "./features/files/attachment.model.js";
export { MessagePin } from "./features/messages/message-pin.model.js";
export { DocumentChunk } from "./features/ai/document-chunk.model.js";
export { AiRequest } from "./features/ai/ai-request.model.js";
export { Poll } from "./features/polls/poll.model.js";
export { ScheduledMessage } from "./features/scheduled/scheduled-message.model.js";
export { GroupTask } from "./features/ai/group-task.model.js";

import { User } from "./features/users/user.model.js";
import { Session } from "./features/auth/session.model.js";
import { Friendship } from "./features/friends/friendship.model.js";
import { Conversation } from "./features/conversations/conversation.model.js";
import { ConversationMember } from "./features/conversations/conversation-member.model.js";
import { GroupJoinRequest } from "./features/groups/group-join-request.model.js";
import { Message } from "./features/messages/message.model.js";
import { Attachment } from "./features/files/attachment.model.js";
import { MessagePin } from "./features/messages/message-pin.model.js";
import { DocumentChunk } from "./features/ai/document-chunk.model.js";
import { AiRequest } from "./features/ai/ai-request.model.js";
import { Poll } from "./features/polls/poll.model.js";
import { ScheduledMessage } from "./features/scheduled/scheduled-message.model.js";
import { GroupTask } from "./features/ai/group-task.model.js";
export const models = [
  EmailVerification,
  PasswordReset,
  OAuthIdentity,
  User,
  Session,
  Friendship,
  Conversation,
  ConversationMember,
  GroupJoinRequest,
  Message,
  Attachment,
  MessagePin,
  DocumentChunk,
  AiRequest,
  Poll,
  ScheduledMessage,
  GroupTask,
];
