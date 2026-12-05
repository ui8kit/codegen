# Changelog

## 3.7.2 (2026-12-05)

- html/template: a void element of a dynamic tag (Box `tag: "col"`) prints no children and no end tag (`<col>`, not
  `<col></col>`), as React, templ and the other targets print it. Doc comments of `funcs.go` / the render name use
  `select_option` (there is no `card_header` part).

## 3.7.1 (2026-12-05)

- html/template docs and agent rules: Laravel Go wiring is `laravel.Options{ViewFuncs: … ui.Funcs()}` (app) or
  `r.ViewFuncs(…)` (package; `app.ViewFuncs` does not exist); render-name example `select_option`; extra attributes
  via the `Attrs` prop; Lucide icons as a view partial or a Go `template.HTML` constant. Generated code unchanged.

## 3.7.0 (2026-12-05)

- **New target — Go html/template** (`--runtimes htmltemplate`, the 11th target; stdlib only, Laravel Go views).
  `generated/htmltemplate/` is the module `github.com/ui8kit/codegen/generated/htmltemplate`:
  - package `ui`: per brick `<brick>.go` (typed `<Part>Props`, `<Part>Classes`, methods `X<n>` holding every computed
    value, `func <Part>(p) (template.HTML, error)`, `init()` registration) and `ui/<brick>/<part>.html` templates
    embedded with `//go:embed`; recipes JSON embedded as in templ;
  - template functions `ui.Funcs()`: `ui8kit_render` (→ `template.HTML`), `ui8kit_classes`, `ui8kit_attrs`
    (→ `template.HTMLAttr`), `ui8kit_dict`, `ui8kit_list`, `ui8kit_cn`; Laravel Go: `r.ViewFuncs(... ui.Funcs())`;
  - security: templates print only methods of their props (contextual escaping); URLs checked in Go
    (`SafeURL`/`SafeImgURL`) then typed `template.URL` (no `#ZgotmplZ` for `tel:`/`data:image`), `srcset` typed
    `template.Srcset`; dynamic tags are `{{if eq}}` branches; children are `template.HTML` (a plain string is
    escaped); no `template.HTML(` from data in generated code (checked);
  - `utils/` = `runtime/go/` (engine-free core) + `runtime/go-htmltemplate/` (props coercion, `AttrsHTML`, registry);
  - parity: `tests/parity.htmltemplate.test.ts` (real engine vs React SSR + canonical), added to
    `tests/parity.attrs.test.ts` (11 targets) and the docs snippets (`gotemplate` blocks). Known difference:
    html/template percent-normalizes URL values (`/a b` → `/a%20b`), also from `Attrs`.
- Docs: `docs/runtimes/htmltemplate.md`; every primitive page has an html/template snippet and classes helper.

- **Attrs names validated in every target:** an extra-attribute key that is not a valid attribute name (empty, ASCII
  whitespace/control, `"`, `'`, `<`, `>`, `/`, `=`) is dropped instead of being escaped into markup — before, templ,
  Jinja2, MiniJinja and Twig/Latte printed `{"x onmouseover=alert(1) y": "v"}` as a live `onmouseover` attribute and
  Solid SSR did too. Go `uiutils.ValidAttrName` / `KeepAttr` (used by `RestAttrs`, `SafeAttrs`), Python/Rust
  `valid_attr_name` (in `attr_html`), PHP `Rt::validAttrName` (in `restAttrs`), TS `dropRestKey`; canonical renderer
  too. `tests/parity.attrs.test.ts` rule 4 (all targets). DOM of every valid key unchanged.
- **Go helpers split:** `runtime/go/` is now the engine-free core (no templ import; `HasAttr` takes `map[string]any`,
  which `templ.Attributes` converts to); the templ-only `MergeAttrs` / `RestAttrs` / `SafeAttrs` moved to
  `runtime/go-templ/templ_attrs.go` (not `*_templ.go`: `templ generate` deletes orphaned `*_templ.go`). templ output and
  API unchanged.

## 3.6.1 (2026-12-04)

- **MiniJinja crate — layered registries:** `build.rs` (now `runtime/rust/build/build.rs`) embeds every `*.html` and
  `*.json` under the crate root (not only `ui/`), read with `ui8kit_minijinja::asset(path)`, and compiles every
  `src/ext/<name>/mod.rs` in; `register(env)` calls each extension's `register(env)` after the kit helpers. So a
  registry layered on the kit (compositions and blocks: registry.buildy.tw) installs `compose/`, `blocks/`, `icons/` and
  its Rust helpers into the same crate. Kit output (templates, helpers) unchanged; other targets unchanged.

## 3.6.0 (2026-12-04)

- **New target — MiniJinja (Rust)** (`--runtimes minijinja`, the 10th target; Laravel Rust views). `generated/minijinja/`
  is the local crate `ui8kit_minijinja` (shipped as files by `ui8kit add`, no crates.io):
  - templates `ui/<brick>/<part>.html`: the Jinja2 emitter's `minijinja` dialect, same bodies as `.html.j2`
    (Jinja2 output byte-identical);
  - `ui8kit.html`: one macro per part `(p={}, children='')`, `{% call ui.<part>(p) %}…{% endcall %}` sets children;
  - Rust helpers (`runtime/rust/`): `register(env)` / `register_helpers(env)`, `ui_*` functions taking `Value`
    (undefined = unset, works under `UndefinedBehavior::SemiStrict`), `attr_html` via `Value::from_safe_string`,
    a `cn_merge` port (`tests/cn-merge.test.ts` checks it against the TS/Go/PHP/Python ports), one `<name>_classes(p)`
    function per part; recipes inlined, templates embedded by `build.rs` from what is installed;
  - requires `minijinja` 2.24+ with `preserve_order`; templates never print a bare bool/none and use no Python methods.
- Tests: `tests/parity.minijinja.test.ts` renders every case with the real engine (HTML auto-escape, SemiStrict) and
  compares it with React SSR, the canonical renderer and Python Jinja2 (0 diffs); attrs parity, doc snippets and
  cn-merge cover 10 targets. CI installs Rust and runs clippy `-D warnings` on the generated crate.
- `specs/primitives.json` `specVersion` 3.6.0 (no primitive or prop change). Docs: `docs/runtimes/minijinja.md`,
  MiniJinja snippets on every primitive page.

## 3.5.0 (2026-11-25)

- **Feature — templ class mode (opt-in):** `uiutils.SetClassMode(uiutils.ClassesSemantic)` turns `uiutils.Cn` into a
  plain join of the non-empty fragments (no tailwind-merge at render time), for apps that pass semantic class names
  with CSS generated in cascade layers (codegen-x `compose.ClassesSemantic`, fastygo/market ADR-0029).
  `uiutils.Compose` (primitives with their own recipe: Icon) keeps merging in both modes. Default
  `uiutils.ClassesUtilities`: output byte-identical; other targets unchanged. Tests: `runtime/go/class_mode_test.go`
  (run by `tests/cn-merge.test.ts`); docs `docs/runtimes/templ.md#class-mode-opt-in`.
- **Tests — Latte 3.1.9:** Latte >= 3.1.9 renders `src=""` for a `data:` URL (and a URL with leading whitespace) in
  `<img src>` by its own URL check. Accepted: the four `<img src>` "kept" fixtures of `tests/parity.attrs.test.ts` use
  https URLs now (same DOM in all 9 targets); docs note in `docs/contract.md` and `docs/runtimes/latte.md`. No output
  change.

- **Generator option — `generate --cn join`** (`GenerateOptions.cn: "merge" | "join"`, default `merge`): the TS
  runtimes' `utils/cn.ts` becomes `runtime/ts-join/cn.ts`, a dependency-free clsx-style join (strings, numbers, arrays,
  `{ class: on }` objects) without tailwind-merge. For builds whose class lists never conflict, such as the wireframe
  catalog of ui8kit/prototypes (which aliases the kit's `utils/cn` to it in its catalog build only). The default output,
  what `@ui8kit/registry` packs and `ui8kit add` installs, is byte-identical (`tests/cn-join.test.ts`). No new
  primitive; no registry change; no release needed for the default.

## 3.4.0 (2026-11-09)

- **Feature — Button semantic ARIA state:** `Pressed` / `Expanded` (React/Solid/Svelte/Vue/WC `pressed` / `expanded`)
  print `aria-pressed` / `aria-expanded` as `"true"` / `"false"`; unset omits the attribute. Same DOM in all 9
  targets (showcase fixtures `toggleOn`, `toggleOff`, `menuExpanded`, `menuCollapsed`, `hrefExpanded`,
  `pressedOverride`, `pressedBlankRaw`). `Pressed` is button mode only. The raw `AriaPressed` / `AriaExpanded` and
  `Attrs` keep working and win when set (non-blank). Covers ui8kit/contract rule 02 (`<Button pressed={on}>`).
- **Feature — tri-state bool props (generator):** `PropDef.nullable` (`pBoolOpt`) + expression `optBoolToString`.
  templ `*bool` (nil = unset, `new(true)`), PHP/Jinja2 default `null` / `none`, Vue `withDefaults(…, { x: undefined })`
  (no Boolean cast to false). `specs/primitives.json` marks such props `"nullable": true`.
- Runtime helpers (additive): TS `optBoolStr`, Go `OptBoolStr`, PHP `Rt::optBoolStr` (Twig `ui8kit_opt_bool_str`),
  Python `opt_bool_str`.
- Server runtimes (templ, Twig, Latte, Jinja2): a computed attribute followed by a passthrough of the same name prints
  once; the passthrough wins when set (as rest does in the JS runtimes and the canonical renderer).
- Separator: unchanged; `<hr>` never gets a redundant `role="separator"` (regression test `tests/aria-state.test.ts`).

## 3.3.0 (2026-10-24, unpublished)

One attribute rule set in all 9 runtimes (docs/contract.md#attributes-precedence-empty-values-urls),
proven by `tests/parity.attrs.test.ts` (32 cases × canonical + 9 real engines, explicit expected HTML).

- **BREAKING (output) — empty values back to the v0.1.0 contract:** a blank optional attribute (`""` or whitespace:
  `id`, `name`, `href`, `src`, `srcset`, `sizes`, `placeholder`, `aria-*`, …) is omitted again, from a named prop or from
  `Attrs`/rest alike, in every runtime. 3.2.x printed `attr=""` (React/Vue/Svelte/Solid/WC always did for rest props;
  Twig, Latte and Jinja2 since 3.2.0). Only `value` stays nullable (`""` renders `value=""`; templ `Value *string`
  unchanged). Undeclared extra attributes (`data-*`) keep an explicit `""`.
  Migration: if you relied on `href=""` (link to the current page) pass `"#"` or the URL; for other attributes `""` and
  absent are equivalent.
- **BREAKING (output) — Link/anchor `href=""`:** omitted in every runtime (templ already did); `<a>` without `href`.
- **Fix — `Attrs` precedence:** a key in `Attrs` (JS: rest props) replaces the primitive's attribute of that name
  everywhere (`class` merges). templ and Jinja2 printed both attributes (`href="/a" href="/b"`, the browser took the
  prop); with an unsafe `Attrs` URL, templ, Latte, Jinja2 (and the canonical renderer) fell back to the prop's `href`
  while React/Svelte/Vue/Solid/WC/Twig omitted it. Now the winning value is checked and an unsafe one omits the
  attribute in all runtimes (no fallback to the prop).
- **Feature — data:image placeholders in `<img src>`:** `data:image/(png|jpeg|gif|webp|avif|svg+xml)` (followed by `;`
  or `,`) is allowed for Image `src` (named or via `Attrs`) in all runtimes; `data:` stays omitted in `href`, `action`,
  `formaction`, … and on every other element; `javascript:` / `vbscript:` everywhere. `srcset` is not URL-checked
  (as before). 3.2.x dropped such `src` values, leaving `<img>` without `src`.
- Runtime helpers (backward compatible): TS `safeUrl(v, dataImage?)`, `safeRest(rest, rule?)`, `dropRestKey`,
  WC `applyRest(el, rest, rule?)`; Go `SafeImgURL`, `HasAttr`, `RestAttrs`; PHP `Rt::imgUrlOrNull`, `Rt::restAttrs`,
  `Rt::attrs($attrs, $rest, $img, $blank)` (Twig `ui8kit_img_url_or_null`); Python `safe_url(v, data_image)`,
  `has_attr`, `attr_html(a, img, blank)`. `SafeAttrs` / `Rt::safeAttrs` stay for existing callers.
- **Change (output) — Select `pr-2`:** the native `<select>` gets a static base class `pr-2` (spacing before the
  dropdown indicator) in all 9 targets; caller `class` merges after it (tailwind-merge: `pr-4` replaces `pr-2`).
- Docs: contract (attribute rules, empty-value history), runtime pages (no attribute deviations left).

Why 3.3.0 and not 3.2.1 / 4.0.0: props, types and template signatures are unchanged (no API break; new helper
parameters are optional) and the empty-value change restores the 3.1 / v0.1.0 contract that 3.2.0 changed without a
flag — but it does change rendered output and adds a feature (data:image), which is more than a patch.

## 3.2.0 (2026-10-24, unpublished)

- **BREAKING (templ):** `Value` of Input, Checkbox, Radio, Switch, Meter, Progress and SelectOption is `*string` (nil = unset, `new("")` = `value=""`).
  Migration: `Value: "x"` -> `Value: new("x")` (Go 1.26+).
- Passthrough attributes are nullable in every runtime: an explicit `""` renders `attr=""` like React; Twig `?? null`,
  Latte `?string $x = null`, Jinja2 `is not none`. **BREAKING for Twig, Latte and Jinja2 (not flagged at release):** they
  omitted `""` before (`id=""`, `href=""`, `srcset=""` now printed). Reverted in 3.3.0 except for `value`. Parity edge cases `empty value` for Input/Checkbox/Radio in all runtimes.
- Solid: an empty class attribute is omitted (Solid SSR printed `class=""`); Textarea SSR prints its value as content, never `value=""` (invalid on `<textarea>`), client sync via a ref effect; parity normalization no longer hides either.
- **Security (servers):** URL attributes (`href`, `src`, `action`, `formaction`, `poster`, `cite`, `background`, `xlink:href`),
  named props and URL keys of `Attrs`/`attrs`, omit `javascript:`, `vbscript:` and `data:` values (case / control chars ignored)
  in Latte, Twig, Jinja2 and templ (templ: no more `about:invalid#TemplFailedSanitizationURL`) and in the canonical renderer;
  non-passthrough URL expressions go through `safeUrl` in the TS runtimes too. Parity edge cases in every server suite.
  **JS runtimes:** passthrough URL props and rest spread in React, Svelte, Vue, Solid and web components go through
  `safeRest` / `applyRest` and omit the same values, so the DOM is identical everywhere (no React placeholder URL).
  Unsafe-URL edge cases compared against React in all 8 runtimes.
- Text: `del` and `ins` are allowed tags (edits, e.g. a compare-at price), in every runtime; parity cases Tag=del/ins.
- Emitters: import pruning treats a spread (`...name`) as a use (a member access `x.name` still is not).
- Twig: docs and a test require `only` on every include (no context leak). Latte: include variable inheritance documented.
- Server cn merge (Go, PHP, Python): `object-fit`, `object-position` and `aspect-*` are conflict groups, as in tailwind-merge
  (`object-cover … object-contain` kept both on the server).
- TS utils / web components: `isDevEnv` without `import.meta` (IIFE/CJS bundles work); dev warnings via `globalThis.__UI8KIT_DEV__`
  or `process.env.NODE_ENV === "development"`.
- Tests: every brick/part/showcase case through html-validate and axe-core (jsdom).
- Docs: Button `href` + `disabled` keeps `href` (+ `aria-disabled`, `tabindex="-1"`), as in v0.1.0.
