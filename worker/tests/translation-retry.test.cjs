/* eslint-disable @typescript-eslint/no-require-imports */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const source = fs.readFileSync(path.join(__dirname, "../src/index.ts"), "utf8");
const fragment = source.slice(source.indexOf("async function retry("), source.indexOf("function nextVietnamBudgetReset("));
function harness() {
  const writes = [];
  const context = { MAX_TRANSIENT_TRANSLATION_ATTEMPTS: 5, NonRetriableError: class extends Error {},
    safeCrawlError: (error) => error.message,
    rest: async (_env, path, options) => { writes.push({ path, body: JSON.parse(options.body) }); },
    setCurrentTranslationChunkStatus: async (_env, _id, status) => writes.push({ chunkStatus: status }),
    setTranslationChapterStatus: async (_env, _id, status) => writes.push({ chapterStatus: status }),
  };
  vm.createContext(context);
  vm.runInContext(ts.transpile(fragment, { target: ts.ScriptTarget.ES2022 }) + ";globalThis.handle=handleFailure", context);
  return { handle: context.handle, writes };
}
test("interrupted stream retries with bounded backoff and requeues its checkpoint", async () => {
  const { handle, writes } = harness();
  const before = Date.now();
  assert.equal(await handle({}, "translation_jobs", "job", 1, new Error("Stream AI bị ngắt trước tín hiệu hoàn tất. Checkpoint chưa được lưu")), true);
  assert.equal(writes[0].body.status, "queued");
  assert.ok(Date.parse(writes[0].body.next_run_at) >= before + 29_000);
  assert.equal(writes[1].chunkStatus, "queued");
});
test("retry limit fails closed without another automatic request", async () => {
  const { handle, writes } = harness();
  assert.equal(await handle({}, "translation_jobs", "job", 5, new Error("Stream AI bị ngắt trước tín hiệu hoàn tất.")), false);
  assert.equal(writes[0].body.status, "failed");
  assert.equal(writes[1].chunkStatus, "failed");
});
