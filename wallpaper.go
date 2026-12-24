package main

import "encoding/base64"

// Обои для темы «Жидкое стекло»: страница преломляет в карточках ту часть обоев, что лежит под окном.
// Картинка нужна странице целиком один раз, дальше уходит только место окна.

const (
	maxWallpaper  = 64 << 20
	wallChunkSize = 768 << 10 // кратно трём: куски base64 склеиваются без хвостов
)

// Как Windows кладёт обои на экран (DESKTOP_WALLPAPER_POSITION).
var wallFits = []string{"center", "tile", "stretch", "fit", "fill", "span"}

func wallFit(pos int32) string {
	if pos < 0 || int(pos) >= len(wallFits) {
		return "fill"
	}
	return wallFits[pos]
}

// wallChunks режет картинку на куски base64: одна строка на десятки мегабайт для Eval велика.
func wallChunks(b []byte) []string {
	var out []string
	for len(b) > 0 {
		n := min(len(b), wallChunkSize)
		out = append(out, base64.StdEncoding.EncodeToString(b[:n]))
		b = b[n:]
	}
	return out
}
