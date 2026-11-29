let customProvider = null;

export function setLlmProvider(fn) {
  customProvider = fn || null;
}

export function getLlmMode(env = process.env) {
  if (customProvider) return "custom";
  if (env.GEMINI_API_KEY) return "gemini";
  if (env.OPENAI_API_KEY) return "openai";
  return "extractive";
}

async function callGemini({ systemPrompt, userPrompt, env = process.env }) {
  const model = env.GEMINI_MODEL || "gemini-2.5-flash";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: "user", parts: [{ text: userPrompt }] }],
      generationConfig: { temperature: 0.2, maxOutputTokens: 1024 },
    }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Gemini API lỗi (${res.status}): ${errText.slice(0, 200)}`);
  }
  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts
    ?.map((p) => p.text || "")
    .join("")
    .trim();
  if (!text) throw new Error("Gemini không trả về nội dung");
  return text;
}

async function callOpenAI({ systemPrompt, userPrompt, env = process.env }) {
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
  env = process.env,
}) {
  if (customProvider) {
    return customProvider({ kind, systemPrompt, userPrompt, fallbackText });
  }
  const mode = getLlmMode(env);
  if (mode === "gemini") {
    try {
      return await callGemini({ systemPrompt, userPrompt, env });
    } catch (err) {
      console.error("[AI] Lỗi Gemini, dùng fallback nội bộ:", err.message);
      return fallbackText;
    }
  }
  if (mode === "openai") {
    try {
      return await callOpenAI({ systemPrompt, userPrompt, env });
    } catch (err) {
      console.error("[AI] Lỗi OpenAI, dùng fallback nội bộ:", err.message);
      return fallbackText;
    }
  }
  return fallbackText;
}
