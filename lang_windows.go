package main

import (
	"os"
	"os/exec"

	"golang.org/x/sys/windows"
)

var pGetUILanguage = windows.NewLazySystemDLL("kernel32.dll").NewProc("GetUserDefaultUILanguage")

// instanceMutex держит «один экземпляр»; перед перезапуском его надо отпустить.
var instanceMutex windows.Handle

func systemEnglish(setting string) bool {
	id, _, _ := pGetUILanguage.Call()
	return pickEnglish(setting, uint16(id))
}

// setLang меняет язык. Страницы, меню и окна собраны при запуске, поэтому виджет перезапускается.
func setLang(v string) {
	if v != "ru" && v != "en" {
		v = ""
	}
	app.settings.Lang = v
	app.settings.save()
	if systemEnglish(v) == langEN {
		sendSys()
		return
	}
	exe, err := os.Executable()
	if err != nil {
		return
	}
	windows.CloseHandle(instanceMutex)
	c := exec.Command(exe, os.Args[1:]...)
	if err := c.Start(); err != nil {
		logf("lang: %v", err)
		singleInstance()
		return
	}
	pDestroyWindow.Call(app.hwnd)
}
