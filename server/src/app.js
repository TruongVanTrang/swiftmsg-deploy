import express from "express";
import cors from "cors";
import mongoose from "mongoose";
import { authRouter } from "./features/auth/auth.routes.js";
import { chatRouter } from "./features/chat/chat.routes.js";
import { storage } from "./infrastructure/storage.service.js";
import { checkRedisHealth } from "./infrastructure/redis.js";
export function createApp({ authRouter: customAuthRouter } = {}) {
  const app = express();
  app.use(
    cors({
      origin: process.env.CLIENT_ORIGIN || "http://localhost:5173",
      credentials: true,
    }),
  );
  app.use(express.json({ limit: "64kb" }));
  app.get("/api/health", async (req, res) =>
    res.status(mongoose.connection.readyState === 1 ? 200 : 503).json({
      database:
        mongoose.connection.readyState === 1 ? "connected" : "disconnected",
      redis: await checkRedisHealth(),
      storage: storage.getDriver(),
    }),
  );
  app.use("/api/auth", customAuthRouter || authRouter);
  app.use("/api", chatRouter);
  app.use((req, res) =>
    res.status(404).json({ message: "Resource not found" }),
  );
  app.use((err, req, res, next) => {
    const status =
      err.code === 11000
        ? 409
        : ["ValidationError", "CastError", "StrictModeError"].includes(err.name)
          ? 422
          : err.code === "LIMIT_FILE_SIZE"
            ? 413
            : err.type === "entity.parse.failed"
              ? 400
              : err.statusCode || 500;
    res
      .status(status)
      .json({
        message:
          err.code === 11000
            ? "Dữ liệu đã được sử dụng hoặc thao tác đã được xử lý"
            : status === 500
              ? "Lỗi máy chủ nội bộ"
              : err.message,
        ...(err.fields ? { fields: err.fields } : {}),
      });
    if (status === 500) console.error(err);
  });

  return app;
}
export const app = createApp();
