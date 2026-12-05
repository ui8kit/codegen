/**
 * Go html/template emitter — the stdlib target (Laravel Go views, any net/http app). One Go package `ui`
 * (`htmltemplate/ui/`): per brick `ui/<brick>.go` (props structs, `<Part>Classes`, typed `<Part>(p)` renderers, the
 * methods the templates call, map → props constructors, `init()` registration) and one template per part,
 * `ui/<brick>/<part>.html`, embedded with `go:embed`. Helpers in `htmltemplate/utils` (package uiutils): the
 * engine-free Go core (`runtime/go`, shared with templ) plus `runtime/go-htmltemplate` (render registry, FuncMap,
 * AttrsHTML, prop conversion). Output lives under `generated/htmltemplate/` as its own Go module (stdlib only).
 *
 * Design (UPC-60): html/template escapes contextually and refuses what it cannot prove safe, so
 * - every computed value is a Go method on the props (`{{$.X3}}`): the IR expressions print as Go through
 *   `go-expr.ts`, exactly as in templ; templates hold only structure, `if`, `range` and `eq`;
 * - dynamic tags become `{{if eq …}}` branches with one static element per allowed tag (`<{{.Tag}}>` is escaped as
 *   text by html/template);
 * - URL attributes are checked in Go (`uiutils.SafeURL` / `SafeImgURL`) and passed typed (`template.URL`,
 *   `template.Srcset`): html/template would otherwise turn `tel:`, `data:image` and `data:` srcset into `#ZgotmplZ`;
 * - `Attrs` print through `uiutils.AttrsHTML` → `template.HTMLAttr` (html/template renders any dynamic attribute name
 *   as `ZgotmplZ`); children are `template.HTML` (`uiutils.ChildrenOf`: a plain string is escaped).
 * There is no asChild/Slot: `<Part>Classes(p)` / `ui8kit_classes` is the escape hatch.
 */

import { blankOmittedAttrs, isPassthroughForward, shadowingPassthrough } from "../domain/passthrough";
import { allowsDataImage, URL_ATTRS } from "../domain/expr";
import type { Expr } from "../domain/expr";
import { fileStem, type AttrSpec, type BrickDef, type ElementNode, type Node, type PartDef } from "../domain/model";
import { allowedTags, VOID_TAGS } from "../domain/tags";
import { BANNER, exprType, foldResolvedTag, lowerFirst, makeEnv, pascalCase, type Emitter, type GeneratedFile } from "./common";
import { printGoExpr, stringGo, truthyGo, type GoPrintCtx } from "./go-expr";
import { neverEmptyString } from "./ts-common";
import { classCall, derivedFn, emitGoTags, goCtx, TEMPL_GO_VERSION } from "./templ";

export const HTMLTEMPLATE_MODULE = "github.com/ui8kit/codegen/generated/htmltemplate";
export const HTMLTEMPLATE_GO_VERSION = TEMPL_GO_VERSION;

const kebab = (name: string) => name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
const snake = (name: string) => name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();

/** Template file of a part, relative to `htmltemplate/ui/` (also its html/template name). */
export const htmlTemplateFileOf = (brick: BrickDef, part: PartDef) => `${brick.dir}/${kebab(part.name)}.html`;
/** Render name of a part (`ui8kit_render "select_option"`), the MiniJinja macro name. */
export const htmlTemplateNameOf = (part: PartDef) => snake(part.name);

/**
 * gofmt column alignment of consecutive `<indent>Name Rest` lines (struct fields) or `<indent>Key: Rest` lines (keyed
 * composite literals): a comment or blank line ends the block, as in gofmt's tabwriter.
 */
function alignGo(lines: string[], keyed: boolean): string[] {
  const out: string[] = [];
  let block: Array<[string, string, string]> = [];
  const flush = () => {
    const w = Math.max(...block.map(([, k]) => k.length));
    for (const [ind, k, rest] of block) out.push(`${ind}${k}${" ".repeat(w - k.length + 1)}${rest}`);
    block = [];
  };
  for (const line of lines) {
    const m = keyed ? /^(\t+)(\w+:) (.*)$/.exec(line) : /^(\t+)(\w+) (.*)$/.exec(line);
    if (!m || line.trimStart().startsWith("//")) {
      if (block.length) flush();
      out.push(line);
      continue;
    }
    block.push([m[1]!, m[2]!, m[3]!]);
  }
  if (block.length) flush();
  return out;
}

const escAttr = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const goStr = (v: string) => JSON.stringify(v);

/**
 * Content type html/template gives an attribute value by its name (`attrType` of `html/template/attr.go`):
 * URL-typed values must be `template.URL`, `srcset` `template.Srcset`; JS and CSS values are not supported.
 */
const HT_URL_ATTRS = new Set(["action", "archive", "background", "cite", "classid", "codebase", "data", "formaction", "href", "icon", "longdesc", "manifest", "poster", "profile", "src", "usemap", "xmlns"]);
export function htmlTemplateAttrKind(name: string): "url" | "srcset" | "js" | "css" | "plain" {
  let n = name.toLowerCase();
  if (n.startsWith("data-")) n = n.slice(5);
  else if (n.includes(":")) {
    if (n.startsWith("xmlns:")) return "url";
    n = n.slice(n.indexOf(":") + 1);
  }
  if (n === "srcset") return "srcset";
  if (n === "style") return "css";
  if (HT_URL_ATTRS.has(n)) return "url";
  if (n.startsWith("on")) return "js";
  if (n.includes("src") || n.includes("uri") || n.includes("url")) return "url";
  return "plain";
}

/** Go methods on `<Part>Props` the template calls: one per distinct (code, type, loop item). */
class Methods {
  readonly decls: string[] = [];
  private readonly byKey = new Map<string, string>();
  constructor(private readonly part: PartDef) {}
  call(code: string, ret: string, item?: string): string {
    const key = `${ret}\u0000${item ?? ""}\u0000${code}`;
    let name = this.byKey.get(key);
    if (!name) {
      name = `X${this.byKey.size + 1}`;
      this.byKey.set(key, name);
      this.decls.push(`func (p ${this.part.name}Props) ${name}(${item ? `item ${item}` : ""}) ${ret} {\n\treturn ${code}\n}`);
    }
    return item ? `$.${name} $item` : `$.${name}`;
  }
}

interface Ctx {
  part: PartDef;
  go: GoPrintCtx;
  m: Methods;
  /** Record type of the enclosing range, when inside one. */
  item?: string;
}

const fold = (expr: Expr, tag: string | undefined): Expr => (tag === undefined ? expr : foldResolvedTag(expr, tag));
const bool = (ctx: Ctx, code: string) => ctx.m.call(code, "bool", ctx.item);
const str = (ctx: Ctx, code: string) => ctx.m.call(code, "string", ctx.item);

function goFieldType(part: PartDef, name: string): string {
  const p = part.props.find((x) => x.name === name)!;
  if (p.passthrough && p.name === "Value" && p.type === "string") return "*string";
  switch (p.type) {
    case "string":
      return "string";
    case "bool":
      return p.nullable ? "*bool" : "bool";
    case "int":
      return "int";
    case "items":
      return `[]${p.itemsOf}`;
    case "attrs":
      return "map[string]any";
    case "children":
      return "template.HTML";
    default:
      throw new Error(`${part.name}.${name}: no Go type`);
  }
}

function fieldFrom(part: PartDef, name: string): string {
  const t = goFieldType(part, name);
  const v = `uiutils.Field(m, ${goStr(name)})`;
  switch (t) {
    case "*string":
      return `uiutils.OptStrOf(${v})`;
    case "string":
      return `uiutils.StrOf(${v})`;
    case "*bool":
      return `uiutils.OptBoolOf(${v})`;
    case "bool":
      return `uiutils.BoolOf(${v})`;
    case "int":
      return `uiutils.IntOf(${v})`;
    case "map[string]any":
      return `uiutils.AttrsOf(${v})`;
    case "template.HTML":
      return `uiutils.ChildrenOf(${v})`;
  }
  const p = part.props.find((x) => x.name === name)!;
  return `to${p.itemsOf}Slice(${v})`;
}

export class HtmlTemplateEmitter implements Emitter {
  readonly runtime = "htmltemplate" as const;

  emit(brick: BrickDef): GeneratedFile[] {
    const body: string[] = [];
    const files: GeneratedFile[] = [];
    const inits: string[] = [];
    const embeds: string[] = [];

    for (const record of brick.recordTypes ?? []) {
      const fields = record.fields.flatMap((f) => [...(f.docs ? [`\t// ${f.docs}`] : []), `\t${f.name} ${f.type === "string" ? "string" : "bool"}`]);
      body.push(`// ${record.name} is one ${record.name} entry.\ntype ${record.name} struct {\n${alignGo(fields, false).join("\n")}\n}`);
      const assign = alignGo(
        record.fields.map((f) => `\t\t\t${f.name}: uiutils.${f.type === "string" ? "StrOf" : "BoolOf"}(uiutils.Field(m, ${goStr(f.name)})),`),
        true
      ).join("\n");
      body.push(
        `func to${record.name}Slice(v any) []${record.name} {\n\tif xs, ok := v.([]${record.name}); ok {\n\t\treturn xs\n\t}\n` +
          `\tvar out []${record.name}\n\tfor _, m := range uiutils.MapsOf(v) {\n\t\tout = append(out, ${record.name}{\n${assign}\n\t\t})\n\t}\n\treturn out\n}`
      );
    }

    for (const part of brick.parts) {
      for (const p of part.props) {
        if (p.default !== undefined) throw new Error(`htmltemplate: ${part.name}.${p.name} has a default; Go zero values cannot express it`);
      }
      const env = makeEnv(brick, part);
      const go = goCtx(part, env);
      const ctx: Ctx = { part, go, m: new Methods(part) };

      const fields = part.props.flatMap((p) => [...(p.docs ? [`\t// ${p.name} — ${p.docs}`] : []), `\t${p.name} ${goFieldType(part, p.name)}`]);
      body.push(`// ${part.name}Props configures ${part.name}.\ntype ${part.name}Props struct {\n${alignGo(fields, false).join("\n")}\n}`);
      if (part.classes) {
        body.push(
          `// ${part.name}Classes composes ${part.name} classes without rendering — the escape hatch for custom root\n` +
            `// elements (no asChild in html/template); in a template: ui8kit_classes ${goStr(htmlTemplateNameOf(part))} (ui8kit_dict …).\n` +
            `func ${part.name}Classes(p ${part.name}Props) string {\n\treturn ${classCall(part, part.classes, go)}\n}`
        );
      }
      for (const [name, expr] of Object.entries(part.derived ?? {})) {
        const t = exprType(expr, env);
        body.push(`func ${derivedFn(part, name)}(p ${part.name}Props) ${t === "string" ? "string" : t === "bool" ? "bool" : "int"} {\n\treturn ${printGoExpr(expr, go)}\n}`);
      }

      const render = printNode(part.render, ctx, undefined);
      const props = part.props.map((p) => `${p.name} (${p.type === "items" ? `${p.itemsOf}[]` : p.type})`).join(", ");
      const doc = (s: string) => s.replace(/\*\//g, "* /");
      const header =
        `{{- /* ${BANNER}\n` +
        `   ${doc(part.name)}: ${doc(part.docs).split("\n").join("\n   ")}\n` +
        `   Data: ${part.name}Props — ${doc(props)}.\n` +
        (part.props.some((p) => p.type === "children") ? `   Children: template.HTML printed as markup (a plain string is escaped by uiutils.ChildrenOf).\n` : "") +
        `   Render: ui8kit_render ${goStr(htmlTemplateNameOf(part))} (ui8kit_dict …) or ui.${part.name}(p). */ -}}\n`;
      const file = htmlTemplateFileOf(brick, part);
      files.push({ path: `htmltemplate/ui/${file}`, contents: header + render + "\n" });

      body.push(...ctx.m.decls);
      body.push(
        `func new${part.name}Props(m map[string]any) ${part.name}Props {\n\treturn ${part.name}Props{\n` +
          alignGo(part.props.map((p) => `\t\t${p.name}: ${fieldFrom(part, p.name)},`), true).join("\n") +
          `\n\t}\n}`
      );
      const src = `${lowerFirst(part.name)}Src`;
      const tmpl = `${lowerFirst(part.name)}Tmpl`;
      embeds.push(`//go:embed ${file}\nvar ${src} string\n\nvar ${tmpl} = uiutils.MustParse(${goStr(file)}, ${src})`);
      body.push(
        `// ${part.name} renders the ${part.name} contract.\nfunc ${part.name}(p ${part.name}Props) (template.HTML, error) {\n\treturn uiutils.Exec(${tmpl}, p)\n}`
      );
      inits.push(
        `\tuiutils.Register(${goStr(htmlTemplateNameOf(part))}, ${tmpl}, func(m map[string]any) any { return new${part.name}Props(m) }, ` +
          (part.classes ? `func(m map[string]any) string { return ${part.name}Classes(new${part.name}Props(m)) })` : `nil)`)
      );
    }

    for (const [id, file] of Object.entries(brick.recipeFiles)) {
      const varName = pascalCase(id) + "Variants";
      const jsonVar = lowerFirst(pascalCase(id)) + "VariantsJSON";
      embeds.push(`//go:embed ${brick.dir}/${file}\nvar ${jsonVar} []byte\n\n// ${varName} is the variant recipe shared verbatim by all targets.\nvar ${varName} = uiutils.MustParseVariantRecipe(${jsonVar}).ToVariants()`);
      files.push({ path: `htmltemplate/ui/${brick.dir}/${file}`, contents: JSON.stringify(brick.recipes[id], null, 2) + "\n" });
    }

    const code = [...body, ...embeds, `func init() {\n${inits.join("\n")}\n}`].join("\n\n");
    const std = [`\t_ "embed"`, `\t"html/template"`];
    if (/\bstrconv\./.test(code)) std.push(`\t"strconv"`);
    if (/\bstrings\./.test(code)) std.push(`\t"strings"`);
    const header =
      `// ${BANNER}\n\n/*\n${brick.docs}\n*/\n\npackage ui\n\nimport (\n${std.join("\n")}\n\n\tuiutils "${HTMLTEMPLATE_MODULE}/utils"\n)\n\n`;
    files.unshift({ path: `htmltemplate/ui/${fileStem(brick)}.go`, contents: header + code + "\n" });
    return files;
  }
}

// ---------------------------------------------------------------------------
// Template markup
// ---------------------------------------------------------------------------

function printNodes(nodes: Node[], ctx: Ctx, tag: string | undefined): string {
  // Inline: children sit flush against their tags (React SSR parity, exact textarea values).
  return nodes.map((n) => printNode(n, ctx, tag)).join("");
}

function printNode(node: Node, ctx: Ctx, tag: string | undefined): string {
  switch (node.kind) {
    case "element":
      return printElement(node, ctx);
    case "slot":
      return `{{$.Children}}`;
    case "text":
      return `{{${str(ctx, stringGo(fold(node.expr, tag), ctx.go))}}}`;
    case "when": {
      const out = [`{{if ${bool(ctx, truthyGo(fold(node.test, tag), ctx.go))}}}`, printNodes(node.then, ctx, tag)];
      let rest = node.else;
      while (rest && rest.length === 1 && rest[0]!.kind === "when") {
        const w = rest[0]!;
        out.push(`{{else if ${bool(ctx, truthyGo(fold(w.test, tag), ctx.go))}}}`, printNodes(w.then, ctx, tag));
        rest = w.else;
      }
      if (rest && rest.length > 0) out.push(`{{else}}`, printNodes(rest, ctx, tag));
      out.push(`{{end}}`);
      return out.join("");
    }
    case "forEach": {
      if (ctx.item) throw new Error(`${ctx.part.name}: nested forEach is not supported in html/template`);
      const p = ctx.part.props.find((x) => x.name === node.itemsProp)!;
      const inner: Ctx = { ...ctx, item: p.itemsOf };
      return `{{range $item := $.${node.itemsProp}}}${printNodes(node.body, inner, tag)}{{end}}`;
    }
  }
}

function printElement(node: ElementNode, ctx: Ctx): string {
  const tag = node.tag;
  if (tag.kind === "static") return printStaticElement(node, tag.tag, ctx);
  // html/template has no dynamic tag names: one static element per allowed tag.
  let switchCode: string;
  let cases: string[];
  let fallback: string;
  if (tag.kind === "resolved") {
    switchCode = `uiutils.ResolveTag(p.${tag.fromProp}, ${goStr(tag.fallback)}, uiutils.TagGroup${tag.group})`;
    cases = allowedTags(tag.group).filter((t) => t !== tag.fallback);
    fallback = tag.fallback;
  } else {
    switchCode = printGoExpr(tag.expr, ctx.go);
    cases = tag.tags.slice(0, -1);
    fallback = tag.tags[tag.tags.length - 1]!;
  }
  const sw = str(ctx, switchCode);
  const call = ctx.item ? `(${sw})` : sw;
  // one branch per line: `{{- else if` trims the newline, so nothing is printed between branches
  const out = cases.map((t, i) => `${i === 0 ? "{{if" : "\n{{- else if"} eq ${call} ${goStr(t)}}}${printStaticElement(node, t, ctx)}`);
  if (out.length === 0) return printStaticElement(node, fallback, ctx);
  return `${out.join("")}\n{{- else}}${printStaticElement(node, fallback, ctx)}\n{{- end}}`;
}

function printStaticElement(node: ElementNode, tag: string, ctx: Ctx): string {
  // Attrs win over a named attribute of the same name (class excepted: it merges), as in every target.
  const hasRest = node.attrs.some((a) => a.kind === "rest");
  const blank = blankOmittedAttrs(node.attrs, ctx.part);
  const attrs = node.attrs
    .map((a, i) => {
      let code = printAttr(a, tag, ctx, blank);
      const shadow = code ? shadowingPassthrough(node.attrs, i, ctx.part) : undefined;
      if (shadow) code = `{{if ${bool(ctx, `!uiutils.IsSetStr(p.${shadow})`)}}}${code}{{end}}`;
      if (!code || !hasRest || !(a.kind === "static" || a.kind === "expr" || a.kind === "bool")) return code;
      return `{{if ${bool(ctx, `!uiutils.HasAttr(p.Attrs, ${goStr(a.name)})`)}}}${code}{{end}}`;
    })
    .filter(Boolean);
  const open = `<${tag}${attrs.join("")}>`;
  // a void element of a dynamic tag (Box `col`) has no children and no end tag, as the HTML serializers print it
  if (node.void === true || VOID_TAGS.has(tag)) return open;
  return `${open}${printNodes(node.children, ctx, tag)}</${tag}>`;
}

/** Typed value of a computed attribute (URLs checked in Go, then trusted by html/template). */
function typedValue(name: string, tag: string, value: string, ctx: Ctx, checked: boolean): string {
  switch (htmlTemplateAttrKind(name)) {
    case "url": {
      const safe = checked ? value : `uiutils.${tag === "img" && name === "src" ? "SafeImgURL" : "SafeURL"}(${value})`;
      return ctx.m.call(`template.URL(${safe})`, "template.URL", ctx.item);
    }
    case "srcset":
      return ctx.m.call(`template.Srcset(${value})`, "template.Srcset", ctx.item);
    case "js":
    case "css":
      throw new Error(`${ctx.part.name}: computed ${name} (JS/CSS content) is not supported in html/template`);
    default:
      return str(ctx, value);
  }
}

function printAttr(attr: AttrSpec, tag: string, ctx: Ctx, blank: string[]): string {
  const { part, go } = ctx;
  switch (attr.kind) {
    case "static":
      return ` ${attr.name}="${escAttr(attr.value)}"`;
    case "expr": {
      if (isPassthroughForward(attr, part) && goFieldType(part, (attr.expr as { name: string }).name) === "*string") {
        const k = (attr.expr as { name: string }).name;
        return `{{if ${bool(ctx, `p.${k} != nil`)}}} ${attr.name}="{{${typedValue(attr.name, tag, `*p.${k}`, ctx, false)}}}"{{end}}`;
      }
      const expr = fold(attr.expr, tag);
      if (isPassthroughForward(attr, part) && allowsDataImage(tag, attr.name)) {
        const v = `uiutils.SafeImgURL(${stringGo(expr, go)})`;
        return `{{if ${bool(ctx, `uiutils.IsSetStr(${v})`)}}} ${attr.name}="{{${typedValue(attr.name, tag, v, ctx, true)}}}"{{end}}`;
      }
      const checked = isPassthroughForward(attr, part) && URL_ATTRS.includes(attr.name);
      const value = checked ? `uiutils.SafeURL(${stringGo(expr, go)})` : stringGo(expr, go);
      const print = ` ${attr.name}="{{${typedValue(attr.name, tag, value, ctx, checked)}}}"`;
      if (attr.when) {
        const when = fold(attr.when, tag);
        if (when.kind === "lit") return when.value ? print : "";
        return `{{if ${bool(ctx, truthyGo(when, go))}}}${print}{{end}}`;
      }
      if (attr.keepEmpty || exprType(expr, go.env) !== "string" || neverEmptyString(expr, go.env)) return print;
      return `{{if ${bool(ctx, `uiutils.IsSetStr(${value})`)}}}${print}{{end}}`;
    }
    case "bool": {
      const expr = fold(attr.expr, tag);
      if (expr.kind === "lit") return expr.value ? ` ${attr.name}` : "";
      return `{{if ${bool(ctx, truthyGo(expr, go))}}} ${attr.name}{{end}}`;
    }
    case "liveValue":
      return ""; // DOM property only; initial state is carried by `parentValue` attrs
    case "class": {
      const call = attr.spec ? classCall(part, attr.spec, go) : `${part.name}Classes(p)`;
      return `{{if ${bool(ctx, `${call} != ""`)}}} class="{{${str(ctx, call)}}}"{{end}}`;
    }
    case "rest":
      return `{{${ctx.m.call(`uiutils.AttrsHTML(p.Attrs, ${tag === "img"}${blank.map((b) => `, ${goStr(b)}`).join("")})`, "template.HTMLAttr", ctx.item)}}}`;
  }
}

// ---------------------------------------------------------------------------
// Module support files
// ---------------------------------------------------------------------------

/** `ui/funcs.go`: the package entry (FuncMap, render names), so `import ".../ui"` registers every installed brick. */
export function emitHtmlTemplateFuncs(): GeneratedFile {
  return {
    path: "htmltemplate/ui/funcs.go",
    contents: `// ${BANNER}

// Package ui holds the UI8Kit primitives for Go html/template. Every installed brick (ui/<brick>.go +
// ui/<brick>/*.html, embedded) registers its parts in init(); importing the package is enough.
//
//	t := template.New("page").Funcs(ui.Funcs())
//	{{ui8kit_render "button" (ui8kit_dict "Variant" "outline" "Children" "Save")}}
//
// Laravel Go: laravel.Options{ViewFuncs: func(ctx context.Context) template.FuncMap { return ui.Funcs() }}.
// SECURITY: Children are markup only as template.HTML (another ui8kit_render, or the app's own render helper);
// a plain string is escaped. Never convert user input to template.HTML.
package ui

import (
\t"html/template"

\tuiutils "${HTMLTEMPLATE_MODULE}/utils"
)

// Funcs is the template.FuncMap of the kit: ui8kit_render, ui8kit_classes, ui8kit_attrs, ui8kit_dict, ui8kit_cn.
func Funcs() template.FuncMap { return uiutils.Funcs() }

// Render renders the primitive name ("button", "select_option") with canonical PascalCase props.
func Render(name string, props map[string]any) (template.HTML, error) {
\treturn uiutils.Render(name, props)
}
`,
  };
}

export function emitHtmlTemplateTags(): GeneratedFile {
  const t = emitGoTags();
  return { path: "htmltemplate/utils/tags.go", contents: t.contents };
}

export function emitHtmlTemplateGoMod(): GeneratedFile {
  return { path: "htmltemplate/go.mod", contents: `// ${BANNER}\nmodule ${HTMLTEMPLATE_MODULE}\n\ngo ${HTMLTEMPLATE_GO_VERSION}\n` };
}

/** `cmd/parity`: JSON-in/JSON-out harness rendering any part by its render name (test-only). */
export function emitHtmlTemplateParity(): GeneratedFile {
  return {
    path: "htmltemplate/cmd/parity/main.go",
    contents: `// ${BANNER}

// Command parity renders any generated part from canonical JSON props (test-only).
// stdin:  [{"name":"button","props":{...},"children":"<b>x</b>"}]
// stdout: ["<button ...>...</button>", ...]
package main

import (
\t"bufio"
\t"encoding/json"
\t"fmt"
\t"html/template"
\t"os"

\t"${HTMLTEMPLATE_MODULE}/ui"
)

type renderRequest struct {
\tName     string         \`json:"name"\`
\tProps    map[string]any \`json:"props"\`
\tChildren *string        \`json:"children"\`
}

func main() {
\tvar requests []renderRequest
\tif err := json.NewDecoder(bufio.NewReader(os.Stdin)).Decode(&requests); err != nil {
\t\tfmt.Fprintln(os.Stderr, err)
\t\tos.Exit(1)
\t}
\tresults := make([]string, 0, len(requests))
\tfor _, req := range requests {
\t\tprops := req.Props
\t\tif props == nil {
\t\t\tprops = map[string]any{}
\t\t}
\t\tif req.Children != nil {
\t\t\t// Test-only: children are trusted pre-rendered HTML.
\t\t\tprops["Children"] = template.HTML(*req.Children)
\t\t}
\t\thtml, err := ui.Render(req.Name, props)
\t\tif err != nil {
\t\t\tfmt.Fprintf(os.Stderr, "%s: %v\\n", req.Name, err)
\t\t\tos.Exit(1)
\t\t}
\t\tresults = append(results, string(html))
\t}
\tif err := json.NewEncoder(os.Stdout).Encode(results); err != nil {
\t\tfmt.Fprintln(os.Stderr, err)
\t\tos.Exit(1)
\t}
}
`,
  };
}
