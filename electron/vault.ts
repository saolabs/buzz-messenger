import { randomBytes } from "node:crypto";
import { link, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { seal, unseal } from "../src/core/crypto.ts";
import { emptyState, type State } from "../src/core/types.ts";

export const LOCAL_VAULT = "local.vault";
export const LOCAL_KEY = "local.key";

async function readIfPresent(file: string) {
  try {
    return await readFile(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

export class Vault {
  private state = emptyState();
  private queue: Promise<unknown> = Promise.resolve();
  private persisted = "";

  private constructor(
    private file: string,
    private key: Buffer,
  ) {}

  static async open(directory: string) {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const file = path.join(directory, LOCAL_VAULT);
    const keyFile = path.join(directory, LOCAL_KEY);
    const bytes = await readIfPresent(file);
    let key = await readIfPresent(keyFile);
    if (!key) {
      if (bytes) throw new Error("Buzz vault exists but its local key is missing.");
      const temp = `${keyFile}.${randomBytes(12).toString("hex")}.tmp`;
      try {
        await writeFile(temp, randomBytes(32), { mode: 0o600, flag: "wx" });
        await link(temp, keyFile);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      } finally {
        await rm(temp, { force: true });
      }
      key = await readFile(keyFile);
    }
    if (key.length !== 32) throw new Error("Invalid Buzz vault key.");

    const vault = new Vault(file, key);
    if (bytes) {
      const json = unseal(bytes, key);
      const state: State = JSON.parse(json);
      if (state?.version !== 1 || !Array.isArray(state.accounts) || !Array.isArray(state.conversations)) {
        throw new Error("Unsupported Buzz vault state.");
      }
      vault.state = state;
      vault.persisted = json;
    }
    return vault;
  }

  private async persist(state: State) {
    const json = JSON.stringify(state);
    if (json === this.persisted) return;
    const temp = `${this.file}.${randomBytes(12).toString("hex")}.tmp`;
    try {
      await writeFile(temp, seal(json, this.key), { mode: 0o600, flag: "wx" });
      await rename(temp, this.file);
    } finally {
      await rm(temp, { force: true });
    }
    this.persisted = json;
  }

  read(): State {
    return structuredClone(this.state);
  }

  async mutate<T>(fn: (state: State) => T): Promise<T> {
    const task = this.queue.then(async () => {
      const next = structuredClone(this.state);
      const result = fn(next);
      await this.persist(next);
      this.state = next;
      return result;
    });
    this.queue = task.catch(() => undefined);
    return task;
  }
}
