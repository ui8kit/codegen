/**
 * MiniJinja runtime parity — real engine, no mocks: the Rust crate `ui8kit_minijinja` (MiniJinja configured like Laravel Rust: HTML auto-escape, SemiStrict undefined) renders every
 * generated `.html` part through `generated/minijinja/parity`, and the
 * normalized DOM must equal both the React SSR output (react-dom/server over
 * the generated React components) and the canonical renderer.
 *
 * Without a Rust toolchain the suite is skipped locally with a clear message;
 * with UI8KIT_REQUIRE_ALL_RUNTIMES=1 (CI) a missing toolchain is a failure.
 */

import { withUnsafeUrls } from "./support/unsafe-urls";
import { describe, expect, it } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { join } from "node:path";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { bricks } from "../bricks/index";
import { fileStem, type BrickDef, type PartDef, type PropDef } from "../src/domain/model";
import { renderPart } from "../src/domain/render";
import { VOID_TAGS } from "../src/domain/tags";
import { jinjaTemplateOf } from "../src/emitters/jinja2";
import { ensureGenerated } from "./support/ensure-generated";
import { MINIJINJA_GEN, minijinjaAvailable, runMiniJinja } from "./support/minijinja";
import { loadGeneratedUiModules } from "./support/generated-ui";
import { showcaseCases } from "./support/fixtures";
import { normalizeHtml } from "./support/normalize";
import { hasChildren, knownCanonicalProps, reactProps, type CanonicalProps } from "./support/props";

const ROOT = MINIJINJA_GEN;
const CHILD_HTML = "<b>Content</b>";
const REQUIRED = process.env["UI8KIT_REQUIRE_ALL_RUNTIMES"] === "1";


interface Case {
  brick: BrickDef;
  part: PartDef;
  id: string;
  props: CanonicalProps;
  /** void tag selected (Box tag=col): React forbids children there. */
  noChildren?: boolean;
  /** canonical props for the React side when the Jinja call differs (Attrs escape hatch). */
  reactProps?: CanonicalProps;
  /** compared with the canonical renderer only (reason) */
  canonicalOnly?: string;
}

/** defaults, every showcase fixture, every enum value, every boolean set. */
function casesFor(brick: BrickDef, part: PartDef): Case[] {
  const out: Case[] = [{ brick, part, id: "defaults", props: {} }];
  for (const c of showcaseCases(brick)) {
    const props = knownCanonicalProps(brick, part, c.props);
    if (props && Object.keys(props).length > 0) out.push({ brick, part, id: c.id, props });
  }
  const settable = (p: PropDef) => !p.passthrough && ["string", "bool"].includes(p.type) && p.name !== "Class";
  for (const p of part.props.filter(settable)) {
    if (p.enumValues?.length) for (const v of p.enumValues) out.push({ brick, part, id: `${p.name}=${v}`, props: { [p.name]: v }, noChildren: VOID_TAGS.has(v) });
    else if (p.type === "bool") out.push({ brick, part, id: p.name, props: { [p.name]: true } });
  }
  for (const [id, c] of Object.entries(EDGE[part.name] ?? {})) out.push({ brick, part, id, ...c });
  return out;
}

/** Edge cases: empty input value, attribute escaping, tag fallback. */
const EDGE: Record<string, Record<string, Omit<Case, "brick" | "part" | "id">>> = withUnsafeUrls({
  Input: {
    // passthrough attrs are nullable: an explicit "" renders value="" (as React), unset omits it
    "empty value": { props: { Value: "" } },
    "empty value via Attrs": { props: { Attrs: { value: "" } }, reactProps: { Value: "" } },
  },
  Checkbox: { "empty value": { props: { Value: "" } } },
  Radio: { "empty value": { props: { Value: "" } } },
  Button: {
    escaping: { props: { AriaLabel: 'a"b<c>&', Class: 'x"y' } },
    "href escaping": { props: { Href: '/a?b=1&c="2"' } },
  },
  Text: { "tag fallback": { props: { Tag: "script" } } },
});

const allCases = bricks.flatMap((b) => b.parts.flatMap((p) => casesFor(b, p)));

if (!minijinjaAvailable) {
  const msg = `minijinja parity: cargo not found — install a Rust toolchain to run real MiniJinja parity.`;
  if (REQUIRED) {
    describe("minijinja runtime parity", () => {
      it("requires cargo (UI8KIT_REQUIRE_ALL_RUNTIMES=1)", () => {
        throw new Error(msg);
      });
    });
  } else {
    console.warn(`[skip] ${msg} Set UI8KIT_REQUIRE_ALL_RUNTIMES=1 to make this a failure.`);
    describe.skip("minijinja runtime parity (skipped: no cargo)", () => {
      it("skipped", () => {});
    });
  }
} else {
  await ensureGenerated();
  const jinjaHtml = runMiniJinja(
    "render",
    allCases.map((c) => ({
      template: jinjaTemplateOf(c.brick, c.part, "minijinja"),
      p: c.props,
      children: hasChildren(c.part) && !c.noChildren ? CHILD_HTML : "",
    }))
  );

  // Same cases through Python Jinja2 (the sibling dialect): MiniJinja must print the same DOM, byte for byte after
  // whitespace normalization. Skipped without python3 + Jinja2 (the jinja2 suite reports that toolchain itself).
  const PYTHON = process.env["PYTHON"] ?? "python3";
  const pyHtml =
    spawnSync(PYTHON, ["-c", "import jinja2"], { stdio: "ignore" }).status === 0
      ? (JSON.parse(
          execFileSync(PYTHON, ["parity.py"], {
            cwd: join(ROOT, "..", "jinja2"),
            input: JSON.stringify(
              allCases.map((c) => ({
                template: jinjaTemplateOf(c.brick, c.part),
                p: c.props,
                children: hasChildren(c.part) && !c.noChildren ? CHILD_HTML : "",
              }))
            ),
            encoding: "utf8",
            maxBuffer: 64 * 1024 * 1024,
            stdio: ["pipe", "pipe", "inherit"],
          })
        ) as string[])
      : undefined;

  const { reactModules } = await loadGeneratedUiModules();
  const reactComponent = (brick: BrickDef, part: PartDef) => {
    const mod = reactModules[`../generated/ui/${brick.dir}/${fileStem(brick)}.tsx`] as
      | Record<string, ComponentType<Record<string, unknown>>>
      | undefined;
    const comp = mod?.[part.name];
    if (!comp) throw new Error(`React component ${part.name} not found for ${brick.id}`);
    return comp;
  };
  const reactChild = () => createElement("b", null, "Content");

  for (const brick of bricks) {
    describe(`minijinja ${brick.id.replace(/\./g, "/")}`, () => {
      allCases.forEach((c, i) => {
        if (c.brick !== brick) return;
        it(`[minijinja] ${c.part.name} · ${c.id}`, () => {
          const withChildren = hasChildren(c.part) && !c.noChildren;
          const jinja = normalizeHtml(jinjaHtml[i]!);
          const react = renderToStaticMarkup(
            createElement(reactComponent(brick, c.part), reactProps(c.part, c.reactProps ?? c.props), withChildren ? reactChild() : undefined)
          ).replace(/<link rel="preload"[^>]*\/?>/g, "");
          if (!c.canonicalOnly) expect(jinja, "minijinja ≠ react").toEqual(normalizeHtml(react));
          const { Attrs: rest, ...canonicalProps } = c.props as CanonicalProps & { Attrs?: Record<string, string> };
          const canonical = renderPart(brick, c.part.name, canonicalProps, { children: withChildren ? CHILD_HTML : undefined, rest });
          expect(jinja, "minijinja ≠ canonical").toEqual(normalizeHtml(canonical));
          if (pyHtml) expect(jinja, "minijinja ≠ jinja2").toEqual(normalizeHtml(pyHtml[i]!));
        });
      });
    });
  }
}
