package uiutils

import (
	"html/template"
	"strings"
	"testing"
)

func TestAttrsHTML(t *testing.T) {
	got := string(AttrsHTML(map[string]any{
		"x onmouseover=alert(1) y": "v",
		"data-ok":                  `a"b<c>`,
		"href":                     "/a b",
		"hidden":                   true,
		"title":                    false,
		"rel":                      nil,
		"src":                      "javascript:alert(1)",
	}, false))
	want := ` data-ok="a&#34;b&lt;c&gt;" hidden href="/a%20b"`
	if got != want {
		t.Fatalf("AttrsHTML = %q, want %q", got, want)
	}
}

func TestChildrenOf(t *testing.T) {
	if got := ChildrenOf(template.HTML("<b>x</b>")); got != "<b>x</b>" {
		t.Fatalf("template.HTML children changed: %q", got)
	}
	if got := ChildrenOf("<b>x</b>"); strings.Contains(string(got), "<b>") {
		t.Fatalf("plain string children not escaped: %q", got)
	}
}

func TestFuncsRender(t *testing.T) {
	tmpl := template.Must(template.New("t").Funcs(Funcs()).Parse(`<p {{ui8kit_attrs (ui8kit_dict "data-x" "1" "a b" "2")}}>{{ui8kit_cn "p-2" "p-4"}}</p>`))
	var b strings.Builder
	if err := tmpl.Execute(&b, nil); err != nil {
		t.Fatal(err)
	}
	if got := b.String(); got != `<p  data-x="1">p-4</p>` {
		t.Fatalf("got %q", got)
	}
	if _, err := Render("no-such-part", nil); err == nil {
		t.Fatal("unknown part must be an error")
	}
}
