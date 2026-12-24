package main

import (
	"strings"
	"testing"
)

func TestIsInstalled(t *testing.T) {
	pf := `C:\Program Files`
	cases := []struct {
		exe  string
		want bool
	}{
		{`C:\Program Files\PCWidget\widget.exe`, true},
		{`c:\program files\pcwidget\Widget.exe`, true},
		{`C:\Program Files\PCWidget\sub\widget.exe`, false},
		{`D:\Projects\x\dist\widget.exe`, false},
		{`C:\Program Files\Other\widget.exe`, false},
	}
	for _, c := range cases {
		if got := isInstalled(c.exe, pf); got != c.want {
			t.Errorf("isInstalled(%q) = %v", c.exe, got)
		}
	}
	if isInstalled(`C:\a\widget.exe`, "") {
		t.Error("без ProgramFiles установленным быть нельзя")
	}
}

func TestShortcutTarget(t *testing.T) {
	exe := `C:\Program Files\PCWidget\widget.exe`
	if target, args := shortcutTarget(exe, `C:\Windows`, false); target != exe || args != "" {
		t.Errorf("обычный ярлык: %s %s", target, args)
	}
	target, args := shortcutTarget(exe, `C:\Windows`, true)
	if target != `C:\Windows\System32\schtasks.exe` || args != "/Run /TN PCWidget" {
		t.Errorf("ярлык через задачу: %s %s", target, args)
	}
}

func TestCliMode(t *testing.T) {
	if cliMode([]string{"--install"}) != "install" || cliMode([]string{"x", "--UNINSTALL"}) != "uninstall" || cliMode(nil) != "" {
		t.Error("cliMode разбирает аргументы неверно")
	}
}

func TestShortcutScript(t *testing.T) {
	exe := `C:\Program Files\PCWidget\widget.exe`
	s := shortcutScript(`C:\a\it's.lnk`, exe, exe, "")
	if !strings.Contains(s, `CreateShortcut('C:\a\it''s.lnk')`) || !strings.Contains(s, `$s.TargetPath='C:\Program Files\PCWidget\widget.exe'`) {
		t.Errorf("команда ярлыка: %s", s)
	}
}
