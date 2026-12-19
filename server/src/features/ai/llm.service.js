let customProvider = null;
let customEmbeddingProvider = null;
let customVisionProvider = null;

export function setLlmProvider(fn) {
  customProvider = fn || null;
}

export function setEmbeddingProvider(fn) {
  customEmbeddingProvider = fn || null;
}

export function setVisionProvider(fn) {
  customVisionProvider = fn || null;
}

export function getLlmMode(env = process.env) {
  if (customProvider) return "custom";
  if (env.GEMINI_API_KEY) return "gemini";
  if (env.OPENAI_API_KEY) return "openai";
  return "extractive";
}

export function getEmbeddingMode(env = process.env) {
  if (customEmbeddingProvider) return "custom";
  if (env.GEMINI_API_KEY) return "gemini";
  if (env.OPENAI_API_KEY) return "openai";
  return "none";
}

export function cosineSimilarity(vecA, vecB) {
  if (
    !Array.isArray(vecA) ||
    !Array.isArray(vecB) ||
    !vecA.length ||
    vecA.length !== vecB.length
  ) {
    return 0;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < vecA.length; i++) {
    const a = Number(vecA[i]) || 0;
    const b = Number(vecB[i]) || 0;
    dot += a * b;
    normA += a * a;
    normB += b * b;
  }
  if (!normA || !normB) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

async function callGeminiEmbedding({ text, taskType, env = process.env }) {
  const models = [
    env.GEMINI_EMBEDDING_MODEL || "gemini-embedding-001",
    "text-embedding-004",
  ];
  for (const model of [...new Set(models)]) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:embedContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        content: { parts: [{ text: text.slice(0, 4000) }] },
        taskType: taskType || "RETRIEVAL_DOCUMENT",
      }),
    });
    if (res.ok) {
      const data = await res.json();
      const values = data?.embedding?.values;
      if (Array.isArray(values) && values.length) return values;
    }
    if (res.status !== 404) {
      const errText = await res.text().catch(() => "");
      throw new Error(`Gemini Embedding lỗi (${res.status}): ${errText.slice(0, 160)}`);
    }
  }
  return [];
}

async function callOpenAIEmbedding({ text, env = process.env }) {
  const baseUrl = (env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(
    /\/+$/,
    "",
  );
  const model = env.OPENAI_EMBEDDING_MODEL || "text-embedding-3-small";
  const res = await fetch(`${baseUrl}/embeddings`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${env.OPENAI_API_KEY}`,
    },
    body: JSON.stringify({
      model,
      input: text.slice(0, 4000),
    }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`OpenAI Embedding lỗi (${res.status}): ${errText.slice(0, 160)}`);
  }
  const data = await res.json();
  const values = data?.data?.[0]?.embedding;
  return Array.isArray(values) ? values : [];
}

export async function embedText(
  text,
  { taskType = "RETRIEVAL_DOCUMENT", env = process.env } = {},
) {
  const input = typeof text === "string" ? text.trim() : "";
  if (!input) return [];
  if (customEmbeddingProvider) {
    const vec = await customEmbeddingProvider({ text: input, taskType });
    return Array.isArray(vec) ? vec : [];
  }
  const mode = getEmbeddingMode(env);
  if (mode === "gemini") {
    try {
      return await callGeminiEmbedding({ text: input, taskType, env });
    } catch (err) {
      console.error("[AI] Lỗi Gemini Embedding, bỏ qua vector:", err.message);
      return [];
    }
  }
  if (mode === "openai") {
    try {
      return await callOpenAIEmbedding({ text: input, env });
    } catch (err) {
      console.error("[AI] Lỗi OpenAI Embedding, bỏ qua vector:", err.message);
      return [];
    }
  }
  return [];
}

async function callGemini({
  systemPrompt,
  userPrompt,
  parts = null,
  maxOutputTokens = 768,
  env = process.env,
}) {
  const candidates = [
    ...new Set([
      env.GEMINI_MODEL || "gemini-2.5-flash",
      "gemini-2.5-flash",
      "gemini-3.5-flash-lite",
      "gemini-3-flash-preview",
      "gemini-2.0-flash",
    ]),
  ];
  const userParts = Array.isArray(parts) && parts.length
    ? parts
    : [{ text: userPrompt }];

  let lastError = null;
  for (const model of candidates) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: "user", parts: userParts }],
        generationConfig: { temperature: 0.2, maxOutputTokens },
      }),
    });
    if (res.ok) {
      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts
        ?.map((p) => p.text || "")
        .join("")
        .trim();
      if (!text) throw new Error("Gemini không trả về nội dung");
      return text;
    }
    const errText = await res.text().catch(() => "");
    lastError = new Error(
      `Gemini API lỗi (${res.status}): ${errText.slice(0, 200)}`,
    );
    // Nếu model cũ trả về 404 NOT_FOUND thì thử model kế tiếp
    if (res.status !== 404 && res.status !== 400) throw lastError;
  }
  throw lastError || new Error("Không tìm thấy model Gemini khả dụng");
}

async function callOpenAI({
  systemPrompt,
  userPrompt,
  maxOutputTokens = 768,
  env = process.env,
}) {
  const baseUrl = (env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(
    /\/+$/,
    "",
  );
  const model = env.OPENAI_MODEL || "gpt-4o-mini";
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${env.OPENAI_API_KEY}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      max_tokens: maxOutputTokens,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
    }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`OpenAI API lỗi (${res.status}): ${errText.slice(0, 200)}`);
  }
  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error("OpenAI không trả về nội dung");
  return text;
}

export async function generateAiText({
  kind,
  systemPrompt,
  userPrompt,
  fallbackText,
  maxOutputTokens = 768,
  env = process.env,
}) {
  if (customProvider) {
    return customProvider({ kind, systemPrompt, userPrompt, fallbackText });
  }
  const mode = getLlmMode(env);
  if (mode === "gemini") {
    try {
      return await callGemini({ systemPrompt, userPrompt, maxOutputTokens, env });
    } catch (err) {
      console.error("[AI] Lỗi Gemini, dùng fallback nội bộ:", err.message);
      return fallbackText;
    }
  }
  if (mode === "openai") {
    try {
      return await callOpenAI({ systemPrompt, userPrompt, maxOutputTokens, env });
    } catch (err) {
      console.error("[AI] Lỗi OpenAI, dùng fallback nội bộ:", err.message);
      return fallbackText;
    }
  }
  return fallbackText;
}

const IMAGE_ANALYSIS_PROMPT =
  "Hãy phân tích hình ảnh này để phục vụ tìm kiếm và hỏi đáp trong nhóm chat bằng tiếng Việt:\n" +
  "1) Trích xuất đầy đủ, chính xác mọi chữ, số liệu, bảng biểu, mã nguồn hoặc thông báo lỗi có trong ảnh (nếu có).\n" +
  "2) Mô tả ngắn gọn nội dung chính, sơ đồ hoặc giao diện trong ảnh.\n" +
  "Trình bày rõ ràng, súc tích, không bịa thêm thông tin không xuất hiện trong ảnh.";

export async function extractTextFromImage({
  buffer,
  mimeType = "image/png",
  originalName = "image.png",
  env = process.env,
}) {
  if (!buffer || !buffer.length) return "";
  if (customVisionProvider) {
    return (await customVisionProvider({ buffer, mimeType, originalName })) || "";
  }

  const base64 = buffer.toString("base64");
  const safeMime =
    mimeType && mimeType.startsWith("image/") ? mimeType : "image/png";

  if (env.GEMINI_API_KEY) {
    const candidates = [
      ...new Set([
        env.GEMINI_MODEL || "gemini-3.5-flash-lite",
        "gemini-3.5-flash-lite",
        "gemini-3-flash-preview",
      ]),
    ];
    let lastError = null;
    for (const model of candidates) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              role: "user",
              parts: [
                {
                  text: `${IMAGE_ANALYSIS_PROMPT}\nTên tệp ảnh: ${originalName}`,
                },
                {
                  inlineData: {
                    mimeType: safeMime,
                    data: base64,
                  },
                },
              ],
            },
          ],
          generationConfig: { temperature: 0.1, maxOutputTokens: 1024 },
        }),
      });
      if (res.ok) {
        const data = await res.json();
        const text = data?.candidates?.[0]?.content?.parts
          ?.map((p) => p.text || "")
          .join("")
          .trim();
        if (text) return text;
        throw new Error("Gemini Vision không trả về nội dung mô tả ảnh");
      }
      const errText = await res.text().catch(() => "");
      lastError = new Error(
        `Gemini Vision lỗi (${res.status}): ${errText.slice(0, 180)}`,
      );
      if (res.status !== 404) throw lastError;
    }
    throw lastError || new Error("Không tìm thấy model Gemini Vision khả dụng");
  }

  if (env.OPENAI_API_KEY) {
    const baseUrl = (env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(
      /\/+$/,
      "",
    );
    const model = env.OPENAI_MODEL || "gpt-4o-mini";
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.OPENAI_API_KEY}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.1,
        messages: [
          {
            role: "user",
            content: [
              {
                type: "text",
                text: `${IMAGE_ANALYSIS_PROMPT}\nTên tệp ảnh: ${originalName}`,
              },
              {
                type: "image_url",
                image_url: { url: `data:${safeMime};base64,${base64}` },
              },
            ],
          },
        ],
      }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`OpenAI Vision lỗi (${res.status}): ${errText.slice(0, 180)}`);
    }
    const data = await res.json();
    return data?.choices?.[0]?.message?.content?.trim() || "";
  }

  throw new Error(
    "Chưa cấu hình GEMINI_API_KEY để phân tích nội dung hình ảnh tự động",
  );
}

function normalizeAudioMime(mime = "") {
  const base = String(mime || "").split(";")[0].trim().toLowerCase();
  if (
    [
      "audio/webm",
      "audio/ogg",
      "audio/mp4",
      "audio/mpeg",
      "audio/mp3",
      "audio/wav",
      "audio/aac",
      "audio/flac",
    ].includes(base)
  ) {
    return base;
  }
  return "audio/webm";
}

export async function generateAiFromAudio({
  kind = "call_summary",
  systemPrompt,
  userPrompt,
  audioBuffer,
  audioMimeType = "audio/webm",
  fallbackText,
  maxOutputTokens = 2048,
  env = process.env,
}) {
  const hasAudio = Buffer.isBuffer(audioBuffer) && audioBuffer.length > 0;
  if (customProvider) {
    return customProvider({
      kind,
      systemPrompt,
      userPrompt,
      hasAudio,
      fallbackText,
    });
  }
  const mode = getLlmMode(env);
  if (mode === "gemini" && hasAudio) {
    try {
      const cleanMime = normalizeAudioMime(audioMimeType);
      return await callGemini({
        systemPrompt,
        userPrompt,
        maxOutputTokens,
        parts: [
          {
            inlineData: {
              mimeType: cleanMime,
              data: audioBuffer.toString("base64"),
            },
          },
          { text: userPrompt },
        ],
        env,
      });
    } catch (err) {
      console.error("[AI] Lỗi phân tích âm thanh Gemini, chuyển fallback:", err.message);
    }
  }
  return generateAiText({
    kind,
    systemPrompt,
    userPrompt,
    fallbackText,
    maxOutputTokens,
    env,
  });
}
