package main

import (
	"bytes"
	"encoding/base64"
	"strings"
	"testing"
)

func TestWallFit(t *testing.T) {
	for pos, want := range map[int32]string{0: "center", 3: "fit", 4: "fill", 5: "span", -1: "fill", 9: "fill"} {
		if got := wallFit(pos); got != want {
			t.Errorf("wallFit(%d) = %s, нужно %s", pos, got, want)
		}
	}
}

func TestWallChunks(t *testing.T) {
	if len(wallChunks(nil)) != 0 {
		t.Error("пустая картинка не даёт кусков")
	}
	src := bytes.Repeat([]byte{1, 2, 3, 4, 5}, wallChunkSize/4)
	parts := wallChunks(src)
	if len(parts) != 2 {
		t.Fatalf("кусков %d, нужно 2", len(parts))
	}
	got, err := base64.StdEncoding.DecodeString(strings.Join(parts, ""))
	if err != nil || !bytes.Equal(got, src) {
		t.Error("куски не складываются в исходную картинку")
	}
}
