#!/bin/sh
set -x
mkdir -p shots
adb shell appops set com.mymemory.app MANAGE_EXTERNAL_STORAGE allow
adb shell "mkdir -p /sdcard/DCIM/Camera /sdcard/Documents /sdcard/Download"
adb shell "echo photo1 > /sdcard/DCIM/Camera/IMG_0001.jpg"
adb shell "echo photo2 > /sdcard/DCIM/Camera/IMG_0002.jpg"
adb shell "head -c 400000 /dev/urandom > /sdcard/Download/big_video.mp4"
adb shell "echo doc > /sdcard/Documents/report.txt"
adb shell "cp /sdcard/Documents/report.txt /sdcard/Documents/report_copy.txt"
adb shell am start -n com.mymemory.app/.MainActivity
sleep 9
adb exec-out screencap -p > shots/01-home-320.png

tap() {  # tap <text> <dy>
  adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
  adb shell cat /sdcard/ui.xml > /tmp/ui.xml
  B=$(python3 tools/tap_text.py "$1" "$2")
  echo "tap $1 dy=$2 -> $B"
  [ -n "$B" ] && adb shell input tap $B
  sleep 3
}
shot() { adb exec-out screencap -p > "shots/$1"; }

tap "النسخ الاحتياطي" -14
shot 02-backup.png
tap "نسخ احتياطي" -14
shot 03-backup-sheet.png
tap "إلغاء" -14
tap "الإعدادات" -14
shot 04-settings.png
tap "الملفات الكبيرة" -14
sleep 5
shot 05-clean.png

# his phone is a Galaxy S25: check the layout at 412dp too
adb shell am force-stop com.mymemory.app
adb shell wm size 412x915
adb shell wm density 420
sleep 4
adb shell am start -n com.mymemory.app/.MainActivity
sleep 18
shot 06-home-412.png
tap "النسخ الاحتياطي" -14
shot 07-backup-412.png
ls -la shots
