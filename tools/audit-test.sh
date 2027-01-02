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
tapid() {
  dumpui "$2"
  B=$(python3 tools/tap_id.py "$1" 2>/dev/null | tail -1)
  echo "TAPID '$1' -> '$B'"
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
adb shell pm clear com.mymemory.app >/dev/null 2>&1
adb shell appops set com.mymemory.app MANAGE_EXTERNAL_STORAGE allow
adb shell pm grant com.mymemory.app android.permission.RECORD_AUDIO
adb shell pm grant com.mymemory.app android.permission.CAMERA
adb shell am force-stop com.mymemory.app
adb shell am start -n com.mymemory.app/.MainActivity
for i in 0 1 2 3 4 5 6 7 8 9 10 11 12 13; do shot sc-burst-$i.png; sleep 0.35; done
sleep 7
# شاشة الإقلاع: نعيد تشغيل التطبيق ونصوّر خلال أول ثانيتين
adb shell am force-stop com.mymemory.app
adb shell am start -n com.mymemory.app/.MainActivity
sleep 2; shot boot-live.png
sleep 1; shot boot-live2.png
sleep 4
# first run: welcome screen + local account
shot 00-welcome.png
# ===== وضع «الترقية»: حسابان موجودان مسبقًا + مرفقات فعلية، والثاني نشط وقت الترقية =====
if [ "$2" = "upgrade" ]; then
  jso() { adb shell am broadcast -a com.mymemory.app.SHOW -n com.mymemory.app/.RestoreTestReceiver --es jsb64 "$(printf '%s' "$1" | base64 -w0)" >> "$OUT/js-errors.txt" 2>&1; sleep "${2:-2}"; }
  jso "(function(){try{var now=new Date().toISOString();
    var a1={first:'عبدالله',last:'مصلح',email:'a1@example.com',at:now};
    var a2={first:'سالم',last:'تجربة',email:'a2@example.com',at:now};
    try{localStorage.removeItem('mm_db_migrated_v1');}catch(e){}
    Object.keys(localStorage).filter(function(k){return k.indexOf('mm_files_migrated::')===0;}).forEach(function(k){localStorage.removeItem(k);});
    localStorage.setItem('mm_accounts',JSON.stringify(JSON.stringify([a1,a2])));
    localStorage.setItem('mm_account',JSON.stringify(JSON.stringify(a2)));
    var items=[{id:'i1',type:'image',title:'صورة أولى',file_path:'i1/1_a.png',file_name:'a.png',file_mime:'image/png',created_at:now},
               {id:'i2',type:'image',title:'صورة ثانية',file_path:'i2/1_b.png',file_name:'b.png',file_mime:'image/png',created_at:now},
               {id:'i3',type:'file',title:'ملف نصي',file_path:'i3/1_c.txt',file_name:'c.txt',file_mime:'text/plain',created_at:now}];
    localStorage.setItem('mm_local_db_v1',JSON.stringify({profile:{id:'u',name:'عبدالله مصلح',theme:'light',auto_lock_min:0,lang:'ar'},folders:[],items:items,item_versions:[],activity:[],backups:[]}));
    var r=indexedDB.open('mymemory_files',1);
    r.onupgradeneeded=function(){var d=r.result;if(!d.objectStoreNames.contains('files'))d.createObjectStore('files');};
    r.onsuccess=function(){var d=r.result;var t=d.transaction('files','readwrite');var s=t.objectStore('files');
      s.put({blob:new Blob(['PNGDATA'],{type:'image/png'}),name:'a.png',mime:'image/png',size:7},'i1/1_a.png');
      s.put({blob:new Blob(['PNGDATA'],{type:'image/png'}),name:'b.png',mime:'image/png',size:7},'i2/1_b.png');
      s.put({blob:new Blob(['hello memory'],{type:'text/plain'}),name:'c.txt',mime:'text/plain',size:12},'i3/1_c.txt');
      t.oncomplete=function(){console.log('UPG_SEED ok items='+items.length);};};
    }catch(e){console.log('UPG_SEED ERR '+e);} return 1})()" 4
  shot upg-before.png
  jso "location.reload()" 9
  shot upg-after-reload.png
  jso "(function(){try{var o=[];o.push('scope='+accountScope());o.push('items='+DB.load().items.length);
    fileBlob('i3/1_c.txt').then(function(b){o.push('file='+(b?('size'+b.size):'NULL'));console.log('UPG_A2 '+o.join(' | '));});return 1}catch(e){console.log('UPG_A2 ERR '+e);return 1}})()" 5
  jso "closeSheets();show('recent')" 3; shot upg-a2-recent.png
  jso "(function(){try{signInLocal('a1@example.com');loadAll();var o=[];o.push('scope='+accountScope());o.push('items='+DB.load().items.length);
    fileBlob('i1/1_a.png').then(function(b){o.push('file='+(b?('size'+b.size):'NULL'));console.log('UPG_A1 '+o.join(' | '));});return 1}catch(e){console.log('UPG_A1 ERR '+e);return 1}})()" 5
  jso "closeSheets();show('recent')" 3; shot upg-a1-recent.png
  jso "(function(){try{signInLocal('a2@example.com');loadAll();var o=[];o.push('scope='+accountScope());o.push('items='+DB.load().items.length);
    fileBlob('i2/1_b.png').then(function(b){o.push('file='+(b?('size'+b.size):'NULL'));console.log('UPG_A2B '+o.join(' | '));});return 1}catch(e){console.log('UPG_A2B ERR '+e);return 1}})()" 5
  jso "closeSheets();show('recent')" 3; shot upg-a2-back.png
  adb logcat -d > "$OUT/logcat-full.txt" 2>/dev/null
  exit 0
fi

# ===== وضع «الجولة النظيفة»: يفتح كل شاشة بالكود (بدون لمس) فاتح وداكن =====
if [ "$2" = "sweep" ]; then
  jso() { adb shell am broadcast -a com.mymemory.app.SHOW -n com.mymemory.app/.RestoreTestReceiver --es jsb64 "$(printf '%s' "$1" | base64 -w0)" >> "$OUT/js-errors.txt" 2>&1; sleep "${2:-2}"; }
  jso "(function(){try{createLocalAccount('عبدالله','مصلح','sweep@test.com');loadAll();var d=DB.load();var now=new Date().toISOString();
    d.items=[{id:'s1',type:'note',title:'ملاحظة تجريبية',body:'نص للتجربة',created_at:now},
             {id:'s2',type:'link',title:'رابط تجريبي',body:'https://example.com',created_at:now},
             {id:'s3',type:'image',title:'صورة تجريبية',file_name:'a.png',created_at:now}];
    d.folders=[];DB.flush();loadAll();renderHome();return 1}catch(e){console.log('SWEEP ERR '+e);return 1}})()" 5
  for th in light dark; do
    jso "applyTheme('$th')" 2
    for sc in home recent favorites library trash backup settings menu about aboutme; do
      jso "closeSheets();show('$sc')" 2
      shot "sw-$th-$sc.png"
    done
  done
  jso "closeSheets();applyTheme('light');show('home')" 2; shot sw-light-home-final.png
  adb logcat -d > "$OUT/logcat-full.txt" 2>/dev/null
  exit 0
fi

# ===== وضع «اللقطات الترويجية»: بيانات وهمية واقعية، فاتح، دقة كاملة =====
if [ "$2" = "promo" ]; then
  jso() { adb shell am broadcast -a com.mymemory.app.SHOW -n com.mymemory.app/.RestoreTestReceiver --es jsb64 "$(printf '%s' "$1" | base64 -w0)" >> "$OUT/js-errors.txt" 2>&1; sleep "${2:-2}"; }
  adb shell wm size reset >/dev/null 2>&1; sleep 2
  adb shell wm size 1080x2340 >/dev/null 2>&1
  adb shell wm density 420 >/dev/null 2>&1
  sleep 8
  adb shell wm size 1080x2340 >/dev/null 2>&1
  sleep 4
  { adb shell wm size; adb shell wm density; } > "$OUT/screen-size.txt" 2>&1
  cat "$OUT/screen-size.txt"
  jso "(function(){try{createLocalAccount('عبدالله','مصلح','promo@test.com');loadAll();var d=DB.load();var now=Date.now();
    function iso(m){return new Date(now-m*60000).toISOString();}
    d.folders=[{id:'f1',name:'العمل',color:'#d9b76a',parent_id:null}];
    d.items=[
      {id:'p1',kind:'note',title:'قائمة مشتريات العيد',body:'تمر سكري · قهوة عربية · مكسرات · عود',created_at:iso(25),favorite:true,tags:['البيت']},
      {id:'p2',kind:'image',title:'عقد الشقة',file_name:'contract.jpg',file_path:'i2/1_contract.jpg',file_mime:'image/jpeg',file_size:248320,created_at:iso(95),favorite:true,tags:['البيت']},
      {id:'p3',kind:'link',title:'مقال: كيف نحفظ ذكرياتنا',url:'https://example.com/memory',created_at:iso(180),tags:['قراءة']},
      {id:'p4',kind:'file',title:'السيرة الذاتية',file_name:'cv-2027.pdf',file_path:'i4/1_cv.pdf',file_mime:'application/pdf',file_size:186880,created_at:iso(300),folder_id:'f1',tags:['العمل']},
      {id:'p5',kind:'audio',title:'تسجيل اجتماع المشروع',file_name:'meeting.m4a',file_path:'i5/1_meeting.m4a',file_mime:'audio/mp4',file_size:1542000,created_at:iso(420),folder_id:'f1'},
      {id:'p6',kind:'note',title:'أفكار لمشروع جديد',body:'تطبيق يجمع ذكريات العائلة في مكان واحد',created_at:iso(1500),favorite:true},
      {id:'p7',kind:'video',title:'مقطع من الرحلة',file_name:'trip.mp4',file_path:'i7/1_trip.mp4',file_mime:'video/mp4',file_size:8450000,created_at:iso(2600)},
      {id:'p8',kind:'note',title:'أرقام مهمة',body:'الدكتور 0555… · صيانة السيارة 011…',created_at:iso(4300)}
    ];
    d.item_versions=[];DB.flush();loadAll();renderHome();console.log('PROMO_SEED ok items='+DB.load().items.length);return 1}catch(e){console.log('PROMO ERR '+e);return 1}})()" 6
  jso "applyTheme('light');closeSheets();show('recent')" 5; shot promo-2-section.png
  jso "closeSheets();show('library');openSheet('sheet-add')" 5; shot promo-3-add.png
  jso "closeSheets();show('library');var it=S.items.filter(function(i){return i.id==='p4'})[0];openItem(it)" 5; shot promo-4-item.png
  jso "closeSheets();show('backup');window.scrollTo(0,0)" 5; shot promo-5-backup.png
  jso "closeSheets();show('backup');window.scrollTo(0,1150)" 4; shot promo-5b-backup-pass.png
  jso "closeSheets();show('aboutme')" 5; shot promo-6-aboutme.png
  jso "closeSheets();show('home')" 5
  jso "closeSheets();showUpdateCard({version:'3.8.34',apk_version_code:93,apk:'https://github.com/abdullah713707297-hub/abdullah713707297-hub.github.io/releases/download/apk/mymemory.apk',notes:'خلفية الوضع الداكن صارت أوضح، والنسخ الاحتياطي أسرع'})" 5; shot promo-8-update.png
  jso "closeSheets();show('backup');openSheet('sheet-enc')" 5; shot promo-5c-enc-pass.png
  jso "closeSheets();show('home');closeSheets();var uc=document.getElementById('upd-card');if(uc)uc.hidden=true;window.scrollTo(0,0)" 5; shot promo-1-home.png
  adb logcat -d > "$OUT/logcat-full.txt" 2>/dev/null
  exit 0
fi

# ===== وضع «النسخ اليدوي»: يتأكد إن النسخ صار يدوي فقط ويختبر زر نسخ الآن =====
if [ "$2" = "manual" ]; then
  jso() { adb shell am broadcast -a com.mymemory.app.SHOW -n com.mymemory.app/.RestoreTestReceiver --es jsb64 "$(printf '%s' "$1" | base64 -w0)" >> "$OUT/js-errors.txt" 2>&1; sleep "${2:-2}"; }
  adb shell wm size reset >/dev/null 2>&1; sleep 2
  adb shell wm size 1080x2340 >/dev/null 2>&1; adb shell wm density 420 >/dev/null 2>&1; sleep 6
  { adb shell wm size; adb shell wm density; } > "$OUT/screen-size.txt" 2>&1
  jso "(function(){try{createLocalAccount('عبدالله','مصلح','manual@test.com');loadAll();var d=DB.load();var now=Date.now();
    function iso(m){return new Date(now-m*60000).toISOString();}
    d.items=[{id:'m1',kind:'note',title:'ملاحظة تجريبية',body:'نص للتجربة',created_at:iso(30),favorite:true},
             {id:'m2',kind:'link',title:'رابط تجريبي',url:'https://example.com',created_at:iso(90)},
             {id:'m3',kind:'image',title:'صورة تجريبية',file_name:'a.png',file_path:'i1/1_a.png',file_mime:'image/png',file_size:2048,created_at:iso(200)}];
    d.folders=[];DB.flush();loadAll();renderHome();console.log('MANUAL_SEED ok items='+DB.load().items.length);return 1}catch(e){console.log('MANUAL ERR '+e);return 1}})()" 6
  jso "applyTheme('light');closeSheets();show('home')" 5
  jso "closeSheets();var uc=document.getElementById('upd-card');if(uc)uc.hidden=true;window.scrollTo(0,0)" 3
  shot man-home-before.png
  adb shell rm -rf "/sdcard/Download/ذاكرتي" >/dev/null 2>&1
  jso "(function(){var b=document.getElementById('btn-bk-now-home');if(b){b.click();console.log('MANUAL_CLICK home');}return 1})()" 6
  shot man-home-after.png
  adb shell ls -R "/sdcard/Download/ذاكرتي" > "$OUT/manual-folder.txt" 2>&1; cat "$OUT/manual-folder.txt"
  jso "closeSheets();show('backup');window.scrollTo(0,0)" 4; shot man-backup-light.png
  jso "window.scrollTo(0,900)" 3; shot man-backup-light-2.png
  jso "(function(){var b=document.getElementById('btn-auto-bk-now');if(b){b.click();console.log('MANUAL_CLICK backup');}return 1})()" 6
  shot man-backup-after.png
  jso "applyTheme('dark');closeSheets();show('home')" 4; shot man-home-dark.png
  jso "closeSheets();show('backup')" 3; shot man-backup-dark.png
  adb shell dumpsys alarm 2>/dev/null | grep -i "mymemory" > "$OUT/manual-alarms.txt"
  adb logcat -d > "$OUT/logcat-full.txt" 2>/dev/null
  grep -a "auto backup scheduled" "$OUT/logcat-full.txt" > "$OUT/manual-scheduled.txt" 2>&1
  exit 0
fi

# وضع قصير: «من أنا» + قياس OCR فقط (شغّله: sh tools/audit-test.sh shots me)
if [ "$2" = "update" ]; then
  # كل التفاعل بلمس حقيقي: تفريغ شجرة الواجهة ثم النقر على مركز العنصر
  uidump() { adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; adb shell cat /sdcard/ui.xml > /tmp/ui.xml 2>/dev/null; cp /tmp/ui.xml "$OUT/ui-$1.xml" 2>/dev/null; }
  tapp() { uidump "$1"; T=$(python3 tools/tap_text.py "$2" 2>/dev/null | tail -1); echo "TAP_$1=$T"; case "$T" in [0-9]*" "[0-9]*) adb shell input tap $T; return 0;; esac; return 1; }
  close_sheet() {
    for i in 1 2 3; do
      uidump "cs$i"
      if ! grep -q "وش فيه" /tmp/ui.xml 2>/dev/null; then echo "SHEET_CLEAR=$i"; return 0; fi
      if tapp "gotit$i" "فهمت، ابدأ"; then
        sleep 2; uidump "cs${i}b"
        if ! grep -q "وش فيه" /tmp/ui.xml 2>/dev/null; then echo "SHEET_TAP_OK=$i"; return 0; fi
      fi
      adb shell input swipe 160 560 160 220 260; sleep 1
      uidump "cs${i}s"
      C=$(python3 tools/tap_text.py "فهمت، ابدأ" 2>/dev/null | tail -1)
      echo "TAP_scroll_$i=$C"
      case "$C" in [0-9]*" "[0-9]*) adb shell input tap $C; sleep 2; uidump "cs${i}c"; if ! grep -q "وش فيه" /tmp/ui.xml 2>/dev/null; then echo "SHEET_SCROLL_OK=$i"; return 0; fi;; esac
      adb shell input keyevent 4 >/dev/null 2>&1; sleep 2; uidump "cs${i}k"
      if ! grep -q "وش فيه" /tmp/ui.xml 2>/dev/null; then echo "SHEET_BACK_OK=$i"; return 0; fi
    done
    echo SHEET_STUCK; return 1
  }
  tap_update() {
    for k in 1 2 3 4; do
      uidump "upd_$1_$k"
      C=$(python3 tools/tap_text.py "تحديث" 2>/dev/null | tail -1)
      echo "TAPUPD_$1_$k=$C"
      case "$C" in
        [0-9]*" "[0-9]*)
          Y=${C##* }
          if [ "$Y" -lt 615 ]; then adb shell input tap $C; echo "TAPPED_$1"; return 0; fi
          ;;
      esac
      adb shell input swipe 160 560 160 250 250; sleep 2
    done
    echo "TAPUPD_FAIL_$1"; return 1
  }
  open_drawer() {
    for i in 1 2 3; do
      tapp "menu$i" "القائمة" || adb shell input tap 32 63
      sleep 3
      uidump "drawer$i"
      if grep -q "تحديث" /tmp/ui.xml 2>/dev/null; then echo "DRAWER_OK=$i"; return 0; fi
    done
    echo DRAWER_FAIL; return 1
  }
  hidekb() { if adb shell dumpsys input_method 2>/dev/null | grep -q "mInputShown=true"; then adb shell input keyevent 4 >/dev/null 2>&1; sleep 2; fi; }
  # ينتظر ظهور نص في الشجرة (التحميل يختلف من تشغيل لتشغيل)
  waitfor() {
    for i in 1 2 3 4 5 6 7 8 9 10; do
      uidump "$1-$i"
      if grep -q "$2" /tmp/ui.xml 2>/dev/null; then echo "READY_$1=$i"; return 0; fi
      sleep 3
    done
    echo "MISS_$1"; return 1
  }
  adb uninstall com.mymemory.app >/dev/null 2>&1
  adb install -r app-release62.apk || exit 1
  adb shell pm clear com.mymemory.app >/dev/null 2>&1
  adb shell am start -n com.mymemory.app/.MainActivity >/dev/null 2>&1; sleep 9
  shot upd-0-welcome.png
  waitfor welcome "إنشاء حساب"
  tapp welcome "إنشاء حساب"
  sleep 3; shot upd-1-form.png
  fill() {
    hidekb
    for try in 1 2 3; do
      uidump "field$1-$try"
      C=$(python3 tools/ui_field.py "$1" 2>/dev/null | tail -1)
      echo "FIELD$1_$try=$C"
      case "$C" in
        [0-9]*" "[0-9]*)
          adb shell input tap $C; sleep 2; adb shell input text "$2"; sleep 2
          hidekb
          uidump "check$1-$try"
          if grep -q "$2" /tmp/ui.xml 2>/dev/null; then echo "FILLED_$1"; return 0; fi
          ;;
      esac
    done
    echo "FILL_FAIL_$1"; return 1
  }
  fill 0 Abdullah
  fill 1 Musleh
  fill -1 abdullah@test.com
  hidekb
  shot upd-1b-filled.png
  tapp go "ابدأ"
  sleep 7; shot upd-2-after-onboard.png
  adb shell dumpsys package com.mymemory.app | grep -E "versionCode|versionName" > "$OUT/update-before.txt" 2>&1
  # بدون نت: زر التحديث يقول «ما فيه اتصال»
  adb shell svc wifi disable; adb shell svc data disable; sleep 4
  close_sheet
  open_drawer
  shot upd-3-drawer.png
  tap_update off
  sleep 9; shot upd-4-offline.png
  adb shell svc wifi enable; adb shell svc data enable; sleep 14
  # صلاحية التثبيت ممنوحة مسبقًا حتى تظهر نافذة التثبيت نفسها لا شاشة الصلاحية
  adb shell appops set com.mymemory.app REQUEST_INSTALL_PACKAGES allow; sleep 2
  adb shell input keyevent 3; sleep 2
  adb shell am start -n com.mymemory.app/.MainActivity >/dev/null 2>&1
  waitfor online "القائمة"
  sleep 2
  close_sheet
  open_drawer
  tap_update on
  sleep 55; shot upd-5-installer.png
  uidump installer
  tapp install "Install" || tapp install2 "تثبيت" || tapp install3 "تحديث" || adb shell input keyevent 66
  sleep 30; shot upd-6-after-install.png
  adb shell dumpsys package com.mymemory.app | grep -E "versionCode|versionName" > "$OUT/update-after.txt" 2>&1
  adb shell am start -n com.mymemory.app/.MainActivity >/dev/null 2>&1; sleep 6
  shot upd-7-reopen.png
  adb logcat -d > "$OUT/logcat-full.txt" 2>&1
  exit 0
fi

if [ "$2" = "ui" ]; then
  # لقطات الرئيسية والقائمة والإعدادات (نهاري + ليلي) للمعاينة
  jso() { adb shell am broadcast -a com.mymemory.app.SHOW -n com.mymemory.app/.RestoreTestReceiver --es jsb64 "$(printf '%s' "$1" | base64 -w0)" >> "$OUT/js-errors.txt" 2>&1; sleep "${2:-2}"; }
  adb uninstall com.mymemory.app >/dev/null 2>&1
  adb install -r app-release.apk || exit 1
  adb shell pm clear com.mymemory.app >/dev/null 2>&1
  adb shell appops set com.mymemory.app MANAGE_EXTERNAL_STORAGE allow
  adb shell pm grant com.mymemory.app android.permission.POST_NOTIFICATIONS >/dev/null 2>&1
  adb shell am start -n com.mymemory.app/.MainActivity >/dev/null 2>&1; sleep 8
  jso "document.getElementById('wc-create').click()" 2
  jso "(function(){var s=function(i,v){var x=document.getElementById(i);x.value=v;x.dispatchEvent(new Event('input'));};s('wc-first','عبدالله');s('wc-last','مصلح');s('wc-email','abdullah@example.com');return 1})()" 2
  jso "document.getElementById('wc-create-go').click()" 6
  jso "(function(){var b=document.getElementById('abx-ok');if(b)b.click();return 1})()" 3
  jso "closeSheets()" 2
  # بيانات تجريبية
  jso "quickAdd({kind:'note',title:'قائمة مشتريات',body:'حليب، خبز، قهوة'})" 3
  jso "quickAdd({kind:'note',title:'فكرة مشروع',body:'تطبيق يحفظ كل شي'})" 3
  jso "quickAdd({kind:'link',title:'مقال عن الذاكرة',body:'',url:'https://example.com/memory'})" 3
  jso "quickAdd({kind:'file',title:'ملف تجريبي',body:'',file:new File(['demo'],'demo.txt',{type:'text/plain'})})" 5
  jso "(function(){var c=document.createElement('canvas');c.width=900;c.height=600;var x=c.getContext('2d');var g=x.createLinearGradient(0,0,900,600);g.addColorStop(0,'#0E7C6B');g.addColorStop(1,'#B08A3E');x.fillStyle=g;x.fillRect(0,0,900,600);x.fillStyle='#fff';x.font='bold 64px sans-serif';x.fillText('My Memory',220,330);c.toBlob(function(b){quickAdd({kind:'image',title:'صورة تجريبية',body:'',file:new File([b],'demo1.png',{type:'image/png'})})})})()" 7
  jso "(function(){var c=document.createElement('canvas');c.width=800;c.height=800;var x=c.getContext('2d');x.fillStyle='#F0C46E';x.fillRect(0,0,800,800);x.fillStyle='#0C1A1C';x.font='bold 60px sans-serif';x.fillText('DEMO',300,420);c.toBlob(function(b){quickAdd({kind:'image',title:'صورة ثانية',body:'',file:new File([b],'demo2.png',{type:'image/png'})})})})()" 7
  jso "quickAdd({kind:'audio',title:'تسجيل تجريبي',body:'',file:new File(['a'],'demo.m4a',{type:'audio/mp4'})})" 5
  jso "quickAdd({kind:'video',title:'فيديو تجريبي',body:'',file:new File(['v'],'demo.mp4',{type:'video/mp4'})})" 5
  jso "(function(){try{var c=document.createElement('canvas');c.width=480;c.height=270;var x=c.getContext('2d');var st=MediaRecorder.isTypeSupported('video/webm;codecs=vp8')?'video/webm':'video/mp4';var rec=new MediaRecorder(c.captureStream(20),{mimeType:st});var ch=[];rec.ondataavailable=function(e){ch.push(e.data)};rec.onstop=function(){var b=new Blob(ch,{type:st});var ext=st.indexOf('mp4')>-1?'mp4':'webm';quickAdd({kind:'video',title:'فيديو حقيقي',body:'',file:new File([b],'real.'+ext,{type:st})})};var i=0;rec.start();var t=setInterval(function(){x.fillStyle='hsl('+(i*35)+',70%,45%)';x.fillRect(0,0,480,270);x.fillStyle='#fff';x.font='bold 44px sans-serif';x.fillText('FRAME '+i,110,150);i++;if(i>10){clearInterval(t);rec.stop();}},120)}catch(e){console.log('REC_ERR '+e.message)}return 1})()" 12
  jso "S.kindFilter='';S.query='';applyTheme('light');show('home')" 4
  jso "(()=>{document.querySelectorAll('*').forEach(e=>{if(e.scrollTop)e.scrollTop=0;});window.scrollTo(0,0);})()" 1; shot ui-home-light.png
  jso "(()=>{document.querySelectorAll('*').forEach(e=>{if(e.scrollHeight>e.clientHeight+8&&/auto|scroll/.test(getComputedStyle(e).overflowY))e.scrollTop=e.scrollHeight;});window.scrollTo(0,document.documentElement.scrollHeight);})()" 2; shot ui-home-light-bottom.png
  jso "window.scrollTo(0,0)" 1
  jso "applyTheme('dark')" 2; jso "show('home')" 2; jso "(()=>{document.querySelectorAll('*').forEach(e=>{if(e.scrollTop)e.scrollTop=0;});window.scrollTo(0,0);})()" 1; shot ui-home-dark.png
  jso "(()=>{document.querySelectorAll('*').forEach(e=>{if(e.scrollHeight>e.clientHeight+8&&/auto|scroll/.test(getComputedStyle(e).overflowY))e.scrollTop=e.scrollHeight;});window.scrollTo(0,document.documentElement.scrollHeight);})()" 2; shot ui-home-dark-bottom.png
  jso "applyTheme('light')" 2; jso "show('menu')" 3; jso "(()=>{document.querySelectorAll('*').forEach(e=>{if(e.scrollTop)e.scrollTop=0;});window.scrollTo(0,0);})()" 1; shot ui-menu-light.png
  jso "(()=>{document.querySelectorAll('*').forEach(e=>{if(e.scrollHeight>e.clientHeight+8&&/auto|scroll/.test(getComputedStyle(e).overflowY))e.scrollTop=e.scrollHeight;});window.scrollTo(0,document.documentElement.scrollHeight);})()" 2; shot ui-menu-light-bottom.png
  jso "applyTheme('dark')" 2; jso "show('menu')" 2; jso "(()=>{document.querySelectorAll('*').forEach(e=>{if(e.scrollTop)e.scrollTop=0;});window.scrollTo(0,0);})()" 1; shot ui-menu-dark.png
  jso "(()=>{document.querySelectorAll('*').forEach(e=>{if(e.scrollHeight>e.clientHeight+8&&/auto|scroll/.test(getComputedStyle(e).overflowY))e.scrollTop=e.scrollHeight;});window.scrollTo(0,document.documentElement.scrollHeight);})()" 2; shot ui-menu-dark-bottom.png
  jso "applyTheme('light')" 2; jso "show('settings')" 3; jso "(()=>{document.querySelectorAll('*').forEach(e=>{if(e.scrollTop)e.scrollTop=0;});window.scrollTo(0,0);})()" 1; shot ui-settings-light.png
  jso "(()=>{document.querySelectorAll('*').forEach(e=>{if(e.scrollHeight>e.clientHeight+8&&/auto|scroll/.test(getComputedStyle(e).overflowY))e.scrollTop=e.scrollHeight;});window.scrollTo(0,document.documentElement.scrollHeight);})()" 2; shot ui-settings-light-bottom.png
  jso "(()=>{document.querySelectorAll('*').forEach(e=>{if(e.scrollHeight>e.clientHeight+8&&/auto|scroll/.test(getComputedStyle(e).overflowY))e.scrollTop=e.scrollHeight;});window.scrollTo(0,document.documentElement.scrollHeight);})()" 2; shot ui-settings-light-bottom.png
  jso "applyTheme('dark')" 2; jso "show('settings')" 2; jso "(()=>{document.querySelectorAll('*').forEach(e=>{if(e.scrollTop)e.scrollTop=0;});window.scrollTo(0,0);})()" 1; shot ui-settings-dark.png
  jso "applyTheme('light')" 1
  # فحص أن الوجهات تشتغل
  jso "console.log('NAV '+(function(){var ok=[];try{show('home');ok.push('home')}catch(e){};try{show('favorites');ok.push('fav')}catch(e){};try{show('backup');ok.push('bk')}catch(e){};try{show('settings');ok.push('set')}catch(e){};try{show('about');ok.push('about')}catch(e){};return ok.join(',')})())" 4
  adb logcat -d 2>/dev/null | grep -o "NAV .*" | tail -1 > "$OUT/ui-nav.txt"
  cat "$OUT/ui-nav.txt"
  adb logcat -d > "$OUT/logcat-full.txt" 2>&1
  exit 0
fi

if [ "$2" = "sections" ]; then
  # لقطات الرئيسية والقائمة والإعدادات (نهاري + ليلي) للمعاينة
  jso() { adb shell am broadcast -a com.mymemory.app.SHOW -n com.mymemory.app/.RestoreTestReceiver --es jsb64 "$(printf '%s' "$1" | base64 -w0)" >> "$OUT/js-errors.txt" 2>&1; sleep "${2:-2}"; }
  adb uninstall com.mymemory.app >/dev/null 2>&1
  adb install -r app-release.apk || exit 1
  adb shell pm clear com.mymemory.app >/dev/null 2>&1
  adb shell appops set com.mymemory.app MANAGE_EXTERNAL_STORAGE allow
  adb shell pm grant com.mymemory.app android.permission.POST_NOTIFICATIONS >/dev/null 2>&1
  adb shell am start -n com.mymemory.app/.MainActivity >/dev/null 2>&1; sleep 8
  jso "document.getElementById('wc-create').click()" 2
  jso "(function(){var s=function(i,v){var x=document.getElementById(i);x.value=v;x.dispatchEvent(new Event('input'));};s('wc-first','عبدالله');s('wc-last','مصلح');s('wc-email','abdullah@example.com');return 1})()" 2
  jso "document.getElementById('wc-create-go').click()" 6
  jso "(function(){var b=document.getElementById('abx-ok');if(b)b.click();return 1})()" 3
  jso "closeSheets()" 2
  # بيانات تجريبية
  jso "quickAdd({kind:'note',title:'قائمة مشتريات',body:'حليب، خبز، قهوة'})" 3
  jso "quickAdd({kind:'note',title:'فكرة مشروع',body:'تطبيق يحفظ كل شي'})" 3
  jso "quickAdd({kind:'link',title:'مقال عن الذاكرة',body:'',url:'https://example.com/memory'})" 3
  jso "quickAdd({kind:'file',title:'ملف تجريبي',body:'',file:new File(['demo'],'demo.txt',{type:'text/plain'})})" 5
  jso "(function(){var c=document.createElement('canvas');c.width=900;c.height=600;var x=c.getContext('2d');var g=x.createLinearGradient(0,0,900,600);g.addColorStop(0,'#0E7C6B');g.addColorStop(1,'#B08A3E');x.fillStyle=g;x.fillRect(0,0,900,600);x.fillStyle='#fff';x.font='bold 64px sans-serif';x.fillText('My Memory',220,330);c.toBlob(function(b){quickAdd({kind:'image',title:'صورة تجريبية',body:'',file:new File([b],'demo1.png',{type:'image/png'})})})})()" 7
  jso "(function(){var c=document.createElement('canvas');c.width=800;c.height=800;var x=c.getContext('2d');x.fillStyle='#F0C46E';x.fillRect(0,0,800,800);x.fillStyle='#0C1A1C';x.font='bold 60px sans-serif';x.fillText('DEMO',300,420);c.toBlob(function(b){quickAdd({kind:'image',title:'صورة ثانية',body:'',file:new File([b],'demo2.png',{type:'image/png'})})})})()" 7
  jso "quickAdd({kind:'audio',title:'تسجيل تجريبي',body:'',file:new File(['a'],'demo.m4a',{type:'audio/mp4'})})" 5
    jso "quickAdd({kind:'video',title:'فيديو تجريبي',body:'',file:new File(['v'],'demo.mp4',{type:'video/mp4'})})" 5
  top() { jso "(()=>{document.querySelectorAll('*').forEach(e=>{if(e.scrollTop)e.scrollTop=0;});window.scrollTo(0,0);})()" 1; }
  for k in image video audio file note link; do
    jso "S.query='';S.kindFilter='$k';applyTheme('light');show('recent')" 3; top; shot sec-$k-light.png
    jso "applyTheme('dark')" 2; top; shot sec-$k-dark.png
  done
  jso "S.kindFilter='';S.query='';applyTheme('light');openAdd('image')" 4
  jso "(function(){var c=document.createElement('canvas');c.width=600;c.height=400;var x=c.getContext('2d');x.fillStyle='#0f6b5f';x.fillRect(0,0,600,400);x.fillStyle='#fff';x.font='bold 40px sans-serif';x.fillText('PHOTO',210,220);c.toBlob(function(b){addPagePicked(new File([b],'44487.jpg',{type:'image/jpeg'}));})})()" 4
  top; shot add-image-light.png
  jso "applyTheme('dark')" 2; top; shot add-image-dark.png
  jso "applyTheme('light');openAdd('note')" 4; top; shot add-note-light.png
  jso "closeSheets();S.kindFilter='';S.query='';show('home');applyTheme('light');openItemSheet(activeItems().filter(function(i){return i.kind==='image'})[0])" 4; top; shot sheet-item-light.png
  jso "applyTheme('dark')" 2; top; shot sheet-item-dark.png
  jso "closeSheets();applyTheme('light');openItemSheet(activeItems().filter(function(i){return i.kind==='note'})[0])" 4; top; shot sheet-note-light.png
  jso "closeSheets();applyTheme('light');show('home');openSheet('sheet-add')" 3; top; shot sheet-add-light.png
  jso "applyTheme('dark')" 2; top; shot sheet-add-dark.png
  jso "closeSheets();applyTheme('light');S.kindFilter='image';show('recent')" 3; top; shot sec-image-meta.png
  jso "closeSheets();applyTheme('light');renderBackupCard();openSheet('sheet-backup')" 3; top; shot sheet-backup-light.png
  jso "applyTheme('dark')" 2; top; shot sheet-backup-dark.png
  jso "closeSheets();applyTheme('light');show('home');showUpdateCard({version:'3.8.99',apk_version_code:999,notes:'صفحة «من أنا» بتصميم جديد، بطاقة تحديث في الرئيسية، وإصلاح ترحيل بيانات الحسابات.'})" 3; shot upd-card-light.png
  jso "applyTheme('dark')" 2; shot upd-card-dark.png
  jso "applyTheme('light');(function(){var c=document.getElementById('upd-card');if(c)c.hidden=true;return 1})()" 1
  jso "closeSheets();applyTheme('light');show('aboutme')" 4; top; shot aboutme.png
  jso "(()=>{var d=document.querySelectorAll('.abx-list details');if(d[1])d[1].open=true;return 1})()" 2; shot aboutme-open.png
  jso "closeSheets();applyTheme('light');show('welcome')" 3; shot welcome-light.png
  # ---- فصل بيانات الحسابات: حساب جديد لازم يبدأ فاضي، والرجوع للحساب الأول يرجّع البيانات ----
  jso "closeSheets();applyTheme('light');show('recent')" 3; shot acct-before.png
  # اختبار حاسم: عدّ العناصر قبل/بعد إنشاء حساب جديد، والرجوع للحساب الأول — يُطبع في logcat
  jso "(function(){try{var o=[];o.push('s1='+accountScope());o.push('n1='+DB.load().items.length);createLocalAccount('سالم','تجربة','salem2@example.com');loadAll();o.push('s2='+accountScope());o.push('n2='+DB.load().items.length);signInLocal('abdullah@example.com');loadAll();o.push('s3='+accountScope());o.push('n3='+DB.load().items.length);o.push('keys='+Object.keys(localStorage).filter(function(k){return k.indexOf('mm_local_db_v1')===0}).join(','));console.log('ACCTTEST '+o.join(' | '));}catch(e){console.log('ACCTTEST ERR '+e);}return 1})()" 4
  jso "(function(){openAccountScreen();setTimeout(function(){document.getElementById('wc-create').click();},400);return 1})()" 3
  jso "(function(){var f=document.getElementById('wc-first'),l=document.getElementById('wc-last'),e=document.getElementById('wc-email');f.value='سالم';l.value='تجربة';e.value='salem2@example.com';document.getElementById('wc-create-go').click();return 1})()" 4
  jso "closeSheets();show('recent')" 3; shot acct-new-empty.png
  jso "(function(){openAccountScreen();setTimeout(function(){document.getElementById('wc-have').click();},400);return 1})()" 3
  jso "(function(){var e=document.getElementById('wc-si-email');e.value='abdullah@example.com';document.getElementById('wc-si-go').click();return 1})()" 4
  jso "closeSheets();show('recent')" 3; shot acct-back-data.png
  jso "closeSheets();applyTheme('light');S.kindFilter='image';show('recent');openSheet('sheet-sec')" 3; top; shot sheet-sort-light.png
  jso "applyTheme('dark')" 2; shot sheet-sort-dark.png
  jso "closeSheets();var b=document.getElementById('boot');if(b){b.style.display='block';b.style.opacity='1';b.hidden=false;}" 2; shot boot.png
  jso "var b=document.getElementById('boot');if(b){b.style.display='none';}" 1
  adb logcat -d > "$OUT/logcat-full.txt" 2>&1
  exit 0
fi

if [ "$2" = "full2" ]; then
  # فحص شامل ٢: قفل PIN، الخزنة، PDF، OCR، المشاركة، نص الحد، نسخ/استرجاع
  jso() { adb shell am broadcast -a com.mymemory.app.SHOW -n com.mymemory.app/.RestoreTestReceiver --es jsb64 "$(printf '%s' "$1" | base64 -w0)" >> "$OUT/js-errors.txt" 2>&1; sleep "${2:-2}"; }
  chk() { adb logcat -c; jso "console.log('CHK|$1|'+(function(){try{return String($2)}catch(e){return 'ERR '+e.message}})())" 2
    L=$(adb logcat -d 2>/dev/null | grep -o "CHK|$1|.*" | tail -1); [ -z "$L" ] && L="CHK|$1|NO-RESULT"; echo "$L" | tee -a "$OUT/full2.txt"; }
  adb uninstall com.mymemory.app >/dev/null 2>&1
  adb install -r app-release.apk || exit 1
  adb shell pm clear com.mymemory.app >/dev/null 2>&1
  adb shell appops set com.mymemory.app MANAGE_EXTERNAL_STORAGE allow
  adb shell pm grant com.mymemory.app android.permission.POST_NOTIFICATIONS >/dev/null 2>&1
  adb shell am start -n com.mymemory.app/.MainActivity >/dev/null 2>&1; sleep 8
  jso "document.getElementById('wc-create').click()" 2
  jso "(function(){var s=function(i,v){var x=document.getElementById(i);x.value=v;x.dispatchEvent(new Event('input'));};s('wc-first','Abdullah');s('wc-last','Musleh');s('wc-email','abdullah@test.com');return 1})()" 2
  jso "document.getElementById('wc-create-go').click()" 6
  jso "(function(){var b=document.getElementById('abx-ok');if(b)b.click();return 1})()" 3
  jso "closeSheets()" 2
  # ١) نص حد الملف (اللي كان ناقص التحقق البصري)
  jso "openAddSheet('image')" 3
  chk hint "document.getElementById('edit-hint').textContent"
  shot f2-01-hint.png
  jso "closeSheets()" 2
  # ٢) قفل PIN
  jso "(async function(){await setPin('1234');return 1})()" 4
  chk pin-set "!!(S.profile&&S.profile.pin_hash)"
  jso "lockApp()" 3
  chk locked "S.locked"
  shot f2-02-lock.png
  jso "(function(){pinBuf='9999';return 1})()" 1
  jso "tryUnlock()" 3
  chk pin-wrong "S.locked"
  jso "(function(){pinBuf='1234';return 1})()" 1
  jso "tryUnlock()" 3
  chk pin-right "S.locked"
  # ٣) الخزنة: سر بكلمة سر
  jso "S.vaultKey='مفتاحي'" 1
  jso "openAddSheet('secret')" 2
  jso "(function(){var t=document.getElementById('e-title');if(t){t.value='سر تجربة';t.dispatchEvent(new Event('input'))}var b=document.getElementById('e-secret');if(b){b.value='كلمة سر المخزن ٤٥٦';b.dispatchEvent(new Event('input'))}return 1})()" 2
  jso "(function(){document.getElementById('edit-form').dispatchEvent(new Event('submit'));return 1})()" 6
  chk vault-cipher "((S.items.filter(function(x){return x.kind==='secret'})[0]||{}).secret_cipher||'').length>10"
  chk vault-plain "((S.items.filter(function(x){return x.kind==='secret'})[0]||{}).body||'').indexOf('٤٥٦')>=0"
  adb logcat -c
  jso "(async function(){var it=S.items.filter(function(x){return x.kind==='secret'})[0];var ok='';try{var t=await decryptText(it.secret_cipher,it.secret_iv,'مفتاحي');ok=t}catch(e){ok='ERR'}console.log('DEC|good='+(ok.indexOf('٤٥٦')>=0?'match':'no')+'|len='+String(ok).length);return 1})()" 4
  adb logcat -d 2>/dev/null | grep -o "DEC|.*" | tail -1 | tee -a "$OUT/full2.txt"
  adb logcat -c
  jso "(async function(){var it=S.items.filter(function(x){return x.kind==='secret'})[0];var ok='';try{var t=await decryptText(it.secret_cipher,it.secret_iv,'مفتاح-غلط');ok=t}catch(e){ok='ERR'}console.log('DEC2|bad='+(ok.indexOf('٤٥٦')>=0?'leaked':'safe'));return 1})()" 4
  adb logcat -d 2>/dev/null | grep -o "DEC2|.*" | tail -1 | tee -a "$OUT/full2.txt"
  # ٤) PDF
  adb logcat -c
  jso "window.MMNative.mmTestPdf()" 8
  adb logcat -d 2>/dev/null | grep -o "pdf made [^ ]* [0-9]* pages=[0-9]*" | tail -1 | tee -a "$OUT/full2.txt"
  # ٥) OCR
  adb logcat -c
  jso "console.log('OCR|'+(function(){try{var k=(S.items.filter(function(x){return x.kind==='image'})[0]||{});return 'no-image'}catch(e){return 'ERR'}})())" 1
  jso "console.log('OCRCALL|'+(function(){try{return window.MMNative.ocrImage('')!==undefined?'responded':'none'}catch(e){return 'ERR '+e.message}})())" 3
  adb logcat -d 2>/dev/null | grep -o "OCRCALL|.*" | tail -1 | tee -a "$OUT/full2.txt"
  # ٦) المشاركة: ملف من التطبيق
  jso "(async function(){await addCreateRow({kind:'note',title:'مشاركة تجربة',body:'نص',tags:[],folder_id:null});return 1})()" 3
  PDFKEY=$(adb logcat -d 2>/dev/null | grep -o "pdf made [^ ]*" | tail -1 | awk '{print $3}')
  echo "PDFKEY=$PDFKEY" | tee -a "$OUT/full2.txt"
  adb logcat -c
  jso "window.MMNative.shareOut('$PDFKEY','مشاركة.pdf','application/pdf')" 3
  adb shell dumpsys activity activities 2>/dev/null | grep -io "chooseractivity\|resolveractivity" | head -1 | tee -a "$OUT/full2.txt"
  shot f2-03-share.png
  adb shell input keyevent 4; sleep 1
  # ٧) نسخ احتياطي ثم مسح ثم استرجاع (مع مسار .missing.json)
  jso "console.log('BK|'+(window.MMNative.runAutoBackupNow()||'EMPTY'))" 14
  adb shell pm clear com.mymemory.app >/dev/null 2>&1
  adb shell appops set com.mymemory.app MANAGE_EXTERNAL_STORAGE allow
  adb shell am start -n com.mymemory.app/.MainActivity >/dev/null 2>&1; sleep 8
  jso "document.getElementById('wc-create').click()" 2
  jso "(function(){var s=function(i,v){var x=document.getElementById(i);x.value=v;x.dispatchEvent(new Event('input'));};s('wc-first','Abdullah');s('wc-last','Musleh');s('wc-email','abdullah@test.com');return 1})()" 2
  jso "document.getElementById('wc-create-go').click()" 6
  jso "(function(){var b=document.getElementById('abx-ok');if(b)b.click();return 1})()" 3
  jso "closeSheets()" 2
  adb logcat -c
  jso "(async function(){var res=JSON.parse(window.MMNative.restoreTree('skip'));var items=res.items||[];var a=0,f=0;for(var i=0;i<items.length;i++){var it=items[i];try{await addCreateRow({id:uuid(),kind:it.kind,title:it.title||'',body:(it.file_missing?((it.body?it.body+'\n\n':'')+'الملف غير موجود'):(it.body||'')),url:it.url||null,tags:[],folder_id:null,file_path:it.file_path||null,file_name:it.file_name||null});a++}catch(e){f++}}console.log('REST|items='+items.length+' added='+a+' failed='+f+' total='+S.items.length);return 1})()" 16
  adb logcat -d 2>/dev/null | grep -o "REST|.*" | tail -1 | tee -a "$OUT/full2.txt"
  shot f2-04-restored.png
  echo "=== full2 ==="; cat "$OUT/full2.txt"
  exit 0
fi

if [ "$2" = "upd" ]; then
  # تحديث في الخلفية: DownloadManager يكمّل بعد إغلاق التطبيق، وبعدها يطلع المثبّت
  jso() { adb shell am broadcast -a com.mymemory.app.SHOW -n com.mymemory.app/.RestoreTestReceiver --es jsb64 "$(printf '%s' "$1" | base64 -w0)" >> "$OUT/js-errors.txt" 2>&1; sleep "${2:-2}"; }
  APKURL="https://github.com/abdullah713707297-hub/abdullah713707297-hub.github.io/releases/download/apk/mymemory.apk"
  adb uninstall com.mymemory.app >/dev/null 2>&1
  adb install -r app-release.apk || exit 1
  adb shell pm clear com.mymemory.app >/dev/null 2>&1
  adb shell appops set com.mymemory.app MANAGE_EXTERNAL_STORAGE allow
  adb shell appops set com.mymemory.app REQUEST_INSTALL_PACKAGES allow
  adb shell pm grant com.mymemory.app android.permission.POST_NOTIFICATIONS >/dev/null 2>&1
  adb shell am start -n com.mymemory.app/.MainActivity >/dev/null 2>&1; sleep 8
  jso "document.getElementById('wc-create').click()" 2
  jso "(function(){var s=function(i,v){var x=document.getElementById(i);x.value=v;x.dispatchEvent(new Event('input'));};s('wc-first','Abdullah');s('wc-last','Musleh');s('wc-email','abdullah@test.com');return 1})()" 2
  jso "document.getElementById('wc-create-go').click()" 6
  jso "(function(){var b=document.getElementById('abx-ok');if(b)b.click();return 1})()" 3
  jso "closeSheets()" 2
  adb logcat -c
  jso "window.MMNative.installUpdate('$APKURL')" 3
  adb logcat -d 2>/dev/null | grep -o "update enqueued id=[0-9]*" | tail -1 | tee -a "$OUT/upd.txt"
  shot up-01-started.png
  # نقفل التطبيق بالقوة فورًا (مثل ما يسوي المستخدم لما يسحب التطبيق ويسكّره)
  adb shell am force-stop com.mymemory.app
  echo "FORCE_STOPPED" | tee -a "$OUT/upd.txt"
  sleep 30
  adb shell ls -l "/sdcard/Android/data/com.mymemory.app/files/Download/" 2>&1 | tail -3 | tee -a "$OUT/upd.txt"
  adb shell dumpsys activity service com.android.providers.downloads 2>/dev/null | grep -o "status=[0-9]*\|downloads count[^,]*" | tail -3 | tee -a "$OUT/upd.txt"
  # نرجع نفتح التطبيق: لازم يكتشف التنزيل الخالص ويفتح المثبّت
  adb logcat -c
  adb shell am start -n com.mymemory.app/.MainActivity >/dev/null 2>&1; sleep 12
  adb logcat -d 2>/dev/null | grep -o "update status=[0-9]* id=[0-9]*" | tail -1 | tee -a "$OUT/upd.txt"
  adb shell dumpsys activity activities 2>/dev/null | grep -io "packageinstaller\|PackageInstallerActivity" | head -2 | tee -a "$OUT/upd.txt"
  shot up-02-after-reopen.png
  echo "=== upd ==="; cat "$OUT/upd.txt"
  exit 0
fi

if [ "$2" = "multi2" ]; then
  # اختيار عدة ملفات: وضع المنتقي + مسار الحفظ لعدة ملفات
  tapjs() {
    jso "(function(){var e=document.querySelector('$1');if(e)e.scrollIntoView({block:'center'});return 1})()" 2
    adb logcat -c
    jso "console.log('RECTX '+(function(){var e=document.querySelector('$1');if(!e)return 'none';var r=e.getBoundingClientRect();return Math.round(r.left+r.width*${2:-0.5})+' '+Math.round(r.top+r.height/2)+' '+innerWidth+' '+innerHeight})())" 2
    L=$(adb logcat -d 2>/dev/null | grep -o 'RECTX [0-9]* [0-9]* [0-9]* [0-9]*' | tail -1)
    X=$(echo "$L" | awk '{print $2}'); Y=$(echo "$L" | awk '{print $3}'); IW=$(echo "$L" | awk '{print $4}'); IH=$(echo "$L" | awk '{print $5}')
    [ -z "$X" ] && { echo "TAPJS '$1' NORECT" >> "$OUT/multi2.txt"; return 1; }
    SZ=$(adb shell wm size | sed 's/.*: //'); W=$(echo "$SZ" | cut -dx -f1); H=$(echo "$SZ" | cut -dx -f2)
    TX=$(python3 -c "print(int($X*$W/$IW))"); TY=$(python3 -c "print(int($Y*$H/$IH))")
    echo "TAPJS '$1' px=$TX,$TY" >> "$OUT/multi2.txt"; adb shell input tap $TX $TY; sleep 3
  }
  jso() { adb shell am broadcast -a com.mymemory.app.SHOW -n com.mymemory.app/.RestoreTestReceiver --es jsb64 "$(printf '%s' "$1" | base64 -w0)" >> "$OUT/js-errors.txt" 2>&1; sleep "${2:-2}"; }
  adb install -r app-release.apk >/dev/null 2>&1
  adb shell pm clear com.mymemory.app >/dev/null 2>&1
  adb shell appops set com.mymemory.app MANAGE_EXTERNAL_STORAGE allow
  adb shell pm grant com.mymemory.app android.permission.POST_NOTIFICATIONS >/dev/null 2>&1
  for i in 1 2 3; do adb push logo-circle.png "/sdcard/Download/mm$i.png" >/dev/null 2>&1; done
  adb shell am start -n com.mymemory.app/.MainActivity >/dev/null 2>&1; sleep 8
  jso "document.getElementById('wc-create').click()" 2
  jso "(function(){var s=function(i,v){var x=document.getElementById(i);x.value=v;x.dispatchEvent(new Event('input'));};s('wc-first','Abdullah');s('wc-last','Musleh');s('wc-email','abdullah@test.com');return 1})()" 2
  jso "document.getElementById('wc-create-go').click()" 6
  jso "(function(){var b=document.getElementById('abx-ok');if(b)b.click();return 1})()" 3
  jso "closeSheets()" 2
  # ١) افتح صفحة إضافة صورة واضغط زر الاختيار
  adb logcat -c
  jso "openAddSheet('image')" 3
  # لمسة حقيقية على زر «اختيار ملف» داخل ورقة الإضافة (النقر البرمجي على input مخفي ما يفتح المنتقي)
  SZ=$(adb shell wm size | sed 's/.*: //'); W=$(echo "$SZ" | cut -dx -f1); H=$(echo "$SZ" | cut -dx -f2)
  BX=$(python3 -c "print(int($W*0.5))"); BY=$(python3 -c "print(int($H*0.847))")
  echo "TAP_DROP px=$BX,$BY" >> "$OUT/multi2.txt"
  adb shell input tap $BX $BY; sleep 5
  adb logcat -d 2>/dev/null | grep -o "CHOOSER mode=.*" | tail -1 >> "$OUT/multi2.txt"
  shot mu-01-picker.png
  # نختار تطبيق «الملفات/التنزيلات» من ورقة الاختيار، بعدها نختار ملفين
  for LBL in "الملفات" "Files" "التنزيلات" "Downloads"; do
    T=$(python3 tools/tap_text.py "$LBL" 2>/dev/null | tail -1)
    case "$T" in [0-9]*" "[0-9]*) echo "CHOOSE_APP $LBL=$T" >> "$OUT/multi2.txt"; adb shell input tap $T; sleep 4; break;; esac
  done
  adb shell uiautomator dump /sdcard/ui2.xml >/dev/null 2>&1; adb shell cat /sdcard/ui2.xml > /tmp/ui2.xml 2>/dev/null; cp /tmp/ui2.xml "$OUT/ui-picker2.xml" 2>/dev/null
  shot mu-01b-list.png
  # ٢) جرّب نختار ملفين من المنتقي نفسه
  adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; adb shell cat /sdcard/ui.xml > /tmp/ui.xml 2>/dev/null; cp /tmp/ui.xml "$OUT/ui-picker.xml"
  P1=$(python3 - <<'PY'
import re,sys
x=open('/tmp/ui2.xml',encoding='utf-8',errors='ignore').read()
best=None
for m in re.finditer(r'<node[^>]*text="(mm[123]\.png)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', x):
    l,t,r,b=map(int,m.groups()[1:])
    print((l+r)//2,(t+b)//2); break
PY
)
  echo "PICK_FIRST=$P1" | tee -a "$OUT/multi2.txt"
  if [ -n "$P1" ]; then
    adb shell input swipe $P1 $P1 800   # ضغطة مطوّلة على أول ملف
    sleep 2
    P2=$(python3 - <<'PY'
import re
x=open('/tmp/ui2.xml',encoding='utf-8',errors='ignore').read()
for m in re.finditer(r'<node[^>]*text="(mm[123]\.png)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', x):
    l,t,r,b=map(int,m.groups()[1:])
    print((l+r)//2,(t+b)//2)
PY
)
    SECOND=$(echo "$P2" | sed -n 2p)
    if [ -n "$SECOND" ]; then adb shell input tap $SECOND; sleep 2; fi
    shot mu-02-selected.png
    T=$(python3 tools/tap_text.py "فتح" 2>/dev/null | tail -1)
    echo "OPEN_BTN=$T" | tee -a "$OUT/multi2.txt"
    case "$T" in [0-9]*" "[0-9]*) adb shell input tap $T; sleep 6;; esac
  fi
  jso "console.log('AFTERPICK files='+((document.getElementById('e-file').files||[]).length))" 2
  adb logcat -d 2>/dev/null | grep -o "AFTERPICK .*" | tail -1 | tee -a "$OUT/multi2.txt"
  shot mu-03-afterpick.png
  # ٣) مسار الحفظ لعدة ملفات (٣ ملفات مصطنعة عبر نفس الدالة)
  adb logcat -c
  jso "(async function(){var mk=function(n){var u=new Uint8Array(2048);return new File([u],n,{type:'image/png'})};var fs=[mk('a.png'),mk('b.png'),mk('c.png')];openAddSheet('image');addPagePickedMany(fs);return 1})()" 4
  jso "(function(){document.getElementById('add-save').click();return 1})()" 20
  jso "console.log('MULTI items='+S.items.filter(function(x){return x.kind==='image'}).length)" 3
  adb logcat -d 2>/dev/null | grep -o "MULTI items=.*" | tail -1 | tee -a "$OUT/multi2.txt"
  jso "(function(){var t=document.querySelector('.toast');console.log('TOASTM '+(t?t.textContent:'none'));return 1})()" 2
  adb logcat -d 2>/dev/null | grep -o "TOASTM .*" | tail -1 | tee -a "$OUT/multi2.txt"
  shot mu-04-saved.png
  echo "=== multi2 ==="; cat "$OUT/multi2.txt"
  exit 0
fi

if [ "$2" = "cam" ]; then
  # الكاميرا: الصلاحية، رسالة «ما فيه كاميرا»، ومسار الحفظ بصورة حقيقية
  jso() { adb shell am broadcast -a com.mymemory.app.SHOW -n com.mymemory.app/.RestoreTestReceiver --es jsb64 "$(printf '%s' "$1" | base64 -w0)" >> "$OUT/js-errors.txt" 2>&1; sleep "${2:-2}"; }
  adb uninstall com.mymemory.app >/dev/null 2>&1
  adb install -r app-release.apk || exit 1
  adb shell pm clear com.mymemory.app >/dev/null 2>&1
  adb shell appops set com.mymemory.app MANAGE_EXTERNAL_STORAGE allow
  adb shell pm grant com.mymemory.app android.permission.POST_NOTIFICATIONS >/dev/null 2>&1
  adb shell am start -n com.mymemory.app/.MainActivity >/dev/null 2>&1; sleep 8
  jso "document.getElementById('wc-create').click()" 2
  jso "(function(){var s=function(i,v){var x=document.getElementById(i);x.value=v;x.dispatchEvent(new Event('input'));};s('wc-first','Abdullah');s('wc-last','Musleh');s('wc-email','abdullah@test.com');return 1})()" 2
  jso "document.getElementById('wc-create-go').click()" 6
  jso "(function(){var b=document.getElementById('abx-ok');if(b)b.click();return 1})()" 3
  jso "closeSheets()" 2
  echo "PERM CAMERA in manifest: $(adb shell dumpsys package com.mymemory.app | grep -c 'android.permission.CAMERA')" | tee -a "$OUT/cam.txt"
  adb logcat -c
  jso "console.log('RESOLVE '+(function(){try{return window.MMNative?\"bridge-ok\":\"no-bridge\"}catch(e){return 'err'}})())" 2
  # ١) زر الكاميرا كما هو
  jso "shootPhoto()" 6
  adb logcat -d 2>/dev/null | grep -o "no camera app resolved" | tail -1 | tee -a "$OUT/cam.txt"
  jso "(function(){var t=document.querySelector('.toast');console.log('TOAST1 '+(t?t.textContent:'none'));return 1})()" 2
  adb logcat -d 2>/dev/null | grep -o "TOAST1 .*" | tail -1 | tee -a "$OUT/cam.txt"
  shot cam-01-nocamera.png
  # ٢) مسار الحفظ بصورة حقيقية (خطاف debug فقط)
  adb logcat -c
  jso "window.MMNative.mmTestPhoto()" 6
  adb logcat -d 2>/dev/null | grep -o "test photo [0-9]*" | tail -1 | tee -a "$OUT/cam.txt"
  jso "console.log('IMG items='+S.items.filter(function(x){return x.kind==='image'}).length+' size='+((S.items.filter(function(x){return x.kind==='image'})[0]||{}).file_size||0))" 3
  adb logcat -d 2>/dev/null | grep -o "IMG items=.*" | tail -1 | tee -a "$OUT/cam.txt"
  shot cam-02-saved.png
  # ٣) قائمة ⋮: المربع التعريفي انتقل لها، وطلع من الإعدادات
  jso "show('menu')" 3
  jso "console.log('MENUBOX '+(document.querySelector('#screen-menu #btn-aboutbox')?'in-menu':'missing'))" 2
  adb logcat -d 2>/dev/null | grep -o "MENUBOX .*" | tail -1 | tee -a "$OUT/cam.txt"
  jso "show('settings')" 3
  jso "console.log('SETBOX '+(document.querySelector('#screen-settings #btn-aboutbox')?'still-there':'gone'))" 2
  adb logcat -d 2>/dev/null | grep -o "SETBOX .*" | tail -1 | tee -a "$OUT/cam.txt"
  jso "show('menu')" 2; shot cam-03-menu.png
  # فتح المربع من القائمة
  jso "(function(){var b=document.querySelector('#screen-menu #btn-aboutbox');if(b)b.click();return 1})()" 3
  jso "console.log('BOXOPEN '+((document.querySelector('#sheet-aboutbox')&&!document.querySelector('#sheet-aboutbox').hidden)?'open':'closed'))" 2
  adb logcat -d 2>/dev/null | grep -o "BOXOPEN .*" | tail -1 | tee -a "$OUT/cam.txt"
  shot cam-04-aboutbox.png
  echo "=== cam ==="; cat "$OUT/cam.txt"
  exit 0
fi

if [ "$2" = "big" ]; then
  # ملف كبير: نسخ على أجزاء بدون تحميله كله في الذاكرة + نص الحد الجديد
  jso() { adb shell am broadcast -a com.mymemory.app.SHOW -n com.mymemory.app/.RestoreTestReceiver --es jsb64 "$(printf '%s' "$1" | base64 -w0)" >> "$OUT/js-errors.txt" 2>&1; sleep "${2:-2}"; }
  adb uninstall com.mymemory.app >/dev/null 2>&1
  adb install -r app-release.apk || exit 1
  adb shell pm clear com.mymemory.app >/dev/null 2>&1
  adb shell appops set com.mymemory.app MANAGE_EXTERNAL_STORAGE allow
  adb shell pm grant com.mymemory.app android.permission.POST_NOTIFICATIONS >/dev/null 2>&1
  adb shell am start -n com.mymemory.app/.MainActivity >/dev/null 2>&1; sleep 8
  jso "document.getElementById('wc-create').click()" 2
  jso "(function(){var s=function(i,v){var x=document.getElementById(i);x.value=v;x.dispatchEvent(new Event('input'));};s('wc-first','Abdullah');s('wc-last','Musleh');s('wc-email','abdullah@test.com');return 1})()" 2
  jso "document.getElementById('wc-create-go').click()" 6
  jso "(function(){var b=document.getElementById('abx-ok');if(b)b.click();return 1})()" 3
  jso "closeSheets()" 2
  adb logcat -c
  jso "(async function(){var MB=150;var one=new Uint8Array(1024*1024);var parts=[];for(var i=0;i<MB;i++)parts.push(new Blob([one]));var f=new File(parts,'كبير.bin',{type:'application/octet-stream'});var t0=performance.now();var p=await uploadFile(f,'bigtest',function(){});var nm=flatName(p);var sz=window.MMNative.endAppFile(nm);console.log('BIG bytes='+f.size+' ms='+Math.round(performance.now()-t0)+' native='+sz+' ok='+(sz===f.size));return 1})()" 60
  adb logcat -d 2>/dev/null | grep -o "BIG .*\|IDB skip .*" | tail -3 | tee -a "$OUT/big.txt"
  jso "console.log('ALIVE items='+S.items.length+' route='+S.route)" 2
  adb logcat -d 2>/dev/null | grep -o "ALIVE .*" | tail -1 | tee -a "$OUT/big.txt"
  # نص الحد في ورقة الإضافة
  jso "(async function(){await addCreateRow({kind:'file',title:'ملف تجربة',body:'',tags:[],folder_id:null,file_path:null,file_name:null});var it=S.items[0];openItem(it);return 1})()" 5
  jso "(function(){var e=document.getElementById('edit-hint');console.log('HINT '+(e?e.textContent:'none'));return 1})()" 2
  adb logcat -d 2>/dev/null | grep -o "HINT .*" | tail -1 | tee -a "$OUT/big.txt"
  shot big-01.png
  echo "=== big ==="; cat "$OUT/big.txt"
  exit 0
fi

if [ "$2" = "restui" ]; then
  # استرجاع من زر الشاشة الحقيقي: التوست + علامة «الملف غير موجود»
  jso() { adb shell am broadcast -a com.mymemory.app.SHOW -n com.mymemory.app/.RestoreTestReceiver --es jsb64 "$(printf '%s' "$1" | base64 -w0)" >> "$OUT/js-errors.txt" 2>&1; sleep "${2:-2}"; }
  tapjs() {
    jso "(function(){var e=document.querySelector('$1');if(e)e.scrollIntoView({block:'center'});return 1})()" 2
    adb logcat -c
    jso "console.log('RECTX '+(function(){var e=document.querySelector('$1');if(!e)return 'none';var r=e.getBoundingClientRect();return Math.round(r.left+r.width*${2:-0.5})+' '+Math.round(r.top+r.height/2)+' '+innerWidth+' '+innerHeight})())" 2
    L=$(adb logcat -d 2>/dev/null | grep -o 'RECTX [0-9]* [0-9]* [0-9]* [0-9]*' | tail -1)
    X=$(echo "$L" | awk '{print $2}'); Y=$(echo "$L" | awk '{print $3}'); IW=$(echo "$L" | awk '{print $4}'); IH=$(echo "$L" | awk '{print $5}')
    [ -z "$X" ] && { echo "TAPJS '$1' NORECT" >> "$OUT/restui.txt"; return 1; }
    SZ=$(adb shell wm size | sed 's/.*: //'); W=$(echo "$SZ" | cut -dx -f1); H=$(echo "$SZ" | cut -dx -f2)
    TX=$(python3 -c "print(int($X*$W/$IW))"); TY=$(python3 -c "print(int($Y*$H/$IH))")
    echo "TAPJS '$1' px=$TX,$TY" >> "$OUT/restui.txt"; adb shell input tap $TX $TY; sleep 3
  }
  adb uninstall com.mymemory.app >/dev/null 2>&1
  adb install -r app-release.apk || exit 1
  adb shell pm clear com.mymemory.app >/dev/null 2>&1
  adb shell appops set com.mymemory.app MANAGE_EXTERNAL_STORAGE allow
  adb shell pm grant com.mymemory.app android.permission.POST_NOTIFICATIONS >/dev/null 2>&1
  adb shell am start -n com.mymemory.app/.MainActivity >/dev/null 2>&1; sleep 8
  jso "document.getElementById('wc-create').click()" 2
  jso "(function(){var s=function(i,v){var x=document.getElementById(i);x.value=v;x.dispatchEvent(new Event('input'));};s('wc-first','Abdullah');s('wc-last','Musleh');s('wc-email','abdullah@test.com');return 1})()" 2
  jso "document.getElementById('wc-create-go').click()" 6
  jso "(function(){var b=document.getElementById('abx-ok');if(b)b.click();return 1})()" 3
  jso "closeSheets()" 2
  jso "(async function(){var mk=[['note','ملاحظة اختبار','محتوى ١٢٣'],['link','رابط اختبار',null],['secret','سر اختبار','كلمة سر'],['file','ملف اختبار',null],['audio','تسجيل اختبار',null],['image','صورة اختبار',null]];for(var i=0;i<mk.length;i++){await addCreateRow({kind:mk[i][0],title:mk[i][1],body:mk[i][2]||'',url:mk[i][0]==='link'?'https://example.com':null,tags:[],folder_id:null,file_path:null,file_name:null})}console.log('ADDED '+S.items.length);return 1})()" 9
  jso "console.log('BK|'+(window.MMNative.runAutoBackupNow()||'EMPTY'))" 14
  adb shell pm clear com.mymemory.app >/dev/null 2>&1
  adb shell appops set com.mymemory.app MANAGE_EXTERNAL_STORAGE allow
  adb shell am start -n com.mymemory.app/.MainActivity >/dev/null 2>&1; sleep 8
  jso "document.getElementById('wc-create').click()" 2
  jso "(function(){var s=function(i,v){var x=document.getElementById(i);x.value=v;x.dispatchEvent(new Event('input'));};s('wc-first','Abdullah');s('wc-last','Musleh');s('wc-email','abdullah@test.com');return 1})()" 2
  jso "document.getElementById('wc-create-go').click()" 6
  jso "(function(){var b=document.getElementById('abx-ok');if(b)b.click();return 1})()" 3
  jso "closeSheets()" 2
  jso "show('backup')" 3
  shot ru-00-backup.png
  # زر الاستعادة الحقيقي
  adb logcat -c
  tapjs "#btn-tree-restore" 0.5
  sleep 8
  adb logcat -d 2>/dev/null | grep -o "TOAST[^\"]\{0,120\}" | tail -3 >> "$OUT/restui.txt"
  jso "(function(){var t=document.querySelector('.toast');console.log('TOASTTXT '+(t?t.textContent:'none'));return 1})()" 2
  adb logcat -d 2>/dev/null | grep -o "TOASTTXT .*" | tail -1 | tee -a "$OUT/restui.txt"
  jso "console.log('COUNT total='+S.items.length+' missing='+S.items.filter(function(x){return (x.body||'').indexOf('الملف غير موجود')>=0}).length)" 2
  adb logcat -d 2>/dev/null | grep -o "COUNT .*" | tail -1 | tee -a "$OUT/restui.txt"
  shot ru-01-restored.png
  # افتح عنصر «ملف اختبار» وشوف الملاحظة
  jso "(function(){var it=S.items.filter(function(x){return x.kind==='file'})[0];if(!it){console.log('NO_FILE_ITEM');return 1}openItem(it);return 1})()" 4
  shot ru-02-item.png
  jso "closeSheets()" 2
  echo "=== restui ==="; cat "$OUT/restui.txt"
  exit 0
fi

if [ "$2" = "rest" ]; then
  # استرجاع مفصّل: كل عنصر على حدة مع سبب أي فشل
  jso() { adb shell am broadcast -a com.mymemory.app.SHOW -n com.mymemory.app/.RestoreTestReceiver --es jsb64 "$(printf '%s' "$1" | base64 -w0)" >> "$OUT/js-errors.txt" 2>&1; sleep "${2:-2}"; }
  adb uninstall com.mymemory.app >/dev/null 2>&1
  adb install -r app-release.apk || exit 1
  adb shell pm clear com.mymemory.app >/dev/null 2>&1
  adb shell appops set com.mymemory.app MANAGE_EXTERNAL_STORAGE allow
  adb shell pm grant com.mymemory.app android.permission.POST_NOTIFICATIONS >/dev/null 2>&1
  adb shell am start -n com.mymemory.app/.MainActivity >/dev/null 2>&1; sleep 8
  jso "document.getElementById('wc-create').click()" 2
  jso "(function(){var s=function(i,v){var x=document.getElementById(i);x.value=v;x.dispatchEvent(new Event('input'));};s('wc-first','Abdullah');s('wc-last','Musleh');s('wc-email','abdullah@test.com');return 1})()" 2
  jso "document.getElementById('wc-create-go').click()" 6
  jso "(function(){var b=document.getElementById('abx-ok');if(b)b.click();return 1})()" 3
  jso "closeSheets()" 2
  jso "(async function(){var mk=[['note','ملاحظة اختبار','محتوى ١٢٣'],['link','رابط اختبار',null],['secret','سر اختبار','كلمة سر'],['file','ملف اختبار',null],['audio','تسجيل اختبار',null],['image','صورة اختبار',null]];for(var i=0;i<mk.length;i++){await addCreateRow({kind:mk[i][0],title:mk[i][1],body:mk[i][2]||'',url:mk[i][0]==='link'?'https://example.com':null,tags:[],folder_id:null,file_path:null,file_name:null})}console.log('ADDED '+S.items.length);return 1})()" 9
  jso "console.log('BK|'+(window.MMNative.runAutoBackupNow()||'EMPTY'))" 14
  adb shell ls "/sdcard/Download/ذاكرتي/النسخ الاحتياطية" 2>&1 | tee -a "$OUT/rest.txt"
  adb shell pm clear com.mymemory.app >/dev/null 2>&1
  adb shell appops set com.mymemory.app MANAGE_EXTERNAL_STORAGE allow
  adb shell am start -n com.mymemory.app/.MainActivity >/dev/null 2>&1; sleep 8
  jso "document.getElementById('wc-create').click()" 2
  jso "(function(){var s=function(i,v){var x=document.getElementById(i);x.value=v;x.dispatchEvent(new Event('input'));};s('wc-first','Abdullah');s('wc-last','Musleh');s('wc-email','abdullah@test.com');return 1})()" 2
  jso "document.getElementById('wc-create-go').click()" 6
  jso "(function(){var b=document.getElementById('abx-ok');if(b)b.click();return 1})()" 3
  jso "closeSheets()" 2
  adb logcat -c
  jso "(async function(){var res=JSON.parse(window.MMNative.restoreTree('skip'));var items=res.items||[];console.log('RT items='+items.length+' kinds='+items.map(function(x){return x.kind}).join(','));var added=0,fail=0;for(var i=0;i<items.length;i++){var it=items[i];try{await addCreateRow({id:uuid(),kind:it.kind,title:it.title||'',body:it.body||'',url:it.url||null,tags:[],folder_id:null,file_path:it.file_path||null,file_name:it.file_name||null});added++}catch(e){fail++;console.log('FAILED kind='+it.kind+' title='+(it.title||'')+' err='+e.message)}}console.log('RESTORED added='+added+' failed='+fail+' total='+S.items.length);return 1})()" 16
  adb logcat -d 2>/dev/null | grep -o "RT items=.*\|FAILED .*\|RESTORED .*" | tee -a "$OUT/rest.txt"
  echo "=== rest ==="; cat "$OUT/rest.txt"
  exit 0
fi

if [ "$2" = "full" ]; then
  # فحص شامل: إضافة كل نوع، تعديل، حذف، مفضلة، بحث، نسخ احتياطي، استرجاع، وضعين
  jso() { adb shell am broadcast -a com.mymemory.app.SHOW -n com.mymemory.app/.RestoreTestReceiver --es jsb64 "$(printf '%s' "$1" | base64 -w0)" >> "$OUT/js-errors.txt" 2>&1; sleep "${2:-2}"; }
  chk() { # chk NAME EXPR
    adb logcat -c
    jso "console.log('CHK|$1|'+(function(){try{return String($2)}catch(e){return 'ERR '+e.message}})())" 2
    L=$(adb logcat -d 2>/dev/null | grep -o "CHK|$1|.*" | tail -1)
    [ -z "$L" ] && L="CHK|$1|NO-RESULT"
    echo "$L" | tee -a "$OUT/full.txt"
  }
  adb uninstall com.mymemory.app >/dev/null 2>&1
  adb install -r app-release.apk || exit 1
  adb shell pm clear com.mymemory.app >/dev/null 2>&1
  adb shell appops set com.mymemory.app MANAGE_EXTERNAL_STORAGE allow
  adb shell pm grant com.mymemory.app android.permission.POST_NOTIFICATIONS >/dev/null 2>&1
  adb shell pm grant com.mymemory.app android.permission.RECORD_AUDIO >/dev/null 2>&1
  adb shell am start -n com.mymemory.app/.MainActivity >/dev/null 2>&1; sleep 8
  # حساب محلي
  jso "document.getElementById('wc-create').click()" 2
  jso "(function(){var s=function(i,v){var x=document.getElementById(i);x.value=v;x.dispatchEvent(new Event('input'));};s('wc-first','Abdullah');s('wc-last','Musleh');s('wc-email','abdullah@test.com');return 1})()" 2
  jso "document.getElementById('wc-create-go').click()" 6
  jso "(function(){var b=document.getElementById('abx-ok');if(b)b.click();return 1})()" 3
  jso "closeSheets()" 2
  jso "applyTheme('light')" 2
  chk account "S.account?S.account.email:'none'"
  # ١) إضافة كل الأنواع
  jso "(async function(){var mk=[['note','ملاحظة اختبار','محتوى الملاحظة ١٢٣'],['link','رابط اختبار',null],['secret','سر اختبار','كلمة سر ١٢٣٤'],['file','ملف اختبار',null],['audio','تسجيل اختبار',null],['image','صورة اختبار',null]];for(var i=0;i<mk.length;i++){await addCreateRow({kind:mk[i][0],title:mk[i][1],body:mk[i][2]||'',url:mk[i][0]==='link'?'https://example.com':null,tags:[],folder_id:null,file_path:null,file_name:null})}console.log('ADDED '+S.items.length);return 1})()" 9
  for k in note link secret file audio image; do chk "add-$k" "S.items.filter(function(x){return x.kind==='$k'}).length"; done
  chk add-total "S.items.length"
  shot full-01-home.png
  # ٢) تعديل
  jso "(async function(){var it=S.items.filter(function(x){return x.kind==='note'})[0];if(!it){console.log('NO_NOTE');return 1}it.title='عنوان معدّل';it.body='نص معدّل بعد التحرير';saveCache();await rest('items',{method:'PATCH',filters:'id=eq.'+it.id,body:{title:it.title,body:it.body}});console.log('EDITED '+it.id);return 1})()" 5
  chk edit-title "S.items.filter(function(x){return x.kind==='note'})[0].title"
  # ٣) مفضلة
  jso "(async function(){var it=S.items.filter(function(x){return x.kind==='note'})[0];await toggleFav(it);console.log('FAV '+!!it.favorite);return 1})()" 4
  chk favorite "!!(S.items.filter(function(x){return x.kind==='note'})[0].favorite)"
  jso "(async function(){var it=S.items.filter(function(x){return x.kind==='note'})[0];await toggleFav(it);return 1})()" 3
  # ٤) بحث
  adb logcat -c
  jso "(function(){show('recent');var q=document.getElementById('search');if(!q){console.log('NO_SEARCH');return 1}q.value='معدّل';q.dispatchEvent(new Event('input'));console.log('SEARCHQ '+S.query);return 1})()" 3
  shot full-02-search.png
  chk search-hits "(document.body.innerText.match(/عنوان معدّل/g)||[]).length"
  jso "(function(){var q=document.getElementById('search');if(q){q.value='';q.dispatchEvent(new Event('input'))}S.query='';refreshLists();return 1})()" 2
  # ٥) حذف + سلة + استرجاع
  jso "(async function(){var it=S.items.filter(function(x){return x.kind==='link'})[0];await softDelete(it);console.log('DEL '+it.id);return 1})()" 4
  chk trash-count "trashedItems().length"
  shot full-03-trash.png
  jso "(async function(){var it=trashedItems()[0];if(!it){console.log('NO_TRASH');return 1}await restoreItem(it);return 1})()" 4
  chk trash-after-restore "trashedItems().length"
  # ٦) ثبات بعد إغلاق التطبيق
  adb shell am force-stop com.mymemory.app; sleep 1
  adb shell am start -n com.mymemory.app/.MainActivity >/dev/null 2>&1; sleep 7
  jso "(function(){var b=document.getElementById('abx-ok');if(b)b.click();return 1})()" 2
  jso "closeSheets()" 2
  chk persist-items "S.items.length"
  chk persist-edit "S.items.filter(function(x){return x.kind==='note'})[0].title"
  # ٧) نسخة احتياطية يدوية الآن + مسارها
  adb logcat -c
  jso "console.log('BK|'+(window.MMNative.runAutoBackupNow()||'EMPTY'))" 12
  adb logcat -d 2>/dev/null | grep -o "BK|.*" | tail -1 | tee -a "$OUT/full.txt"
  adb shell ls -l "/sdcard/Download/ذاكرتي/النسخ الاحتياطية/" 2>&1 | tail -5 | tee -a "$OUT/full.txt"
  adb shell ls "/sdcard/Download/ذاكرتي/" 2>&1 | tee -a "$OUT/full.txt"
  # ٨) الاسترجاع الحقيقي: مسح بيانات التطبيق ثم استرجاع من المجلد
  adb shell pm clear com.mymemory.app >/dev/null 2>&1
  adb shell appops set com.mymemory.app MANAGE_EXTERNAL_STORAGE allow
  adb shell am start -n com.mymemory.app/.MainActivity >/dev/null 2>&1; sleep 8
  jso "document.getElementById('wc-create').click()" 2
  jso "(function(){var s=function(i,v){var x=document.getElementById(i);x.value=v;x.dispatchEvent(new Event('input'));};s('wc-first','Abdullah');s('wc-last','Musleh');s('wc-email','abdullah@test.com');return 1})()" 2
  jso "document.getElementById('wc-create-go').click()" 6
  jso "(function(){var b=document.getElementById('abx-ok');if(b)b.click();return 1})()" 3
  jso "closeSheets()" 2
  chk after-wipe "S.items.length"
  adb logcat -c
  jso "(function(){var r=window.MMNative.restoreTree('skip');console.log('RT|'+r);return 1})()" 3
  jso "(async function(){var res=JSON.parse(window.MMNative.restoreTree('skip'));var items=res.items||[];var added=0;for(var i=0;i<items.length;i++){var it=items[i];await addCreateRow({id:uuid(),kind:it.kind,title:it.title||'',body:it.body||'',url:it.url||null,tags:[],folder_id:null,file_path:it.file_path||null,file_name:it.file_name||null});added++}console.log('RESTORED '+added);return 1})()" 12
  chk restore-count "S.items.length"
  shot full-04-restored.png
  # ٩) الوضع الليلي
  jso "applyTheme('dark')" 2; shot full-05-dark.png
  jso "applyTheme('light')" 1
  echo "=== full ==="; cat "$OUT/full.txt"
  adb logcat -d > "$OUT/logcat-full.txt" 2>&1
  exit 0
fi

if [ "$2" = "toggle" ]; then
  # مفتاح النسخ التلقائي في الرئيسية: الشكل والحالة والجدول
  jso() { adb shell am broadcast -a com.mymemory.app.SHOW -n com.mymemory.app/.RestoreTestReceiver --es jsb64 "$(printf '%s' "$1" | base64 -w0)" >> "$OUT/js-errors.txt" 2>&1; sleep "${2:-2}"; }
  tapjs() {
    jso "(function(){var e=document.querySelector('$1');if(e)e.scrollIntoView({block:'center'});return 1})()" 2
    jso "console.log('RECTX '+(function(){var e=document.querySelector('$1');if(!e)return 'none';var r=e.getBoundingClientRect();var fx=${2:-0.5};return Math.round(r.left+r.width*fx)+' '+Math.round(r.top+r.height/2)+' '+innerWidth+' '+innerHeight})())" 2
    L=$(adb logcat -d 2>/dev/null | grep -o 'RECTX [0-9]* [0-9]* [0-9]* [0-9]*' | tail -1)
    X=$(echo "$L" | awk '{print $2}'); Y=$(echo "$L" | awk '{print $3}'); IW=$(echo "$L" | awk '{print $4}'); IH=$(echo "$L" | awk '{print $5}')
    if [ -z "$X" ] || [ -z "$IW" ]; then echo "TAPJS '$1' NORECT"; return 1; fi
    SZ=$(adb shell wm size | sed 's/.*: //'); W=$(echo "$SZ" | cut -dx -f1); H=$(echo "$SZ" | cut -dx -f2)
    TX=$(python3 -c "print(int($X*$W/$IW))"); TY=$(python3 -c "print(int($Y*$H/$IH))")
    echo "TAPJS '$1' px=$TX,$TY"; adb shell input tap $TX $TY; sleep 3
  }
  adb uninstall com.mymemory.app >/dev/null 2>&1
  adb install -r app-release.apk || exit 1
  adb shell pm clear com.mymemory.app >/dev/null 2>&1
  adb shell appops set com.mymemory.app MANAGE_EXTERNAL_STORAGE allow
  adb shell pm grant com.mymemory.app android.permission.POST_NOTIFICATIONS >/dev/null 2>&1
  adb shell am start -n com.mymemory.app/.MainActivity >/dev/null 2>&1; sleep 8
  jso "document.getElementById('wc-create').click()"
  jso "(function(){var s=function(i,v){var x=document.getElementById(i);x.value=v;x.dispatchEvent(new Event('input'));};s('wc-first','Abdullah');s('wc-last','Musleh');s('wc-email','abdullah@test.com');return 1})()"
  jso "document.getElementById('wc-create-go').click()" 6
  jso "(function(){var b=document.getElementById('abx-ok');if(b)b.click();return 1})()" 3
  jso "closeSheets()" 2
  jso "applyTheme('light')" 2
  st() { jso "console.log('SW state='+(document.getElementById('btn-auto-bk-2').classList.contains('on')?'on':'off')+' aria='+document.getElementById('btn-auto-bk-2').getAttribute('aria-pressed')+' native='+window.MMNative.autoBackupEnabled())" 2; adb logcat -d 2>/dev/null | grep -o "SW .*" | tail -1; }
  st >> "$OUT/toggle.txt"
  adb shell dumpsys alarm 2>/dev/null | grep -c "com.mymemory.app.AUTOBACKUP" >> "$OUT/toggle.txt"
  tapjs "#btn-auto-bk-2" 0.22
  st >> "$OUT/toggle.txt"; shot tg-01-off.png
  adb shell dumpsys alarm 2>/dev/null | grep -c "com.mymemory.app.AUTOBACKUP" >> "$OUT/toggle.txt"
  tapjs "#btn-auto-bk-2" 0.22
  st >> "$OUT/toggle.txt"; shot tg-02-on.png
  adb shell dumpsys alarm 2>/dev/null | grep -A3 "com.mymemory.app.AUTOBACKUP" | grep -o "when=.*" | head -1 >> "$OUT/toggle.txt"
  # إعادة فتح التطبيق: الحالة تبقى
  tapjs "#btn-auto-bk-2" 0.22
  adb shell am force-stop com.mymemory.app; sleep 1
  adb shell am start -n com.mymemory.app/.MainActivity >/dev/null 2>&1; sleep 7
  jso "(function(){var b=document.getElementById('abx-ok');if(b)b.click();return 1})()" 2
  jso "closeSheets()" 2
  st >> "$OUT/toggle.txt"
  shot tg-03-reopen.png
  echo "=== toggle ==="; cat "$OUT/toggle.txt"
  adb logcat -d > "$OUT/logcat-full.txt" 2>&1
  exit 0
fi

if [ "$2" = "multi" ]; then
  # اختيار عدة صور مرة وحدة: نفس مسار addPagePickedMany + زر الحفظ، والملاحظة تنطبق على الكل
  jso() { adb shell am broadcast -a com.mymemory.app.SHOW -n com.mymemory.app/.RestoreTestReceiver --es jsb64 "$(printf '%s' "$1" | base64 -w0)" >> "$OUT/js-errors.txt" 2>&1; sleep "${2:-2}"; }
  adb uninstall com.mymemory.app >/dev/null 2>&1
  adb install -r app-release.apk || exit 1
  adb shell pm clear com.mymemory.app >/dev/null 2>&1
  adb shell appops set com.mymemory.app MANAGE_EXTERNAL_STORAGE allow
  adb shell am start -n com.mymemory.app/.MainActivity >/dev/null 2>&1; sleep 8
  jso "document.getElementById('wc-create').click()"
  jso "(function(){var s=function(i,v){var x=document.getElementById(i);x.value=v;x.dispatchEvent(new Event('input'));};s('wc-first','Abdullah');s('wc-last','Musleh');s('wc-email','abdullah@test.com');return 1})()"
  jso "document.getElementById('wc-create-go').click()" 6
  jso "(function(){var b=document.getElementById('abx-ok');if(b)b.click();return 1})()" 3
  jso "closeSheets()" 2
  jso "applyTheme('light')" 2
  jso "openAdd('image')" 4
  jso "(function(){function mk(i){var c=document.createElement('canvas');c.width=300;c.height=300;var x=c.getContext('2d');x.fillStyle=['#0E7C6B','#B08A3E','#2A6FB0'][i];x.fillRect(0,0,300,300);x.fillStyle='#fff';x.font='bold 48px sans-serif';x.fillText('P'+(i+1),110,170);var url=c.toDataURL('image/png');var bin=atob(url.split(',')[1]);var u=new Uint8Array(bin.length);for(var k=0;k<bin.length;k++)u[k]=bin.charCodeAt(k);return new File([u],'multi-'+(i+1)+'.png',{type:'image/png'})}var files=[mk(0),mk(1),mk(2)];addPagePickedMany(files);var n=document.getElementById('add-note');if(n)n.value='ملاحظة واحدة للثلاثة';console.log('MULTI picked='+S.pendingFiles.length+' save='+document.getElementById('add-save').textContent);return 1})()" 5
  shot mu-01-picked.png
  adb logcat -d 2>/dev/null | grep -o "MULTI .*" | tail -1 > "$OUT/multi.txt"
  jso "document.getElementById('add-save').click()" 25
  shot mu-02-saved.png
  jso "console.log('MULTIRES items='+activeItems().length+' titles='+activeItems().map(function(i){return i.title+'/'+(i.body||'')}).join(' | '))" 2
  adb logcat -d 2>/dev/null | grep -o "MULTIRES .*" | tail -1 >> "$OUT/multi.txt"
  jso "S.kindFilter='image';S.query='';show('recent')" 3
  sleep 2; shot mu-03-grid.png
  echo "=== multi ==="; cat "$OUT/multi.txt"
  adb logcat -d > "$OUT/logcat-full.txt" 2>&1
  exit 0
fi

if [ "$2" = "shotslight" ]; then
  # لقطات كاملة بالوضع الفاتح لوكيل الفيديو — بيانات تجريبية بس
  jso() { adb shell am broadcast -a com.mymemory.app.SHOW -n com.mymemory.app/.RestoreTestReceiver --es jsb64 "$(printf '%s' "$1" | base64 -w0)" >> "$OUT/js-errors.txt" 2>&1; sleep "${2:-2}"; }
  adb uninstall com.mymemory.app >/dev/null 2>&1
  adb install -r app-release.apk || exit 1
  adb shell pm clear com.mymemory.app >/dev/null 2>&1
  adb shell appops set com.mymemory.app MANAGE_EXTERNAL_STORAGE allow
  adb shell pm grant com.mymemory.app android.permission.POST_NOTIFICATIONS >/dev/null 2>&1
  adb shell am start -n com.mymemory.app/.MainActivity >/dev/null 2>&1; sleep 8
  jso "document.getElementById('wc-create').click()"
  jso "(function(){var s=function(i,v){var x=document.getElementById(i);x.value=v;x.dispatchEvent(new Event('input'));};s('wc-first','تجربة');s('wc-last','');s('wc-email','demo@example.com');return 1})()"
  jso "document.getElementById('wc-create-go').click()" 6
  jso "(function(){var b=document.getElementById('abx-ok');if(b)b.click();return 1})()" 3
  jso "closeSheets()" 2
  jso "applyTheme('light')" 2
  # بيانات تجريبية
  jso "quickAdd({kind:'note',title:'قائمة مشتريات',body:'حليب، خبز، قهوة',file:null})" 4
  jso "quickAdd({kind:'link',title:'مقال عن الذاكرة',body:'',url:'https://example.com/memory'})" 4
  jso "quickAdd({kind:'note',title:'فكرة مشروع',body:'تطبيق يحفظ كل شي',file:null})" 4
  jso "(function(){var c=document.createElement('canvas');c.width=900;c.height=600;var x=c.getContext('2d');var g=x.createLinearGradient(0,0,900,600);g.addColorStop(0,'#0E7C6B');g.addColorStop(1,'#B08A3E');x.fillStyle=g;x.fillRect(0,0,900,600);x.fillStyle='#fff';x.font='bold 64px sans-serif';x.fillText('My Memory',220,330);c.toBlob(function(b){quickAdd({kind:'image',title:'صورة تجريبية',body:'',file:new File([b],'demo1.png',{type:'image/png'})})})})()" 8
  jso "(function(){var c=document.createElement('canvas');c.width=800;c.height=800;var x=c.getContext('2d');x.fillStyle='#F0C46E';x.fillRect(0,0,800,800);x.fillStyle='#0C1A1C';x.font='bold 60px sans-serif';x.fillText('DEMO',300,420);c.toBlob(function(b){quickAdd({kind:'image',title:'صورة ثانية',body:'',file:new File([b],'demo2.png',{type:'image/png'})})})})()" 8
  jso "quickAdd({kind:'file',title:'ملف تجريبي',body:'',file:new File(['demo'],'demo.txt',{type:'text/plain'})})" 6
  jso "quickAdd({kind:'secret',title:'كلمة سر تجريبية',body:'',file:null})" 4
  jso "S.kindFilter='';S.query='';show('home')" 3
  sleep 2; shot sl-01-home.png
  jso "console.log('DUA1 '+(document.getElementById('dua-text')||{}).textContent)" 2
  adb logcat -d 2>/dev/null | grep -o "DUA1 .*" | tail -1 > "$OUT/dua.txt"
  sleep 14
  jso "console.log('DUA2 '+(document.getElementById('dua-text')||{}).textContent)" 2
  adb logcat -d 2>/dev/null | grep -o "DUA2 .*" | tail -1 >> "$OUT/dua.txt"
  jso "applyTheme('dark')" 2
  jso "S.kindFilter='';S.query='';show('home')" 2
  sleep 2; shot sl-00-home-dark.png
  jso "applyTheme('light')" 2
  jso "S.kindFilter='note';S.query='';show('recent')" 3
  sleep 2; shot sl-02-section-texts.png
  jso "(function(){var it=activeItems().filter(function(i){return i.kind==='note'})[0];openItem(it);return 1})()" 3
  shot sl-03-options-sheet.png
  jso "closeSheets()" 2
  jso "openAdd('image')" 4
  shot sl-04-add-sheet.png
  jso "closeSheets()" 2
  jso "S.kindFilter='secret';S.query='';show('recent')" 3
  sleep 2; shot sl-05-vault.png
  jso "S.kindFilter='';S.query='قائمة';show('recent')" 3
  sleep 2; shot sl-06-search.png
  jso "S.kindFilter='';S.query='';show('favorites')" 4
  sleep 2; shot sl-07-favorites.png
  jso "console.log('SHOTS '+['home','recent','favorites','add'].map(function(s){var e=document.getElementById('screen-'+s);return s+'='+(e&&!e.hidden?1:0)}).join(','))" 2
  adb logcat -d 2>/dev/null | grep -o "SHOTS .*" | tail -1 > "$OUT/shots-light.txt"
  cat "$OUT/shots-light.txt"
  adb logcat -d > "$OUT/logcat-full.txt" 2>&1
  exit 0
fi

if [ "$2" = "autobk" ]; then
  # النسخ التلقائي كل ١٢ ساعة: أساس ثم إضافة بالجديد فقط، ثم استعادة السلسلة بعد مسح البيانات
  jso() { adb shell am broadcast -a com.mymemory.app.SHOW -n com.mymemory.app/.RestoreTestReceiver --es jsb64 "$(printf '%s' "$1" | base64 -w0)" >> "$OUT/js-errors.txt" 2>&1; sleep "${2:-2}"; }
  bk() { adb shell am broadcast -a com.mymemory.app.AUTOBACKUP -n com.mymemory.app/.AutoBackupReceiver -f 0x20 >/dev/null 2>&1; }
  DIR="/sdcard/Download/ذاكرتي/النسخ الاحتياطية"
  adb uninstall com.mymemory.app >/dev/null 2>&1
  adb install -r app-release.apk || exit 1
  adb shell pm clear com.mymemory.app >/dev/null 2>&1
  adb shell appops set com.mymemory.app MANAGE_EXTERNAL_STORAGE allow
  adb shell am start -n com.mymemory.app/.MainActivity >/dev/null 2>&1; sleep 8
  jso "document.getElementById('wc-create').click()"
  jso "(function(){var s=function(i,v){var x=document.getElementById(i);x.value=v;x.dispatchEvent(new Event('input'));};s('wc-first','Abdullah');s('wc-last','Musleh');s('wc-email','abdullah@test.com');return 1})()"
  jso "document.getElementById('wc-create-go').click()" 6
  jso "(function(){var b=document.getElementById('abx-ok');if(b)b.click();return 1})()" 3
  jso "closeSheets()" 2
  jso "quickAdd({kind:'note',title:'ملاحظة أولى',body:'قبل النسخة',file:null})" 5
  jso "quickAdd({kind:'file',title:'ملف أول',body:'',file:new File(['first-file'],'first.txt',{type:'text/plain'})})" 6
  jso "(function(){var c=document.createElement('canvas');c.width=400;c.height=300;var x=c.getContext('2d');x.fillStyle='#0E7C6B';x.fillRect(0,0,400,300);x.fillStyle='#fff';x.font='bold 40px sans-serif';x.fillText('IMG',120,170);c.toBlob(function(b){quickAdd({kind:'image',title:'صورة النسخة',body:'',file:new File([b],'bk-image.png',{type:'image/png'})})})})()" 8
  jso "quickAdd({kind:'audio',title:'تسجيل النسخة',body:'',file:new File([new Uint8Array([82,73,70,70,36,0,0,0,87,65,86,69])],'bk-audio.wav',{type:'audio/wav'})})" 6
  jso "quickAdd({kind:'link',title:'رابط النسخة',body:'',url:'https://example.com/bk'})" 5
  jso "quickAdd({kind:'secret',title:'سر النسخة',body:'',file:null,secret_cipher:'AAAA',secret_iv:'BBBB',secret_hint:'تلميح'})" 5
  # جدول التنبيه: لازم يكون مضبوط على ١٢ الظهر أو ١٢ الليل
  jso "console.log('ABKSCHED '+(function(){try{window.MMNative.scheduleAutoBackup();return 'ok'}catch(e){return 'err '+e.message}})())" 2
  adb shell dumpsys alarm 2>/dev/null | grep -i -A3 mymemory | head -12 > "$OUT/autobk-alarm.txt"
  # ١) نسخة الأساس
  bk; sleep 30
  adb shell "ls -l '$DIR'" > "$OUT/autobk-1.txt" 2>&1
  jso "console.log('ABKINFO1 '+window.MMNative.autoBackupInfo())" 2
  adb logcat -d 2>/dev/null | grep -o "auto backup wrote .*" | tail -2 >> "$OUT/autobk-log.txt"
  # ٢) عنصر جديد ثم نسخة إضافية
  jso "quickAdd({kind:'note',title:'ملاحظة ثانية',body:'بعد النسخة الأولى',file:null})" 5
  jso "quickAdd({kind:'file',title:'ملف ثاني',body:'',file:new File(['second-file'],'second.txt',{type:'text/plain'})})" 6
  bk; sleep 30
  adb shell "ls -l '$DIR'" > "$OUT/autobk-2.txt" 2>&1
  adb shell "ls -R '/sdcard/Download/My Memory Backup'" > "$OUT/autobk-tree.txt" 2>&1
  adb shell "ls -la '/sdcard/Download/ذاكرتي'" > "$OUT/autobk-root.txt" 2>&1
  adb logcat -d 2>/dev/null | grep -o "auto backup path=.*" | tail -3 >> "$OUT/autobk-log.txt"
  jso "console.log('ABKCHAIN '+window.MMNative.autoChain())" 3
  adb logcat -d 2>/dev/null | grep -o "ABKCHAIN .*" | tail -1 >> "$OUT/autobk-log.txt"
  adb logcat -d 2>/dev/null | grep -o "auto backup wrote .*" | tail -3 >> "$OUT/autobk-log.txt"
  # ٣) مسح بيانات التطبيق ثم استعادة السلسلة (أساس + إضافة)
  adb shell pm clear com.mymemory.app >/dev/null 2>&1
  adb shell am start -n com.mymemory.app/.MainActivity >/dev/null 2>&1; sleep 8
  jso "document.getElementById('wc-create').click()"
  jso "(function(){var s=function(i,v){var x=document.getElementById(i);x.value=v;x.dispatchEvent(new Event('input'));};s('wc-first','Abdullah');s('wc-last','Musleh');s('wc-email','abdullah@test.com');return 1})()"
  jso "document.getElementById('wc-create-go').click()" 6
  jso "(function(){var b=document.getElementById('abx-ok');if(b)b.click();return 1})()" 3
  jso "closeSheets()" 2
  jso "(function(){var C=JSON.parse(window.MMNative.autoChain());var names=(C.chain&&C.chain.length?C.chain:C.files.map(function(f){return f.name}));console.log('ABKRESTORE start '+names.length);var r=[];for(var i=0;i<names.length;i++){try{var o=JSON.parse(window.MMNative.restoreAuto(names[i],'overwrite'));r.push(names[i]+':w'+o.written+'/s'+o.skipped);if(o.app_data&&o.app_data.items){o.app_data.items.forEach(function(it){if(!S.items.filter(function(x){return x.id===it.id}).length)S.items.push(it)})}}catch(e){r.push(names[i]+':ERR '+e.message)}}localStorage.setItem('mm_items',JSON.stringify(S.items));console.log('ABKRESTORED '+r.join(' | ')+' items='+S.items.length);return 1})()" 12
  adb logcat -d 2>/dev/null | grep -o "ABKRESTORED .*" | tail -1 >> "$OUT/autobk-log.txt"
  jso "console.log('ABKITEMS '+S.items.map(function(i){return i.title}).join(','))" 2
  adb logcat -d 2>/dev/null | grep -o "ABKITEMS .*" | tail -1 >> "$OUT/autobk-log.txt"
  adb shell "cat /sdcard/Download/first.txt 2>/dev/null; echo ---; cat /sdcard/Download/second.txt 2>/dev/null" > "$OUT/autobk-restored-files.txt" 2>&1
  adb shell "run-as com.mymemory.app ls -l files/app" > "$OUT/autobk-restored-app.txt" 2>&1
  # ٤) استعادة من مجلد My Memory Backup المقروء
  jso "console.log('ABKTREE '+(function(){try{var r=JSON.parse(window.MMNative.restoreTree('skip'));return 'items='+r.count+' kinds='+(r.items||[]).map(function(i){return i.kind}).join(',')}catch(e){return 'ERR '+e.message}})())" 10
  adb logcat -d 2>/dev/null | grep -o "ABKTREE .*" | tail -1 >> "$OUT/autobk-log.txt"
  echo "=== tree ==="; cat "$OUT/autobk-tree.txt"
  echo "=== root ==="; cat "$OUT/autobk-root.txt"
  echo "=== alarm ==="; cat "$OUT/autobk-alarm.txt"
  echo "=== 1 ==="; cat "$OUT/autobk-1.txt"
  echo "=== 2 ==="; cat "$OUT/autobk-2.txt"
  echo "=== log ==="; cat "$OUT/autobk-log.txt"
  echo "=== files ==="; cat "$OUT/autobk-restored-files.txt"
  echo "=== app ==="; cat "$OUT/autobk-restored-app.txt"
  adb logcat -d > "$OUT/logcat-full.txt" 2>&1
  exit 0
fi

if [ "$2" = "menu" ]; then
  jso() { adb shell am broadcast -a com.mymemory.app.SHOW -n com.mymemory.app/.RestoreTestReceiver --es jsb64 "$(printf '%s' "$1" | base64 -w0)" >> "$OUT/js-errors.txt" 2>&1; sleep "${2:-2}"; }
  adb uninstall com.mymemory.app >/dev/null 2>&1
  adb install -r app-release.apk || exit 1
  adb shell pm clear com.mymemory.app >/dev/null 2>&1
  adb shell appops set com.mymemory.app MANAGE_EXTERNAL_STORAGE allow
  adb shell am start -n com.mymemory.app/.MainActivity >/dev/null 2>&1; sleep 8
  jso "document.getElementById('wc-create').click()"
  jso "(function(){var s=function(i,v){var x=document.getElementById(i);x.value=v;x.dispatchEvent(new Event('input'));};s('wc-first','Abdullah');s('wc-last','Musleh');s('wc-email','abdullah@test.com');return 1})()"
  jso "document.getElementById('wc-create-go').click()" 6
  jso "(function(){var b=document.getElementById('abx-ok');if(b)b.click();return 1})()" 3
  jso "closeSheets()" 2
  jso "applyTheme('light')" 2
  jso "document.getElementById('btn-menu').click()" 3
  shot mn-01-drawer-light.png
  jso "console.log('DRAWER w='+Math.round(document.getElementById('screen-menu').getBoundingClientRect().width)+' vw='+innerWidth+' rows='+document.querySelectorAll('#screen-menu .mm-row').length+' rowH='+Math.round(document.querySelector('#screen-menu .mm-row').getBoundingClientRect().height)+' headH='+Math.round(document.querySelector('#screen-menu .mm-head').getBoundingClientRect().height)+' scroll='+document.getElementById('screen-menu').scrollHeight+' client='+document.getElementById('screen-menu').clientHeight)" 2
  adb logcat -d 2>/dev/null | grep -o "DRAWER .*" | tail -1 > "$OUT/menu.txt"
  jso "(function(){var m=document.getElementById('screen-menu');m.scrollTop=m.scrollHeight;return 1})()" 2
  shot mn-02-drawer-light-bottom.png
  jso "console.log('DRAWNOCLIP lastBottom='+Math.round(Array.from(document.querySelectorAll('#screen-menu .mm-row')).pop().getBoundingClientRect().bottom)+' vh='+innerHeight+' tail='+Math.round(document.getElementById('screen-menu').scrollHeight-document.getElementById('screen-menu').scrollTop-document.getElementById('screen-menu').clientHeight))" 2
  adb logcat -d 2>/dev/null | grep -o "DRAWNOCLIP .*" | tail -1 >> "$OUT/menu.txt"
  jso "(function(){var m=document.getElementById('screen-menu');m.scrollTop=0;return 1})()" 2
  jso "document.getElementById('menu-theme').click()" 3
  shot mn-03-drawer-dark.png
  jso "(function(){var m=document.getElementById('screen-menu');m.scrollTop=m.scrollHeight;return 1})()" 2
  shot mn-04-drawer-dark-bottom.png
  echo "=== menu ==="; cat "$OUT/menu.txt"
  adb logcat -d > "$OUT/logcat-full.txt" 2>&1
  exit 0
fi

if [ "$2" = "tiles" ]; then
  # إزالة ⋯ من البطاقات + ورقة العنصر ببلاطات مربعة، في الوضعين
  jso() { adb shell am broadcast -a com.mymemory.app.SHOW -n com.mymemory.app/.RestoreTestReceiver --es jsb64 "$(printf '%s' "$1" | base64 -w0)" >> "$OUT/js-errors.txt" 2>&1; sleep "${2:-2}"; }
  adb uninstall com.mymemory.app >/dev/null 2>&1
  adb install -r app-release.apk || exit 1
  adb shell pm clear com.mymemory.app >/dev/null 2>&1
  adb shell appops set com.mymemory.app MANAGE_EXTERNAL_STORAGE allow
  adb shell am start -n com.mymemory.app/.MainActivity >/dev/null 2>&1; sleep 8
  jso "document.getElementById('wc-create').click()"
  jso "(function(){var s=function(i,v){var x=document.getElementById(i);x.value=v;x.dispatchEvent(new Event('input'));};s('wc-first','Abdullah');s('wc-last','Musleh');s('wc-email','abdullah@test.com');return 1})()"
  jso "document.getElementById('wc-create-go').click()" 6
  jso "(function(){var b=document.getElementById('abx-ok');if(b)b.click();return 1})()" 3
  jso "closeSheets()" 2
  jso "applyTheme('light')" 2
  # عناصر من كل نوع
  jso "quickAdd({kind:'note',title:'ملاحظة الاختبار',body:'نص الملاحظة',file:null})" 5
  jso "(function(){var c=document.createElement('canvas');c.width=480;c.height=320;var x=c.getContext('2d');x.fillStyle='#2fd3a8';x.fillRect(0,0,480,320);x.fillStyle='#06231b';x.font='bold 40px sans-serif';x.fillText('IMG',180,180);c.toBlob(function(b){quickAdd({kind:'image',title:'صورة الاختبار',body:'',file:new File([b],'tiles-image.png',{type:'image/png'})})})})()" 8
  jso "quickAdd({kind:'file',title:'ملف الاختبار',body:'',file:new File(['hello'],'tiles-file.txt',{type:'text/plain'})})" 6
  jso "quickAdd({kind:'link',title:'رابط الاختبار',body:'',url:'https://example.com'})" 5
  jso "S.kindFilter='';S.query='';show('recent')" 4
  sleep 2; shot tl-01-list-light.png
  jso "console.log('NOTDOTS cards='+document.querySelectorAll('#recent-list .item').length+' menus='+document.querySelectorAll('[data-act=menu]').length+' gridMenus='+document.querySelectorAll('.mt-acts button').length)" 2
  adb logcat -d 2>/dev/null | grep -o "NOTDOTS .*" | tail -1 > "$OUT/tiles.txt"
  # ورقة عنصر ملف: بلاطات مربعة
  jso "(function(){var it=activeItems().filter(function(i){return i.kind==='file'})[0];openItem(it);return 1})()" 4
  shot tl-02-sheet-file-light.png
  jso "console.log('TILES n='+document.querySelectorAll('#sheet-item .iv-tile').length+' open='+(document.getElementById('iv-openfile')?1:0)+' cols='+getComputedStyle(document.querySelector('#sheet-item .iv-actions.tiles')).gridTemplateColumns+' w='+Array.from(document.querySelectorAll('#sheet-item .iv-tile')).map(function(b){return Math.round(b.getBoundingClientRect().width)+'x'+Math.round(b.getBoundingClientRect().height)}).join(',')+' sheetH='+Math.round(document.getElementById('sheet-item').getBoundingClientRect().height)+' scroll='+document.getElementById('sheet-item').scrollHeight)" 2
  adb logcat -d 2>/dev/null | grep -o "TILES .*" | tail -1 >> "$OUT/tiles.txt"
  jso "applyTheme('dark')" 2; sleep 1; shot tl-03-sheet-file-dark.png
  jso "applyTheme('light')" 2
  # ورقة صورة: معاينة + بلاطات، وزر «فتح» يفتح العارض
  jso "closeSheets()" 1
  jso "(function(){var it=activeItems().filter(function(i){return i.kind==='image'})[0];openItem(it);return 1})()" 4
  shot tl-04-sheet-image-light.png
  jso "console.log('IMGSHEET media='+document.querySelectorAll('#iv-media img').length+' tiles='+document.querySelectorAll('#sheet-item .iv-tile').length+' open='+(document.getElementById('iv-openfile')?1:0))" 2
  adb logcat -d 2>/dev/null | grep -o "IMGSHEET .*" | tail -1 >> "$OUT/tiles.txt"
  jso "document.getElementById('iv-openfile').click()" 3
  shot tl-05-image-open.png
  jso "console.log('IMGVIEW shown='+(document.getElementById('imgv').hidden?'no':'yes'))" 2
  adb logcat -d 2>/dev/null | grep -o "IMGVIEW .*" | tail -1 >> "$OUT/tiles.txt"
  jso "closeImageViewer()" 2
  jso "applyTheme('dark')" 2
  jso "(function(){var it=activeItems().filter(function(i){return i.kind==='note'})[0];openItem(it);return 1})()" 3
  shot tl-06-sheet-note-dark.png
  jso "applyTheme('light')" 2
  jso "closeSheets()" 1
  # شبكة الصور: ما فيه ⋯ على البلاطة
  jso "S.kindFilter='image';S.query='';show('recent')" 3
  sleep 2; shot tl-07-grid-light.png
  jso "console.log('GRIDBTNS '+(document.querySelectorAll('#recent-list .mt-acts button').length))" 2
  adb logcat -d 2>/dev/null | grep -o "GRIDBTNS .*" | tail -1 >> "$OUT/tiles.txt"
  echo "=== tiles ==="; cat "$OUT/tiles.txt"
  adb logcat -d > "$OUT/logcat-full.txt" 2>&1
  exit 0
fi

if [ "$2" = "open" ]; then
  # إثبات زر «فتح» على بناء حقيقي: صورة ← العارض، فيديو ← مشغّل يشتغل، صوت ← مشغّل يشتغل، ملف نصي ← تطبيق الجوال، APK ← المثبّت
  jso() { adb shell am broadcast -a com.mymemory.app.SHOW -n com.mymemory.app/.RestoreTestReceiver --es jsb64 "$(printf '%s' "$1" | base64 -w0)" >> "$OUT/js-errors.txt" 2>&1; sleep "${2:-2}"; }
  front() { adb shell am start -n com.mymemory.app/.MainActivity >/dev/null 2>&1; sleep 2; }
  tapjs() {
    jso "(function(){var e=document.querySelector('$1');if(e)e.scrollIntoView({block:'center'});return 1})()" 2
    jso "console.log('RECTX '+(function(){var e=document.querySelector('$1');if(!e)return 'none';var r=e.getBoundingClientRect();var fx=${2:-0.5};return Math.round(r.left+r.width*fx)+' '+Math.round(r.top+r.height/2)+' '+innerWidth+' '+innerHeight})())" 2
    L=$(adb logcat -d 2>/dev/null | grep -o 'RECTX [0-9]* [0-9]* [0-9]* [0-9]*' | tail -1)
    X=$(echo "$L" | awk '{print $2}'); Y=$(echo "$L" | awk '{print $3}'); IW=$(echo "$L" | awk '{print $4}'); IH=$(echo "$L" | awk '{print $5}')
    if [ -z "$X" ] || [ -z "$IW" ]; then echo "TAPJS '$1' NORECT"; return 1; fi
    SZ=$(adb shell wm size | sed 's/.*: //'); W=$(echo "$SZ" | cut -dx -f1); H=$(echo "$SZ" | cut -dx -f2)
    TX=$(python3 -c "print(int($X*$W/$IW))"); TY=$(python3 -c "print(int($Y*$H/$IH))")
    echo "TAPJS '$1' css=$X,$Y px=$TX,$TY"
    adb shell input tap $TX $TY; sleep 3
  }
  adb uninstall com.mymemory.app >/dev/null 2>&1
  adb install -r app-release.apk || exit 1
  adb shell pm clear com.mymemory.app >/dev/null 2>&1
  adb shell appops set com.mymemory.app MANAGE_EXTERNAL_STORAGE allow
  adb shell am start -n com.mymemory.app/.MainActivity >/dev/null 2>&1; sleep 8
  shot op-00-welcome.png
  jso "document.getElementById('wc-create').click()"
  jso "(function(){var s=function(i,v){var x=document.getElementById(i);x.value=v;x.dispatchEvent(new Event('input'));};s('wc-first','Abdullah');s('wc-last','Musleh');s('wc-email','abdullah@test.com');return 1})()"
  jso "document.getElementById('wc-create-go').click()" 6
  shot op-01-home.png
  adb logcat -c >/dev/null 2>&1

  # ١) صورة: «فتح» يفتحها في العارض بملء الشاشة
  jso "(function(){var c=document.createElement('canvas');c.width=480;c.height=320;var x=c.getContext('2d');x.fillStyle='#2fd3a8';x.fillRect(0,0,480,320);x.fillStyle='#06231b';x.font='bold 40px sans-serif';x.fillText('OPEN IMG',90,180);c.toBlob(function(b){quickAdd({kind:'image',title:'صورة فتح',body:'',file:new File([b],'open-image.png',{type:'image/png'})})})})()" 8
  jso "(function(){var it=activeItems().filter(function(i){return i.kind==='image'})[0];if(!it){console.log('OPENIMG_ITEM none');return 0}openItemFile(it);return 1})()" 4
  shot op-10-image.png
  jso "console.log('OPENIMG shown='+(document.getElementById('imgv').hidden?'no':'yes')+' nw='+document.getElementById('imgv-img').naturalWidth+' nh='+document.getElementById('imgv-img').naturalHeight)" 2
  adb logcat -d 2>/dev/null | grep -o "OPENIMG .*" | tail -1 > "$OUT/open-types.txt"
  jso "closeImageViewer()" 2

  # ٢) فيديو: «فتح» يشغّله في المشغّل (لمسة إصبع حقيقية على المشغّل)
  jso "(function(){var s=atob('AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAANMbW9vdgAAAGxtdmhkAAAAAAAAAAAAAAAAAAAD6AAAA+gAAQAAAQAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAnZ0cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAABAAAAAAAAA+gAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAGAAAABAAAAAAAAkZWR0cwAAABxlbHN0AAAAAAAAAAEAAAPoAAAAAAABAAAAAAHubWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAAAoAAAAKABVxAAAAAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAABmW1pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAAVlzdGJsAAAAuXN0c2QAAAAAAAAAAQAAAKlhdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAGAAQABIAAAASAAAAAAAAAABFUxhdmM2Mi4yOC4xMDMgbGlieDI2NAAAAAAAAAAAAAAAGP//AAAAL2F2Y0MBQsAe/+EAF2dCwB7ZBibARAAAAwAEAAADAFA8WLkgAQAFaMuDyyAAAAAQcGFzcAAAAAEAAAABAAAAFGJ0cnQAAAAAAABM6AAAAAAAAAAYc3R0cwAAAAAAAAABAAAACgAABAAAAAAUc3RzcwAAAAAAAAABAAAAAQAAABxzdHNjAAAAAAAAAAEAAAABAAAACgAAAAEAAAA8c3RzegAAAAAAAAAAAAAACgAABxAAAAA4AAAAVAAAAFEAAABnAAAASwAAAE8AAAA5AAAARAAAADIAAAAUc3RjbwAAAAAAAAABAAADfAAAAGJ1ZHRhAAAAWm1ldGEAAAAAAAAAIWhkbHIAAAAAAAAAAG1kaXJhcHBsAAAAAAAAAAAAAAAALWlsc3QAAAAlqXRvbwAAAB1kYXRhAAAAAQAAAABMYXZmNjIuMTIuMTAzAAAACGZyZWUAAAmlbWRhdAAAAmMGBf//X9xF6b3m2Ui3lizYINkj7u94MjY0IC0gY29yZSAxNjUgLSBILjI2NC9NUEVHLTQgQVZDIGNvZGVjIC0gQ29weWxlZnQgMjAwMy0yMDI1IC0gaHR0cDovL3d3dy52aWRlb2xhbi5vcmcveDI2NC5odG1sIC0gb3B0aW9uczogY2FiYWM9MCByZWY9MyBkZWJsb2NrPTE6MDowIGFuYWx5c2U9MHgxOjB4MTExIG1lPWhleCBzdWJtZT03IHBzeT0xIHBzeV9yZD0xLjAwOjAuMDAgbWl4ZWRfcmVmPTEgbWVfcmFuZ2U9MTYgY2hyb21hX21lPTEgdHJlbGxpcz0xIDh4OGRjdD0wIGNxbT0wIGRlYWR6b25lPTIxLDExIGZhc3RfcHNraXA9MSBjaHJvbWFfcXBfb2Zmc2V0PS0yIHRocmVhZHM9MiBsb29rYWhlYWRfdGhyZWFkcz0xIHNsaWNlZF90aHJlYWRzPTAgbnI9MCBkZWNpbWF0ZT0xIGludGVybGFjZWQ9MCBibHVyYXlfY29tcGF0PTAgY29uc3RyYWluZWRfaW50cmE9MCBiZnJhbWVzPTAgd2VpZ2h0cD0wIGtleWludD0yNTAga2V5aW50X21pbj0xMCBzY2VuZWN1dD00MCBpbnRyYV9yZWZyZXNoPTAgcmNfbG9va2FoZWFkPTQwIHJjPWNyZiBtYnRyZWU9MSBjcmY9MjMuMCBxY29tcD0wLjYwIHFwbWluPTAgcXBtYXg9NjkgcXBzdGVwPTQgaXBfcmF0aW89MS40MCBhcT0xOjEuMDAAgAAABKVliIRf/D+0dFAAEDn4oAAgJeABbIt/oCwrWftA5Qv9LP634EFyFCAAMgQa5BxAJiAC1ndjYx6P/QcAAgAArEADgDYJufQhcnAlJcuVpQ8bgAsrXrNWDliD9dAA8rVk1tr+YAAAQ9jVUqgADA4e/re/ef//fw4QABMBAPA8EAAIDwAAgPgACAmyARbeInwc39dd9/f7/G0YYBA2IZgKNx0cffrrvr9v22+xSkqSSDGTAOAAIAgAgYB9MEABACRAABAGAAED2JBsYPBsRABAEYwcAQBGIzAcAAQBABQwAAQbkwQAEAAQ/YgAAgDEweDYg8GxBwBAEYg4AgCMfwP4Fhw4AFmm+QSamjml78AAAQ+ALBlWXgf6584QACMBowEAAICAAHAAECMAYwADvQT2WAhfX8AByO1bnAc7r6wCxqHw+lE+G8UAAQEvwAPLWJEVISd/7bwKqnOtX/3wBhditjktR4xAgCAD4UEAAIAoAAgrFgJEEAmMADAA6TfqTGcMQAAgAArGAA+ZgBFdTkMEH5JrB/a32hYcgAJBsZW5ArzMTU6D4senHFY14jS/7wHNuRABhxENP0/BghRFRAAi5Bfchy+5IAATEuQ4AJGuGYrVMsz6/KH0EMFxQALCCY9RxrBMqNoqf/4CgSoBxe0UEE1r2pDwAxGIrIc3KMlTf8JTjIvMWvvSrFhAAFgc0w3g1cuXYHAiMl6Q+P7Df+Dc4W8qlEkIkTL/TAADIAwE3TAywABALh1BlpQff/+lLBdAAQ1KF3KimNYhKSg/Cchnu4+qR2luDb5t5dLopiPc2m3m0Uy35tNubYp5k47LWy82/pv7E1hwt+zACAblGI1+MAAEBAAU8OTANCCKoo487OL63//3cAqERpay04lqeX/92HhAAmDPCAAEAIAUBY5DxklrZa2XDgCCDZZdj/9rewW4ACQbG7dgrXQlCC/hoULWXFscxKEmr/3LuIfhgEMwOgACANwdBfiIXB0L4BzhGA9OBXao78VqLBdHQEo8KAAIAYEAeEAAaBAkFhTOPA6zlgizMLIeHnhwORNLAvIJAOsVEBx6gBgAApxHi3g8+Dz+AHKWpEioRf/+Z2jwB6tXVcfmByIgAssLvLAuEAAUAA4aEAwABAaKAAIGISMhIyA00xPc7B/zxAJTywkQLIkoCyAgbsdgU7kmDxj88yGgzyef8AgABW4k/inp2WBwiOCZbuIYaOEACCBYeCAAIgAYQCZ4ALBOADQPgHQDfkXPNKKGAUYGuQAJu0QEhpf/hABg8HJ8HID+DkB8HID+A8aDPwNMENbuZ/MQTnMEAMg5cRM/rCBAAEExIAAgQBAACAOACgsTDphyA6ZlWEABDGSyAAIIdLFYOsGAGAAFjgSA2itnYaCN1XwR8AwAORLPwdF9sHRf8D0vfAAfJb56BIUu/4AWpfQH7+f7/gf//cIAA8AV7AwADAAAgHgAMD8kyYBEN0SwigV8jwAWAfoDrJ5XYBAcBNe/LHokhC0OAbgQAH1FD+KPWxErGaoOCK8KlvumfMIghpCAAKgDAsNEoBocAFhBSAWSxgQtnV8lfIEgmFFAndogIjJcAAAANEGaOLm5bypxfV1F8ZHcbMIDGW/L46Oj66HQjOVZqpR/L4yOkj5ofZb9DObJfQQ58WaE+/AAAABQQZpULhMvjo7j4cEKEGXr9Z9l8ZHRvDZU7LL/e/y1v3WMjZ9YcZhjEvQ18vjoyo+aH2WI7+PrHcMVHlHvUenufLWMS2bWM4azebghJicD7/AAAABNQZpgnCZfGRnGzCAxlv1jOCM4/6r5jWM4cwj68yaaZN+XxkZJGw5H/fTLjH5Dcm1iuG5L/vzmVj1jOF8HS8HS58I3sfgE4/LXyyIhOHAAAABjQZqAnCax0fDYglpdjn09cflr5cvjoyNkhs8Pst2HjsTr5fWOhGGJLS4fZbvh3NJDX8vjo7j4chO9E/d/TjEusdwxUMZboMn3OPy1fyErDRK/G73bFDbFDPnwxluICVCp/i9qAAAAR0GaoNwmT0sNcsLwSGJMf930vhsqdlvv0yaOxO/dYzhySI/7rZk1hn5fGRkkbNOcJfWO58c+WptJvL4qMi6hrN5uL4pJoH3+AAAAS0GawNwmXxkZxs4hfrPtYzgjPH/etYzhyfA+y3MtmqQzFtjEuXx0ZUf1juG4KaWZfivj8v6xnBBg6vB1dme8mCmlvwJ8noT9icJ9gAAAADVBmuBHCax0fRvGXwhGRsk5cw8tUx+X1joRgkj/l/vc1jOCSox7ou1jPrHcL5vNxjzL/mp9/gAAAEBBmwBXCaxkbBQQMZb+zH/fWsZwR1/vvl8dGRsasvjIyMjZ6/wply+KjItC5+BZ8tZJl9YzggxPxPyXkueEPi9uAAAALkGbIHcJl8dHcfRGNYznrjEtRL+sdz8shlm/1juaSyX1jvl8dGRvBPm83kvFsuA=');var u=new Uint8Array(s.length);for(var i=0;i<s.length;i++)u[i]=s.charCodeAt(i);quickAdd({kind:'video',title:'فيديو فتح',body:'',file:new File([u],'open-video.mp4',{type:'video/mp4'})})})()" 9
  jso "(function(){var it=activeItems().filter(function(i){return i.kind==='video'})[0];if(!it){console.log('OPENVID_ITEM none');return 0}openItemSheet(it,false);setTimeout(function(){openItemFile(it)},1500);return 1})()" 7
  jso "console.log('OPENVID el='+document.querySelectorAll('#iv-media video').length+' rs='+((document.querySelector('#iv-media video')||{}).readyState)+' dur='+((document.querySelector('#iv-media video')||{}).duration)+' err='+(((document.querySelector('#iv-media video')||{}).error||{}).code))" 2
  adb logcat -d 2>/dev/null | grep -o "OPENVID .*" | tail -1 >> "$OUT/open-types.txt"
  shot op-11-video-before.png
  tapjs "#iv-media video"
  jso "console.log('OPENVID2 t='+((document.querySelector('#iv-media video')||{}).currentTime)+' paused='+((document.querySelector('#iv-media video')||{}).paused))" 2
  adb logcat -d 2>/dev/null | grep -o "OPENVID2 .*" | tail -1 >> "$OUT/open-types.txt"
  shot op-12-video-play.png
  jso "closeSheets()" 2

  # ٣) صوت: «فتح» يشغّله في المشغّل (لمسة إصبع حقيقية على زر التشغيل)
  jso "(function(){var s=atob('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');var u=new Uint8Array(s.length);for(var i=0;i<s.length;i++)u[i]=s.charCodeAt(i);quickAdd({kind:'audio',title:'صوت فتح',body:'',file:new File([u],'open-audio.mp3',{type:'audio/mpeg'})})})()" 9
  jso "(function(){var it=activeItems().filter(function(i){return i.kind==='audio'})[0];if(!it){console.log('OPENAUD_ITEM none');return 0}openItemSheet(it,false);setTimeout(function(){openItemFile(it)},1500);return 1})()" 7
  jso "console.log('OPENAUD el='+document.querySelectorAll('#iv-media audio').length+' rs='+((document.querySelector('#iv-media audio')||{}).readyState)+' dur='+((document.querySelector('#iv-media audio')||{}).duration))" 2
  adb logcat -d 2>/dev/null | grep -o "OPENAUD .*" | tail -1 >> "$OUT/open-types.txt"
  shot op-13-audio-before.png
  tapjs "#iv-media audio" 0.06
  jso "console.log('OPENAUD2 t='+((document.querySelector('#iv-media audio')||{}).currentTime)+' paused='+((document.querySelector('#iv-media audio')||{}).paused))" 2
  adb logcat -d 2>/dev/null | grep -o "OPENAUD2 .*" | tail -1 >> "$OUT/open-types.txt"
  shot op-14-audio-play.png
  jso "closeSheets()" 2

  # ٤) ملف نصي: يروح لتطبيق الجوال المناسب (نسجّل اسم التطبيق اللي استجاب)
  jso "quickAdd({kind:'file',title:'ملف نصي فتح',body:'',file:new File(['hello-open-test'],'open-txt.txt',{type:'text/plain'})})" 6
  jso "(function(){var it=activeItems().filter(function(i){return i.kind==='file'})[0];if(!it){console.log('OPENTXT_ITEM none');return 0}openItemSheet(it,false);setTimeout(function(){openItemFile(it)},1200);return 1})()" 7
  shot op-15-txt.png
  adb logcat -d 2>/dev/null | grep -o "openOut .*" | tail -2 >> "$OUT/open-types.txt"
  front

  # ٥) APK: «فتح» يوصّله لمثبّت أندرويد
  adb shell "run-as com.mymemory.app sh -c 'mkdir -p files/app'" >/dev/null 2>&1
  BASE=$(adb shell pm path com.mymemory.app | head -1 | sed 's/package://' | tr -d '\r')
  echo "BASE=$BASE" > "$OUT/open-apk-cp.txt"
  adb shell "run-as com.mymemory.app sh -c 'cp $BASE files/app/apktest.apk'" >> "$OUT/open-apk-cp.txt" 2>&1
  adb shell "run-as com.mymemory.app ls -l files/app" >> "$OUT/open-apk-cp.txt" 2>&1
  jso "(function(){var it={id:'t-apk',kind:'file',title:'اختبار APK',file_path:'apktest.apk',file_name:'apktest.apk',file_mime:'application/vnd.android.package-archive',file_size:1,created_at:new Date().toISOString()};openItemSheet(it,false);setTimeout(function(){openItemFile(it)},1500);return 1})()" 8
  shot op-16-apk.png
  adb logcat -d 2>/dev/null | grep -o "openOut .*" | tail -2 >> "$OUT/open-types.txt"
  adb shell dumpsys activity activities 2>/dev/null | grep -E "packageinstaller|InstallStart|ResolverActivity" | head -3 > "$OUT/open-apk-resolver.txt" 2>&1
  echo "=== open-types ==="; cat "$OUT/open-types.txt"
  echo "=== apk cp ==="; cat "$OUT/open-apk-cp.txt"
  echo "=== apk resolver ==="; cat "$OUT/open-apk-resolver.txt"
  adb logcat -d > "$OUT/logcat-full.txt" 2>&1
  exit 0
fi

if [ "$2" = "enc" ]; then
  # تجربة فعلية للنسخة المشفّرة على المحاكي: نسخ ← فحص أن المحتوى غير مقروء ← قائمة ← مسح الأصل ← استرجاع
  jsa() { adb shell am broadcast -a com.mymemory.app.SHOW -n com.mymemory.app/.RestoreTestReceiver --es jsb64 "$(printf '%s' "$1" | base64 -w0)" >> "$OUT/js-errors.txt" 2>&1; sleep "${2:-2}"; }
  adb uninstall com.mymemory.app >/dev/null 2>&1
  adb install -r app-release.apk || exit 1
  adb shell pm clear com.mymemory.app >/dev/null 2>&1
  adb shell appops set com.mymemory.app MANAGE_EXTERNAL_STORAGE allow
  adb shell am start -n com.mymemory.app/.MainActivity >/dev/null 2>&1; sleep 10
  shot enc-0-home.png
  adb shell mkdir -p /sdcard/Download/mmt
  adb shell "echo mymemory-enc-test-123 > /sdcard/Download/mmt/a.txt"
  adb shell "echo second-file-456 > /sdcard/Download/mmt/b.txt"
  adb shell "ls -l /sdcard/Download/mmt" > "$OUT/enc-src.txt" 2>&1
  # ١) نسخة مشفّرة
  jsa "try{window.MMNative.encBackup('test@example.com','testpass123');console.log('ENCB_START')}catch(e){console.log('ENCB_ERR '+e.message)}" 3
  sleep 55
  adb logcat -d 2>/dev/null | grep -o "encbackup done: .*" | tail -1 > "$OUT/enc-backup.txt"
  adb shell "ls -R /sdcard/Download/'My Memory Backup'" > "$OUT/enc-tree.txt" 2>&1
  # ٢) هل ينقرأ المحتوى بدون كلمة السر؟
  adb shell "grep -rl mymemory-enc-test /sdcard/Download/'My Memory Backup' 2>/dev/null" > "$OUT/enc-leak.txt" 2>&1
  # ٣) الفهرس بكلمة سر خطأ
  jsa "try{console.log('ENCL_BAD '+window.MMNative.encList('test@example.com','wrongpass'))}catch(e){console.log('ENCL_BAD_ERR '+e.message)}" 3
  sleep 6
  adb logcat -d 2>/dev/null | grep -o "ENCL_BAD.*" | tail -1 > "$OUT/enc-list-bad.txt"
  # ٤) الفهرس الصحيح ثم مسح الأصل والاسترجاع
  jsa "try{var L=JSON.parse(window.MMNative.encList('test@example.com','testpass123'));var n=L.map(function(o){return o.stored});console.log('ENCL_OK '+n.length);window.MMNative.encRestore('test@example.com','testpass123',JSON.stringify(n),'keepboth');console.log('ENCR_START')}catch(e){console.log('ENCR_ERR '+e.message)}" 3
  sleep 50
  adb shell "cat /sdcard/Download/mmt/a.txt" > "$OUT/enc-restored-a.txt" 2>&1
  adb shell "cat /sdcard/Download/mmt/b.txt" > "$OUT/enc-restored-b.txt" 2>&1
  adb shell "ls -l /sdcard/Download/mmt" > "$OUT/enc-restored-ls.txt" 2>&1
  adb logcat -d 2>/dev/null | grep -E "encbackup done|encrestore done|ENCL|ENCB|ENCR" | tail -8 > "$OUT/enc-log.txt"
  adb shell rm -rf /sdcard/Download/mmt
  adb logcat -d > "$OUT/logcat-full.txt" 2>&1
  exit 0
fi

if [ "$2" = "tree" ]; then
  jsa() { adb shell am broadcast -a com.mymemory.app.SHOW -n com.mymemory.app/.RestoreTestReceiver --es jsb64 "$(printf '%s' "$1" | base64 -w0)" >> "$OUT/js-errors.txt" 2>&1; sleep "${2:-2}"; }
  adb shell pm clear com.mymemory.app >/dev/null 2>&1
  adb shell am start -n com.mymemory.app/.MainActivity >/dev/null 2>&1; sleep 6
  # ننتظر حتى تصير صفحة الويب جاهزة فعلًا (المستقبل يتجاهل الرسائل قبلها)
  ready=0
  for i in 1 2 3 4 5 6 7 8 9 10; do
    adb logcat -c >/dev/null 2>&1
    jsa "console.log('READY '+(document.getElementById('wc-create')?1:0))" 2
    if adb logcat -d 2>/dev/null | grep -q "READY "; then ready=1; echo "READY after $i"; break; fi
    sleep 3
  done
  shot sc-tree-0-ready.png
  echo "ready=$ready"
  jsa "(function(){var s=document.getElementById('wc-skip');if(s){s.click();return 1}var c=document.getElementById('wc-create');if(c){c.click();var f=function(i,v){var x=document.getElementById(i);if(x){x.value=v;x.dispatchEvent(new Event('input'))}};f('wc-first','Abdullah');f('wc-last','Musleh');f('wc-email','abdullah@test.com');var g=document.getElementById('wc-create-go');if(g)g.click();return 2}return 0})()" 6
  shot sc-tree-1-after-onboard.png
  jsa "console.log('HOME '+(document.getElementById('screen-home')?1:0)+' items='+((window.S&&S.items)?S.items.length:'na'))" 1
  # صورة واحدة عبر مسار الإضافة الفعلي (تنسخ بايتاتها إلى التخزين الداخلي وتاخذ مسار)
  jsa "(function(){var x=new XMLHttpRequest();x.open('GET','test-img.png',true);x.responseType='blob';x.onload=function(){var f=new File([x.response],'صورة-حقيقية.png',{type:'image/png'});window.__srcSize=f.size;quickAdd({kind:'image',title:'صورة حقيقية',file:f}).then(function(row){window.__row=row;console.log('QA path='+row.file_path+' size='+f.size)}).catch(function(e){console.log('QAERR '+e.message)})};x.send();return 1})()" 10
  jsa "console.log('QAROW '+(window.__row?JSON.stringify({p:window.__row.file_path,n:window.__row.file_name}):'none')+' src='+window.__srcSize)" 1
  # التصدير ثم ننتظر حتى ينتهي
  jsa "window.__treeDone=0;exportTreeNow().then(function(r){window.__treeRes=JSON.stringify(r);window.__treeDone=1}).catch(function(e){window.__treeRes='ERR '+e.message;window.__treeDone=-1})" 1
  for i in 1 2 3 4 5 6 7 8 9 10; do
    jsa "console.log('TDONE '+(window.__treeDone||0)+' '+((window.__treeRes)||''))" 1
    sleep 2
    grep -q "TDONE 1" /dev/null 2>&1 || true
    D=$(adb logcat -d 2>/dev/null | grep -o "TDONE [-0-9].*" | tail -1)
    case "$D" in TDONE\ 1*) echo "TREE DONE: $D"; break;; esac
  done
  adb shell content query --uri content://media/external/downloads --projection _display_name:relative_path:_size > "$OUT/tree.txt" 2>&1
  adb shell ls -l "/sdcard/Download/ذاكرتي/الصور/" >> "$OUT/tree.txt" 2>&1
  adb logcat -d 2>/dev/null | grep -E "QA |QAROW|TDONE|MyMemory: export" | tail -20 > "$OUT/tree-log.txt"
  shot sc-tree.png
  adb logcat -d > "$OUT/logcat-full.txt" 2>&1
  exit 0
fi

if [ "$2" = "me" ]; then
  shot me-00-welcome.png
  tapid wc-create w1 || tapxy 0.5 0.58; sleep 3
  tapid wc-first f1 || tapxy 0.5 0.48; adb shell input text "Abdullah"; sleep 1
  tapid wc-last f2 || tapxy 0.5 0.57; adb shell input text "Musleh"; sleep 1
  tapid wc-email f3 || tapxy 0.5 0.69; adb shell input text "abdullah@test.com"; sleep 1
  adb shell input keyevent 4; sleep 2
  tapid wc-create-go w2 || tapxy 0.46 0.878; sleep 4; shot me-01-home.png
  tapid btn-menu m1 || tapxy 0.2 0.08; sleep 3; shot me-02-menu.png
  tap "من أنا" m2 || tapxy 0.5 0.84; sleep 3; shot me-03-me.png
  adb shell input swipe 160 500 160 200 300; sleep 1; shot me-04-me-scrolled.png
  adb push ocr-test.png /sdcard/Download/ocr-test.png >/dev/null 2>&1
  adb shell am broadcast -a com.mymemory.app.OCRTEST -n com.mymemory.app/.RestoreTestReceiver --es path "/sdcard/Download/ocr-test.png" >/dev/null 2>&1
  sleep 12
  adb logcat -d 2>/dev/null | grep -E "OCR_(RAW|PRE|TEST|P4|P11|UP2|PAD|TOP)" | tail -10 > "$OUT/ocr-test.txt"
  cat "$OUT/ocr-test.txt"
  exit 0
fi

# وضع الفيديو: يسجل ~٢٢ ثانية تبين العدادات المتدحرجة والسحب والحركات
if [ "$2" = "video" ]; then
  jsa() { adb shell am broadcast -a com.mymemory.app.SHOW -n com.mymemory.app/.RestoreTestReceiver --es jsb64 "$(printf '%s' "$1" | base64 -w0)" >> "$OUT/js-errors.txt" 2>&1; sleep "${2:-2}"; }
  jsa "document.getElementById('wc-create').click()"
  jsa "(function(){var s=function(i,v){var x=document.getElementById(i);x.value=v;x.dispatchEvent(new Event('input'));};s('wc-first','Abdullah');s('wc-last','Musleh');s('wc-email','abdullah@test.com');return 1})()"
  jsa "document.getElementById('wc-create-go').click()" 6
  jsa "closeSheets()" 2
  jsa "show('home')" 3
  # ثلاث ملاحظات حتى تتحرك عدادات البطاقات من 0 إلى 3
  for n in 1 2 3; do
    jsa "openAdd('note')" 1
    jsa "(function(){var t=document.getElementById('add-box');t.value='ملاحظة رقم $n';t.dispatchEvent(new Event('input'));return 1})()" 1
    jsa "document.getElementById('add-save').click()" 2
  done
  jsa "show('home')" 3
  adb shell rm -f /sdcard/mm.mp4 >/dev/null 2>&1
  adb shell screenrecord --bit-rate 2000000 --time-limit 24 /sdcard/mm.mp4 &
  REC=$!
  SZ=$(adb shell wm size | sed 's/.*: //'); W=$(echo "$SZ" | cut -dx -f1); H=$(echo "$SZ" | cut -dx -f2)
  X1=$(python3 -c "print(int($W*0.25))"); Y1=$(python3 -c "print(int($H*0.29))")
  sleep 2
  # إعادة رسم الرئيسية: العدادات تتدرج من 0 إلى 3
  jsa "renderHome()" 3
  # ضغطة بطاقة تفتح شيت التصنيف
  adb shell input tap $X1 $Y1; sleep 2
  adb shell input keyevent 4; sleep 1
  # سحب بطاقة أفقيًا لإعادة الترتيب
  X2=$(python3 -c "print(int($W*0.75))")
  adb shell input swipe $X1 $Y1 $X2 $Y1 700; sleep 2
  # تنقل للحديثة والرجوع (ظهور الشاشة)
  jsa "show('recent')" 3
  jsa "show('home')" 3
  # مربع الإضافة
  Y2=$(python3 -c "print(int($H*0.18))"); X3=$(python3 -c "print(int($W*0.5))")
  adb shell input tap $X3 $Y2; sleep 2
  adb shell input keyevent 4; sleep 2
  wait $REC || true
  adb pull /sdcard/mm.mp4 "$OUT/motion.mp4" >/dev/null 2>&1 || adb shell "cat /sdcard/mm.mp4" > "$OUT/motion.mp4"
  ls -l "$OUT/motion.mp4" 2>/dev/null
  adb logcat -d 2>/dev/null | grep -E "chromium.*CONSOLE" | tail -20 > "$OUT/console.txt"
  exit 0
fi

# وضع الشاشات: يفتح كل شاشة بالاسم عبر JS داخل الـWebView (بناء debug فقط) ويصوّرها
if [ "$2" = "screens" ]; then
  jsa() { adb shell am broadcast -a com.mymemory.app.SHOW -n com.mymemory.app/.RestoreTestReceiver --es jsb64 "$(printf '%s' "$1" | base64 -w0)" >> "$OUT/js-errors.txt" 2>&1; sleep "${2:-2}"; }
  jsa "document.getElementById('wc-create').click()"
  jsa "(function(){var s=function(i,v){var x=document.getElementById(i);x.value=v;x.dispatchEvent(new Event('input'));};s('wc-first','Abdullah');s('wc-last','Musleh');s('wc-email','abdullah@test.com');return 1})()"
  jsa "document.getElementById('wc-create-go').click()" 6
  jsa "document.documentElement.setAttribute('data-theme','light')" 2
  shot sc-00d-home-light.png
  jsa "document.documentElement.setAttribute('data-theme','dark')" 1
  jsa "openAdd('image')" 3
  shot sc-00e-add-image.png
  jsa "openAdd('image')" 2
  adb shell input tap 160 210; sleep 4
  shot sc-00h-picker.png
  adb shell input keyevent 4; sleep 2
  jsa "openAdd('image')" 2
  # صورة حقيقية (test-img.png مرفقة بالصفحة) بنفس المسار: اختيار → معاينة + ملاحظة + حفظ
  jsa "(function(){function mk(b){var f=new File([b],'صورة-اختبار.png',{type:'image/png'});openAdd('image');addPagePicked(f);var n=document.getElementById('add-note');if(n)n.value='ملاحظة على الصورة';console.log('PEND '+(S.pendingFile?'yes':'no')+' items='+S.items.length);}try{var x=new XMLHttpRequest();x.open('GET','test-img.png',true);x.responseType='blob';x.onload=function(){mk(x.response)};x.onerror=function(){console.log('XHRFAIL')};x.send();}catch(e){console.log('XHRERR '+e.message)}})()" 6
  shot sc-00i-picked.png
  jsa "(function(){function r(id){var e=document.getElementById(id);if(!e)return id+':none';var b=e.getBoundingClientRect();return id+' '+Math.round(b.left)+','+Math.round(b.top)+' '+Math.round(b.width)+'x'+Math.round(b.height)}var st=document.getElementById('add-status');if(st){st.hidden=false;st.textContent=r('add-picked')+' | '+r('add-preview')+' | '+r('add-picked-name')+' dir='+getComputedStyle(document.getElementById('add-picked')).direction}})()" 1
  shot sc-00t-layout.png
  jsa "document.getElementById('add-save').click()" 9
  shot sc-00n-after-save.png
  jsa "console.log('IMGCOUNT '+S.items.filter(function(x){return x.kind==='image'&&x.file_path}).length)" 1
  # العارض: الضغط على العنصر يفتح الصورة بملء الشاشة
  jsa "closeSheets()" 2
  jsa "(function(){var it=S.items.filter(function(x){return x.kind==='image'&&x.file_path})[0];if(!it){console.log('NO_IMAGE_ITEM');return 0}openItem(it);return 1})()" 5
  shot sc-00o-viewer.png
  jsa "(function(){var v=document.getElementById('imgv');var r=v.getBoundingClientRect();var cs=getComputedStyle(v);console.log('VZST '+cs.position+' '+Math.round(r.width)+'x'+Math.round(r.height)+' vp='+innerWidth+'x'+innerHeight)})()" 1
  SZ2=$(adb shell wm size | sed 's/.*: //'); W2=$(echo "$SZ2" | cut -dx -f1); H2=$(echo "$SZ2" | cut -dx -f2)
  XC=$(python3 -c "print(int($W2*0.5))"); YC=$(python3 -c "print(int($H2*0.5))")
  XB=$(python3 -c "print(int($W2*0.85))")
  adb shell "input tap $XC $YC; input tap $XC $YC"; sleep 3
  shot sc-00p-viewer-zoom.png
  jsa "console.log('VZS '+(document.getElementById('imgv-img').style.transform||'none'))" 1
  adb shell input tap $XB 70; sleep 2
  shot sc-00q-viewer-closed.png
  jsa "console.log('VZCLOSED '+(document.getElementById('imgv').hidden?'yes':'no'))" 1
  # زر ⋯ على عنصر في القائمة يفتح ورقة الإجراءات الستة
  jsa "closeSheets()" 1
  jsa "show('recent')" 3
  shot sc-00s-recent-before-menu.png
  jsa "(function(){var b=document.querySelector('[data-act=\"menu\"]');if(!b){console.log('NO_MENU_BTN');return 0}b.click();return 1})()" 3
  shot sc-00r-menu-sheet.png
  jsa "(function(){var s=document.getElementById('sheet-item');var h=s.querySelector('.sheet-handle');var t='SHEET cls='+s.className+' media='+(document.getElementById('iv-media')?'yes':'no')+' tiles='+document.querySelectorAll('#sheet-item .iv-tile').length+' chips='+document.querySelectorAll('#sheet-item .iv-actions .chip').length;if(h){h.textContent=t;h.style.cssText='width:auto;height:auto;background:transparent;color:#fff;font-size:9px;text-align:center'}})()" 1
  shot sc-00r2-sheet-assert.png
  # ضغطات إصبع حقيقية على البلاطات: نحسب إحداثياتها داخل الصفحة ونضربها بـ adb input tap
  tilecoords() {
    rm -f /tmp/tc.sh
    jsa "(function(){var ids=['iv-edit','iv-vers','iv-fav','iv-del'];var o=[];ids.forEach(function(id){var e=document.getElementById(id);var r=e?e.getBoundingClientRect():{left:-2,right:-2,top:-2,bottom:-2};var d=window.devicePixelRatio||1;o.push(Math.round((r.left+r.right)/2*d)+','+Math.round((r.top+r.bottom)/2*d));});console.log('TAPC '+o.join(';'));return 1})()" 2
    sleep 1
    C=$(adb logcat -d 2>/dev/null | grep -o 'TAPC [0-9,;-]*' | tail -1 | sed 's/TAPC //')
    shot sc-00t-coords.png
    echo "COORDS=$C"
    if [ -n "$C" ]; then
      echo "$C" | tr ';' '\n' | awk 'NF{print "T"NR"="$0}' | tr ',' ' ' > /tmp/tc.sh
    fi
    # احتياطي مقاس من لقطة الورقة الخفيفة (320x640): تعديل يمين، النسخ السابقة يسار، مفضلة يمين، حذف يسار
    if [ ! -s /tmp/tc.sh ]; then
      printf 'T1=238 444\nT2=82 500\nT3=238 558\nT4=82 558\n' > /tmp/tc.sh
      echo "COORDS=fallback2"
    fi
    cat /tmp/tc.sh
  }
  reopensheet() { jsa "closeSheets()" 1; jsa "(function(){var it=S.items.filter(function(x){return x.kind==='image'&&x.file_path})[0];if(!it){console.log('NO_IMG')}else{openItemMenu(it)}return 1})()" 2; }
  # عنصر ثاني للاختبار حتى يبقى عنصر بعد «حذف»
  jsa "(function(){function mk(b){var f=new File([b],'صورة-اختبار-2.png',{type:'image/png'});openAdd('image');addPagePicked(f);document.getElementById('add-save').click();}var x=new XMLHttpRequest();x.open('GET','test-img.png',true);x.responseType='blob';x.onload=function(){mk(x.response)};x.send();return 1})()" 7
  # سجل النقرات (capture) عشان نعرف وين توصل كل لمسة فعلية
  jsa "window.__clicks=[];document.addEventListener('click',function(e){var t=e.target;var n=t&&t.closest?t.closest('[id]'):null;console.log('CLICK '+(n?n.id:(t?t.tagName:'?'))+' '+Math.round(e.clientX)+','+Math.round(e.clientY))},true)" 1
  opensheets() { jsa "(function(){var o=[];document.querySelectorAll('.sheet').forEach(function(s){if(!s.hidden)o.push(s.id)});console.log('OPEN '+o.join(','))})()" 1; }
  reopensheet; sleep 2; tilecoords; . /tmp/tc.sh
  opensheets
  for n in 1 2 3 4; do
    eval "P=\$T$n"
    reopensheet; sleep 2
    adb shell input tap $P; sleep 3
    shot "sc-tap$n.png"
    adb logcat -d 2>/dev/null | grep -o 'CLICK [^ ]* [0-9,]*' | tail -1 > "$OUT/click-$n.txt"
    echo "TAP$n=$P -> $(cat "$OUT/click-$n.txt")"
    opensheets
    jsa "closeSheets()" 1
  done
  # فحص إضافي: فتح الورقة مرتين متتاليتين ثم الضغط — هل لمسة ثانية تنبلع؟
  reopensheet; sleep 1; reopensheet; sleep 2
  adb shell input tap $T3; sleep 3
  shot sc-tap-double-open.png
  adb logcat -d 2>/dev/null | grep -o 'CLICK [^ ]* [0-9,]*' | tail -1 > "$OUT/click-double.txt"
  echo "DOUBLE tap=$T3 -> $(cat "$OUT/click-double.txt")"
  jsa "closeSheets()" 1
  # تنزيل ومشاركة بضغطة إصبع كذلك
  jsa "closeSheets()" 1; reopensheet
  jsa "(function(){var e=document.getElementById('iv-dl');var r=e.getBoundingClientRect();var d=window.devicePixelRatio||1;var h=document.querySelector('#sheet-item .sheet-handle');h.textContent='TAP '+Math.round((r.left+r.right)/2*d)+','+Math.round((r.top+r.bottom)/2*d);h.style.cssText='width:auto;height:auto;background:transparent;color:#fff;font-size:9px';return 1})()" 1
  dumpui td; DT=$(grep -o 'TAP=[0-9,]*' "$OUT/ui-td.xml" | head -1 | sed 's/TAP=//' | tr ',' ' '); [ -z "$DT" ] && DT="222 445"; echo "DL=$DT"
  adb shell input tap $DT; sleep 4; shot sc-00w-tap-download.png
  adb shell ls -l /sdcard/Download/ > "$OUT/downloads-after.txt" 2>&1; tail -5 "$OUT/downloads-after.txt"
  jsa "closeSheets()" 2
  jsa "openAdd('note')" 2
  shot sc-00f-add-note.png
  jsa "show('home')" 1
  shot sc-00b-aboutbox.png
  jsa "try{localStorage.setItem('aboutbox_seen','1');var ss=document.querySelectorAll('.sheet');for(var i=0;i<ss.length;i++)ss[i].hidden=true;var bd=document.getElementById('sheet-backdrop');if(bd)bd.hidden=true;var b=document.getElementById('boot');b.hidden=false;b.classList.remove('hide');b.style.cssText+=';display:flex!important;opacity:1!important;z-index:99999!important'}catch(e){}" 3
  shot sc-00c-splash.png
  jsa "try{var b=document.getElementById('boot');b.style.opacity='';b.style.display='';b.classList.add('hide')}catch(e){}" 1
  adb shell am broadcast -a com.mymemory.app.SHOW -n com.mymemory.app/.RestoreTestReceiver --es jsb64 "$(printf '%s' "closeSheets()" | base64 -w0)" >/dev/null 2>&1
  sleep 2; shot sc-00-home.png
  # اختبار السحب بلمسة حقيقية: لقطة نظيفة لتأكيد التطبيق، ثم تحقق داخلي من الترتيب المحفوظ
  adb shell input swipe 230 212 85 308 800
  sleep 1
  shot sc-00g-drag.png
  sleep 3
  jsa "(function(){var o=localStorage.getItem('mm_cat_order');toast(o?('ORDER_OK '+(JSON.parse(o).join(','))):'ORDER_NONE')})()" 2
  shot sc-00g-drag-assert.png
  jsa "try{localStorage.removeItem('mm_cat_order');renderHome()}catch(e){}" 2
  # ثبات الثيم: ضغط زر المظهر ثم إعادة تشغيل التطبيق — لازم يبقى الاختيار
  jsa "document.getElementById('menu-theme').click()" 3
  shot sc-00j-theme-light.png
  jsa "document.title='TH '+(localStorage.getItem('mm_theme')||'-')+' / '+(localStorage.getItem('mm_theme_migrated_v2')||'-')" 1
  dumpui th1
  grep -o 'TH [a-z0-9 /-]*' "$OUT/ui-th1.xml" | head -2
  adb shell am force-stop com.mymemory.app; sleep 1
  adb shell am start -n com.mymemory.app/.MainActivity >/dev/null 2>&1; sleep 9
  shot sc-00k-theme-after-relaunch.png
  jsa "document.getElementById('menu-theme').click()" 3
  shot sc-00l-theme-dark-back.png
  showscr() {
    adb shell am broadcast -a com.mymemory.app.SHOW -n com.mymemory.app/.RestoreTestReceiver --es screen "$1" >/dev/null 2>&1
    sleep 3
  }
  for pair in "menu:menu" "aboutme:aboutme" "settings:settings" "backup:backup" "recent:recent" "favorites:favorites" "trash:trash" "clean:clean" "about:about"; do
    name=${pair%%:*}; scr=${pair##*:}
    showscr "$scr"
    shot "sc-$name.png"
  done
  # رأس الدرج في الثيمين: لازم البطاقة الداكنة تبان واضحة في الفاتح والداكن
  jsa "try{localStorage.setItem('mm_theme','light');document.documentElement.setAttribute('data-theme','light')}catch(e){}" 1
  showscr menu; shot sc-menu-light.png
  jsa "try{localStorage.setItem('mm_theme','dark');document.documentElement.setAttribute('data-theme','dark')}catch(e){}" 1
  showscr menu; shot sc-menu-dark.png
  showscr settings; shot sc-settings-dark.png
  jsa "try{localStorage.setItem('mm_theme','light');document.documentElement.setAttribute('data-theme','light')}catch(e){}" 1
  showscr settings; shot sc-settings-light.png
  showscr menu; shot sc-menu-light2.png
  # النسخة التلقائية: لازم تكتب ملف فعلي في مجلد التنزيلات العام (MediaStore) وتقدر تنعد
  jsa "try{window.MMNative.setAutoBackup(true);console.log('ABK '+window.MMNative.runAutoBackupNow());console.log('ABKI '+window.MMNative.autoBackupInfo())}catch(e){console.log('ABKERR '+e.message)}" 8
  adb shell ls -l "/sdcard/Download/ذاكرتي-نسخ/" > "$OUT/autobk-files.txt" 2>&1
  adb shell content query --uri content://media/external/downloads --projection _display_name:relative_path:_size >> "$OUT/autobk-files.txt" 2>&1
  adb logcat -d 2>/dev/null | grep -E "ABK |ABKI |auto backup" | tail -6 >> "$OUT/autobk-files.txt"
  showscr backup; shot sc-backup-light.png
  jsa "try{localStorage.setItem('mm_theme','dark');document.documentElement.setAttribute('data-theme','dark')}catch(e){}" 1
  showscr backup; shot sc-backup-dark.png
  # زر التحديث: يقرأ النسخة المنشورة ويقارنها بالمثبتة
  jsa "try{localStorage.setItem('mm_theme','light');document.documentElement.setAttribute('data-theme','light')}catch(e){}" 1
  showscr menu; shot sc-menu-about-light.png
  # شبكة مصغرات الصور + زر الإضافة داخل القسم
  jsa "(function(){var c=document.createElement('canvas');c.width=420;c.height=420;var x=c.getContext('2d');var g=x.createLinearGradient(0,0,420,420);g.addColorStop(0,'#33d6b4');g.addColorStop(1,'#0f6a50');x.fillStyle=g;x.fillRect(0,0,420,420);x.fillStyle='#fff';x.font='bold 64px sans-serif';x.fillText('MY MEMORY',40,230);c.toBlob(function(b){quickAdd({kind:'image',title:'صورة الاختبار',body:'',file:new File([b],'test-image.png',{type:'image/png'})})})})()" 8
  jsa "S.kindFilter='image';S.query='';show('recent')" 4
  sleep 2; shot sc-images-grid.png
  jsa "console.log('GRID tiles='+document.querySelectorAll('#recent-list .media-tile').length+' imgs='+document.querySelectorAll('#recent-list .mt-media').length+' src='+((document.querySelector('#recent-list .mt-media')||{}).src||'').slice(0,12)+' addbtn='+document.querySelectorAll('#sec-add .sec-add-btn').length)" 1
  adb logcat -d 2>/dev/null | grep -o "GRID .*" | tail -1 > "$OUT/grid.txt"
  # صورة عريضة (600×300) لإثبات أن العارض يعرضها كاملة بلا قص
  jsa "(function(){var c=document.createElement('canvas');c.width=600;c.height=300;var x=c.getContext('2d');x.fillStyle='#7aa2ff';x.fillRect(0,0,600,300);x.fillStyle='#0b1220';x.font='bold 54px sans-serif';x.fillText('WIDE 600x300',60,170);c.toBlob(function(b){quickAdd({kind:'image',title:'صورة عريضة',body:'',file:new File([b],'wide-test.png',{type:'image/png'})})})})()" 8
  jsa "S.kindFilter='image';S.query='';show('recent')" 4
  sleep 2
  jsa "console.log('GRIDH '+Array.from(document.querySelectorAll('#recent-list .media-tile')).map(function(t){return Math.round(t.getBoundingClientRect().height)}).join(','))" 1
  adb logcat -d 2>/dev/null | grep -o "GRIDH .*" | tail -1 >> "$OUT/grid.txt"
  shot sc-images-grid2.png
  jsa "document.querySelector('#recent-list .media-tile').click()" 3
  shot sc-images-viewer.png
  jsa "console.log('VIEWBOX '+JSON.stringify((function(){var i=document.getElementById('imgv-img');var r=i.getBoundingClientRect();return {w:Math.round(r.width),h:Math.round(r.height),nw:i.naturalWidth,nh:i.naturalHeight}})()))" 1
  adb logcat -d 2>/dev/null | grep -o "VIEWBOX .*" | tail -1 > "$OUT/viewbox.txt"
  jsa "closeImageViewer()" 2
  jsa "(function(){var it=activeItems().filter(function(i){return i.title==='صورة عريضة'})[0];if(it)openItem(it);return 1})()" 4
  shot sc-viewer-wide.png
  jsa "console.log('VIEWWIDE '+JSON.stringify((function(){var i=document.getElementById('imgv-img');var r=i.getBoundingClientRect();return {w:Math.round(r.width),h:Math.round(r.height),nw:i.naturalWidth,nh:i.naturalHeight}})()))" 1
  adb logcat -d 2>/dev/null | grep -o "VIEWWIDE .*" | tail -1 >> "$OUT/viewbox.txt"
  jsa "closeImageViewer()" 2
  jsa "applyTheme('dark')" 3
  jsa "S.kindFilter='image';S.query='';show('recent')" 3
  sleep 2; shot sc-images-grid-dark.png
  jsa "console.log('GRIDDARK theme='+document.documentElement.dataset.theme+' tiles='+document.querySelectorAll('#recent-list .media-tile').length)" 1
  adb logcat -d 2>/dev/null | grep -o "GRIDDARK .*" | tail -1 >> "$OUT/grid.txt"
  jsa "applyTheme('light')" 2
  # زر «فتح»: APK يروح للمثبّت، وملف نصي يروح لتطبيق مناسب
  adb shell "run-as com.mymemory.app sh -c 'mkdir -p files/app'" >/dev/null 2>&1
  BASE=$(adb shell pm path com.mymemory.app | head -1 | sed 's/package://' | tr -d '\r')
  echo "BASE=$BASE" > "$OUT/openout-cp.txt"
  adb shell "run-as com.mymemory.app sh -c 'cp $BASE files/app/apktest.apk'" >> "$OUT/openout-cp.txt" 2>&1
  adb shell "run-as com.mymemory.app sh -c 'echo hello-open-test > files/app/txttest.txt'" >> "$OUT/openout-cp.txt" 2>&1
  adb shell "run-as com.mymemory.app ls -l files/app" >> "$OUT/openout-cp.txt" 2>&1
  jsa "(function(){var it={id:'t-apk',kind:'file',title:'اختبار APK',file_path:'apktest.apk',file_name:'apktest.apk',file_mime:'application/vnd.android.package-archive',file_size:1,created_at:new Date().toISOString()};openItemSheet(it,false);setTimeout(function(){openItemFile(it)},1500);return 1})()" 7
  shot sc-open-apk.png
  adb logcat -d 2>/dev/null | grep -o "openOut .*" | tail -3 > "$OUT/openout.txt"
  adb shell input keyevent 4; sleep 2
  jsa "(function(){var it={id:'t-txt',kind:'file',title:'اختبار نص',file_path:'txttest.txt',file_name:'txttest.txt',file_mime:'text/plain',file_size:5,created_at:new Date().toISOString()};openItemSheet(it,false);setTimeout(function(){openItemFile(it)},1500);return 1})()" 7
  shot sc-open-txt.png
  adb logcat -d 2>/dev/null | grep -o "openOut .*" | tail -3 >> "$OUT/openout.txt"
  adb shell input keyevent 4; sleep 2
  jsa "(function(){var it=activeItems().filter(function(i){return i.kind==='image'})[0];if(!it)return 0;openItemSheet(it,false);setTimeout(function(){openItemFile(it)},1200);return 1})()" 5
  shot sc-open-image.png
  jsa "console.log('OPENIMG viewer='+!document.getElementById('imgv').hidden)" 1
  adb logcat -d 2>/dev/null | grep -o "OPENIMG .*" | tail -1 >> "$OUT/openout.txt"
  jsa "closeImageViewer()" 2
  jsa "applyTheme('light')" 2
  # صفحة قسم (النصوص): ما فيه «إلغاء التصفية»، والرجوع يرجّع الرئيسية بلا تصفية
  jsa "quickAdd({kind:'note',title:'ملاحظة القسم',body:'نص',file:null})" 4
  jsa "S.kindFilter='note';S.query='';show('recent')" 3
  sleep 2; shot sc-sec-note-light.png
  jsa "console.log('SECLINK clearBtn='+(document.querySelector('#recent-clear')?'FOUND':'none')+' title='+(document.querySelector('#recent-title')||{}).textContent)" 1
  adb logcat -d 2>/dev/null | grep -o "SECLINK .*" | tail -1 > "$OUT/seclink.txt"
  jsa "applyTheme('dark')" 2
  jsa "show('recent')" 2
  sleep 1; shot sc-sec-note-dark.png
  jsa "console.log('SECHDR head='+(function(){var h=document.querySelector('#screen-recent .section-head');if(!h)return 'none';var c=getComputedStyle(h);return c.display+'/'+c.visibility})()+' backBtn='+(document.querySelector('#screen-recent .nav-back')?'FOUND':'none'))" 1
  adb logcat -d 2>/dev/null | grep -o "SECHDR .*" | tail -1 >> "$OUT/seclink.txt"
  # الرجوع بزر الجوال (نفس مسار الإيماءة) من داخل القسم
  adb shell input keyevent 4; sleep 3
  jsa "console.log('SECBACK route='+S.route+' filter='+String(S.kindFilter)+' homeVisible='+!document.getElementById('screen-home').hidden)" 1
  adb logcat -d 2>/dev/null | grep -o "SECBACK .*" | tail -1 >> "$OUT/seclink.txt"
  shot sc-sec-after-back.png
  jsa "applyTheme('light')" 2
  jsa "document.getElementById('btn-check-update').click()" 10
  shot sc-update-check.png
  jsa "console.log('UPHINT '+((document.getElementById('update-hint')||{}).textContent||''))" 1
  adb logcat -d 2>/dev/null | grep -o "UPHINT.*" | tail -2 > "$OUT/update-hint.txt"
  showscr "show('home')"
  showscr "show('home')"
  shot sc-99-home-again.png
  # عرض جوال أحدث (360dp) للتأكد إن الرأس ما ينكسر
  adb shell wm size 360x800 >/dev/null 2>&1; adb shell wm density 160 >/dev/null 2>&1; sleep 5
  { adb shell wm size; adb shell wm density; } > "$OUT/screen-size.txt" 2>&1; cat "$OUT/screen-size.txt"
  showscr home; shot sc-360-home.png
  showscr menu; shot sc-360-menu.png
  showscr recent; shot sc-360-recent.png
  # ورقة الإجراءات على شاشة أطول (360x800): لازم تبان كاملة مع المعاينة والاسم وكل الأزرار
  jsa "(function(){var it=S.items.filter(function(x){return x.kind==='image'&&x.file_path})[0];if(!it){console.log('NO_IMG');return 0}openItemMenu(it);return 1})()" 3
  shot sc-360-item-sheet.png
  jsa "(function(){var s=document.getElementById('sheet-item');var r=s.getBoundingClientRect();var h=document.querySelector('#sheet-item .sheet-handle');if(h){h.textContent='SHEET top'+Math.round(r.top)+' bot'+Math.round(r.bottom)+' sh'+s.scrollHeight+' ch'+s.clientHeight+' vp'+innerHeight;h.style.cssText='width:auto;height:auto;background:transparent;color:#fff;font-size:10px;text-align:center'}})()" 1
  shot sc-360-item-sheet-measure.png
  jsa "closeSheets()" 2
  jsa "(function(){var it=S.items.filter(function(x){return x.kind==='image'&&x.file_path})[0];openItemSheet(it);return 1})()" 3
  shot sc-360-item-full.png
  jsa "closeSheets()" 2
  showscr settings; shot sc-360-settings.png
  showscr "show('home')"; sleep 2
  adb shell am broadcast -a com.mymemory.app.SHOW -n com.mymemory.app/.RestoreTestReceiver --es jsb64 "$(printf '%s' "show('home')" | base64 -w0)" >/dev/null 2>&1; sleep 2
  shot sc-360-search.png
  # أيقونة التطبيق من شاشة المشغّل
  adb shell input keyevent 3; sleep 4
  shot sc-launcher.png
  # درج التطبيقات + صفحة معلومات التطبيق: لقطة حقيقية للأيقونة كما يعرضها النظام
  adb shell input swipe 180 700 180 200 300; sleep 3
  shot sc-drawer-apps.png
  adb shell input keyevent 3; sleep 2
  adb shell am start -a android.settings.APPLICATION_DETAILS_SETTINGS -d package:com.mymemory.app >/dev/null 2>&1; sleep 4
  shot sc-appinfo-icon.png
  adb shell input keyevent 3; sleep 2
  # صورة حقيقية عبر مسار الإضافة الفعلي (quickAdd) — تنسخ بايتاتها إلى التخزين الداخلي
  adb shell am start -n com.mymemory.app/.MainActivity >/dev/null 2>&1; sleep 3
  jsa "(function(){var x=new XMLHttpRequest();x.open('GET','test-img.png',true);x.responseType='blob';x.onload=function(){var f=new File([x.response],'صورة-حقيقية.png',{type:'image/png'});Promise.resolve(quickAdd({kind:'image',title:'صورة-حقيقية',file:f})).then(function(){console.log('QA_OK path='+(S.items.filter(function(i){return i.title==='صورة-حقيقية'})[0]||{}).file_path)}).catch(function(e){console.log('QA_ERR '+e.message)})};x.send();return 1})()" 10
  # عنصر بملف حقيقي في التخزين الداخلي: نثبت أن التصدير ينسخ البايتات فعلًا (نفس حجم test-img.png)
  jsa "(function(){var x=new XMLHttpRequest();x.open('GET','test-img.png',true);x.responseType='blob';x.onload=function(){var f=new File([x.response],'صورة-موثقة.png',{type:'image/png'});blobToB64(f).then(function(b64){try{window.MMNative.putAppFile('treetest_صورة-موثقة.png',b64)}catch(e){}S.items.push({id:'tree-test',kind:'image',title:'صورة موثقة',file_path:'treetest/صورة-موثقة.png',file_name:'صورة-موثقة.png',file_size:f.size});console.log('TREEFIX size='+f.size)})};x.send();return 1})()" 10
  # شجرة Download/ذاكرتي: نسخ مقروءة لكل قسم (نرجّع التطبيق للمقدمة أول — الخطوات اللي قبلها تطلع منه)
  jsa "window.__treeDone=0;try{exportTreeNow().then(function(r){window.__treeRes=JSON.stringify(r);window.__treeDone=1;console.log('TREE '+window.__treeRes)}).catch(function(e){window.__treeDone=-1;console.log('TREEERR '+e.message)})}catch(e){console.log('TREEERR '+e.message)}" 20
  jsa "console.log('TDONE '+(window.__treeDone||0)+' '+((window.__treeRes)||''))" 1
  sleep 5
  adb shell content query --uri content://media/external/downloads --projection _display_name:relative_path:_size > "$OUT/tree.txt" 2>&1
  # بطاقة «عن ذاكرتي»: مطوية ثم مفتوحة (فاتح ثم داكن)
  showscr menu
  jsa "var d=document.getElementById('screen-menu');if(d)d.scrollTop=d.scrollHeight" 2
  shot sc-about-collapsed-light.png
  jsa "var t=document.getElementById('mm-about-toggle');if(t)t.click()" 2
  jsa "var d=document.getElementById('screen-menu');if(d)d.scrollTop=d.scrollHeight" 1
  shot sc-about-open-light.png
  jsa "try{localStorage.setItem('mm_theme','dark');document.documentElement.setAttribute('data-theme','dark')}catch(e){}" 1
  showscr menu
  jsa "var t=document.getElementById('mm-about-toggle');if(t)t.click()" 1
  jsa "var d=document.getElementById('screen-menu');if(d)d.scrollTop=d.scrollHeight" 2
  shot sc-about-open-dark.png
  jsa "var t=document.getElementById('mm-about-toggle');if(t)t.click()" 1
  shot sc-about-collapsed-dark.png
  jsa "try{localStorage.setItem('mm_theme','light');document.documentElement.setAttribute('data-theme','light')}catch(e){}" 1
  # المسار الأصلي للتحديث: تنزيل الـAPK المنشور ثم نافذة التثبيت (بدون الاعتماد على شاشة الترحيب)
  adb shell am start -n com.mymemory.app/.MainActivity >/dev/null 2>&1; sleep 3
  jsa "try{window.MMNative.installUpdate('https://github.com/abdullah713707297-hub/abdullah713707297-hub.github.io/releases/download/apk/mymemory.apk');console.log('UPDSTART')}catch(e){console.log('UPDERR '+e.message)}" 5
  sleep 40
  shot sc-upd-native-installer.png
  adb logcat -d 2>/dev/null | grep -E "update downloaded|update-intent|update-download|UPDSTART|UPDERR" | tail -5 > "$OUT/update-native.txt"
  cat "$OUT/update-native.txt"
  # زر التحديث: بدون نت
  adb shell svc wifi disable; adb shell svc data disable; sleep 4
  adb shell am start -n com.mymemory.app/.MainActivity >/dev/null 2>&1; sleep 3
  showscr menu
  jsa "document.getElementById('btn-check-update').click()" 10
  shot sc-update-offline.png
  jsa "console.log('OFFLINEHINT '+((document.getElementById('update-hint')||{}).textContent||''))" 1
  adb logcat -d 2>/dev/null | grep -o "OFFLINEHINT.*" | tail -1 >> "$OUT/update-hint.txt"
  adb shell svc wifi enable; adb shell svc data enable; sleep 8
  # زر التحديث: إذن التثبيت غير مفعّل
  adb shell appops set com.mymemory.app REQUEST_INSTALL_PACKAGES ignore >/dev/null 2>&1
  sleep 2; adb shell am start -n com.mymemory.app/.MainActivity >/dev/null 2>&1; sleep 3
  showscr menu
  jsa "document.getElementById('btn-check-update').click()" 10
  shot sc-update-needperm.png
  jsa "console.log('PERMHINT '+((document.getElementById('update-hint')||{}).textContent||''))" 1
  adb logcat -d 2>/dev/null | grep -o "PERMHINT.*" | tail -1 >> "$OUT/update-hint.txt"
  adb shell input keyevent 4; sleep 2
  adb shell appops set com.mymemory.app REQUEST_INSTALL_PACKAGES allow >/dev/null 2>&1
  # زر التحديث: نسخة أحدث معلنة (مانيفست اختبار) → تنزيل ثم شاشة التثبيت
  jsa "try{localStorage.setItem('mm_update_url','https://abdullah713707297-hub.github.io/updtest.json')}catch(e){}" 1
  sleep 2; adb shell am start -n com.mymemory.app/.MainActivity >/dev/null 2>&1; sleep 3
  showscr menu
  jsa "document.getElementById('btn-check-update').click()" 45
  shot sc-update-installer.png
  jsa "console.log('UPDHINT '+((document.getElementById('update-hint')||{}).textContent||''))" 1
  adb logcat -d 2>/dev/null | grep -o "UPDHINT.*" | tail -1 >> "$OUT/update-hint.txt"
  adb shell dumpsys package com.mymemory.app | grep -E "versionCode|versionName" > "$OUT/installed-version.txt" 2>&1
  adb logcat -d > "$OUT/logcat-full.txt" 2>&1
  jsa "try{localStorage.removeItem('mm_update_url')}catch(e){}" 1
  adb shell am start -n com.mymemory.app/.MainActivity >/dev/null 2>&1; sleep 4
  adb logcat -d 2>/dev/null | grep -E "chromium.*CONSOLE" | tail -30 > "$OUT/console.txt"
  adb logcat -d 2>/dev/null | grep "SHOW" | tail -12 > "$OUT/show-log.txt"
  cat "$OUT/show-log.txt"
  exit 0
fi

# وضع الوظائف ٢: التذكير على ملاحظة + مشاركة ملف + ورقة مشاركة النسخة
if [ "$2" = "flow2" ]; then
  jsc() {
    B=$(printf '%s' "$1" | base64 -w0)
    adb shell am broadcast -a com.mymemory.app.SHOW -n com.mymemory.app/.RestoreTestReceiver --es jsb64 "$B" >> "$OUT/js-errors.txt" 2>&1
    sleep "${2:-2}"
  }
  shot flow2-00-welcome.png
  jsc "document.getElementById('wc-create').click()"
  jsc "(function(){var s=function(i,v){var x=document.getElementById(i);x.value=v;x.dispatchEvent(new Event('input'));};s('wc-first','Abdullah');s('wc-last','Musleh');s('wc-email','abdullah@test.com');return 1})()"
  jsc "document.getElementById('wc-create-go').click()" 5
  shot flow2-01-home.png
  jsc "console.log('FLOW2 share-api='+typeof navigator.share)" 1

  # ملف تجريبي عبر نفس مسار الاختيار، ثم فتحه وضغط «مشاركة»
  jsc "quickAdd({kind:'file',title:'ملف مشاركة txt',body:'',file:new File([new Blob(['hello memory'])],'share-test.txt',{type:'text/plain'})})" 5
  jsc "console.log('FLOW2 after-file items='+S.items.length+' kinds='+S.items.map(function(i){return i.kind}).join(','))" 1
  jsc "show('recent')" 2
  shot flow2-02-recent.png
  jsc "document.querySelectorAll('#recent-list .item')[0].click()" 3
  shot flow2-03-file-open.png
  jsc "document.getElementById('iv-share').click()" 4
  shot flow2-04-file-share-result.png

  # ملاحظة بتذكير بعد ٣ دقائق
  jsc "document.getElementById('btn-add-fab').click()"
  jsc "document.querySelectorAll('#sheet-add .add-grid button')[0].click()"
  jsc "(function(){var s=function(i,v){var x=document.getElementById(i);x.value=v;x.dispatchEvent(new Event('input'));};s('e-title','تذكير الاختبار');s('e-body','افحص الإشعار');var d=new Date(Date.now()+180000);var p=function(n){return (n<10?'0':'')+n};s('e-remind',d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+'T'+p(d.getHours())+':'+p(d.getMinutes()));return 1})()"
  shot flow2-05-remind-filled.png
  jsc "document.getElementById('edit-form').requestSubmit()" 5
  jsc "console.log('FLOW2 remind_at='+activeItems().filter(function(i){return i.remind_at}).map(function(i){return i.title+'@'+i.remind_at}).join('|'))" 1
  adb shell dumpsys alarm 2>/dev/null | grep -i mymemory | head -8 > "$OUT/flow2-alarm.txt"

  # نسخة احتياطية ثم ورقة مشاركتها
  adb shell am broadcast -a com.mymemory.app.AUTOBACKUP -n com.mymemory.app/.AutoBackupReceiver >/dev/null 2>&1
  sleep 10
  jsc "show('backup')" 3
  shot flow2-06-backup.png
  jsc "console.log('FLOW2 sharebtn-hidden='+document.getElementById('btn-share-backup').hidden)" 1
  jsc "document.getElementById('btn-share-backup').click()" 5
  shot flow2-07-backup-share-sheet.png
  adb shell dumpsys activity activities 2>/dev/null | grep -E "ChooserActivity|ResolverActivity" | head -3 > "$OUT/flow2-chooser.txt"
  adb shell input keyevent 4; sleep 2

  # انتظار التذكير ثم فحص الإشعارات
  sleep 150
  adb shell cmd statusbar expand-notifications >/dev/null 2>&1; sleep 3
  shot flow2-08-notifications.png
  adb shell dumpsys notification --noredact 2>/dev/null | grep -i -B2 -A6 "تذكير الاختبار" | head -20 > "$OUT/flow2-notif.txt"
  adb shell input keyevent 4; sleep 1
  adb logcat -d 2>/dev/null | grep -E "FLOW2 " | tail -20 > "$OUT/flow2-log.txt"
  cat "$OUT/flow2-log.txt"
  echo ---alarm---; cat "$OUT/flow2-alarm.txt"
  echo ---notif---; cat "$OUT/flow2-notif.txt"
  echo ---chooser---; cat "$OUT/flow2-chooser.txt"
  exit 0
fi

# وضع التنقّل: رجوع من كل شاشة، القائمة، زر الرجوع في أندرويد، والورق
if [ "$2" = "nav" ]; then
  jsc() {
    B=$(printf '%s' "$1" | base64 -w0)
    adb shell am broadcast -a com.mymemory.app.SHOW -n com.mymemory.app/.RestoreTestReceiver --es jsb64 "$B" >> "$OUT/js-errors.txt" 2>&1
    sleep "${2:-2}"
  }
  jsc "document.getElementById('wc-create').click()"
  jsc "(function(){var s=function(i,v){var x=document.getElementById(i);x.value=v;x.dispatchEvent(new Event('input'));};s('wc-first','Abdullah');s('wc-last','Musleh');s('wc-email','abdullah@test.com');return 1})()"
  jsc "document.getElementById('wc-create-go').click()" 5
  jsc "console.log('NAV aboutbox-first-open='+!!document.querySelector('#sheet-aboutbox:not([hidden])'))" 1
  shot nav-00-aboutbox.png
  jsc "document.getElementById('abx-ok').click()" 2
  jsc "console.log('NAV aboutbox-after-ok='+!!document.querySelector('#sheet-aboutbox:not([hidden])')+' seen='+LS.get('aboutbox_seen'))" 1
  jsc "quickAdd({kind:'note',title:'ملاحظة تنقّل',body:'نص',file:null})" 4
  shot nav-01-home.png
  jsc "show('menu')" 2; shot nav-02-menu.png
  jsc "document.querySelector('#screen-menu [data-tab=recent]').click()" 2; shot nav-03-recent.png
  jsc "console.log('NAV recent-backchip='+!!document.querySelector('#screen-recent .nav-back')+' route='+S.route)" 1
  jsc "document.querySelector('#screen-recent .nav-back').click()" 2; shot nav-04-after-backchip.png
  jsc "console.log('NAV after-backchip route='+S.route+' stack='+NAV.length)" 1
  # زر الرجوع في أندرويد من شاشة فرعية
  jsc "show('menu')" 1; jsc "document.querySelector('#screen-menu [data-tab=favorites]').click()" 2; shot nav-05-favorites.png
  adb shell input keyevent 4; sleep 2; shot nav-06-kb-back.png
  jsc "console.log('NAV after-kb-back route='+S.route)" 1
  # كل الشاشات الفرعية: وجود زر الرجوع
  for pair in library:library trash:trash clean:clean backup:backup settings:settings about:about aboutme:aboutme; do
    nm=${pair%%:*}; scr=${pair##*:}
    jsc "show('$scr')" 2; shot "nav-07-$nm.png"
    jsc "console.log('NAV chip-$nm='+!!document.querySelector('#screen-$nm .nav-back')+' title='+(document.querySelector('#screen-$nm .section-head h4')||{}).textContent)" 1
  done
  # ورقة الإضافة: رجوع يقفل الورقة ويبقى في نفس الشاشة
  jsc "show('home')" 1; jsc "document.getElementById('btn-add-fab').click()" 2; shot nav-08-sheet-open.png
  adb shell input keyevent 4; sleep 2; shot nav-09-sheet-closed.png
  jsc "console.log('NAV sheet-open-after-back='+!!document.querySelector('.sheet:not([hidden])')+' route='+S.route)" 1
  # عنوان الرأس يرجّع للرئيسية
  jsc "show('trash')" 1; jsc "document.querySelector('.hm-greet').click()" 2
  jsc "console.log('NAV head-tap route='+S.route)" 1
  # البحث من الرأس: الحقل لازم يبقى ظاهر مع النتائج
  jsc "show('home')" 1; jsc "show('home')" 2; shot nav-10-search-open.png
  jsc "(function(){var x=document.getElementById('search');x.value='تنقّل';x.dispatchEvent(new Event('input'));return 1})()" 3; shot nav-11-search-results.png
  jsc "console.log('NAV cards='+document.querySelectorAll('#cat-grid .hcard').length+' chips='+document.querySelectorAll('.hm-chips .chip-f').length+' bnav='+document.querySelectorAll('.bnav .bn').length+' total='+document.getElementById('st-total-line').textContent+' sync='+document.getElementById('st-sync').textContent)" 1
  jsc "console.log('NAV searchbar-with-results='+document.getElementById('searchbar').classList.contains('on')+' route='+S.route+' hits='+document.querySelectorAll('#recent-list .item').length)" 1
  adb shell input keyevent 4; sleep 2; shot nav-12-back-from-search.png
  jsc "console.log('NAV after-search-back route='+S.route+' bar='+document.getElementById('searchbar').classList.contains('on'))" 1
  adb logcat -d 2>/dev/null | grep -E "NAV " | tail -25 > "$OUT/nav-log.txt"
  cat "$OUT/nav-log.txt"
  exit 0
fi

# وضع الوظائف: نقر حقيقي عبر JS على العناصر نفسها (بدون إحداثيات)
if [ "$2" = "flow" ]; then
  jsc() {
    B=$(printf '%s' "$1" | base64 -w0)
    adb shell am broadcast -a com.mymemory.app.SHOW -n com.mymemory.app/.RestoreTestReceiver --es jsb64 "$B" >> "$OUT/js-errors.txt" 2>&1
    sleep "${2:-2}"
  }
  state() { jsc "console.log('FLOW $1 items='+S.items.length+' active='+activeItems().length+' trash='+trashedItems().length)" 1; }
  shot flow-00-welcome.png
  jsc "document.getElementById('wc-create').click()"
  jsc "(function(){var s=function(i,v){var x=document.getElementById(i);x.value=v;x.dispatchEvent(new Event('input'));};s('wc-first','Abdullah');s('wc-last','Musleh');s('wc-email','abdullah@test.com');return 1})()"
  shot flow-01-account-filled.png
  jsc "document.getElementById('wc-create-go').click()" 5
  shot flow-02-home.png
  jsc "console.log('FLOW aboutbox='+!!document.querySelector('#sheet-aboutbox:not([hidden])'))" 1
  jsc "closeSheets()" 1
  state after-account

  # إضافة ملاحظة: زر الإضافة -> «ملاحظة» -> تعبئة -> حفظ
  jsc "document.getElementById('btn-add-fab').click()"
  shot flow-03-addsheet.png
  jsc "document.querySelectorAll('#sheet-add .add-grid button')[0].click()"
  jsc "(function(){var s=function(i,v){var x=document.getElementById(i);x.value=v;x.dispatchEvent(new Event('input'));};s('e-title','ملاحظة الاختبار zxq1');s('e-body','محتوى تجريبي للفحص الآلي');return 1})()"
  shot flow-04-editor.png
  jsc "document.getElementById('edit-form').requestSubmit()" 5
  shot flow-05-saved.png
  state after-save
  jsc "console.log('FLOW titles='+activeItems().map(function(i){return i.title}).join('|'))" 1

  # البحث: لاتيني ثم عربي
  jsc "show('home')"
  jsc "(function(){var x=document.getElementById('search');x.value='zxq1';x.dispatchEvent(new Event('input'));return 1})()" 3
  shot flow-06-search-latin.png
  jsc "(function(){var x=document.getElementById('search');x.value='الاختبار';x.dispatchEvent(new Event('input'));return 1})()" 3
  shot flow-07-search-arabic.png
  jsc "console.log('FLOW search-hits='+document.querySelectorAll('#recent-list .item').length)" 1
  jsc "(function(){var x=document.getElementById('search');x.value='zzzznotfound';x.dispatchEvent(new Event('input'));return 1})()" 3
  shot flow-08-search-empty.png
  jsc "console.log('FLOW search-empty-hits='+document.querySelectorAll('#recent-list .item').length)" 1
  jsc "document.getElementById('btn-clear-search').click()" 1
  jsc "show('home')" 2

  # فتح العنصر ثم تعديله
  jsc "document.querySelectorAll('#home-recent .item')[0].click()" 3
  shot flow-09-item-open.png
  jsc "closeSheets();show('home')" 2
  jsc "document.querySelectorAll('#home-recent .item')[0].querySelectorAll('button')[1].click()" 2
  shot flow-10-item-menu.png
  jsc "document.querySelectorAll('#list-body .item')[0].click()" 3
  jsc "(function(){var x=document.getElementById('e-title');x.value='ملاحظة معدلة zxq1';x.dispatchEvent(new Event('input'));return 1})()"
  shot flow-11-edit-open.png
  jsc "document.getElementById('edit-form').requestSubmit()" 5
  shot flow-12-edited.png
  jsc "console.log('FLOW after-edit titles='+activeItems().map(function(i){return i.title}).join('|'))" 1

  # حذف ناعم ثم استعادة
  jsc "document.querySelectorAll('#home-recent .item')[0].querySelectorAll('button')[1].click()" 2
  jsc "document.querySelectorAll('#list-body .item')[3].click()" 4
  shot flow-13-deleted.png
  state after-delete
  jsc "show('trash')" 3
  shot flow-14-trash.png
  jsc "console.log('FLOW trash-rows='+document.querySelectorAll('#trash-list .item').length)" 1
  jsc "document.querySelectorAll('#trash-list .item')[0].querySelectorAll('button')[0].click()" 4
  shot flow-15-restored-trash.png
  jsc "show('home')" 3
  shot flow-16-restored-home.png
  state after-restore

  # الثبات: إغلاق التطبيق وفتحه — لازم العنصر يبقى
  adb shell am force-stop com.mymemory.app; sleep 2
  adb shell am start -n com.mymemory.app/.MainActivity >/dev/null 2>&1; sleep 9
  shot flow-17-after-restart.png
  jsc "console.log('FLOW after-restart items='+S.items.length+' active='+activeItems().length+' title='+activeItems().map(function(i){return i.title}).join('|'))" 1
  adb logcat -d 2>/dev/null | grep -E "FLOW " | tail -20 > "$OUT/flow-log.txt"
  adb logcat -d 2>/dev/null | grep -E "chromium|MyMemory" | tail -30 > "$OUT/flow-console.txt"
  cat "$OUT/flow-log.txt"
  exit 0
fi

# 1) «لدي حساب» ببريد غير مسجّل: لازم يدخل والبيانات تبقى (ما أحد ينقفل برا بياناته)
tap "لدي حساب" w0 || tapxy 0.5 0.71; sleep 3; shot 00d-signin-sheet.png
tapid wc-si-email f0 || tapxy 0.5 0.58; adb shell input text "abdullah@test.com"; sleep 1
adb shell input keyevent 4; sleep 1
tapid wc-si-go w0g || tapxy 0.46 0.878; sleep 4; shot 00e-after-signin.png
# 2) تثبيت نظيف: «إنشاء حساب» باسم ولقب وبريد
adb shell pm clear com.mymemory.app >/dev/null 2>&1
adb shell am start -n com.mymemory.app/.MainActivity >/dev/null 2>&1
sleep 9; shot 00f-welcome-fresh.png
tapid wc-create w1 || tapxy 0.5 0.58; sleep 3; shot 00b-create-sheet.png
tapid wc-first f1 || tapxy 0.5 0.48; adb shell input text "Abdullah"; sleep 1
tapid wc-last f2 || tapxy 0.5 0.57; adb shell input text "Musleh"; sleep 1
tapid wc-email f3 || tapxy 0.5 0.69; adb shell input text "abdullah@test.com"; sleep 1
adb shell input keyevent 4; sleep 2; shot 00c-create-filled.png
tapid wc-create-go w2 || tapxy 0.46 0.878; sleep 4; shot 01-home.png
dumpui h1; adb shell run-as com.mymemory.app cat files/app/snapshot.json 2>/dev/null | head -c 300 > "$OUT/snapshot-check.txt"
adb shell rm -rf "/sdcard/Download/ذاكرتي-نسخ" 2>/dev/null
for n in 1 2 3; do
  adb shell am broadcast -a com.mymemory.app.AUTOBACKUP -n com.mymemory.app/.AutoBackupReceiver >/dev/null 2>&1
  sleep 9
  adb shell 'find /sdcard/Download -name "*.mmbackup" -printf "%f %s bytes\n" | sort' > "$OUT/autobk-$n.txt" 2>&1
done
adb shell dumpsys notification --noredact 2>/dev/null | grep -c "نسختك الأسبوعية جاهزة" > "$OUT/autobk-notif.txt" 2>&1
adb logcat -d 2>/dev/null | grep "auto backup wrote" | tail -5 > "$OUT/autobk-log.txt"
adb shell dumpsys alarm 2>/dev/null | grep -i mymemory | head -6 > "$OUT/autobk-alarm.txt"
cat "$OUT/autobk-3.txt"

add_note() {  # $1 title  $2 body  $3 shot tag
  tapid btn-add a$3 || tapxy 0.5 0.885
  sleep 1
  tap "ملاحظة" n$3 || tapxy 0.83 0.46
  sleep 2
  tapid e-title t$3; adb shell input text "$1"; sleep 1
  adb shell input keyevent 4; sleep 1
  tapid e-body b$3; adb shell input text "$2"; sleep 1
  adb shell input keyevent 4; sleep 1
  shot "$3-edit-filled.png"
  tap "حفظ" s$3
  sleep 2
}

add_note auditone bodyone 02
add_note audittwo bodytwo 03
shot 04-home-two.png

# recent list, favourite the top row
tap "الحديثة" r1 || tapxy 0.75 0.17
sleep 2; shot 05-recent.png
# back button must close an open item, not the app
tapxy 0.5 0.30; sleep 2; shot 05b-item-open.png
adb shell input keyevent 4; sleep 2; shot 05c-back-closed.png
tapxy 0.23 0.30; sleep 2; shot 06-fav-on.png
tap "الرئيسية" h1 || tapxy 0.92 0.17; sleep 2; shot 07-home-fav-count.png
tap "المفضلة" f1 || tapxy 0.15 0.55; sleep 2; shot 08-favorites.png

# delete one item from the recent list
tap "الحديثة" r2 || tapxy 0.75 0.17; sleep 2
tapxy 0.13 0.30; sleep 2; shot 09-item-menu.png
tap "حذف" d1 || tapxy 0.5 0.62; sleep 2; shot 10-delete-confirm.png
tap "نعم" d2 || tap "حذف" d2 || tapxy 0.62 0.55; sleep 2; shot 11-after-delete.png
tap "الرئيسية" h2 || tapxy 0.92 0.17; sleep 2; shot 12-home-after-delete.png
tap "المحذوفات" t1 || tapxy 0.85 0.5; sleep 2; shot 13-trash.png
tap "استعادة" u1 || tapxy 0.62 0.25; sleep 2; shot 14-restored.png
tap "الرئيسية" h3 || tapxy 0.92 0.17; sleep 2; shot 15-home-count.png

# menu, backup, settings, dark mode
tap "الرئيسية" h4 || tapxy 0.92 0.17; sleep 2
tapid btn-menu m1 || tapxy 0.2 0.08
sleep 2; shot 17-menu.png
tap "النسخ الاحتياطي" b1 || tapxy 0.5 0.34; sleep 3; shot 18-backup.png
adb shell input swipe 160 520 160 220 300; sleep 1; shot 18b-backup-scrolled.png
tap "سوِّ نسخة احتياطية" bs1 || tapxy 0.5 0.33; sleep 3; shot 18c-backup-sheet.png
adb shell input swipe 160 520 160 200 300; sleep 1; shot 18d-backup-sheet-bottom.png
tap "إلغاء" bs2 || tapxy 0.15 0.9; sleep 2; shot 18e-backup-cancelled.png
adb shell input keyevent 4; sleep 2
tapid btn-menu m2 || tapxy 0.2 0.08; sleep 1
tap "الإعدادات" g1 || tapxy 0.5 0.6; sleep 2; shot 19-settings.png
tapid btn-theme th1 || tapxy 0.16 0.42; sleep 3; shot 20-dark.png
tapid btn-theme th2 || tapxy 0.16 0.42; sleep 3; shot 21-light.png

# new menu design: header card, boxed rows, changelog, about-me
tap "الرئيسية" h5 || tapxy 0.92 0.17; sleep 2
tapid btn-menu m3 || tapxy 0.2 0.08; sleep 3; shot 22-menu-new.png
tapid menu-theme m4 || tapxy 0.5 0.13; sleep 3; shot 23-menu-dark.png
tapid menu-theme m5 || tapxy 0.5 0.13; sleep 3
tap "من أنا" m6 || tapxy 0.5 0.63; sleep 3; shot 24-me.png
adb shell input swipe 160 500 160 200 300; sleep 1; shot 24b-me-scrolled.png
adb shell input keyevent 4; sleep 2; shot 25-me-closed.png
tapid menu-close m7 || tapxy 0.3 0.13; sleep 2; shot 26-menu-closed.png

# search
tap "الحديثة" r3 || tapxy 0.75 0.17; sleep 2
tapxy 0.25 0.17; sleep 2
tapid search q1 || tapxy 0.5 0.25
sleep 1; adb shell input text "audit"; sleep 2; shot 16-search.png
# الخروج من البحث: زر رجوع واحد (رجوعين يطلع من التطبيق كله)
adb shell input keyevent 4; sleep 2; shot 16b-search-closed.png

# restore the item that was in the trash (verify restore really works)
tap "المحذوفات" t2 || tapxy 0.85 0.5; sleep 2; shot 27-trash-before-restore.png
tapxy 0.19 0.37; sleep 3; shot 28-after-restore.png
tap "الرئيسية" h6 || tapxy 0.92 0.17; sleep 2; shot 29-home-after-restore.png

# (auto-backup test now runs right after the first home screen)


adb logcat -d | grep -iE "MyMemory|Exception" | tail -40 > "$OUT/logcat.txt"

# حساب من داخل التطبيق: الرئيسية -> القائمة -> تمرير -> الإعدادات -> «الحساب»
tap "الرئيسية" acH || tapxy 0.92 0.17; sleep 2
tapid btn-menu acM || tapxy 0.2 0.08; sleep 2
adb shell input swipe 160 500 160 300 250; sleep 2; shot 50-menu-scrolled.png
tap "الإعدادات" ac0 || tapxy 0.5 0.77; sleep 3
adb shell input swipe 160 200 160 600 250; sleep 1
adb shell input swipe 160 200 160 600 250; sleep 1
shot 50-settings-top.png
tapid btn-account ac1 || tapxy 0.15 0.13; sleep 3; shot 51-account-screen.png
tapid wc-create ac2 || tapxy 0.5 0.58; sleep 2
tapid wc-first ac3 || tapxy 0.5 0.48; adb shell input text "Abdullah2"; sleep 1
tapid wc-email ac3b || tapxy 0.5 0.69; adb shell input text "abdullah@test.com"; sleep 1
adb shell input keyevent 4; sleep 2; shot 51b-account-filled.png
tapid wc-create-go ac4 || tapxy 0.40 0.89; sleep 3; shot 52-home-new-name.png
tap "المحذوفات" ac5 || tapxy 0.85 0.5; sleep 2; shot 53-trash-after-account.png

# استعادة من ملف النسخة التلقائية: نمرر المسار للمحرك ونقرأ النتيجة من السجل
adb shell am broadcast -a com.mymemory.app.AUTOBACKUP -n com.mymemory.app/.AutoBackupReceiver >/dev/null 2>&1
sleep 9
BK=$(adb shell 'find /sdcard/Download -name "*.mmbackup" | sort | tail -1' | tr -d '\r')
echo "BACKUP FILE: $BK" > "$OUT/restore-test.txt"
# نفس الحساب: لازم ترجع عادي
adb shell am broadcast -a com.mymemory.app.RESTORETEST -n com.mymemory.app/.RestoreTestReceiver --es path "$BK" --es email "abdullah@test.com" >/dev/null 2>&1
sleep 8
# حساب ثاني: لازم تنرفض برسالة تلميح، وما تنكتب ولا ملف
adb shell am broadcast -a com.mymemory.app.RESTORETEST -n com.mymemory.app/.RestoreTestReceiver --es path "$BK" --es email "other@test.com" >/dev/null 2>&1
sleep 8
# مستخدم ما عنده إيميل محفوظ (نسخة قديمة): لازم ترجع عادي
adb shell am broadcast -a com.mymemory.app.RESTORETEST -n com.mymemory.app/.RestoreTestReceiver --es path "$BK" --es email "" >/dev/null 2>&1
sleep 8
adb logcat -d 2>/dev/null | grep "RESTORE_TEST" | tail -5 >> "$OUT/restore-test.txt"
cat "$OUT/restore-test.txt"

# تسجيل الخروج من شاشة القفل: يرجّع للترحيب ولا يحذف بيانات
tap "الرئيسية" loH || tapxy 0.92 0.17; sleep 2
tapid btn-menu loM || tapxy 0.2 0.08; sleep 2
adb shell input swipe 160 500 160 300 250; sleep 2
tap "الإعدادات" lo0 || tapxy 0.5 0.77; sleep 3
adb shell input swipe 160 200 160 600 250; sleep 1
adb shell input swipe 160 200 160 600 250; sleep 1
shot 60-settings-for-pin.png
tapid btn-pin lo1 || tapxy 0.15 0.57; sleep 2; shot 61-pin-sheet.png
tapid pin-new lo2 || tapxy 0.5 0.55; adb shell input text "1234"; sleep 1
adb shell input keyevent 4; sleep 1
tapid btn-pin-save lo3 || tapxy 0.5 0.78; sleep 2; shot 62-pin-set.png
adb shell am force-stop com.mymemory.app; sleep 1
adb shell am start -n com.mymemory.app/.MainActivity >/dev/null 2>&1; sleep 8; shot 63-lock.png
tap "تسجيل الخروج" lo4 || tapxy 0.5 0.70; sleep 3; shot 64-after-logout.png
tap "إغلاق" lo5 || tapxy 0.47 0.10; sleep 3; shot 65-home-after-logout.png
tap "المحذوفات" lo6 || tapxy 0.85 0.5; sleep 2; shot 66-trash-after-logout.png

# قراءة النص العربي من صورة (اختبار المحرك على صورة فيها نص عربي)
adb push ocr-test.png /sdcard/Download/ocr-test.png >/dev/null 2>&1
adb shell am broadcast -a com.mymemory.app.OCRTEST -n com.mymemory.app/.RestoreTestReceiver --es path "/sdcard/Download/ocr-test.png" >/dev/null 2>&1
sleep 12
adb logcat -d 2>/dev/null | grep -E "OCR_(RAW|PRE|TEST|P4|P11|UP2|PAD|TOP)" | tail -10 > "$OUT/ocr-test.txt"
cat "$OUT/ocr-test.txt"

# الحساب إلزامي: ما فيه «تخطي» — نتأكد إن شاشة الترحيب ما فيها زر تخطي
adb shell pm clear com.mymemory.app >/dev/null 2>&1
adb shell am start -n com.mymemory.app/.MainActivity >/dev/null 2>&1
sleep 8; shot 40-welcome-again.png
shot 41-welcome-no-skip.png
