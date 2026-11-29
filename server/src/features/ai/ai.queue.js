import { Queue } from "bullmq";
import { getRedisConfig } from "../../infrastructure/redis.js";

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

export async function enqueueDocumentIndex(payload) {
  const data = {
    groupId: String(payload.groupId),
    fileId: String(payload.fileId),
    messageId: payload.messageId ? String(payload.messageId) : null,
  };
  if (customEnqueuer) {
    return customEnqueuer("document.index", data);
  }
  return getAiQueue().add("document.index", data, {
    jobId: `doc-index-${data.fileId}-${Date.now()}`,
  });
}

export async function closeAiQueue() {
  if (queueInstance) {
    await queueInstance.close();
    queueInstance = null;
  }
}
