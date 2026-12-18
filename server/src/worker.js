import "dotenv/config";
import { Worker } from "bullmq";
import { connectDatabase } from "./infrastructure/mongodb.js";
import { getRedisConfig } from "./infrastructure/redis.js";
import { AI_QUEUE_NAME } from "./features/ai/ai.queue.js";
import { indexGroupDocument } from "./features/ai/document-indexer.service.js";
import { dispatchScheduledMessage } from "./features/scheduled/scheduled.service.js";

async function startWorker() {
  await connectDatabase(process.env.MONGODB_URI);

  const worker = new Worker(
    AI_QUEUE_NAME,
    async (job) => {
      console.log(`[AI Worker] Xử lý job #${job.id} (${job.name})`);
      if (job.name === "document.index") {
        return indexGroupDocument(job.data);
      }
      if (job.name === "scheduled.dispatch") {
        return dispatchScheduledMessage(job.data.scheduledId);
      }
      throw new Error(`Không hỗ trợ loại tác vụ AI: ${job.name}`);
    },
    {
      connection: getRedisConfig(),
      concurrency: 2,
    },
  );

  worker.on("ready", () => {
    console.log(`[AI Worker] Đang lắng nghe hàng đợi "${AI_QUEUE_NAME}"`);
  });

  worker.on("completed", (job, result) => {
    console.log(`[AI Worker] Hoàn thành job #${job.id}:`, result);
  });

  worker.on("failed", (job, err) => {
    console.error(`[AI Worker] Thất bại job #${job?.id}:`, err.message);
  });

  const shutdown = async () => {
    console.log("\n[AI Worker] Đang dừng worker...");
    await worker.close();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

startWorker().catch((err) => {
  console.error("[AI Worker] Khởi động thất bại:", err.message);
  process.exit(1);
});
