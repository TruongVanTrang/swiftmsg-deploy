import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import {
  Conversation,
  ConversationMember,
  Message,
  ScheduledMessage,
} from "../../models.js";
import { normalizeVietnamese } from "../../shared/text.js";
import { checkRedisHealth } from "../../infrastructure/redis.js";
import { getAiQueue } from "../ai/ai.queue.js";

const activeTimers = new Map();
const MAX_INLINE_DELAY_MS = 24 * 60 * 60 * 1000;

export function clearScheduledTimer(scheduledId) {
  const key = String(scheduledId);
  const timer = activeTimers.get(key);
  if (timer) {
    clearTimeout(timer);
    activeTimers.delete(key);
  }
}

export async function dispatchScheduledMessage(scheduledId, { io } = {}) {
  clearScheduledTimer(scheduledId);

  // Khóa nguyên tử để tránh gửi trùng khi cả BullMQ worker và timer nội bộ cùng kích hoạt
  const item = await ScheduledMessage.findOneAndUpdate(
    { _id: scheduledId, status: "pending" },
    { $set: { status: "processing" } },
    { returnDocument: "after" },
  );
  if (!item) return null;

  try {
    const member = await ConversationMember.findOne({
      conversationId: item.conversationId,
      userId: item.senderId,
      leftAt: null,
    }).lean();
    if (!member) {
      await ScheduledMessage.updateOne(
        { _id: item._id },
        { $set: { status: "cancelled", error: "Người gửi không còn trong hội thoại" } },
      );
      return null;
    }

    const finalContent =
      item.kind === "reminder"
        ? `⏰ Nhắc hẹn: ${item.content}`
        : item.content;

    let msg;
    await mongoose.connection.transaction(async (session) => {
      const c = await Conversation.findByIdAndUpdate(
        item.conversationId,
        { $inc: { nextSeq: 1 } },
        { returnDocument: "after", session },
      );
      if (!c) throw new Error("Hội thoại không tồn tại");
      [msg] = await Message.create(
        [
          {
            conversationId: c._id,
            senderId: item.senderId,
            seq: c.nextSeq,
            type: "text",
            content: finalContent,
            normalizedContent: normalizeVietnamese(finalContent),
            clientMessageId: `sched-${item._id}-${randomUUID()}`,
          },
        ],
        { session, ordered: true },
      );
      await Conversation.updateOne(
        { _id: c._id },
        { $set: { lastMessageId: msg._id, lastMessageAt: msg.createdAt } },
        { session },
      );
      await ScheduledMessage.updateOne(
        { _id: item._id },
        {
          $set: {
            status: "sent",
            sentMessageId: msg._id,
            sentAt: new Date(),
            error: null,
          },
        },
        { session },
      );
    });

    if (io && msg) {
      io.to(`conversation:${item.conversationId}`).emit("message.created", msg);
      const members = await ConversationMember.find({
        conversationId: item.conversationId,
        leftAt: null,
      })
        .select("userId")
        .lean();
      for (const m of members) {
        io.to(`user:${m.userId}`).emit("message.created", msg);
      }
    }
    return msg;
  } catch (err) {
    await ScheduledMessage.updateOne(
      { _id: item._id },
      { $set: { status: "failed", error: err.message } },
    ).catch(() => {});
    throw err;
  }
}

export async function scheduleDispatch(item, { io } = {}) {
  const id = String(item._id);
  const delay = Math.max(0, new Date(item.scheduledAt).getTime() - Date.now());
  const jobId = `scheduled-msg-${id}`;

  // Đẩy delayed job sang BullMQ nếu Redis đang hoạt động
  try {
    const redisStatus = await checkRedisHealth();
    if (redisStatus === "connected") {
      await getAiQueue().add(
        "scheduled.dispatch",
        { scheduledId: id },
        { delay, jobId },
      );
      await ScheduledMessage.updateOne({ _id: item._id }, { $set: { jobId } });
    }
  } catch {
    // Fallback sang timer nội bộ nếu Redis không khả dụng
  }

  // Timer nội bộ đảm bảo chạy ngay cả khi chưa bật process worker riêng
  if (delay <= MAX_INLINE_DELAY_MS) {
    clearScheduledTimer(id);
    const timer = setTimeout(() => {
      dispatchScheduledMessage(id, { io }).catch((err) => {
        console.error("[Scheduled Dispatch] Lỗi:", err.message);
      });
    }, delay);
    if (typeof timer.unref === "function") timer.unref();
    activeTimers.set(id, timer);
  }
}

export async function cancelScheduledDispatch(item) {
  clearScheduledTimer(item._id);
  if (item.jobId) {
    try {
      const redisStatus = await checkRedisHealth();
      if (redisStatus === "connected") {
        const job = await getAiQueue().getJob(item.jobId);
        if (job) await job.remove();
      }
    } catch {
      // Bỏ qua nếu job đã hoàn thành hoặc Redis chưa bật
    }
  }
}
