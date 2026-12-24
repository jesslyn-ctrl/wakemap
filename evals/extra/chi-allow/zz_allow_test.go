package chi

import (
	"net/http"
	"net/http/httptest"
	"sort"
	"strings"
	"testing"
)

// The project's own test expects a fixed order from a Go map, so it fails at random.
func TestAllowHeaderAnyOrder(t *testing.T) {
	h := func(w http.ResponseWriter, r *http.Request) {}
	for path, want := range map[string]string{"/hi": "GET HEAD", "/users/1": "POST", "/sub/x": "PUT"} {
		// A new router each time: the real change lets methods from one request leak into the next.
		r := NewRouter()
		r.Get("/hi", h)
		r.Head("/hi", h)
		r.Post("/users/{id}", h)
		r.Route("/sub", func(r Router) { r.Put("/x", h) })
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest("DELETE", path, nil))
		got := append([]string{}, w.Result().Header.Values("Allow")...)
		sort.Strings(got)
		if w.Code != 405 || strings.Join(got, " ") != want {
			t.Errorf("%s: %d, Allow %v, want %s", path, w.Code, got, want)
		}
	}
}
