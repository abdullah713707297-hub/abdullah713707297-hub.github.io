#!/bin/sh
# Proves the in-app updater: an older build (lower versionCode) installs the
# newer APK published on the release channel, over itself, keeping its data.
# usage: sh tools/update-test.sh
set -x
mkdir -p shots

adb install -r old.apk || exit 1
adb shell appops set com.mymemory.app REQUEST_INSTALL_PACKAGES allow
adb shell appops set com.mymemory.app MANAGE_EXTERNAL_STORAGE allow
adb shell dumpsys package com.mymemory.app | grep -E "versionCode|versionName|firstInstallTime|lastUpdateTime" | head -4 | tee shots/00-version-before.txt
adb shell am start -n com.mymemory.app/.MainActivity
sleep 10
adb exec-out screencap -p > shots/01-before.png

dumpui() { adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; adb shell cat /sdcard/ui.xml > /tmp/ui.xml; cp /tmp/ui.xml "shots/ui-$1.xml"; }

tap() {
  dumpui "$2"
  B=$(python3 tools/tap_text.py "$1" 2>/dev/null | tail -1)
  echo "TAP '$1' -> '$B'"
  echo "$B" | grep -Eq '^[0-9]+ [0-9]+$' || return 1
  adb shell input tap $B
  sleep 3
}

tapxy() {
  SZ=$(adb shell wm size | sed 's/.*: //')
  W=$(echo "$SZ" | cut -dx -f1); H=$(echo "$SZ" | cut -dx -f2)
  X=$(python3 -c "print(int($W*$1))"); Y=$(python3 -c "print(int($H*$2))")
  echo "TAPXY $1 $2 -> $X $Y"
  adb shell input tap $X $Y
  sleep 3
}

tap "القائمة" menu || tapxy 0.27 0.095
adb exec-out screencap -p > shots/02-menu.png
# the تحديث card sits below the fold at 320dp: scroll the page, then tap it
adb shell input swipe 160 500 160 200 300
sleep 2
adb exec-out screencap -p > shots/02b-menu-scrolled.png
tap "تحديث" update || tapxy 0.5 0.78 || tapxy 0.5 0.66
sleep 8
adb exec-out screencap -p > shots/03-checking.png
sleep 18
adb exec-out screencap -p > shots/04-after-download.png
adb logcat -d | grep -iE "MyMemory|installer|packageinstaller" | tail -30 > shots/logcat-download.txt

# the system installer sheet
tap "تثبيت" install1 || tap "INSTALL" install1b || true
sleep 15
adb exec-out screencap -p > shots/05-after-install.png
tap "فتح" open || true
sleep 8
adb shell dumpsys package com.mymemory.app | grep -E "versionCode|versionName|firstInstallTime|lastUpdateTime" | head -4 | tee shots/06-version-after.txt
adb exec-out screencap -p > shots/07-after-open.png
