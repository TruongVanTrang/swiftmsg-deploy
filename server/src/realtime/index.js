import jwt from "jsonwebtoken";
import { Server } from "socket.io";
import { Session } from "../models.js";
import { membership } from "../features/chat/chat.routes.js";
export function createRealtime(server, app) {
  const io = new Server(server, {
    cors: {
      origin: process.env.CLIENT_ORIGIN || "http://localhost:5173",
      credentials: true,
    },
  });
  app.set("io", io);
  io.use(async (socket, next) => {
    try {
      const p = jwt.verify(
        socket.handshake.auth.token,
        process.env.JWT_SECRET,
        { algorithms: ["HS256"] },
      );
      if (
        !(await Session.exists({
          _id: p.sid,
          userId: p.sub,
          revokedAt: null,
          expiresAt: { $gt: new Date() },
        }))
      )
        throw Error();
      socket.data.userId = p.sub;
      socket.data.sessionId = p.sid;
      socket.data.expiresAt = p.exp * 1000;
      next();
    } catch {
      next(new Error("Unauthorized"));
    }
  });
  io.on("connection", (socket) => {
    socket.join("user:" + socket.data.userId);
    const timer = setTimeout(
      () => socket.disconnect(true),
      Math.max(0, socket.data.expiresAt - Date.now()),
    );
    socket.on("disconnect", () => clearTimeout(timer));
    socket.on("conversation.join", async (id, ack) => {
      try {
        await membership(id, socket.data.userId);
        socket.join(String(id));
        if (typeof ack === "function") ack({ ok: true });
      } catch {
        if (typeof ack === "function") ack({ ok: false });
      }
    });
  });
  return io;
}
