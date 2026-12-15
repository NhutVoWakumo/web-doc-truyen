/* eslint-disable @typescript-eslint/no-require-imports -- Node's built-in test runs this CJS file without project module configuration. */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

const source = fs.readFileSync(require("node:path").join(__dirname, "../src/index.ts"), "utf8");
const fragment = source.slice(source.indexOf("function extractTextContent("), source.indexOf("async function refreshModels("));
const context = { TextDecoder, setTimeout, clearTimeout, console, AI_STREAM_IDLE_TIMEOUT_MS: 2000, AI_STREAM_USAGE_GRACE_MS: 30, NonRetriableError: class extends Error {} };
vm.createContext(context);
vm.runInContext(ts.transpile(fragment, { target: ts.ScriptTarget.ES2022 }) + ";globalThis.read=readOpenAIStream", context);
const validator = source.slice(source.indexOf("const hanzi ="), source.indexOf("function hasHanzi("));
vm.runInContext(ts.transpile(validator, { target: ts.ScriptTarget.ES2022 }) + ";globalThis.validate=validateContent", context);

function sse(...events) {
  return new Response(events.map((event) => `data: ${typeof event === "string" ? event : JSON.stringify(event)}\n\n`).join(""), { headers: { "content-type": "text/event-stream" } });
}
const read = (response) => context.read(response, async () => {}, async () => {});
const content = { choices: [{ delta: { content: "Nội dung chưa kết thúc" } }] };

test("accepts a completed stream", async () => {
  const result = await read(sse(content, { choices: [{ finish_reason: "stop" }] }));
  assert.equal(result.incompleteReason, null);
});
test("parses an OpenAI Responses streaming result", async () => {
  const result = await read(sse(
    { type: "response.output_text.delta", delta: "Bản dịch Responses." },
    { type: "response.completed", response: { status: "completed", usage: { input_tokens: 20, output_tokens: 8, total_tokens: 28 } } },
  ));
  assert.equal(result.content, "Bản dịch Responses.");
  assert.equal(result.incompleteReason, null);
  assert.equal(result.usage.totalTokens, 28);
});
test("rejects an incomplete Responses result", async () => {
  const result = await read(sse(
    { type: "response.output_text.delta", delta: "Bản dịch bị ngắt" },
    { type: "response.completed", response: { status: "incomplete", incomplete_details: { reason: "max_output_tokens" }, usage: { input_tokens: 20, output_tokens: 8, total_tokens: 28 } } },
  ));
  assert.match(result.incompleteReason, /length/);
});
test("handles the actual response.incomplete event as a bounded length failure", async () => {
  const result = await read(sse(
    { type: "response.output_text.delta", delta: "Chưa xong" },
    { type: "response.incomplete", response: { status: "incomplete", incomplete_details: { reason: "max_output_tokens" }, usage: { input_tokens: 20, output_tokens: 8, total_tokens: 28 } } },
  ));
  assert.equal(result.finishReason, "length");
  assert.equal(result.usage.totalTokens, 28);
});
test("does not accept DONE without a completed event in Responses streams", async () => {
  const result = await read(sse({ type: "response.output_text.delta", delta: "Chưa xong" }, "[DONE]"));
  assert.match(result.incompleteReason, /ngắt/);
});
test("records failed Responses as failure, not as a missing terminal event", async () => {
  const result = await read(sse({ type: "response.failed", response: { status: "failed", error: { code: "server_error" } } }));
  assert.match(result.incompleteReason, /server_error/);
});
test("rejects length finish even after content", async () => {
  const result = await read(sse(content, { choices: [{ finish_reason: "length" }] }));
  assert.match(result.incompleteReason, /length/);
});
test("rejects provider error after partial content", async () => {
  const result = await read(sse(content, { error: { message: "upstream failed" } }));
  assert.match(result.incompleteReason, /upstream failed/);
});
test("rejects EOF before an end signal", async () => {
  const result = await read(sse(content));
  assert.match(result.incompleteReason, /ngắt/);
});
test("accepts providers that use DONE without finish reason", async () => {
  const result = await read(sse(content, "[DONE]"));
  assert.equal(result.incompleteReason, null);
});
test("rejects a truncated JSON response", async () => {
  const response = Response.json({ choices: [{ message: { content: "Phần chưa đủ" }, finish_reason: "length" }] });
  const result = await read(response);
  assert.match(result.incompleteReason, /length/);
});
test("keeps usage arriving in a separate frame after a reasoning-only length finish", async () => {
  const encoder = new TextEncoder();
  const response = new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"reasoning_content":"thinking"},"finish_reason":"length"}]}\n\n'));
      controller.enqueue(encoder.encode('data: {"choices":[],"usage":{"prompt_tokens":30,"completion_tokens":560,"total_tokens":590}}\n\n'));
      controller.close();
    },
  }));
  const result = await read(response);
  assert.equal(result.content, "");
  assert.equal(result.finishReason, "length");
  assert.equal(result.usage.completionTokens, 560);
});
test("handles a JSON length response with no visible text", async () => {
  const result = await read(Response.json({ choices: [{ message: {}, finish_reason: "length" }], usage: { prompt_tokens: 30, completion_tokens: 560, total_tokens: 590 } }));
  assert.equal(result.content, "");
  assert.equal(result.finishReason, "length");
  assert.equal(result.usage.totalTokens, 590);
});
test("does not wait for the idle timeout if the optional usage trailer never comes", async () => {
  let cancelled = false;
  const response = new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"Đã xong."},"finish_reason":"stop"}]}\n\n'));
    },
    cancel() { cancelled = true; },
  }));
  assert.equal((await read(response)).incompleteReason, null);
  assert.equal(cancelled, true);
});
test("does not publish the terminal partial text on length", async () => {
  let progressCalls = 0;
  const result = await context.read(sse(content, { choices: [{ finish_reason: "length" }] }), async () => progressCalls++, async () => {});
  assert.equal(result.finishReason, "length");
  assert.equal(progressCalls, 0);
});
test("rejects a long translation ending mid-sentence when source is complete", () => {
  assert.throws(() => context.validate(`${"Một đoạn dịch. ".repeat(20)}Câu này chưa`, "原文完整。"), /cắt giữa câu/);
});
test("allows a natural comma transition when the source also ends with one", () => {
  assert.doesNotThrow(() => context.validate(`${"Một đoạn dịch. ".repeat(20)}Sau đó,`, "原文随后，"));
});
