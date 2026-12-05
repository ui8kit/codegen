# Go html/template

Stdlib only (`html/template`, Go 1.26+): no templ, no code generation step in the app. Built for
[Laravel Go](https://github.com/laravel/go) (`go.laravel.com`) views and for any `html/template` app.

## Install

```bash
npx ui8kit@3 init --yes --framework htmltemplate --dir internal/ui8kit && npx ui8kit@3 add button   # ui8kit >= 3.7
go build ./...
```

`--framework htmltemplate` is explicit only: a Go project is detected as templ, so pass the flag.

One Go package `ui` (`{dir}/ui`): per brick a `<brick>.go` (typed props, classes, methods, `init()` registration)
and the templates `ui/<brick>/<part>.html`, embedded with `//go:embed` — nothing to copy to the app's views.
Helpers in `{dir}/utils` (import rewritten to `<module>/<dir>/utils` when `go.mod` exists). In this repo the
module is `github.com/ui8kit/codegen/generated/htmltemplate`.

## Use

In a template (any `html/template` set parsed with `ui.Funcs()`):

```gotemplate
{{ ui8kit_render "button" (ui8kit_dict "Variant" "outline" "Href" .URL "Children" "Save") }}
{{ ui8kit_render "box" (ui8kit_dict "Children" (ui8kit_render "text" (ui8kit_dict "Tag" "h2" "Children" .Title))) }}
<div class="{{ ui8kit_classes "button" (ui8kit_dict "Size" "sm") }}" {{ ui8kit_attrs .Extra }}>…</div>
```

From Go: `html, err := ui.Button(ui.ButtonProps{Variant: "outline", Children: "Save"})` or `ui.Render("button", map[string]any{…})`.

Template functions (`ui.Funcs()`):

| Function | Returns | |
| --- | --- | --- |
| `ui8kit_render "name" props` | `template.HTML` | renders an installed part (render names are snake case: `select_option`) |
| `ui8kit_classes "name" props` | `string` | the part's classes without rendering it (no asChild) |
| `ui8kit_attrs map` | `template.HTMLAttr` | an attribute map as markup (same checks as `Attrs`) |
| `ui8kit_dict k v …` / `ui8kit_list x …` | `map[string]any` / `[]any` | props literals (Options, Items) |
| `ui8kit_cn class …` | `string` | Tailwind-aware class merge (`uiutils.Cn`) |

### Laravel Go

Views are collected from `.html` files and named `ns::a.b`; the kit needs no views of its own, only the funcs
(`bootstrap/app.go`):

```go
laravel.Options{
	// …
	ViewFuncs: func(ctx context.Context) template.FuncMap { return ui.Funcs() },
}
```

In a package: `r.ViewFuncs(func(ctx context.Context) template.FuncMap { return ui.Funcs() })` in `Register`.

`{{ ui8kit_render "button" (ui8kit_dict "Children" "Go") }}` then works in every view; Laravel's own `render`,
`merge` and `csrfField` keep working (`merge` sorts keys and applies Laravel's filters; prefer `Attrs`).

## Props and children

- Props are canonical PascalCase keys (`Class`, `AriaLabel`, `For`), matched exactly, then case-insensitively.
  Typed structs `ui.<Part>Props` exist for Go callers; `Value` is `*string`, tri-state booleans `*bool`.
- **Children** are `template.HTML`: the output of another `ui8kit_render` (or of Laravel's `render`) stays markup;
  a plain string is escaped (`uiutils.ChildrenOf`). Never convert user input to `template.HTML`.
- Extra attributes: `Attrs` (`map[string]any`; `true` = bare attribute, `false`/`nil` = omitted).

## Security

- The templates only print the results of methods of their props (`{{$.X3}}`): html/template escapes every value by
  context. The generated code never builds `template.HTML`, `template.HTMLAttr`, `template.JS` or `template.CSS`
  from data; the only trusted values are `ui8kit_render` output (contextually escaped) and `ui8kit_attrs`/`Attrs`
  (names checked by `uiutils.ValidAttrName`, values HTML-escaped, URLs checked).
- URLs are checked in Go first (`uiutils.SafeURL`, `uiutils.SafeImgURL`: `javascript:`, `vbscript:`, `data:` are
  omitted, `data:image/(png|jpeg|gif|webp|avif|svg+xml)` allowed in `<img src>`) and then typed `template.URL`, so
  `tel:`, `mailto:`, `sms:` and image placeholders are not replaced with `#ZgotmplZ`. `srcset` is `template.Srcset`.
- Dynamic tags are a `{{if eq …}}` branch per allowed tag with the fallback tag, never `<{{.Tag}}>`.
- An invalid `Attrs` key (whitespace, quotes, `<>/=`, control characters) is dropped, never escaped into markup.

## Deviations from React

- **URL encoding**: html/template percent-normalizes URL attribute values, also typed `template.URL`:
  `/a b?x=ü` renders `href="/a%20b?x=%c3%bc"`, `(` `)` `'` `"` are encoded too (React and templ print them as
  given). `Attrs` URLs are normalized the same way, so both paths agree. The parity suites apply this normalization
  to the expected DOM; it is the only difference. `+` prints as `&#43;` (same DOM).
- **Empty value**: blank strings omit the attribute, as in every target; `Value: new("")` renders `value=""`.
- **Attrs win**: a key in `Attrs` replaces the attribute the primitive would print; `class` is the exception.
- HTML comments in templates are stripped by html/template; no `asChild` / Slot.

## Parity

`tests/parity.htmltemplate.test.ts` executes the real engine (`go run ./cmd/parity` in `generated/htmltemplate`)
for every part, fixture, enum value and boolean, and compares with React SSR and the canonical renderer;
`tests/parity.attrs.test.ts` covers the attribute rules in all 11 runtimes and `tests/docs.test.ts` executes the
documented snippets.

See also: [contract](../contract.md) · [templ](templ.md) · [docs index](../README.md) · primitive pages in [primitives/](../primitives/).
