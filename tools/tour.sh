#!/bin/sh
# Walks the app on the emulator and screenshots each screen.
# usage: sh tools/tour.sh [outdir]
set -x
OUT=${1:-shots}
mkdir -p "$OUT"

adb shell appops set com.mymemory.app MANAGE_EXTERNAL_STORAGE allow
adb shell "mkdir -p /sdcard/DCIM/Camera /sdcard/Documents /sdcard/Download"
adb shell "echo photo1 > /sdcard/DCIM/Camera/IMG_0001.jpg"
adb shell "echo photo2 > /sdcard/DCIM/Camera/IMG_0002.jpg"
adb shell "head -c 400000 /dev/urandom > /sdcard/Download/big_video.mp4"
adb shell "echo doc > /sdcard/Documents/report.txt"
adb shell "cp /sdcard/Documents/report.txt /sdcard/Documents/report_copy.txt"
adb shell wm size
adb shell wm density
adb shell am force-stop com.mymemory.app
adb shell am start -n com.mymemory.app/.MainActivity
sleep 10

shot() { adb exec-out screencap -p > "$OUT/$1"; }

dumpui() { adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; adb shell cat /sdcard/ui.xml > /tmp/ui.xml; }

# tap a node by its text / aria-label; returns non-zero when nothing matched
tap() {
  dumpui
  B=$(python3 tools/tap_text.py "$1" "${2:-0}" 2>&1 | tee /tmp/tapout.txt | tail -1)
  echo "TAP '$1' -> '$B'"
  echo "$B" | grep -Eq '^[0-9]+ [0-9]+$' || return 1
  adb shell input tap $B
  sleep 3
  return 0
}

# tap by fraction of the screen, used when the webview exposes no node
tapxy() {
  SZ=$(adb shell wm size | sed 's/.*: //')
  W=$(echo "$SZ" | cut -dx -f1); H=$(echo "$SZ" | cut -dx -f2)
  X=$(python3 -c "print(int($W*$1))"); Y=$(python3 -c "print(int($H*$2))")
  echo "TAPXY $1 $2 -> $X $Y"
  adb shell input tap $X $Y
  sleep 3
}

shot 01-home.png
tap "النسخ الاحتياطي" || tapxy 0.125 0.885
shot 02-backup.png
tap "نسخ احتياطي" || true
shot 03-backup-sheet.png
tap "إلغاء" || tapxy 0.5 0.06
tap "الإعدادات" || true
shot 04-settings.png
tap "تنظيف المساحة" || true
sleep 5
shot 05-clean.png
tap "الإعدادات" || true
tap "سجّل بصمتك" || true
sleep 4
shot 06-biometric-settings.png
adb shell input keyevent 4
sleep 2
shot 07-settings-back.png
tap "الرئيسية" || tapxy 0.875 0.885
shot 08-home-again.png

adb logcat -d | grep -iE "chromium|WebView|MyMemory|AndroidRuntime" | tail -60 > "$OUT/logcat.txt"
ls -la "$OUT"
