import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { JSDOM } from "jsdom";

const { zaloSkeleton } = createRequire(import.meta.url)("../scripts/zalo-skeleton.cjs");

test("the Zalo skeleton keeps structure and hides private content", () => {
  const { window } = new JSDOM(`<div class="chat-item" data-id="84912345678" data-name="Nguyen Van A" data-user="anhtuan">
    <span class="text" title="Nguyen Van A">mat khau la 123456</span><img alt=":)" src="https://f1.zdn.vn/secret/abc.jpg">
    <a href="https://example.com/token?key=abc">0912345678</a><div style="background:url(https://x/private.png)"></div></div>`,
  { url: "https://chat.zalo.me/" });
  Object.assign(globalThis, { document: window.document, location: window.location });
  const out: string = zaloSkeleton();
  for (const secret of ["Nguyen", "mat khau", "123456", "84912345678", "secret", "abc", "private", "anhtuan"]) {
    assert.ok(!out.includes(secret), `leaked ${secret}\n${out}`);
  }
  assert.match(out, /class="chat-item"/);
  assert.match(out, /alt=":\)"/);
});
