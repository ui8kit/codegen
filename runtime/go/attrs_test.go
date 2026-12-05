package uiutils

import "testing"

func TestValidAttrName(t *testing.T) {
	for name, want := range map[string]bool{
		"data-x": true, "aria-label": true, "@click": true, "x-on:click": true, ":class": true, "hx-get": true, "1": true,
		"": false, "x y": false, "x\ty": false, "a=b": false, `a"b`: false, "a'b": false, "a<b": false, "a>b": false, "a/b": false,
		"x onmouseover=alert(1) y": false, "a\x00b": false, "a\x7fb": false,
	} {
		if got := ValidAttrName(name); got != want {
			t.Errorf("ValidAttrName(%q) = %v, want %v", name, got, want)
		}
	}
}

func TestKeepAttr(t *testing.T) {
	if KeepAttr("x onmouseover=alert(1) y", "v", false) {
		t.Fatal("an invalid name must be dropped")
	}
	if !KeepAttr("data-x", "", false) {
		t.Fatal("an undeclared blank attribute is kept")
	}
	if KeepAttr("aria-describedby", " ", false, "aria-describedby") {
		t.Fatal("a blank optional attribute is dropped")
	}
	if KeepAttr("HREF", "javascript:x", false) || !KeepAttr("href", "/ok", false) {
		t.Fatal("unsafe URL dropped, safe URL kept")
	}
	if !KeepAttr("src", "data:image/png;base64,AA", true) || KeepAttr("src", "data:image/png;base64,AA", false) {
		t.Fatal("data:image only in <img src>")
	}
}
