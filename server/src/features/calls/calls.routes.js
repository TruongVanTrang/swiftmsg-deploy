import { Router } from "express";

export const router = Router();

const DEFAULT_STUN_SERVERS = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
  { urls: "stun:stun.cloudflare.com:3478" },
];

let cachedDynamicIce = null;
let cachedDynamicKey = "";
let cachedDynamicExpiresAt = 0;

function hasTurnEntry(servers) {
  return servers.some((item) => {
    const urls = Array.isArray(item?.urls) ? item.urls : [item?.urls];
    return urls.some((u) => typeof u === "string" && /^turns?:/i.test(u.trim()));
  });
}

function hasStunEntry(servers) {
  return servers.some((item) => {
    const urls = Array.isArray(item?.urls) ? item.urls : [item?.urls];
    return urls.some((u) => typeof u === "string" && /^stuns?:/i.test(u.trim()));
  });
}

function parseStaticTurnServers(env = process.env) {
  const servers = [];

  if (env.ICE_SERVERS_JSON) {
    try {
      const parsed = JSON.parse(env.ICE_SERVERS_JSON);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item && item.urls) servers.push(item);
        }
      }
    } catch (err) {
      console.error("[Calls] ICE_SERVERS_JSON không hợp lệ:", err.message);
    }
  }

  if (env.TURN_URLS) {
    const urls = env.TURN_URLS.split(",")
      .map((u) => u.trim())
      .filter(Boolean);
    if (urls.length) {
      const entry = { urls };
      if (env.TURN_USERNAME) entry.username = env.TURN_USERNAME;
      if (env.TURN_CREDENTIAL) entry.credential = env.TURN_CREDENTIAL;
      servers.push(entry);
    }
  }

  return servers;
}

function extractHttpUrl(raw = "") {
  if (typeof raw !== "string") return "";
  const match = raw.match(/https?:\/\/[^\s"'<>]+/i);
  return match ? match[0].trim() : "";
}

async function fetchDynamicTurnServers(env = process.env) {
  const now = Date.now();

  // 1. Metered.ca TURN API (tự lọc URL hợp lệ ngay cả khi dán dư chữ hoặc xuống dòng)
  const meteredUrl =
    extractHttpUrl(env.METERED_TURN_URL) ||
    (env.METERED_TURN_APP_NAME && env.METERED_TURN_API_KEY
      ? `https://${encodeURIComponent(env.METERED_TURN_APP_NAME.trim())}.metered.live/api/v1/turn/credentials?apiKey=${encodeURIComponent(env.METERED_TURN_API_KEY.trim())}`
      : "");

  const cacheKey =
    meteredUrl ||
    (env.CLOUDFLARE_TURN_TOKEN_ID
      ? `cf:${env.CLOUDFLARE_TURN_TOKEN_ID.trim()}`
      : "");

  if (!cacheKey) return [];
  if (cachedDynamicIce && cachedDynamicKey === cacheKey && now < cachedDynamicExpiresAt) {
    return cachedDynamicIce;
  }

  if (meteredUrl) {
    try {
      const res = await fetch(meteredUrl, {
        signal: AbortSignal.timeout(5000),
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data) && data.length) {
          cachedDynamicIce = data.filter((item) => item && item.urls);
          cachedDynamicKey = cacheKey;
          cachedDynamicExpiresAt = now + 5 * 60 * 1000;
          return cachedDynamicIce;
        }
      } else {
        console.error("[Calls] Metered TURN HTTP", res.status);
      }
    } catch (err) {
      console.error("[Calls] Không lấy được Metered TURN:", err.message);
    }
  }

  // 2. Cloudflare Calls TURN API
  if (env.CLOUDFLARE_TURN_TOKEN_ID && env.CLOUDFLARE_TURN_API_TOKEN) {
    try {
      const cfUrl = `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(env.CLOUDFLARE_TURN_TOKEN_ID.trim())}/credentials/generate-ice-servers`;
      const res = await fetch(cfUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.CLOUDFLARE_TURN_API_TOKEN.trim()}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ttl: 3600 }),
        signal: AbortSignal.timeout(5000),
      });
      if (res.ok) {
        const data = await res.json();
        const list = Array.isArray(data?.iceServers)
          ? data.iceServers
          : data?.iceServers
            ? [data.iceServers]
            : [];
        if (list.length) {
          cachedDynamicIce = list;
          cachedDynamicKey = cacheKey;
          cachedDynamicExpiresAt = now + 10 * 60 * 1000;
          return cachedDynamicIce;
        }
      }
    } catch (err) {
      console.error("[Calls] Không lấy được Cloudflare TURN:", err.message);
    }
  }

  return [];
}

router.get("/calls/ice-servers", async (_req, res) => {
  const [dynamicServers, staticServers] = await Promise.all([
    fetchDynamicTurnServers(),
    Promise.resolve(parseStaticTurnServers()),
  ]);

  const turnServers = [...dynamicServers, ...staticServers];
  // Giữ danh sách ICE gọn (<= 5 server) để Chrome/Safari gather ICE cực nhanh, không cảnh báo thừa STUN
  const baseStun = turnServers.length
    ? hasStunEntry(turnServers)
      ? []
      : [{ urls: "stun:stun.l.google.com:19302" }]
    : DEFAULT_STUN_SERVERS;
  const combined = [...baseStun, ...turnServers];
  res.json({
    iceServers: combined,
    hasTurn: hasTurnEntry(combined),
  });
});
