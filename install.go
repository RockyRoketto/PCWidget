package main

import (
	"path/filepath"
	"strings"
)

const (
	appDirName = "PCWidget"
	exeName    = "widget.exe"
)

// installDir — каталог установки внутри programFiles. Писать туда может только админ,
// поэтому задача планировщика с наивысшими правами не запускает подменяемый файл.
func installDir(programFiles string) string { return filepath.Join(programFiles, appDirName) }

// isInstalled: exe лежит в каталоге установки (имя файла не важно, регистр пути не важен).
func isInstalled(exe, programFiles string) bool {
	if programFiles == "" {
		return false
	}
	return strings.EqualFold(filepath.Clean(filepath.Dir(exe)), filepath.Clean(installDir(programFiles)))
}

// startMenuLink — ярлык в меню «Пуск» для всех пользователей.
func startMenuLink(programData string) string {
	return filepath.Join(programData, "Microsoft", "Windows", "Start Menu", "Programs", "PC Widget.lnk")
}

// shortcutScript — команда PowerShell, создающая ярлык. В одинарных кавычках всё буквально,
// кроме самой кавычки: её удваиваем. Значок всегда берётся из самого виджета.
func shortcutScript(link, exe, target, args string) string {
	q := func(s string) string { return "'" + strings.ReplaceAll(s, "'", "''") + "'" }
	return "$s=(New-Object -ComObject WScript.Shell).CreateShortcut(" + q(link) + ");" +
		"$s.TargetPath=" + q(target) + ";$s.Arguments=" + q(args) + ";$s.IconLocation=" + q(exe+",0") + ";" +
		// 7 — свёрнутое окно: у schtasks иначе мелькнёт консоль.
		"$s.WindowStyle=7;$s.Description='PC Widget';$s.Save()"
}

// shortcutTarget — что запускает значок. Политика «повышать права только подписанным» не даёт открыть
// неподписанный exe щелчком («Сервер возвратил ссылку»), а задачу планировщика она не проверяет.
func shortcutTarget(exe, systemRoot string, signedOnly bool) (target, args string) {
	if !signedOnly {
		return exe, ""
	}
	return filepath.Join(systemRoot, "System32", "schtasks.exe"), "/Run /TN " + taskName
}

// shouldAutoInstall: запущенный не из папки установки exe ставит себя сам.
// --portable и отладка (PCWIDGET_DEBUG) запускают его на месте.
func shouldAutoInstall(args []string, installed, debug bool) bool {
	for _, a := range args {
		if strings.EqualFold(a, "--portable") {
			return false
		}
	}
	return !installed && !debug
}

// cliMode разбирает аргументы командной строки: "", "install" или "uninstall".
func cliMode(args []string) string {
	for _, a := range args {
		switch strings.ToLower(a) {
		case "--install":
			return "install"
		case "--uninstall":
			return "uninstall"
		}
	}
	return ""
}
