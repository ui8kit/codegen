# MiniJinja (Rust)

The `minijinja` target is the Jinja2 output in the dialect both engines share, with `.html` templates and a Rust
helper crate instead of the Python package. It works in plain [MiniJinja](https://docs.rs/minijinja) 2.24+ and in
[Laravel Rust](https://laravel.com/rust) (whose views are MiniJinja `.html` files).

## Install

```bash
npx ui8kit@3 init --yes --framework minijinja --dir crates/ui8kit && npx ui8kit@3 add --all
```

The kit is a local crate `ui8kit_minijinja` (no crates.io package): add it to your `Cargo.toml` as a path dependency.

```toml
[dependencies]
ui8kit_minijinja = { path = "crates/ui8kit" }
```

```rust
let mut env = minijinja::Environment::new();
ui8kit_minijinja::register(&mut env); // ui_* helpers, <name>_classes(p), the installed templates
let html = env.get_template("ui/button/button.html")?.render(minijinja::context! {
    p => minijinja::context! { AriaLabel => "Save" },
    children => minijinja::Value::from_safe_string(icon_html),
})?;
```

Laravel Rust: `app.views().minijinja(ui8kit_minijinja::register);` in a service provider. The templates are added to
the environment by name, so any view can import them.

Layout of the crate: `Cargo.toml`, `build.rs`, `src/` (`lib.rs`, `runtime.rs`, `cn_merge.rs`, generated `classes.rs`
and `recipes.rs`), `ui/<brick>/<part-kebab>.html` (one template per part) and `ui8kit.html` (macros). `build.rs`
embeds the templates that are present, so a crate with only `ui8kit add button` compiles; `ui8kit add` of another
part triggers a rebuild. A macro of a part that is not installed fails only when it is called (template not found).

Layered registries (compositions and blocks on top of the kit, e.g. registry.buildy.tw) install into the same crate
root (3.6.1+):

- every `*.html` under the crate root (not `src/`, `target/`, `parity/`, hidden folders) is embedded by its path, e.g.
  `compose/button.html`, `blocks/hero.html`;
- every `*.json` likewise, read with `ui8kit_minijinja::asset("blocks/presets/x.json")`;
- every `src/ext/<name>/mod.rs` is compiled in as a module; its `pub fn register(env: &mut Environment<'_>)` is called
  by `register` after the kit helpers (the layer's own functions).

A template in a new top-level folder is picked up at the next change of a watched file (or `touch build.rs`).

In a Cargo workspace the crate under the workspace directory becomes a member automatically; it keeps its own
`edition = "2021"` and needs only `minijinja` and `serde_json` (both already in a Laravel Rust app).

## Props and children

- Macros (recommended): `{% import "ui8kit.html" as ui %}`, then `{{ ui.button({'Variant': 'outline'}, children=html) }}`
  or `{% call ui.button({'AriaLabel': 'Save'}) %}<svg>…</svg>{% endcall %}`. One macro per part, snake case
  (`ui.select_option`), signature `(p={}, children='')` (MiniJinja macros have no `kwargs`).
- Low level: `{% with p = {...}, children = html %}{% include 'ui/box/box.html' %}{% endwith %}`.
- `p` holds canonical PascalCase props (`{'Tag': 'section', 'Class': '…'}`); extra attributes go in `p['Attrs']`
  (printed last; a key in `Attrs` replaces the attribute the primitive would print).
- Children: printed with `|safe` — trusted HTML only. The body of `{% call %}` is a normal template block, so values
  printed inside it are escaped; never pass raw user input as the `children` string (XSS).

## Engine settings

- HTML auto-escape for `.html` (MiniJinja's default callback; Laravel Rust always escapes HTML views).
- Any undefined behavior works, including `SemiStrict` (Laravel Rust) and `Strict`: helpers take `Value`, so
  `p['Missing']` is just "unset".
- `preserve_order` (required by the crate) keeps `Attrs` in the caller's order.
- The templates never print a bare bool or none (MiniJinja prints `true`/`none`, Laravel Rust `true`/empty) and use
  no Python methods.

## Deviations from React

- None — empty values, `Attrs` precedence and URL checks are identical in every target (see [contract](../contract.md#attributes-precedence-empty-values-urls)).
  `tests/parity.minijinja.test.ts` renders every case with the real engine and compares it with React, the canonical
  renderer and Python Jinja2.
- No `asChild`.

## Helpers

Function `<name>_classes(p)` per part with a class contract: `{{ button_classes({'Class': 'px-4'}) }}`.

See also: [contract](../contract.md) · [docs index](../README.md) · primitive pages in [primitives/](../primitives/).
