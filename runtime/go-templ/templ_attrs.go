package uiutils

import "github.com/a-h/templ"

// templ-only attribute helpers (copied into generated/templ/utils only). Not named *_templ.go: `templ generate`
// deletes orphaned *_templ.go files.

// MergeAttrs merges attribute maps left to right.
func MergeAttrs(parts ...templ.Attributes) templ.Attributes {
	out := templ.Attributes{}
	for _, attrs := range parts {
		for k, v := range attrs {
			out[k] = v
		}
	}
	return out
}

// RestAttrs is the Attrs map as rendered: invalid names (ValidAttrName), unsafe URLs (data:image allowed in <img src>
// when img) and blank optional attributes (blank lists them, lowercase; never value) are dropped.
func RestAttrs(a templ.Attributes, img bool, blank ...string) templ.Attributes {
	out := templ.Attributes{}
	for k, v := range a {
		if KeepAttr(k, v, img, blank...) {
			out[k] = v
		}
	}
	return out
}

// SafeAttrs drops invalid names and URL attributes with an unsafe URL from an Attrs map.
func SafeAttrs(a templ.Attributes) templ.Attributes {
	out := templ.Attributes{}
	for k, v := range a {
		if KeepAttr(k, v, false) {
			out[k] = v
		}
	}
	return out
}
