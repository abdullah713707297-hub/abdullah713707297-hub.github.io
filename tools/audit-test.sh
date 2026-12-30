#!/bin/sh
# Walks ذاكرتي's screens and buttons and screenshots each step. Never aborts on a miss.
set -x
OUT=${1:-shots}
mkdir -p "$OUT"
dumpui() { adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; adb shell cat /sdcard/ui.xml > /tmp/ui.xml; cp /tmp/ui.xml "$OUT/ui-$1.xml"; }
shot() { adb exec-out screencap -p > "$OUT/$1"; }
tap() {
  dumpui "$2"
  B=$(python3 tools/tap_text.py "$1" 2>/dev/null | tail -1)
  echo "TAP '$1' -> '$B'"
  echo "$B" | grep -Eq '^[0-9]+ [0-9]+$' || return 1
  adb shell input tap $B; sleep 2; return 0
}
tapxy() {
  SZ=$(adb shell wm size | sed 's/.*: //'); W=$(echo "$SZ" | cut -dx -f1); H=$(echo "$SZ" | cut -dx -f2)
  X=$(python3 -c "print(int($W*$1))"); Y=$(python3 -c "print(int($H*$2))")
  adb shell input tap $X $Y; sleep 2
}
back() { adb shell input keyevent 4; sleep 2; }

adb install -r app-release.apk || exit 1
adb shell appops set com.mymemory.app MANAGE_EXTERNAL_STORAGE allow
adb shell pm grant com.mymemory.app android.permission.RECORD_AUDIO
adb shell pm grant com.mymemory.app android.permission.CAMERA
adb shell am force-stop com.mymemory.app
adb shell am start -n com.mymemory.app/.MainActivity
sleep 9
shot 01-home.png

# add a note through the + sheet
tapxy 0.5 0.885; shot 02-sheet.png
tap "ملاحظة" s1 || tapxy 0.83 0.46
sleep 2; shot 03-edit-sheet.png
tapxy 0.5 0.40; sleep 1
adb shell input text 'audit%sn1'; sleep 1
tapxy 0.5 0.50; sleep 1
adb shell input text 'body%sone'; sleep 1
shot 04-edit-filled.png
tap "حفظ" s2 || tap "انحفظ" s2 || tapxy 0.5 0.80
sleep 2; shot 05-home-after-add.png

# second item, so delete-one can be checked
tapxy 0.5 0.885; sleep 1
tap "ملاحظة" s3 || tapxy 0.83 0.46
sleep 2
tapxy 0.5 0.40; adb shell input text 'audit%sn2'; sleep 1
tap "حفظ" s4 || tap "انحفظ" s4 || tapxy 0.5 0.80
sleep 2; shot 06-home-two.png

# recent list + open + close
tap "الحديثة" r1 || tapxy 0.72 0.9
sleep 2; shot 07-recent.png
tapxy 0.5 0.22; sleep 2; shot 08-item-open.png
back; sleep 1; shot 09-item-closed.png

# favourite the first item, then open favourites
tapxy 0.86 0.30; sleep 1; shot 10-fav-toggle.png
tap "الرئيسية" h1 || tapxy 0.9 0.9; sleep 2
tap "المفضلة" f1 || tapxy 0.45 0.9; sleep 2; shot 11-favorites.png

# trash: delete one item, check only one lands in trash, restore it
tap "الرئيسية" h2 || tapxy 0.9 0.9; sleep 1
tap "المحذوفات" t1 || tapxy 0.3 0.9; sleep 2; shot 12-trash-empty.png
tap "الرئيسية" h3 || tapxy 0.9 0.9; sleep 1
tapxy 0.5 0.885; sleep 1; tap "ملاحظة" s5 || tapxy 0.83 0.46; sleep 2
tapxy 0.5 0.40; adb shell input text 'audit%sn3'; sleep 1
tap "حفظ" s6 || tap "انحفظ" s6 || tapxy 0.5 0.80; sleep 2
tap "الحديثة" r2 || tapxy 0.72 0.9; sleep 2
tapxy 0.90 0.22; sleep 1; shot 13-item-menu.png
tap "حذف" d1 || tapxy 0.5 0.62; sleep 1; shot 14-delete-confirm.png
tap "حذف" d2 || tapxy 0.62 0.62; sleep 2; shot 15-after-delete.png
tap "المحذوفات" t2 || tapxy 0.3 0.9; sleep 2; shot 16-trash-one.png
tap "استعادة" u1 || tapxy 0.62 0.22; sleep 2; shot 17-restored.png

# search
tap "الرئيسية" h4 || tapxy 0.9 0.9; sleep 1
tap "الحديثة" r3 || tapxy 0.72 0.9; sleep 2
tapxy 0.5 0.16; sleep 1; adb shell input text 'audit'; sleep 2; shot 18-search.png
adb shell input keyevent 4; sleep 1

# menu, backup, settings + dark mode
tap "الرئيسية" h5 || tapxy 0.9 0.9; sleep 1
tap "☰" m1 || tapxy 0.2 0.08; sleep 2; shot 19-menu.png
tap "النسخ الاحتياطي" b1 || tapxy 0.5 0.2; sleep 2; shot 20-backup.png
tap "☰" m2 || tapxy 0.2 0.08; sleep 1
tap "الإعدادات" g1 || tapxy 0.5 0.55; sleep 2; shot 21-settings.png
tap "داكن" th1 || tapxy 0.5 0.3; sleep 2; shot 22-dark.png
tap "فاتح" th2 || tapxy 0.5 0.3; sleep 2; shot 23-light.png

adb logcat -d | grep -iE "MyMemory|error|Exception" | tail -40 > "$OUT/logcat.txt"
