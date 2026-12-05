/**
 * Go html/template runtime parity — real engine, no mocks: `go run ./cmd/parity` executes the generated
 * `.html` templates (stdlib html/template, embedded in the generated `ui` package) for every part, and the
 * normalized DOM must equal both the React SSR output and the canonical renderer.
 *
 * One documented difference is applied to the expected side: html/template percent-normalizes URL attribute
 * values (`/a b` → `/a%20b`, also for typed template.URL) — see docs/runtimes/htmltemplate.md.
 *
 * Without a Go toolchain the suite is skipped locally; with UI8KIT_REQUIRE_ALL_RUNTIMES=1 (CI) it fails.
 */

import { withUnsafeUrls } from "./support/unsafe-urls";
import { describe, expect, it } from "bun:test";
import { execFileSync } from "node:child_process";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { bricks } from "../bricks/index";
import { fileStem, type BrickDef, type PartDef, type PropDef } from "../src/domain/model";
import { renderPart } from "../src/domain/render";
import { VOID_TAGS } from "../src/domain/tags";
import { htmlTemplateNameOf } from "../src/emitters/htmltemplate";
import { ensureGenerated } from "./support/ensure-generated";
import { loadGeneratedUiModules } from "./support/generated-ui";
import { showcaseCases } from "./support/fixtures";
import { HTMLTEMPLATE_GEN, goUrlNormalized, htmlTemplateAvailable, runHtmlTemplate } from "./support/htmltemplate";
import { normalizeHtml } from "./support/normalize";
import { hasChildren, knownCanonicalProps, reactProps, type CanonicalProps } from "./support/props";

const CHILD_TEXT = "Content";
const REQUIRED = process.env["UI8KIT_REQUIRE_ALL_RUNTIMES"] === "1";

interface Case {
  brick: BrickDef;
  part: PartDef;
  id: string;
  props: CanonicalProps;
  noChildren?: boolean;
  reactProps?: CanonicalProps;
  children?: string;
}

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

/** Edge cases: empty values, escaping, URL normalization, children as markup. */
const EDGE: Record<string, Record<string, Omit<Case, "brick" | "part" | "id">>> = withUnsafeUrls({
  Input: {
    "empty value": { props: { Value: "" } },
    "empty value via Attrs": { props: { Attrs: { value: "" } }, reactProps: { Value: "" } },
  },
  Checkbox: { "empty value": { props: { Value: "" } } },
  Radio: { "empty value": { props: { Value: "" } } },
  Button: {
    escaping: { props: { AriaLabel: 'a"b<c>&', Class: 'x"y' } },
    "href escaping": { props: { Href: '/a?b=1&c="2"' } },
    "href normalized": { props: { Href: "/a b?x=ü&y=(1)" } },
    "tel href": { props: { Href: "tel:+7 900 000" } },
    "children markup": { props: {}, children: '<span class="i">Go</span> &amp; more' },
  },
  Text: { "tag fallback": { props: { Tag: "script" } } },
});

const allCases = bricks.flatMap((b) => b.parts.flatMap((p) => casesFor(b, p)));
const childrenOf = (c: Case) => (hasChildren(c.part) && !c.noChildren ? (c.children ?? CHILD_TEXT) : undefined);

if (!htmlTemplateAvailable) {
  const msg = "htmltemplate parity: Go toolchain not found — install Go (see go.mod in generated/htmltemplate).";
  if (REQUIRED) {
    describe("htmltemplate runtime parity", () => {
      it("requires Go (UI8KIT_REQUIRE_ALL_RUNTIMES=1)", () => {
        throw new Error(msg);
      });
    });
  } else {
    console.warn(`[skip] ${msg} Set UI8KIT_REQUIRE_ALL_RUNTIMES=1 to make this a failure.`);
    describe.skip("htmltemplate runtime parity (skipped: no Go toolchain)", () => {
      it("skipped", () => {});
    });
  }
} else {
  await ensureGenerated();
  execFileSync("go", ["vet", "./..."], { cwd: HTMLTEMPLATE_GEN, stdio: ["ignore", "inherit", "inherit"] });
  it("generated Go is gofmt-clean", () => {
    expect(execFileSync("gofmt", ["-l", "."], { cwd: HTMLTEMPLATE_GEN, encoding: "utf8" }).trim()).toBe("");
  });
  const out = runHtmlTemplate(allCases.map((c) => ({ name: htmlTemplateNameOf(c.part), props: c.props, children: childrenOf(c) ?? "" })));

  const { reactModules } = await loadGeneratedUiModules();
  const reactComponent = (brick: BrickDef, part: PartDef) => {
    const mod = reactModules[`../generated/ui/${brick.dir}/${fileStem(brick)}.tsx`] as
      | Record<string, ComponentType<Record<string, unknown>>>
      | undefined;
    const comp = mod?.[part.name];
    if (!comp) throw new Error(`React component ${part.name} not found for ${brick.id}`);
    return comp;
  };

  for (const brick of bricks) {
    describe(`htmltemplate ${brick.id.replace(/\./g, "/")}`, () => {
      allCases.forEach((c, i) => {
        if (c.brick !== brick) return;
        it(`[htmltemplate] ${c.part.name} · ${c.id}`, () => {
          const children = childrenOf(c);
          const got = normalizeHtml(out[i]!);
          const reactChildren = children === undefined ? undefined : createElement("x-raw", { dangerouslySetInnerHTML: { __html: children } });
          const react = renderToStaticMarkup(
            createElement(reactComponent(brick, c.part), reactProps(c.part, c.reactProps ?? c.props), reactChildren)
          )
            .replace(/<link rel="preload"[^>]*\/?>/g, "")
            .replace(/<\/?x-raw>/g, "");
          expect(got, "htmltemplate ≠ react").toEqual(goUrlNormalized(normalizeHtml(react)));
          const { Attrs: rest, ...canonicalProps } = c.props as CanonicalProps & { Attrs?: Record<string, string> };
          const canonical = renderPart(brick, c.part.name, canonicalProps, { children, rest });
          expect(got, "htmltemplate ≠ canonical").toEqual(goUrlNormalized(normalizeHtml(canonical)));
        });
      });
    });
  }
}
