package main

import (
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

var cyrillic = regexp.MustCompile(`\p{Cyrillic}`)

func TestEnglishPagesComplete(t *testing.T) {
	langEN = true
	defer func() { langEN = false }()
	pages := map[string]func() (string, error){
		"main": buildPage, "popup": buildPopupPage, "settings": buildSettingsPage,
		"overlay": buildOverlayPage, "report": buildReportPage, "hist": buildHistPage,
	}
	// Названия самого языка и ветки для русского (выбираются по EN) остаются по-русски.
	allowed := []string{"'Русский'", "Язык / Language", "-я</b> неделя", "-й</b> день года"}
	for name, build := range pages {
		page, err := build()
		if err != nil {
			t.Fatal(name, err)
		}
		for _, tok := range pageToken.FindAllString(page, -1) {
			if tok[0] == '/' || strings.HasPrefix(tok, "<!--") || !cyrillic.MatchString(tok) {
				continue
			}
			ok := false
			for _, a := range allowed {
				ok = ok || strings.Contains(tok, a)
			}
			if !ok {
				t.Errorf("%s: нет перевода: %s", name, tok)
			}
		}
	}
}

// Каждый литерал внутри tr("...") должен быть в словаре.
func TestEnglishGoStrings(t *testing.T) {
	call := regexp.MustCompile(`\btr\("((?:\\.|[^"\\])*)"\)`)
	for _, f := range goSources(t) {
		for _, m := range call.FindAllStringSubmatch(f, -1) {
			if _, ok := dictEN()[m[1]]; !ok && cyrillic.MatchString(m[1]) {
				t.Errorf("нет перевода: %s", m[1])
			}
		}
	}
	lists := append(append([]string{}, themeText...), modeText...)
	for _, s := range lists {
		if _, ok := dictEN()[s]; !ok {
			t.Errorf("нет перевода: %s", s)
		}
	}
}

func TestPickEnglish(t *testing.T) {
	if pickEnglish("", 0x419) || !pickEnglish("", 0x409) || pickEnglish("ru", 0x409) || !pickEnglish("en", 0x419) {
		t.Error("неверный выбор языка")
	}
}

func goSources(t *testing.T) []string {
	names, err := filepath.Glob("*.go")
	if err != nil {
		t.Fatal(err)
	}
	var out []string
	for _, n := range names {
		b, err := os.ReadFile(n)
		if err != nil {
			t.Fatal(err)
		}
		out = append(out, string(b))
	}
	return out
}
