package main

import (
	"regexp"
	"strings"
	"sync"
)

// Два языка. Исходный текст в коде русский; английский берётся из assets/lang/en.tsv
// (строка: русский <TAB> английский, переносы записаны как \n). Страницы переводятся при сборке:
// заменяется целиком строковый литерал или текст тега, поэтому ключ — их содержимое как в исходнике.

var langEN bool // выставляется один раз при запуске

// pickEnglish: выбор из настроек ("ru", "en") или по языку интерфейса Windows (пусто).
func pickEnglish(setting string, uiLang uint16) bool {
	switch setting {
	case "ru":
		return false
	case "en":
		return true
	}
	return uiLang&0x3ff != 0x19 // LANG_RUSSIAN
}

var dictEN = sync.OnceValue(func() map[string]string {
	b, err := assetsFS.ReadFile("assets/lang/en.tsv")
	if err != nil {
		return nil
	}
	m := map[string]string{}
	for _, line := range strings.Split(strings.ReplaceAll(string(b), "\r\n", "\n"), "\n") {
		if k, v, ok := strings.Cut(line, "\t"); ok {
			m[k] = v
		}
	}
	return m
})

// tr переводит строку из Go-кода; нет в словаре — остаётся как есть.
func tr(s string) string {
	if !langEN {
		return s
	}
	if v, ok := dictEN()[strings.ReplaceAll(s, "\n", `\n`)]; ok {
		return strings.ReplaceAll(v, `\n`, "\n")
	}
	return s
}

// pageToken: комментарий, строковый литерал или текст между тегами.
var pageToken = regexp.MustCompile("(?s:/\\*.*?\\*/|<!--.*?-->)|//[^\n]*|\"(?:\\\\.|[^\"\\\\\n])*\"|'(?:\\\\.|[^'\\\\\n])*'|`[^`]*`|>[^<>{}'\"`\n;=]+<")

// localizePage переводит собранную страницу и сообщает скриптам язык (var EN).
func localizePage(page string) string {
	if !langEN {
		return page
	}
	d := dictEN()
	page = pageToken.ReplaceAllStringFunc(page, func(t string) string {
		if t[0] == '/' || strings.HasPrefix(t, "<!--") {
			return t
		}
		if v, ok := d[t[1:len(t)-1]]; ok {
			return t[:1] + v + t[len(t)-1:]
		}
		return t
	})
	page = strings.ReplaceAll(page, "var EN = false;", "var EN = true;")
	return strings.ReplaceAll(page, "'ru-RU'", "'en-GB'")
}

// trAll переводит список подписей меню.
func trAll(list []string) []string {
	out := make([]string, len(list))
	for i, s := range list {
		out[i] = tr(s)
	}
	return out
}

// weatherLang: на каком языке просить названия городов.
func weatherLang() string {
	if langEN {
		return "en"
	}
	return "ru"
}
