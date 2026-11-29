import Redis from "ioredis";

export function getRedisConfig(env = process.env) {
  return {
    host: env.REDIS_HOST || "127.0.0.1",
    port: Number(env.REDIS_PORT) || 6379,
    password: env.REDIS_PASSWORD || undefined,
    maxRetriesPerRequest: null,
  };
}

let sharedClient = null;

export function getRedisClient() {
  if (!sharedClient) {
    sharedClient = new Redis({
      ...getRedisConfig(),
      lazyConnect: true,
    });
    sharedClient.on("error", (err) => {
      if (process.env.NODE_ENV !== "test") {
        console.error("[Redis] Lỗi kết nối:", err.message);
      }
    });
  }
  return sharedClient;
}

export async function checkRedisHealth() {
  const client = new Redis({
    ...getRedisConfig(),
    lazyConnect: true,
    connectTimeout: 1500,
    maxRetriesPerRequest: 0,
    retryStrategy: () => null,
  });
  client.on("error", () => {});
  try {
    await client.connect();
    const res = await client.ping();
    return res === "PONG" ? "connected" : "disconnected";
  } catch {
    return "disconnected";
  } finally {
    client.disconnect();
  }
}
