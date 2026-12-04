/**
 * The MiniJinja parity harness (`generated/minijinja/parity`, a Rust binary over the generated `ui8kit_minijinja`
 * crate; MiniJinja configured like Laravel Rust: HTML auto-escape, SemiStrict undefined). Build output goes to
 * `target/minijinja/` (git-ignored). Set `CARGO_NET_OFFLINE=true` to build from the local cargo cache.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const MINIJINJA_GEN = join(ROOT, "generated", "minijinja");

export const minijinjaAvailable = spawnSync("cargo", ["--version"], { stdio: "ignore" }).status === 0;

/** `render` ([{template, p, children}]), `snippets` ([template source]) or `cn` ([class string]) → string[]. */
export function runMiniJinja(mode: "render" | "snippets" | "cn", payload: unknown[]): string[] {
  const out = JSON.parse(
    execFileSync("cargo", ["run", "--quiet", "--release", "--manifest-path", join(MINIJINJA_GEN, "parity", "Cargo.toml"), "--", mode], {
      cwd: MINIJINJA_GEN,
      env: { ...process.env, CARGO_TARGET_DIR: join(ROOT, "target", "minijinja"), CARGO_TERM_COLOR: "never" },
      input: JSON.stringify(payload),
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      stdio: ["pipe", "pipe", "inherit"],
    })
  ) as string[];
  if (out.length !== payload.length) throw new Error(`minijinja ${mode}: harness returned ${out.length} of ${payload.length}`);
  return out;
}
