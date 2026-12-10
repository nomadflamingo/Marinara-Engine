import type { ChatMessage } from "./base-provider.js";

/**
 * Per-connection system prompt (nomadflamingo/Marinara-Engine#2): text saved in a language connection's default
 * parameters that every text request through the connection starts its system prompt with. ConnectionDefaultProvider
 * adds it after the connection and model are final, so chat replies, Shuffle picks, agents, Professor Mari, summaries
 * and an "If it fails" fallback each get the text of the connection that actually answers.
 */
export const CONNECTION_SYSTEM_PROMPT_KEY = "connectionSystemPrompt";

export function readConnectionSystemPrompt(defaultParameters: unknown): string {
  if (!defaultParameters || typeof defaultParameters !== "object" || Array.isArray(defaultParameters)) return "";
  const value = (defaultParameters as Record<string, unknown>)[CONNECTION_SYSTEM_PROMPT_KEY];
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Put the text in front of the request's leading system message, or send it as a new first system message. Merging
 * keeps strict chat templates, which refuse two system messages in a row, working.
 */
export function prependConnectionSystemPrompt(messages: ChatMessage[], prompt: string): ChatMessage[] {
  if (!prompt) return messages;
  const [first, ...rest] = messages;
  if (first?.role === "system") {
    return [{ ...first, content: first.content ? `${prompt}\n\n${first.content}` : prompt }, ...rest];
  }
  return [{ role: "system", content: prompt, contextKind: "prompt" }, ...messages];
}

/**
 * A save that leaves the key out, such as the chat settings' "Save as connection default", keeps the saved text. The
 * connection editor always sends the key, so clearing the field there still clears it.
 */
export function keepSavedConnectionSystemPrompt(
  params: Record<string, unknown> | null,
  body: unknown,
  saved: unknown,
): Record<string, unknown> | null {
  if (!params || !body || typeof body !== "object" || CONNECTION_SYSTEM_PROMPT_KEY in body) return params;
  const prompt = readConnectionSystemPrompt(parseRecord(saved));
  return prompt ? { ...params, [CONNECTION_SYSTEM_PROMPT_KEY]: prompt } : params;
}

function parseRecord(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return null;
  }
}
