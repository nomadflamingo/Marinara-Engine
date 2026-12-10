import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { runNamedCases } from "../fixtures/named-cases.js";

// A connection's System prompt (nomadflamingo/Marinara-Engine#2) starts the system prompt of every text request sent
// through it, whatever built the messages, and a save that leaves the field out keeps the saved text.
const root = mkdtempSync(join(tmpdir(), "marinara-connection-system-prompt-"));
process.env.DATA_DIR = root;
process.env.FILE_STORAGE_DIR = `${root}/storage`;
process.env.LOG_LEVEL = "silent";
process.env.LOG_FILE_LEVEL = "silent";

const bodies: Array<{ messages: Array<{ role: string; content: string }> }> = [];
const server = createServer(async (request, response) => {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  bodies.push(JSON.parse(Buffer.concat(chunks).toString("utf8")));
  response.writeHead(200, { "content-type": "application/json" });
  response.end(
    JSON.stringify({
      id: "x",
      object: "chat.completion",
      choices: [{ index: 0, message: { role: "assistant", content: "ok" }, finish_reason: "stop" }],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    }),
  );
});

try {
  const { createLLMProvider } = await import("../../../packages/server/src/services/llm/provider-registry.js");
  const { keepSavedConnectionSystemPrompt } =
    await import("../../../packages/server/src/services/llm/connection-system-prompt.js");

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`;

  const sentMessages = async (
    defaultParameters: unknown,
    messages: Array<{ role: "system" | "user" | "assistant"; content: string }>,
  ) => {
    bodies.length = 0;
    const provider = createLLMProvider("custom", base, "key", null, null, null, false, false, defaultParameters);
    await provider.chatComplete(messages, { model: "some-model", stream: false, maxTokens: 50 });
    assert.equal(bodies.length, 1);
    return bodies[0]!.messages.map(({ role, content }) => ({ role, content }));
  };

  await runNamedCases([
    {
      name: "the text goes in front of the leading system message",
      run: async () => {
        const sent = await sentMessages(JSON.stringify({ connectionSystemPrompt: "  Model rules.  " }), [
          { role: "system", content: "Preset prompt." },
          { role: "user", content: "hi" },
        ]);
        assert.deepEqual(sent, [
          { role: "system", content: "Model rules.\n\nPreset prompt." },
          { role: "user", content: "hi" },
        ]);
      },
    },
    {
      name: "a request without a system message gets one first",
      run: async () => {
        const sent = await sentMessages({ connectionSystemPrompt: "Model rules." }, [{ role: "user", content: "hi" }]);
        assert.deepEqual(sent, [
          { role: "system", content: "Model rules." },
          { role: "user", content: "hi" },
        ]);
      },
    },
    {
      name: "works alongside Custom Parameters",
      run: async () => {
        const sent = await sentMessages(
          { connectionSystemPrompt: "Model rules.", customParameters: { seed: 7 } },
          [{ role: "user", content: "hi" }],
        );
        assert.equal(sent[0]!.content, "Model rules.");
        assert.equal((bodies[0] as unknown as Record<string, unknown>).seed, 7);
      },
    },
    {
      name: "no text, or blank text, leaves the request as built",
      run: async () => {
        const messages = [
          { role: "system" as const, content: "Preset prompt." },
          { role: "user" as const, content: "hi" },
        ];
        assert.deepEqual(await sentMessages(null, messages), messages);
        assert.deepEqual(await sentMessages({ connectionSystemPrompt: "   " }, messages), messages);
      },
    },
    {
      name: "a save without the field keeps the saved text, and an empty field clears it",
      run: () => {
        const saved = JSON.stringify({ temperature: 1, connectionSystemPrompt: "Model rules." });
        assert.deepEqual(keepSavedConnectionSystemPrompt({ temperature: 0.5 }, { temperature: 0.5 }, saved), {
          temperature: 0.5,
          connectionSystemPrompt: "Model rules.",
        });
        const cleared = { temperature: 0.5, connectionSystemPrompt: "" };
        assert.deepEqual(keepSavedConnectionSystemPrompt(cleared, cleared, saved), cleared);
        assert.equal(keepSavedConnectionSystemPrompt(null, null, saved), null);
      },
    },
  ]);
  console.log("connection-system-prompt regression passed");
} finally {
  server.close();
  rmSync(root, { recursive: true, force: true });
}
