"""テンプレ編成の記事（はてなの真戦ブログ「テンプレ編成リスト」）から読み取った編成を、標準テンプレの形に直す。

使い方：
  python convert_article_templates.py <記事から読み取ったJSON> <docs/ri> <出力 ri-templates.json> <id の頭（例 s5-codomo）> <記事のURL>

記事から読み取ったJSONは、記事のページで README の「テンプレ編成の記事を読み取る」のスクリプトを動かして作る。
武将・戦法は作り直した docs/ri（ri-heroes.json・ri-core.js）の名前で番号（sim_id）に直す。
武将・戦法が見つからなければ止める。兵学は武将ごとの候補（ri-heroes.json の bingxue）にあるかを確かめ、
候補にないものは知らせるだけで、記事のとおりに入れる（計算は記事の兵学で行う）。
"""
import json
import re
import sys
import unicodedata
from pathlib import Path

raw_path, ri_dir, out_path, id_prefix, source_url = sys.argv[1:6]
raw = json.loads(Path(raw_path).read_text(encoding="utf-8"))
ri_dir = Path(ri_dir)
heroes = json.loads((ri_dir / "ri-heroes.json").read_text(encoding="utf-8"))
core = (ri_dir / "ri-core.js").read_text(encoding="utf-8")
m = re.search(r"var ja=JSON\.parse\(`", core)
start = m.end()
end = core.index("`)", start)
body = core[start:end]
# テンプレート文字列の中のエスケープ（\\ \` \$）を戻す
skills = json.loads(re.sub(r"\\([\\`$])", lambda mm: mm.group(1), body))

VARIANTS = str.maketrans({"凛": "凜", "・": "", " ": "", "　": ""})


def norm(s):
    return unicodedata.normalize("NFKC", str(s or "")).translate(VARIANTS).strip()


def index(items):
    out = {}
    for x in items:
        if x.get("unreleased") or x.get("npc_only"):
            continue
        for n in [x.get("dname"), x.get("name_jp"), x.get("name"), *(x.get("aliases") or [])]:
            if n:
                out.setdefault(norm(n), x)
    return out


hero_by = index(heroes)


def ref(x):
    # 画面は sim_id・name・name_jp・aliases のどれでも引ける（計算部分の fo）。番号があれば番号にする
    return x.get("sim_id") or x.get("name_jp") or x.get("name")


skill_by = index(skills)

TIER = {"tier0": "Tier0", "tier05": "Tier0.5", "tier1": "Tier1", "tier15": "Tier1.5", "tier2": "Tier2"}
DIRECTION = {"cat-rinsen": "臨戦", "cat-jindate": "陣立", "cat-kiryaku": "機略", "cat-buryaku": "武略"}

def fix_order(text, names):
    """行動順の「柴田→伊達→柿崎」「X→Y→Zの行動順」を、計算部分が読める「行動順 柴田勝家→伊達政宗→柿崎景家」にする。
    計算部分（so）は「行動順」の後ろの → の並びに、武将の名前がそのまま入っているときだけ行動順を合わせる。"""
    def full(token):
        hits = [x for x in names if token and token in x]
        return hits[0] if len(hits) == 1 else None

    def repl(mm):
        chain, tail = mm.group(1), mm.group(2) or ""
        tokens = [full(t) for t in chain.split("→")]
        if not all(tokens):
            return mm.group(0)
        fixed = "→".join(tokens)
        return f"行動順 {fixed}" + (tail.replace("の行動順", "", 1) if "の行動順" in tail else tail)

    return re.sub(r"([^\s/、。（）()]+(?:→[^\s/、。（）()]+?)+?)((?:の行動順)?(?:が理想)?)(?=$|[\s/、。（）()])", repl, text)


problems = []
warnings = []
out = []
for n, card in enumerate(raw, 1):
    badges = {b["cls"]: b["text"] for b in card["badges"]}
    names = [r["hero"] for r in card["rows"]]
    tier = card["tier"]
    assert tier in TIER, tier
    name = f"{TIER[tier]} {card['faction']} {badges.get('btype', '')} {'・'.join(names)}"
    pieces = []
    for c in card["comment"]:
        text = re.sub(r"\s+", " ", c["text"].replace("　", " ")).strip()
        if not text:
            continue
        if c["label"] == "行動順":
            text = fix_order(text, names)
            text = text[len("行動順 "):] if text.startswith("行動順 ") else text
            pieces.append(f"行動順 {text}")
        elif "行動順" in text:
            pieces.append(fix_order(text, names))
        else:
            pieces.append((f"{c['label']} " if c["label"] else "") + text)
    comment = " ".join(pieces)
    members = []
    for r in card["rows"]:
        h = hero_by.get(norm(r["hero"]))
        if not h:
            problems.append(f"{n:03d} 武将が見つからない: {r['hero']}")
            continue
        ids = []
        for s in r["skills"]:
            k = skill_by.get(norm(s))
            if not k:
                problems.append(f"{n:03d} 戦法が見つからない: {s}（{r['hero']}）")
                ids.append(None)
            else:
                ids.append(ref(k))
        direction = DIRECTION.get(r["mainCls"][0]) if r.get("mainCls") else None
        major = r["main"][0] if r["main"] else None
        minors = []
        for sub in r["subs"]:
            mm = re.fullmatch(r"(.+?)(\d)?", sub)
            minors.append({"name": mm.group(1), "level": int(mm.group(2) or 1)})
        pool = (h.get("bingxue") or {}).get(direction) if direction else None
        if not pool:
            warnings.append(f"{n:03d} 兵学の系統が武将の候補にない: {r['hero']} {direction}")
        else:
            if major not in (pool.get("major") or []):
                warnings.append(f"{n:03d} メイン兵学が武将の候補にない: {r['hero']} {direction} {major}")
            for x in minors:
                if x["name"] not in (pool.get("minor") or []):
                    warnings.append(f"{n:03d} サブ兵学が武将の候補にない: {r['hero']} {direction} {x['name']}")
        if sum(x["level"] for x in minors) != 5:
            problems.append(f"{n:03d} サブ兵学が5ptでない: {r['hero']} {r['subs']}")
        members.append({
            "commander_id": ref(h),
            "skill1_id": ids[0] if ids else None,
            "skill2_id": ids[1] if len(ids) > 1 else None,
            "troops": 10000,
            "breakthrough": "5",
            "stat_focus": r["stat"],
            "bingxue": {"direction": direction, "major": major, "minors": minors},
        })
    out.append({
        "id": f"{id_prefix}-{n:03d}",
        "name": name,
        "source_url": source_url,
        "tier": tier,
        "faction": card["faction"],
        "comment": comment,
        "troop_types": [t for t in card["btype"].split(",") if t],
        "members": members,
    })

for w in warnings:
    print("（注意）" + w)
if problems:
    print("\n".join(problems))
    sys.exit(1)
Path(out_path).write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
print(len(out), "編成")
