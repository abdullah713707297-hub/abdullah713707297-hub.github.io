import re, sys

want = sys.argv[1]
dy = int(sys.argv[2]) if len(sys.argv) > 2 else 0
xml = open('/tmp/ui.xml', encoding='utf-8').read()

cands = []
pat = r'(?:text|content-desc)="([^"]*)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"'
for m in re.finditer(pat, xml):
    t = m.group(1)
    x1, y1, x2, y2 = (int(v) for v in m.groups()[1:])
    if x2 - x1 <= 1 or y2 - y1 <= 1:      # whole-page webview node, not a real target
        continue
    tl, wl = t.lower(), want.lower()
    if tl == wl:
        score = 0
    elif wl in tl:
        score = 1
    else:
        continue
    cands.append((score, (x2 - x1) * (y2 - y1), x1, y1, x2, y2, t))

cands.sort(key=lambda c: (c[0], c[1]))
for c in cands[:5]:
    sys.stderr.write('  cand %s bounds=%s,%s-%s,%s\n' % (c[6][:30], c[2], c[3], c[4], c[5]))

if cands:
    _, _, x1, y1, x2, y2, _t = cands[0]
    print('%d %d' % ((x1 + x2) // 2, (y1 + y2) // 2 + dy))
