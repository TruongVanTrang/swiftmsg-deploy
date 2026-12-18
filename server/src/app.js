import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import cors from "cors";
import mongoose from "mongoose";
import { authRouter } from "./features/auth/auth.routes.js";
import { chatRouter } from "./features/chat/chat.routes.js";
import { storage } from "./infrastructure/storage.service.js";
import { checkRedisHealth } from "./infrastructure/redis.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientDistDir = path.resolve(__dirname, "../../client/dist");
const clientIndexHtml = path.join(clientDistDir, "index.html");

export function resolveAllowedOrigins(env = process.env) {
  const list = [
    ...(env.CLIENT_ORIGIN ? env.CLIENT_ORIGIN.split(",") : []),
    env.RENDER_EXTERNAL_URL || "",
    env.NODE_ENV !== "production" ? "http://localhost:5173" : "",
  ]
    .map((s) => s.trim().replace(/\/+$/, ""))
    .filter(Boolean);
  return [...new Set(list)];
}

export function createCorsOriginChecker(env = process.env) {
  const allowed = resolveAllowedOrigins(env);
  return (origin, callback) => {
    if (!origin) return callback(null, true);
    const normalized = origin.replace(/\/+$/, "");
    if (!allowed.length || allowed.includes(normalized)) {
      return callback(null, true);
    }
    return callback(null, false);
  };
}

export function createApp({ authRouter: customAuthRouter } = {}) {
  const app = express();
  app.set("trust proxy", 1);
  app.use(
    cors({
      origin: createCorsOriginChecker(),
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
  app.use("/api", (req, res) =>
    res.status(404).json({ message: "Resource not found" }),
  );

  // Phục vụ trực tiếp giao diện React build (client/dist) khi deploy gộp 1 dịch vụ (Render/Koyeb)
  if (existsSync(clientIndexHtml)) {
    app.use(
      express.static(clientDistDir, {
        maxAge: "1d",
        index: false,
      }),
    );
    app.get(/^(?!\/api(?:\/|$)|\/socket\.io(?:\/|$)).*/, (req, res) => {
      res.set("Cache-Control", "no-cache");
      res.set("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
      res.sendFile(clientIndexHtml);
    });
  } else {
    app.use((req, res) =>
      res.status(404).json({ message: "Resource not found" }),
    );
  }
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
