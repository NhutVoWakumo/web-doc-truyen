/* eslint-disable @typescript-eslint/no-require-imports -- Node's built-in test runs this CJS file without project module configuration. */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

const source = fs.readFileSync(require("node:path").join(__dirname, "../src/index.ts"), "utf8");
const fragment = source.slice(source.indexOf("function extractTextContent("), source.indexOf("async function crawlChapter("));
const context = { TextDecoder, setTimeout, clearTimeout, console, AI_STREAM_IDLE_TIMEOUT_MS: 2000, NonRetriableError: class extends Error {} };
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
test("rejects a long translation ending mid-sentence when source is complete", () => {
  assert.throws(() => context.validate(`${"Một đoạn dịch. ".repeat(20)}Câu này chưa`, "原文完整。"), /cắt giữa câu/);
});
test("allows a natural comma transition when the source also ends with one", () => {
  assert.doesNotThrow(() => context.validate(`${"Một đoạn dịch. ".repeat(20)}Sau đó,`, "原文随后，"));
});
