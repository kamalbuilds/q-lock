import { test } from "node:test";
import assert from "node:assert/strict";
import { sendCopy, sharedFile } from "./key-copy.ts";

const file = { name: "qlock-IMOK-0a1b2c3d.json", text: '{"format":"qlock-keyfile"}' };

test("the key leaves as a text file, which browsers agree to share, with the same words in it", async () => {
  const f = sharedFile(file);
  assert.deepEqual([f.name, f.type, await f.text()], ["qlock-IMOK-0a1b2c3d.txt", "text/plain", file.text]);
});

test("a refused share is reported, a closed share sheet is not", async () => {
  const no = (name: string) => () => Promise.reject(new DOMException("no", name));
  assert.equal(await sendCopy(file, async () => {}), "sent");
  assert.equal(await sendCopy(file, no("AbortError")), "closed");
  assert.equal(await sendCopy(file, no("NotAllowedError")), "refused");
});
