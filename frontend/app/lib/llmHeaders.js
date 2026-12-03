"use client";

const STORAGE_KEY = "wisenet_llm_cfg";

export function readLlmConfig() {
  if (typeof window === "undefined") return { provider: "groq", model: "", apiKey: "" };
  try {
    const raw = JSON.parse(sessionStorage.getItem(STORAGE_KEY) || "{}");
    return {
      provider: raw.provider || "groq",
      model: raw.model || "",
      apiKey: raw.apiKey || "",
    };
  } catch {
    return { provider: "groq", model: "", apiKey: "" };
  }
}

export function saveLlmConfig(cfg) {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
    window.dispatchEvent(new Event("wisenet-llm-updated"));
  } catch {
    // Ignora sessionStorage indisponível
  }
}

export function clearLlmConfig() {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.removeItem(STORAGE_KEY);
    window.dispatchEvent(new Event("wisenet-llm-updated"));
  } catch {
    // Ignora
  }
}

export function getLlmHeaders() {
  const cfg = readLlmConfig();
  const headers = {};
  if (cfg.apiKey && cfg.apiKey.trim()) {
    headers["X-LLM-Provider"] = cfg.provider || "groq";
    if (cfg.model && cfg.model.trim()) {
      headers["X-LLM-Model"] = cfg.model.trim();
    }
    headers["X-LLM-Api-Key"] = cfg.apiKey.trim();
  }
  return headers;
}

export function extractLlmErrorDetail(response) {
  try {
    const raw = response?.headers?.get("X-LLM-Error-Detail");
    return raw ? decodeURIComponent(raw) : "";
  } catch {
    return "";
  }
}
