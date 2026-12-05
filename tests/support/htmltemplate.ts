/**
 * The html/template parity harness (`generated/htmltemplate/cmd/parity`, stdlib Go over the generated `ui` package)
 * and the one documented html/template difference: URL attribute values are normalized (percent-encoded) by
 * html/template itself (`urlNormalizer`, also for typed `template.URL`), so `href="/a b"` renders `href="/a%20b"`.
 * The parity suites compare html/template output with the other targets after applying the same normalization.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { htmlTemplateAttrKind } from "../../src/emitters/htmltemplate";
import type { NormalizedNode } from "./normalize";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const HTMLTEMPLATE_GEN = join(ROOT, "generated", "htmltemplate");

export const htmlTemplateAvailable = spawnSync("go", ["version"], { stdio: "ignore" }).status === 0;

/** [{name, props, children?}] → rendered HTML per request (`go run ./cmd/parity`). */
export function runHtmlTemplate(payload: Array<{ name: string; props: unknown; children?: string }>, cmd = "./cmd/parity"): string[] {
  const out = JSON.parse(
    execFileSync("go", ["run", cmd], {
      cwd: HTMLTEMPLATE_GEN,
      input: JSON.stringify(payload),
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      stdio: ["pipe", "pipe", "inherit"],
    })
  ) as string[];
  if (out.length !== payload.length) throw new Error(`htmltemplate: harness returned ${out.length} of ${payload.length}`);
  return out;
}

const KEEP = new Set("!#$&*+,/:;=?@[]%-._~");
/** Go `processURLOnto(s, norm=true)`: every byte but ASCII letters, digits and `!#$&*+,/:;=?@[]%-._~` as `%xx`. */
export function goNormalizeUrl(s: string): string {
  let out = "";
  for (const c of new TextEncoder().encode(s)) {
    const ch = String.fromCharCode(c);
    out += c < 0x80 && (/[A-Za-z0-9]/.test(ch) || KEEP.has(ch)) ? ch : `%${c.toString(16).padStart(2, "0")}`;
  }
  return out;
}

/** A normalized DOM tree with every URL-typed attribute value normalized as html/template does. */
export function goUrlNormalized(nodes: (NormalizedNode | string)[]): (NormalizedNode | string)[] {
  return nodes.map((n): NormalizedNode | string => {
    if (typeof n === "string") return n;
    const attrs: Record<string, string> = {};
    for (const [k, v] of Object.entries(n.attrs)) attrs[k] = htmlTemplateAttrKind(k) === "url" ? goNormalizeUrl(v) : v;
    return { tag: n.tag, attrs, children: goUrlNormalized(n.children) };
  });
}
