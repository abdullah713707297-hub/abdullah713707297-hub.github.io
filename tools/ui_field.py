import re, sys
n = int(sys.argv[1])
xml = open('/tmp/ui.xml', encoding='utf-8').read()
eds = []
for m in re.finditer(r'<node[^>]*class="android.widget.EditText"[^>]*>', xml):
    b = re.search(r'bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', m.group(0))
    if not b:
        continue
    x1, y1, x2, y2 = (int(v) for v in b.groups())
    if x2 - x1 > 4 and y2 - y1 > 4:
        eds.append(((x1 + x2) // 2, (y1 + y2) // 2))
eds.sort(key=lambda p: p[1])
if n == -1:
    n = len(eds) - 1
if 0 <= n < len(eds):
    print('%d %d' % eds[n])
