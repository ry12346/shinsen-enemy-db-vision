import re, json, sys, os
src, out = sys.argv[1], sys.argv[2]
s = open(src, encoding="utf-8").read()
ESC = {"n": "\n", "t": "\t", "r": "\r", "b": "\b", "f": "\f", "v": "\v", "0": "\0"}
def cook(body):
    out, i = [], 0
    while i < len(body):
        c = body[i]
        if c == "\\" and i + 1 < len(body):
            n = body[i + 1]
            if n == "u":
                out.append(chr(int(body[i + 2:i + 6], 16))); i += 6; continue
            if n == "x":
                out.append(chr(int(body[i + 2:i + 4], 16))); i += 4; continue
            out.append(ESC.get(n, n)); i += 2; continue
        out.append(c); i += 1
    return "".join(out)
names = {"Aa": "ri-heroes.json", "ja": "ri-skills.json", "Pa": "ri-templates.json"}
for m in re.finditer(r'([\w$]+)=(?:/\*[^*]*\*/\s*)?JSON\.parse\(`', s):
    if m.group(1) not in names: continue
    start = m.end(); end = s.find("`)", start)
    data = json.loads(cook(s[start:end]))
    json.dump(data, open(os.path.join(out, names[m.group(1)]), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(names[m.group(1)], len(data))
