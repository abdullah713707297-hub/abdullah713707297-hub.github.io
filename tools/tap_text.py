import re, sys, subprocess
want = sys.argv[1]
dy = int(sys.argv[2]) if len(sys.argv) > 2 else 0
xml = open('/tmp/ui.xml', encoding='utf-8').read()
for m in re.finditer(r'text="([^"]*)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', xml):
    if want in m.group(1):
        x = (int(m.group(2)) + int(m.group(4))) // 2
        y = (int(m.group(3)) + int(m.group(5))) // 2 + dy
        print(f"{x} {y}")
        break
