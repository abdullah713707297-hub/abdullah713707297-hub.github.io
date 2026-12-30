#!/bin/sh
# Exercises the four new features on the emulator and screenshots each step.
# usage: sh tools/features-test.sh [outdir]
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

adb install -r app-release.apk || exit 1
adb shell pm grant com.mymemory.app android.permission.RECORD_AUDIO
adb shell pm grant com.mymemory.app android.permission.CAMERA
adb shell pm grant com.mymemory.app android.permission.POST_NOTIFICATIONS
adb shell appops set com.mymemory.app MANAGE_EXTERNAL_STORAGE allow
adb shell am force-stop com.mymemory.app
adb shell am start -n com.mymemory.app/.MainActivity
sleep 9
shot 01-home.png

# 1) share sheet: text
adb shell "am start -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT 'فكرة من تطبيق ثاني: نشتري قهوة' -n com.mymemory.app/.MainActivity"
sleep 6
shot 02-shared-text.png

# 2) share sheet: link
adb shell am start -a android.intent.action.SEND -t text/plain \
  --es android.intent.extra.TEXT "https://example.com/article/42" \
  -n com.mymemory.app/.MainActivity
sleep 6
shot 03-shared-link.png

# 3) share sheet: image from MediaStore
adb shell "echo fakeimage > /sdcard/Pictures/shared_test.png"
adb shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Pictures/shared_test.png >/dev/null 2>&1
URI=$(adb shell content query --uri content://media/external/images/media --projection _id 2>/dev/null | tail -1 | sed 's/.*_id=\([0-9]*\).*/content:\/\/media\/external\/images\/media\/\1/')
echo "image uri: $URI"
if [ -n "$URI" ]; then
  adb shell am start -a android.intent.action.SEND -t image/png \
    --eu android.intent.extra.STREAM "$URI" --grant-read-uri-permission \
    -n com.mymemory.app/.MainActivity
  sleep 6
fi
shot 04-shared-image.png
tap "الحديثة" recent2 || tapxy 0.72 0.9
shot 04b-recent-after-shares.png

# open the recent list to see the imported items
tap "الحديثة" recent || tapxy 0.72 0.9
shot 05-recent.png

# 4) voice capture: open the add sheet, record ~4s, stop
tapxy 0.5 0.885
shot 06-add-sheet.png
tap "تسجيل صوتي" voice || true
sleep 4
tap "إيقاف التسجيل" voicestop || true
sleep 4
shot 07-after-voice.png
adb shell am start -n com.mymemory.app/.MainActivity
sleep 3
tap "الحديثة" recent3 || tapxy 0.72 0.9
shot 07b-recent-after-voice.png
adb logcat -d | grep -iE "MyMemory" | tail -20 > "$OUT/logcat-voice.txt"

# 5) camera intent
tapxy 0.5 0.885
tap "صورة بالكاميرا" camera || true
sleep 6
shot 08-camera-open.png
adb shell input keyevent 4
sleep 2

# 6) reminder notification: schedule through the bridge, then fire the alarm
adb shell am broadcast -a com.mymemory.app.REMIND -n com.mymemory.app/.ReminderReceiver \
  --es id test1 --es title "تذكير تجريبي" --es body "هذا تذكير من ذاكرتي" >/dev/null 2>&1
sleep 3
adb shell cmd notification list > "$OUT/notifications.txt" 2>/dev/null
adb shell dumpsys notification --noredact | grep -i "تذكير" | head -5 >> "$OUT/notifications.txt"
adb shell cmd statusbar expand-notifications >/dev/null 2>&1
sleep 2
shot 09-notification.png
adb shell cmd statusbar collapse >/dev/null 2>&1

adb logcat -d | grep -iE "MyMemory|AndroidRuntime" | tail -40 > "$OUT/logcat.txt"
ls -la "$OUT"

# 6) document scan -> PDF (debug hook: the emulator camera cannot shoot)
python3 - <<'PYEOF'
import zlib, struct
def png(path, w, h, rgb):
    raw = b''.join(b'\x00' + bytes(rgb) * w for _ in range(h))
    def chunk(t, d):
        c = t + d
        return struct.pack('>I', len(d)) + c + struct.pack('>I', zlib.crc32(c) & 0xffffffff)
    data = (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0))
            + chunk(b'IDAT', zlib.compress(raw)) + chunk(b'IEND', b''))
    open(path, 'wb').write(data)
png('/tmp/scan1.png', 600, 800, (235, 235, 235))
png('/tmp/scan2.png', 600, 800, (210, 220, 235))
PYEOF
adb push /tmp/scan1.png /tmp/scan2.png /sdcard/Pictures/ >/dev/null 2>&1
adb shell "run-as com.mymemory.app sh -c 'cp /sdcard/Pictures/scan1.png cache/a.png; cp /sdcard/Pictures/scan2.png cache/b.png; ls -l cache'"
adb shell am start -n com.mymemory.app/.MainActivity --es mmtest_pdf "a.png,b.png"
sleep 10
shot 10-scan-pdf.png
adb shell "run-as com.mymemory.app ls -l app"
adb logcat -d | grep -iE "MyMemory: pdf|onPdf" | tail -5 > "$OUT/logcat-pdf.txt"
adb shell am start -n com.mymemory.app/.MainActivity
sleep 3
tap "الحديثة" recent4 || tapxy 0.72 0.9
shot 11-pdf-item.png
