import assert from "node:assert/strict";
import test from "node:test";
import { Vn360Plus, vn360plusOrigin } from "../electron/vn360plus.ts";
import type { Vault } from "../electron/vault.ts";
import { emptyState, type State } from "../src/core/types.ts";
import { VN360PLUS_ORIGIN, type VnSession } from "../src/core/vn360plus.ts";

function fixture() {
  const state: State = emptyState();
  const vault = { read: () => structuredClone(state), mutate: async (fn: (saved: State) => unknown) => fn(state) } as Vault;
  const calls: { path: string; options?: RequestInit }[] = [];
  const me = { username: "me", name: "Me", status: "", avatar_url: "", blog_url: "" };
  let authorized = true;
  const request: typeof fetch = async (input, options) => {
    const path = new URL(String(input)).pathname;
    calls.push({ path, options });
    if (path === "/api/chat/token" && options?.method === "POST") {
      authorized = true;
      return Response.json({ data: { token: "fake-token", expires_at: "2099-01-01T00:00:00Z", me } }, { status: 201 });
    }
    assert.equal(new Headers(options?.headers).get("Authorization"), "Bearer fake-token");
    if (!authorized) return new Response(null, { status: 401 });
    return Response.json({ data: path.endsWith("/me") ? me : [] });
  };
  const events: VnSession[] = [];
  return { state, vault, calls, events, request, expire: () => { authorized = false; } };
}

test("VN360Plus uses the production HTTPS origin in packaged apps and only loopback overrides in development", () => {
  assert.equal(vn360plusOrigin(true, "http://127.0.0.1:8360"), VN360PLUS_ORIGIN);
  assert.equal(vn360plusOrigin(false, "http://127.0.0.1:8360"), "http://127.0.0.1:8360");
  for (const url of ["https://example.org", "http://localhost.example.org", "http://localhost/api", "http://name:secret@localhost"])
    assert.throws(() => vn360plusOrigin(false, url));
});

test("remember and auto sign-in reuse a valid token and renew an invalid token once with remembered credentials", async () => {
  const f = fixture();
  const service = () => new Vn360Plus(f.vault, VN360PLUS_ORIGIN, event => f.events.push(event), f.request);
  const first = service();
  const resumed = service();
  const expired = service();
  try {
    await first.start();
    await first.signIn({ login: "me", password: "fake-password", remember: true, autoSignIn: true });
    assert.equal(first.session().phase, "signedIn");
    assert.equal(f.state.vn360plus?.token, "fake-token");
    assert.equal(f.state.vn360plus?.password, "fake-password");
    assert.ok(!JSON.stringify(f.events).includes("fake-token"));
    assert.ok(!JSON.stringify(f.events).includes("fake-password"));
    assert.ok(f.calls.every(call => call.options?.redirect === "error"));
    first.stop();
    await resumed.start();
    assert.equal(resumed.session().phase, "signedIn");
    assert.equal(f.calls.filter(call => call.options?.method === "POST").length, 1);
    resumed.stop();
    f.expire();
    await expired.start();
    assert.equal(expired.session().phase, "signedIn");
    assert.equal(f.calls.filter(call => call.options?.method === "POST").length, 2);
  } finally {
    first.stop(); resumed.stop(); expired.stop();
  }
});

test("remember without auto sign-in waits for the user and forgetting removes secrets from storage", async () => {
  const f = fixture();
  const first = new Vn360Plus(f.vault, VN360PLUS_ORIGIN, () => {}, f.request);
  const next = new Vn360Plus(f.vault, VN360PLUS_ORIGIN, () => {}, f.request);
  try {
    await first.start();
    await first.signIn({ login: "me", password: "fake-password", remember: true, autoSignIn: false });
    first.stop();
    const count = f.calls.length;
    await next.start();
    assert.equal(next.session().phase, "signedOut");
    assert.equal(next.session().preferences?.hasSavedSignIn, true);
    assert.equal(f.calls.length, count);
    await next.signIn({ login: "me", password: "", remember: false, autoSignIn: false });
    assert.equal(next.session().phase, "signedIn");
    assert.equal(f.calls.filter(call => call.options?.method === "POST").length, 1);
    assert.equal(f.state.vn360plus?.token, undefined);
    assert.equal(f.state.vn360plus?.password, undefined);
  } finally {
    first.stop(); next.stop();
  }
});

test("tin đến mới từ một bạn gọi incoming sau lượt đọc danh sách bạn đầu tiên", async () => {
  const f = fixture();
  const me = { username: "me", name: "Me", status: "", avatar_url: "", blog_url: "" };
  let friends: unknown[] = [];
  const message = (id: number) => ({ id, from: "an", to: "me", type: "text", body: "hi", client_id: null, sent_at: "", read_at: null });
  const request: typeof fetch = async (input, options) => {
    const path = new URL(String(input)).pathname;
    if (path === "/api/chat/token") return Response.json({ data: { token: "fake-token", expires_at: "2099-01-01T00:00:00Z", me } }, { status: 201 });
    return Response.json({ data: path.endsWith("/friends") ? friends : me });
  };
  const opened: string[] = [];
  const service = new Vn360Plus(f.vault, VN360PLUS_ORIGIN, () => {}, request, username => opened.push(username));
  try {
    friends = [{ ...me, username: "an", name: "An", unread: 1, last_message: message(1) }];
    await service.start();
    await service.signIn({ login: "me", password: "fake-password", remember: false, autoSignIn: false });
    assert.equal(service.session().phase, "signedIn");
    assert.deepEqual(opened, []);
    friends = [{ ...me, username: "an", name: "An", unread: 2, last_message: message(2) }];
    await (service as unknown as { refreshFriends(run: number): Promise<void> }).refreshFriends((service as unknown as { run: number }).run);
    assert.deepEqual(opened, ["an"]);
  } finally {
    service.stop();
  }
});
