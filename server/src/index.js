import "dotenv/config";
import { createServer } from "node:http";
import { connectDatabase } from "./infrastructure/mongodb.js";
import { createRealtime } from "./realtime/index.js";
import { app } from "./app.js";
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32)
  throw new Error("JWT_SECRET must contain at least 32 characters");
await connectDatabase(process.env.MONGODB_URI);
const server = createServer(app);
const io = createRealtime(server, app);
server.listen(Number(process.env.PORT) || 5000, "127.0.0.1", () =>
  console.log("ChatWeb API ready"),
);
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => {
    io.close();
    server.close(() => process.exit(0));
  });
