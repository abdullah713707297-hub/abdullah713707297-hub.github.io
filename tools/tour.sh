#!/bin/sh
set -x
mkdir -p shots
adb shell appops set com.mymemory.app MANAGE_EXTERNAL_STORAGE allow
adb shell "mkdir -p /sdcard/DCIM/Camera /sdcard/Documents /sdcard/Download"
adb shell "echo photo1 > /sdcard/DCIM/Camera/IMG_0001.jpg"
adb shell "echo photo2 > /sdcard/DCIM/Camera/IMG_0002.jpg"
adb shell "head -c 300000 /dev/urandom > /sdcard/Download/big_video.mp4"
adb shell "echo doc > /sdcard/Documents/report.txt"
adb shell "cp /sdcard/Documents/report.txt /sdcard/Documents/report_copy.txt"
adb shell am start -n com.mymemory.app/.MainActivity
sleep 8
adb exec-out screencap -p > shots/01-home.png
adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
adb shell cat /sdcard/ui.xml > /tmp/ui.xml
B=$(python3 tools/tap_text.py "النسخ الاحتياطي"); echo "tap1=$B"; [ -n "$B" ] && adb shell input tap $B; sleep 3
adb exec-out screencap -p > shots/02-backup.png
adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
adb shell cat /sdcard/ui.xml > /tmp/ui.xml
B=$(python3 tools/tap_text.py "نسخ احتياطي"); echo "tap2=$B"; [ -n "$B" ] && adb shell input tap $B; sleep 3
adb exec-out screencap -p > shots/03-backup-sheet.png
adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
adb shell cat /sdcard/ui.xml > /tmp/ui.xml
B=$(python3 tools/tap_text.py "إلغاء"); echo "tap3=$B"; [ -n "$B" ] && adb shell input tap $B; sleep 2
adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
adb shell cat /sdcard/ui.xml > /tmp/ui.xml
B=$(python3 tools/tap_text.py "الإعدادات"); echo "tap4=$B"; [ -n "$B" ] && adb shell input tap $B; sleep 3
adb exec-out screencap -p > shots/04-settings.png
adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
adb shell cat /sdcard/ui.xml > /tmp/ui.xml
B=$(python3 tools/tap_text.py "الملفات الكبيرة"); echo "tap5=$B"; [ -n "$B" ] && adb shell input tap $B; sleep 6
adb exec-out screencap -p > shots/05-clean.png
ls -la shots
