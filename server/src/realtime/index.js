import jwt from "jsonwebtoken";
import { Server } from "socket.io";
import { Session, ConversationMember, User } from "../models.js";
import { membership } from "../features/chat/chat.routes.js";
import { createCorsOriginChecker } from "../app.js";
export function createRealtime(server, app) {
  const io = new Server(server, {
    cors: {
      origin: createCorsOriginChecker(),
      credentials: true,
    },
  });
  const onlineCounts = new Map();
  // Map<conversationId, { callId, type, initiatorId, startedAt, participants: Map<userId, { userId, displayName, avatarKey, micOn, camOn, noiseSuppression }> }>
  const activeCalls = new Map();

  const serializeCall = (cid, call) => ({
    callId: call.callId,
    conversationId: cid,
    callType: call.callType,
    initiatorId: call.initiatorId,
    startedAt: call.startedAt,
    participants: Array.from(call.participants.values()),
  });

  app.set("io", io);
  app.set("onlineCounts", onlineCounts);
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
    const uid = String(socket.data.userId);
    socket.join("user:" + uid);
    const prevCount = onlineCounts.get(uid) || 0;
    onlineCounts.set(uid, prevCount + 1);
    socket.emit("presence.snapshot", {
      onlineUserIds: Array.from(onlineCounts.keys()),
    });
    if (prevCount === 0) {
      io.emit("presence.update", { userId: uid, online: true });
    }
    const timer = setTimeout(
      () => socket.disconnect(true),
      Math.max(0, socket.data.expiresAt - Date.now()),
    );

    const leaveActiveCalls = () => {
      for (const [cid, call] of activeCalls.entries()) {
        const existing = call.participants.get(uid);
        if (existing && existing.socketId === socket.id) {
          call.participants.delete(uid);
          socket.leave("call:" + cid);
          io.to("call:" + cid).emit("call.peer-left", {
            conversationId: cid,
            userId: uid,
          });
          if (call.participants.size === 0) {
            activeCalls.delete(cid);
            io.to(cid).emit("call.ended", { conversationId: cid });
          } else {
            io.to("call:" + cid).emit("call.state", serializeCall(cid, call));
          }
        }
      }
    };

    socket.on("disconnect", () => {
      clearTimeout(timer);
      leaveActiveCalls();
      const nextCount = (onlineCounts.get(uid) || 1) - 1;
      if (nextCount <= 0) {
        onlineCounts.delete(uid);
        io.emit("presence.update", { userId: uid, online: false });
      } else {
        onlineCounts.set(uid, nextCount);
      }
    });
    socket.on("conversation.join", async (id, ack) => {
      try {
        await membership(id, socket.data.userId);
        socket.join(String(id));
        const activeCall = activeCalls.get(String(id));
        if (activeCall) {
          socket.emit("call.state", serializeCall(String(id), activeCall));
        }
        if (typeof ack === "function") ack({ ok: true });
      } catch {
        if (typeof ack === "function") ack({ ok: false });
      }
    });
    socket.on("typing.start", async ({ conversationId } = {}) => {
      if (!conversationId) return;
      try {
        await membership(conversationId, socket.data.userId);
        socket.to(String(conversationId)).emit("typing.update", {
          conversationId: String(conversationId),
          userId: uid,
          typing: true,
        });
      } catch {
        // Bỏ qua nếu không thuộc hội thoại
      }
    });
    socket.on("typing.stop", ({ conversationId } = {}) => {
      if (!conversationId) return;
      socket.to(String(conversationId)).emit("typing.update", {
        conversationId: String(conversationId),
        userId: uid,
        typing: false,
      });
    });

    // ---------- WebRTC Call Signaling (1-1 & Group Calls) ----------
    socket.on(
      "call.start",
      async (
        {
          conversationId,
          callType = "audio",
          micOn = true,
          camOn = false,
          noiseSuppression = true,
        } = {},
        ack,
      ) => {
        if (!conversationId) return ack?.({ ok: false, message: "Thiếu hội thoại" });
        const cid = String(conversationId);
        try {
          await membership(cid, socket.data.userId);
          const [caller, members] = await Promise.all([
            User.findById(uid).select("displayName avatarKey").lean(),
            ConversationMember.find({ conversationId: cid, status: "active" })
              .select("userId")
              .lean(),
          ]);
          let call = activeCalls.get(cid);
          const isNew = !call;
          if (!call) {
            call = {
              callId: `${cid}-${Date.now()}`,
              callType: callType === "video" ? "video" : "audio",
              initiatorId: uid,
              startedAt: new Date().toISOString(),
              participants: new Map(),
            };
            activeCalls.set(cid, call);
          }
          const participant = {
            userId: uid,
            socketId: socket.id,
            displayName: caller?.displayName || "Thành viên",
            avatarKey: caller?.avatarKey || null,
            micOn: Boolean(micOn),
            camOn: Boolean(camOn),
            noiseSuppression: Boolean(noiseSuppression),
            screenSharing: false,
            screenSharingAt: 0,
          };
          call.participants.set(uid, participant);
          socket.join("call:" + cid);

          const snapshot = serializeCall(cid, call);
          io.to("call:" + cid).emit("call.state", snapshot);

          if (isNew) {
            for (const m of members) {
              const targetId = String(m.userId);
              if (targetId !== uid) {
                io.to("user:" + targetId).emit("call.incoming", {
                  ...snapshot,
                  callerName: participant.displayName,
                  callerAvatarKey: participant.avatarKey,
                });
              }
            }
          } else {
            socket.to("call:" + cid).emit("call.peer-joined", {
              conversationId: cid,
              participant,
            });
          }

          ack?.({ ok: true, call: snapshot });
        } catch (err) {
          ack?.({ ok: false, message: err.message || "Không thể bắt đầu cuộc gọi" });
        }
      },
    );

    socket.on("call.signal", ({ conversationId, targetUserId, data } = {}) => {
      if (!conversationId || !targetUserId || !data) return;
      io.to("user:" + String(targetUserId)).emit("call.signal", {
        conversationId: String(conversationId),
        fromUserId: uid,
        data,
      });
    });

    socket.on(
      "call.media-state",
      ({ conversationId, micOn, camOn, noiseSuppression, screenSharing } = {}) => {
        if (!conversationId) return;
        const cid = String(conversationId);
        const call = activeCalls.get(cid);
        if (!call || !call.participants.has(uid)) return;
        const p = call.participants.get(uid);
        if (typeof micOn === "boolean") p.micOn = micOn;
        if (typeof camOn === "boolean") p.camOn = camOn;
        if (typeof noiseSuppression === "boolean")
          p.noiseSuppression = noiseSuppression;
        if (typeof screenSharing === "boolean") {
          p.screenSharing = screenSharing;
          p.screenSharingAt = screenSharing ? Date.now() : 0;
        }
        io.to("call:" + cid).emit("call.state", serializeCall(cid, call));
      },
    );

    socket.on("call.transcript", ({ conversationId, speaker, text, time } = {}) => {
      if (!conversationId || !text) return;
      const cid = String(conversationId);
      const call = activeCalls.get(cid);
      if (!call || !call.participants.has(uid)) return;
      socket.to("call:" + cid).emit("call.transcript", {
        conversationId: cid,
        userId: uid,
        speaker: speaker || call.participants.get(uid)?.displayName || "Thành viên",
        text: String(text).slice(0, 600),
        time: time || new Date().toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }),
      });
    });

    socket.on("call.reject", ({ conversationId } = {}) => {
      if (!conversationId) return;
      const cid = String(conversationId);
      const call = activeCalls.get(cid);
      if (!call) return;
      io.to("call:" + cid).emit("call.rejected", {
        conversationId: cid,
        userId: uid,
      });
    });

    socket.on("call.leave", async ({ conversationId } = {}) => {
      if (!conversationId) return;
      const cid = String(conversationId);
      const call = activeCalls.get(cid);
      if (!call) return;
      call.participants.delete(uid);
      socket.leave("call:" + cid);
      io.to("call:" + cid).emit("call.peer-left", {
        conversationId: cid,
        userId: uid,
      });
      if (call.participants.size === 0) {
        activeCalls.delete(cid);
        const members = await ConversationMember.find({
          conversationId: cid,
          status: "active",
        })
          .select("userId")
          .lean();
        for (const m of members) {
          io.to("user:" + String(m.userId)).emit("call.ended", {
            conversationId: cid,
          });
        }
      } else {
        io.to("call:" + cid).emit("call.state", serializeCall(cid, call));
      }
    });
  });
  return io;
}
