import { Queue } from "bullmq";
import { getRedisConfig, checkRedisHealth } from "../../infrastructure/redis.js";
import { indexGroupDocument } from "./document-indexer.service.js";

export const AI_QUEUE_NAME = "ai-tasks";

let queueInstance = null;
let customEnqueuer = null;

export function getAiQueue() {
  if (!queueInstance) {
    queueInstance = new Queue(AI_QUEUE_NAME, {
      connection: getRedisConfig(),
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: "exponential", delay: 2000 },
        removeOnComplete: 200,
        removeOnFail: 200,
      },
    });
  }
  return queueInstance;
}

export function setAiEnqueuer(fn) {
  customEnqueuer = fn || null;
}

export async function enqueueDocumentIndex(payload, { onIndexed } = {}) {
  const data = {
    groupId: String(payload.groupId),
    fileId: String(payload.fileId),
    messageId: payload.messageId ? String(payload.messageId) : null,
  };
  if (customEnqueuer) {
    return customEnqueuer("document.index", data);
  }
  const redisStatus = await checkRedisHealth();
  if (redisStatus === "connected") {
    return getAiQueue().add("document.index", data, {
      jobId: `doc-index-${data.fileId}-${Date.now()}`,
    });
  }
  // Fallback nội bộ khi Redis/Worker chưa chạy ở môi trường local
  setImmediate(async () => {
    try {
      const result = await indexGroupDocument(data);
      if (typeof onIndexed === "function") {
        await onIndexed({ ...data, result });
      }
    } catch (err) {
      console.error("[AI Inline Indexer] Lỗi:", err.message);
    }
  });
  return { id: `inline-${data.fileId}-${Date.now()}`, mode: "inline" };
}

export async function closeAiQueue() {
  if (queueInstance) {
    await queueInstance.close();
    queueInstance = null;
  }
}
