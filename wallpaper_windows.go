package main

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

// Чтение обоев через IDesktopWallpaper (Windows 8+): свой файл у каждого монитора, слайд-шоу, цвет фона.
// Номера методов: 4 GetWallpaper, 5 GetMonitorDevicePathAt, 6 GetMonitorDevicePathCount,
// 7 GetMonitorRECT, 9 GetBackgroundColor, 11 GetPosition.

var (
	pCoCreateInstance     = lazyDLL("ole32.dll").NewProc("CoCreateInstance")
	clsidDesktopWallpaper = windows.GUID{Data1: 0xC2CF3110, Data2: 0x460E, Data3: 0x4FC1, Data4: [8]byte{0xB9, 0xD0, 0x8A, 0x1C, 0x0C, 0x9C, 0xC4, 0xBD}}
	iidDesktopWallpaper   = windows.GUID{Data1: 0xB92B56A9, Data2: 0x8B55, Data3: 0x4E14, Data4: [8]byte{0x9A, 0x89, 0x01, 0x99, 0xBB, 0xB6, 0xF9, 0x3B}}
)

const wallPollEvery = 30 * time.Second

type wallInfo struct {
	path  string
	fit   string
	color string
	area  rect // монитор, а для «расширения» весь рабочий стол
}

// wall — состояние обоев; поля трогает только поток окна.
var wall struct {
	on, polling bool
	mon         uintptr // монитор, для которого обои прочитаны
	key         string  // что уже отправлено странице
	area        rect
}

func setWall(on bool) {
	wall.on = on
	if !on {
		wall.key = ""
		return
	}
	checkWall()
	if !wall.polling { // слайд-шоу меняет обои без сообщений окну
		wall.polling = true
		go func() {
			for range time.Tick(wallPollEvery) {
				runOnUI(checkWall)
			}
		}()
	}
}

// checkWallSoon — для обработчиков сообщений окна: внутри них Windows запрещает вызовы COM (0x8001010D).
func checkWallSoon() { runOnUI(checkWall) }

// checkWall читает обои под окном и, если они сменились, отправляет их странице.
func checkWall() {
	if !wall.on || app.cr == nil || !app.ready {
		return
	}
	mon, _, _ := pMonitorFromWindow.Call(app.hwnd, monitorNearest)
	w, ok := readWall(mon)
	if !ok {
		return // остаются прежние обои, следующая проверка через полминуты
	}
	wall.mon = mon
	stamp := ""
	if st, err := os.Stat(w.path); w.path != "" && err == nil {
		stamp = fmt.Sprint(st.ModTime().UnixNano(), st.Size())
	} else if w.path != "" { // исходный файл удалён: у Windows осталась своя копия
		w.path = filepath.Join(os.Getenv("APPDATA"), `Microsoft\Windows\Themes\TranscodedWallpaper`)
	}
	wall.area = w.area
	sendWallPlace()
	key := fmt.Sprint(w, stamp)
	if key == wall.key {
		return
	}
	wall.key = key
	go func() {
		var parts []string
		if st, err := os.Stat(w.path); err == nil && st.Size() <= maxWallpaper {
			if b, err := os.ReadFile(w.path); err == nil {
				parts = wallChunks(b)
			}
		}
		runOnUI(func() {
			if wall.key != key || app.cr == nil {
				return
			}
			app.cr.Eval(`window.__wall("begin")`)
			for _, p := range parts {
				app.cr.Eval(`window.__wall("part","` + p + `")`)
			}
			o, _ := json.Marshal(map[string]string{"fit": w.fit, "color": w.color})
			app.cr.Eval(`window.__wall("end",` + string(o) + `)`)
		})
	}()
}

// sendWallPlace сообщает странице, где окно на обоях (физические пиксели).
func sendWallPlace() {
	if !wall.on || app.cr == nil || !app.ready {
		return
	}
	if mon, _, _ := pMonitorFromWindow.Call(app.hwnd, monitorNearest); mon != wall.mon {
		checkWallSoon() // переехали на другой монитор: там свои обои
		return
	}
	r, a := windowRect(app.hwnd), wall.area
	app.cr.Eval(fmt.Sprintf("window.__wallAt(%d,%d,%d,%d)", r.L-a.L, r.T-a.T, a.R-a.L, a.B-a.T))
}

func readWall(mon uintptr) (wallInfo, bool) {
	mi := monitorInfo{size: uint32(unsafe.Sizeof(monitorInfo{}))}
	pGetMonitorInfo.Call(mon, uintptr(unsafe.Pointer(&mi)))
	w := wallInfo{fit: "fill", area: mi.monitor}
	var dw *rtObj
	r, _, _ := pCoCreateInstance.Call(uintptr(unsafe.Pointer(&clsidDesktopWallpaper)), 0, 4, // CLSCTX_LOCAL_SERVER
		uintptr(unsafe.Pointer(&iidDesktopWallpaper)), uintptr(unsafe.Pointer(&dw)))
	if int32(r) < 0 || dw == nil {
		logf("wallpaper: hr 0x%08X", uint32(r))
		return w, false
	}
	defer dw.release()

	var pos int32
	if dw.call(11, uintptr(unsafe.Pointer(&pos))) == nil {
		w.fit = wallFit(pos)
	}
	var col uint32 // COLORREF: 00BBGGRR
	if dw.call(9, uintptr(unsafe.Pointer(&col))) == nil {
		w.color = accentHex(col)
	}
	var n uint32
	_ = dw.call(6, uintptr(unsafe.Pointer(&n)))
	all := rect{}
	for i := uint32(0); i < n; i++ {
		var id *uint16
		if dw.call(5, uintptr(i), uintptr(unsafe.Pointer(&id))) != nil || id == nil {
			continue
		}
		var mr rect
		if dw.call(7, uintptr(unsafe.Pointer(id)), uintptr(unsafe.Pointer(&mr))) == nil && mr.R > mr.L { // отключённые мониторы пустые
			if all.R == all.L {
				all = mr
			}
			all = rect{min(all.L, mr.L), min(all.T, mr.T), max(all.R, mr.R), max(all.B, mr.B)}
			if mr == w.area {
				var p *uint16
				if dw.call(4, uintptr(unsafe.Pointer(id)), uintptr(unsafe.Pointer(&p))) == nil && p != nil {
					w.path = windows.UTF16PtrToString(p)
					windows.CoTaskMemFree(unsafe.Pointer(p))
				}
			}
		}
		windows.CoTaskMemFree(unsafe.Pointer(id))
	}
	if w.fit == "span" && all.R > all.L {
		w.area = all
	}
	return w, true
}
