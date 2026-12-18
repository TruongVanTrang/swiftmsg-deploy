import { Router } from "express";
import { requireAuth } from "../../shared/middleware/auth.js";
import { router as usersRouter } from "../users/users.routes.js";
import { router as friendsRouter } from "../friends/friends.routes.js";
import { router as conversationsRouter } from "../conversations/conversations.routes.js";
import { router as messagesRouter } from "../messages/messages.routes.js";
import { router as groupsRouter } from "../groups/groups.routes.js";
import { router as filesRouter } from "../files/files.routes.js";
import { router as aiRouter } from "../ai/ai.routes.js";
import { router as pollsRouter } from "../polls/polls.routes.js";
import { router as scheduledRouter } from "../scheduled/scheduled.routes.js";
import { router as callsRouter } from "../calls/calls.routes.js";
export { membership } from "../../shared/chat-access.js";
export const chatRouter = Router();
chatRouter.use(
  requireAuth,
  usersRouter,
  friendsRouter,
  conversationsRouter,
  messagesRouter,
  groupsRouter,
  filesRouter,
  aiRouter,
  pollsRouter,
  scheduledRouter,
  callsRouter,
);
