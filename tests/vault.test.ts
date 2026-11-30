import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { LOCAL_KEY, LOCAL_VAULT, Vault } from "../electron/vault.ts";

async function directory(t: TestContext) {
  const dir = await mkdtemp(path.join(tmpdir(), "ym-vault-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}
const account = (n: number) => ({ id: String(n), name: "x", platform: "messenger-personal" as const, username: "u", password: "secret-password-unique", cookies: [] });

test("vault roundtrip and parallel mutations preserve all data encrypted", async (t) => {
  const dir = await directory(t),
    v = await Vault.open(dir);
  await Promise.all(Array.from({ length: 8 }, (_, n) => v.mutate((s) => void s.accounts.push(account(n)))));
  assert.equal(v.read().accounts.length, 8);
  const bytes = await readFile(path.join(dir, LOCAL_VAULT));
  assert.equal(bytes.includes(Buffer.from("secret-password-unique")), false);
  const reopened = await Vault.open(dir);
  assert.equal(reopened.read().accounts.length, 8);
});

test("corrupted vault is preserved and never silently reset", async (t) => {
  const dir = await directory(t);
  const vault = await Vault.open(dir);
  await vault.mutate(state => void state.accounts.push(account(1)));
  const target = path.join(dir, LOCAL_VAULT);
  const bytes = await readFile(target);
  bytes[bytes.length - 1] ^= 1;
  await writeFile(target, bytes);
  await assert.rejects(Vault.open(dir));
  assert.deepEqual(await readFile(target), bytes);
});

test("missing local key does not replace an existing vault", async (t) => {
  const dir = await directory(t);
  const vault = await Vault.open(dir);
  await vault.mutate(state => void state.accounts.push(account(1)));
  const target = path.join(dir, LOCAL_VAULT);
  const bytes = await readFile(target);
  await rm(path.join(dir, LOCAL_KEY));
  await assert.rejects(Vault.open(dir), /local key is missing/);
  assert.deepEqual(await readFile(target), bytes);
});

test("local vault preserves the previous encrypted files", async (t) => {
  const dir = await directory(t);
  const oldFiles = ["data.vault", "key.secure", "passphrase.vault"];
  for (const file of oldFiles) await writeFile(path.join(dir, file), file);
  const vault = await Vault.open(dir);
  assert.deepEqual(vault.read().accounts, []);
  await vault.mutate(state => void state.accounts.push(account(1)));
  for (const file of oldFiles) assert.equal(await readFile(path.join(dir, file), "utf8"), file);
});

test("mutation that changes nothing skips re-encrypting and rewriting", async (t) => {
  const dir = await directory(t),
    v = await Vault.open(dir);
  await v.mutate((s) => void s.accounts.push(account(1)));
  const target = path.join(dir, LOCAL_VAULT),
    before = await readFile(target);
  await v.mutate((s) => void (s.accounts[0].name = "x"));
  assert.deepEqual(await readFile(target), before);
  await v.mutate((s) => void (s.accounts[0].name = "y"));
  assert.notDeepEqual(await readFile(target), before);
});
