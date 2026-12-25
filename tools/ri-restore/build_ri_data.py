"""研究所（真戦シミュレーター）の計算部分に、真戦データ帳のデータを合わせて、作戦室用のファイルを作る。

  py -3 build_ri_data.py <source_dir> <databook_data_dir> <out_dir>

source_dir（研究所のビルド済みファイルから取り出したもの）
  ri-core.base.js   計算部分（extract.html で生成）
  ri-heroes.json    研究所の武将データ
  ri-growth.json    研究所の Lv1・成長値の表
  ri-templates.json 環境テンプレ（テンプレ編成の記事から convert_article_templates.py で作る。いまは2026年11月のS5の記事）
  ri-templates-standard.json 標準テンプレ（元の計算に入っていた105編成。S4の記事。2.10.30 までの標準テンプレ）
  ri-league.json    環境テンプレのリーグ戦の結果（league/league.html で作る。なければ環境テンプレをすべて出す）
databook_data_dir  真戦データ帳の data/（heroes.json, skills.json）
out_dir            作戦室の docs/ri/

方針
- 能力値（Lv1・成長値、Lv50）は真戦データ帳を正とする。
- 研究所の武将・戦法の名前（name_jp）は計算の中で名前を使って個別処理しているので変えない。
  データ帳の名前は aliases と dname（画面に出す名前）に入れる。
- 研究所にない武将・戦法（PK3 など）は、データ帳の値から研究所の形式で作る。戦法は研究所の汎用処理
  （ダメージ率・回復率・持続ダメージ・制御などの項目）で動く。
"""
import hashlib
import json
import math
import re
import sys
import unicodedata
from pathlib import Path

src, databook, out = (Path(a) for a in sys.argv[1:4])
out.mkdir(parents=True, exist_ok=True)

ri_heroes = json.loads((src / "ri-heroes.json").read_text(encoding="utf-8"))
ri_growth = json.loads((src / "ri-growth.json").read_text(encoding="utf-8"))
ri_templates = json.loads((src / "ri-templates.json").read_text(encoding="utf-8"))
std_templates = json.loads((src / "ri-templates-standard.json").read_text(encoding="utf-8"))
core = (src / "ri-core.base.js").read_text(encoding="utf-8")
db_heroes = json.loads((databook / "heroes.json").read_text(encoding="utf-8"))
db_skills = json.loads((databook / "skills.json").read_text(encoding="utf-8"))

# 計算部分の中の戦法データ（ja）を取り出す
m = re.search(r"var ja=JSON\.parse\(`", core)
assert m, "ja not found"
start = m.end()
end = core.index("`)", start)
ESC = {"n": "\n", "t": "\t", "r": "\r", "b": "\b", "f": "\f", "v": "\v", "0": "\0"}


def cook(body):
    res, i = [], 0
    while i < len(body):
        c = body[i]
        if c == "\\" and i + 1 < len(body):
            n = body[i + 1]
            if n == "u":
                res.append(chr(int(body[i + 2:i + 6], 16))); i += 6; continue
            if n == "x":
                res.append(chr(int(body[i + 2:i + 4], 16))); i += 4; continue
            res.append(ESC.get(n, n)); i += 2; continue
        res.append(c); i += 1
    return "".join(res)


ri_skills = json.loads(cook(core[start:end]))

VARIANTS = str.maketrans({"縣": "県", "髙": "高", "濱": "浜", "邊": "辺", "邉": "辺", "澤": "沢", "齋": "斎", "齊": "斉", "嶋": "島", "國": "国",
                          "條": "条", "與": "与", "瀧": "滝", "會": "会", "龍": "竜", "鐵": "鉄", "櫻": "桜", "圓": "円", "廣": "広", "壽": "寿",
                          "攝": "摂", "實": "実", "眞": "真", "德": "徳", "惠": "恵", "黑": "黒", "賴": "頼", "淺": "浅", "隆": "隆", "・": "", " ": ""})


def norm(s):
    return unicodedata.normalize("NFKC", str(s or "")).translate(VARIANTS).strip()


def names_of(x):
    return [n for n in [x.get("name_jp"), x.get("name"), *(x.get("aliases") or [])] if n]


# ------------------------------------------------------------------ 武将
STAT_MAP = {"lea": "tou", "val": "bu", "int": "chi", "pol": "sei", "cha": "mi", "spd": "spd"}
ri_hero_by = {}
for h in ri_heroes:
    for n in names_of(h):
        ri_hero_by.setdefault(norm(n), h)

TROOP = {"足軽": "足軽", "騎兵": "騎兵", "弓兵": "弓兵", "鉄砲": "鉄砲", "兵器": "器械", "器械": "器械"}


def affinity_of(effect):
    m = re.search(r"部隊の((?:足軽|騎兵|弓兵|鉄砲|兵器|器械)(?:[・と](?:足軽|騎兵|弓兵|鉄砲|兵器|器械))*)レベル(?:が)?\s*\+?\s*(\d+)", effect or "")
    if not m:
        return None
    cap = re.search(r"レベル上限(?:が)?\s*\+?\s*(\d+)", effect)
    return {"troop_types": [TROOP[t] for t in re.split(r"[・と]", m.group(1))], "level": int(m.group(2)),
            "level_cap_bonus": int(cap.group(1)) if cap else 0}


matched_h, added_h, growth = 0, [], dict(ri_growth)
db_by_name = {}
for d in db_heroes:
    db_by_name[d["name"]] = d
    h = ri_hero_by.get(norm(d["name"]))
    st = d.get("stats") or {}
    level1 = {k: st[v][0] for k, v in STAT_MAP.items() if v in st}
    grow = {k: st[v][1] for k, v in STAT_MAP.items() if v in st}
    lv50 = {k: round(level1[k] + grow[k] * 49, 2) for k in level1}
    if h:
        matched_h += 1
        h["dname"] = d["name"]
        if d["name"] not in names_of(h):
            h.setdefault("aliases", []).append(d["name"])
        if len(level1) == 6:  # データ帳を正とする
            for n in {h.get("name_jp"), h.get("name"), d["name"]} - {None}:
                growth[n] = {"level1": level1, "growth": grow}
            h["stats"] = lv50
        continue
    # 研究所にない武将：データ帳から作る
    if len(level1) != 6:
        continue
    traits = []
    for i, t in enumerate(d.get("traits") or []):
        tr = {"name": t["name"], "name_jp": t["name"], "description": t["effect"], "description_jp": t["effect"], "rank": "S" if i == 0 else "A",
              "active": True, "sim_level": str([0, 1, 3, 5][i] if i < 4 else i)}
        aff = affinity_of(t["effect"])
        if aff:
            tr["affinity"] = aff
        traits.append(tr)
    hero = {
        "name": d["name"], "name_jp": d["name"], "dname": d["name"], "rarity": d.get("star") or 5, "cost": d.get("cost") or 5,
        "faction": d.get("faction") or "群雄", "faction_jp": d.get("faction") or "群雄",
        "clan": re.sub(r"家$", "", d.get("family") or ""), "clan_jp": re.sub(r"家$", "", d.get("family") or ""),
        "gender": "", "portrait": "", "detail_url": "", "unique_skill": d.get("uniqueSkill") or "", "teachable_skill": "", "assembly_skill": "",
        "stats": lv50, "traits": traits, "bingxue": {}, "cfg_id": d.get("id"), "sim_id": f"d{d.get('id')}", "source": "databook",
    }
    for n in {d["name"]}:
        growth[n] = {"level1": level1, "growth": grow}
    ri_heroes.append(hero)
    added_h.append(d["name"])

# 陣立「返り討ちの計」（制御状態を付与された際、90%で敵軍単体にダメージ。各戦闘3回まで）は、元の計算では
# 準備ターンに気炎万丈の［準備］を付けられたときに発動する（毎ターンの封撃の判定で封撃が付いたときは発動しない）。
# ゲームでも準備ターンに発動するのを確かめた（2026年12月・利用者の確認）。発動のタイミングは直さない。
# ダメージ（2026-12 の戦報）：伊達政宗（知略317・兵力7,857）が「無策」を受けて発動し、上杉謙信（知略168・統率260）に計略555。
# 計算は 兵力の項 √7857×5.59＝495.5 ＋（317−168）×0.9＝134.1 → 629.6 × 85% ＝ 535（乱数0.96〜1.04）で、1.04倍の範囲。この戦報とは合う。

# 武将の兵学の候補（主兵法）を直す。元のデータ（source/ri-heroes.json）が古いもの。
# 候補は画面の兵学の選び方だけに使い、戦闘の計算は編成に入れた兵学で行う（候補にない兵学でも効く）。
BINGXUE_POOL_FIXES = {
    # 元のデータは「生々流転・気勢崩し・陽動の策」。ゲーム内の表示で確かめた値（2026年12月）。
    # S5 のテンプレ記事でも山県昌景の6編成が陣立「返り討ちの計」を使っている。
    "山県昌景": {"陣立": ["生々流転", "勇猛果敢", "返り討ちの計"]},
}
for name, fix in BINGXUE_POOL_FIXES.items():
    h = ri_hero_by.get(norm(name))
    assert h and h.get("bingxue"), f"兵学の候補を直す武将が見つからない: {name}"
    for direction, majors in fix.items():
        assert direction in h["bingxue"], f"兵学の系統がない: {name} {direction}"
        h["bingxue"][direction]["major"] = list(majors)

# ------------------------------------------------------------------ 戦法
ri_skill_by = {}
for s in ri_skills:
    for n in names_of(s):
        ri_skill_by.setdefault(norm(n), s)

TYPE = {"能動": ("主動", "active", "beforeAction"), "受動": ("被動", "passive", "preparationTurn"), "指揮": ("指揮", "command", "preparationTurn"),
        "突撃": ("突撃", "assault", "afterNormalAttack"), "兵種": ("兵種", "troop", "preparationTurn"), "陣法": ("陣法", "formation", "preparationTurn")}
CONTROL = ["威圧", "混乱", "無策", "封撃", "挑発", "牽制", "疲弊", "回復不可", "武器破壊"]
DOTS = ["火傷", "水攻め", "中毒", "消沈", "潰走"]


def lv10(text, pat):
    m = re.search(pat, text)
    if not m:
        return None
    return float(m.group(2) or m.group(1))


def generic_skill(d):
    desc = (d.get("desc") or "").split("大将技")[0]
    kind = d.get("kind") or "能動"
    typ, cat, trig = TYPE.get(kind, TYPE["能動"])
    rate = re.findall(r"([\d.]+)%", d.get("rate") or "")
    prob = float(rate[-1]) / 100 if rate else (1.0 if kind != "能動" and kind != "突撃" else None)
    dmg = lv10(desc, r"ダメージ率\s*([\d.]+)%(?:→([\d.]+)%)?") or lv10(desc, r"([\d.]+)%(?:→([\d.]+)%)?の(?:兵刃|計略)ダメージ")
    heal = lv10(desc, r"回復率\s*([\d.]+)%(?:→([\d.]+)%)?")
    dtype = ""
    pos = {k: desc.find(k + "ダメージ") for k in ("兵刃", "計略")}
    found = [k for k, v in pos.items() if v >= 0]
    if found:
        dtype = min(found, key=lambda k: pos[k])
    dot_name = next((w for w in DOTS if w in desc), "")
    dot_rate = None
    if dot_name:
        m = re.search(re.escape(dot_name) + r"[^（]{0,4}（[^）]*?ダメージ率\s*([\d.]+)%(?:→([\d.]+)%)?", desc)
        dot_rate = float(m.group(2) or m.group(1)) if m else None
    control = next((w for w in CONTROL if re.search(w + r"[^。]{0,12}(付与|状態)", desc)), "")
    turns = re.search(r"(\d+)ターンの間", desc)
    prep = re.search(r"(\d+)ターンの準備", desc)
    tags = [t for t, ok in (("damage", dmg), ("heal", heal), ("dot", dot_name), ("control", control),
                            ("buff", re.search(r"上昇|増加", desc)), ("debuff", re.search(r"低下|減少", desc))) if ok]
    s = {
        "name": d["name"], "name_jp": d["name"], "dname": d["name"], "type": typ, "rarity": d.get("grade") or "A",
        "target": d.get("target") or "", "target_jp": d.get("target") or "", "activation_rate": d.get("rate") or "",
        "description": d.get("desc") or "", "description_jp": d.get("desc") or "", "brief_description_jp": d.get("summary") or "",
        "commander_description": "", "commander_description_jp": "", "vars": {},
        "source_hero": (d.get("owners") or [""])[0], "unique_hero": (d.get("owners") or [""])[0] if d.get("source") == "固有戦法" else "",
        "is_unique": d.get("source") == "固有戦法", "is_teachable": bool(d.get("teachers")), "is_fixed": d.get("source") == "固有戦法",
        "is_event_skill": "事件" in (d.get("source") or ""), "icon": "", "tags": tags, "battle_tags": tags,
        "cfg_id": d.get("id"), "sim_id": f"d{d.get('id')}", "probability": prob, "category": cat, "category_jp": kind,
        "battle_type": "bravery" if dtype == "兵刃" else "strategy" if dtype == "計略" else "",
        "damage_type": dtype, "damage_rate_max": dmg, "heal_rate_max": heal,
        "dot_name": dot_name, "dot_rate_max": dot_rate, "dot_turns": int(turns.group(1)) if dot_name and turns else None,
        "control_type": control, "control_turns": int(turns.group(1)) if control and turns else None,
        "buff_types": "", "debuff_types": "", "effect_value": "", "trigger": trig, "troops": d.get("troops") or [],
        "source": "databook",
        # 公式の設定データにしかない戦法（ゲームに未実装）。模擬戦では選べないようにする
        "unreleased": bool(d.get("officialOnly")) and not d.get("npcOnly"),
    }
    if kind == "能動":
        s["battle"] = {"type": typ, "trigger": trig, "rate": prob if prob is not None else 0.35, "prepTurns": int(prep.group(1)) if prep else 0}
    return s


# データ帳と研究所で表記が違う同じ戦法（固有戦法の持ち主などで確認したもの）。データ帳の名前 → 研究所の name_jp
SKILL_ALIASES = {
    "水の如し": "如水",
    "まろばし": "転",
    "無刀取り": "無刀取",
    "豊後の戦神": "豊後の戦陣",
    "懐刀の謀臣": "懐刀謀臣",
    "伝馬疾駆": "伝馬疾馳",
    "捨て身の采配": "義無反顧",
    "騙し討ち": "騙討",
    "威風凜々": "威風凛凛",
    "荷駄崩し": "荷駄崩",
}
for dname, ri_name in SKILL_ALIASES.items():
    s = ri_skill_by.get(norm(ri_name))
    assert s, f"alias target missing: {ri_name}"
    ri_skill_by[norm(dname)] = s

matched_s, added_s = 0, []
for d in db_skills:
    s = ri_skill_by.get(norm(d["name"]))
    if s:
        matched_s += 1
        s["dname"] = d["name"]
        if d["name"] not in names_of(s):
            s.setdefault("aliases", []).append(d["name"])
        continue
    ri_skills.append(generic_skill(d))
    added_s.append(d["name"])

# 調整で変わった戦法の説明（計算部分の説明は古いまま）。戦法Lvの幅（skLvArrows）にも使う。
# - 深慮遠謀：2026年11月の調整で 14%→28% から 15%→30%（データ帳は「30%低下（知略依存）」）
# - 破陣乱舞：2026年10月の調整でダメージ率 254%（公式ニュース。計算部分は 251% だった）
# - 越後二天：回復率 78%、追加のダメージ率 108%（データ帳・攻略サイトの値。公式の説明文でも追加のダメージ率は
#   1回目と同じ値。計算部分は勇猛無比の調整前の値 116%・98% になっていた）
# - 帰蝶の舞：偶数ターンの混乱の確率も 40%（公式の説明文で奇数ターンと同じ値。計算部分は 38% だった）
# - 直諫敢行：被ダメージ低下 12%→24%（ゲームの事件の画面とデータ帳の値。計算部分は 13%→26% だった）
SKILL_DESC_FIXES = [
    ("直諫敢行", "13%→26%", "12%→24%"),
    ("深慮遠謀", "14%→28%", "15%→30%"),
    ("破陣乱舞", "125.5%→251%", "127%→254%"),
    ("越後二天", "回復率58%→116%", "回復率39%→78%"),
    ("越後二天", "ダメージ率49%→98%", "ダメージ率54%→108%"),
    ("帰蝶の舞", "偶数ターンに19%→38%", "偶数ターンに20%→40%"),
]
for sname, old, new in SKILL_DESC_FIXES:
    s = ri_skill_by.get(norm(sname))
    assert s, f"desc fix target missing: {sname}"
    hit = 0
    for k in ("description", "description_jp", "brief_description_jp"):
        if isinstance(s.get(k), str) and old in s[k]:
            s[k] = s[k].replace(old, new)
            hit += 1
    assert hit, f"desc fix text not found: {sname} {old}"

# 2026年11月の調整（公式ニュース「2026年11月 武将戦法のバランス調整一覧」、11月11日から）で効果そのものが
# 変わった戦法は、説明を調整後の文に入れ替える。Lv1 の値は、調整前の説明と同じく Lv10 の半分にする。
SKILL_DESC_REPLACE = {
    "新生": ("戦闘中、友軍複数（2名）の与ダメージが7%→14%（統率依存）上昇\n"
             "ターン終了時、敵軍部隊の総兵力が初めて70%を下回った場合、自身は以降、毎ターン行動時に兵力を回復（回復率35%→70%、知略依存）\n"
             "大将技：自身の兵力回復が条件なしで発動するようになる。また、自身の兵力が敵味方を通じて最多でない場合、その回復率は統率依存に変更"),
    "天下御免": ("通常攻撃後、対象に追加で1回の兵刃ダメージ（ダメージ率208%）を与える。命中した対象が敵軍副将の場合、"
                 "2ターンの間相手の統率を30吸収（武勇依存）、2回重ねがけ可能。\n"
                 "命中した対象が敵軍大将の場合、2ターン持続する混乱（攻撃と戦法の発動対象をランダムに選択）を付与、"
                 "敵軍大将がすでに混乱状態の場合、戦闘終了までそのメイン属性を30（武勇依存、重ねがけ可能）吸収\n"
                 "大将技：兵刃ダメージ率が248%に上昇"),
    "武田之赤備": ("戦闘中、10%→20%の会心を獲得。毎ターン行動後、15%→30%の確率（武勇依存。このターンで会心ダメージを与えた場合、"
                   "追加で12.5%→25%増加）で赤備え突撃を発動：敵軍単体に兵刃ダメージ（ダメージ率76%→152%）を与え、"
                   "次のターンの通常攻撃後に対象の統率が2ターンの間、7.5%→15%低下（武勇依存）\n"
                   "大将技：赤備え突撃の発動確率が追加で12%増加"),
    "鬼若子": ("4ターン目まで、自軍全体は20%→40%の連撃を獲得し、統率が9→18（統率依存）増加\n"
               "大将技：連撃の確率は戦法装備者の統率に依存するようになる"),
    "知者楽水": ("3ターン目終了まで、自軍複数（2名）の兵刃・計略被ダメージが11%→22%低下（統率依存。さらに自軍において、"
                 "知略が武勇を上回る武将数が、武勇が知略を上回る武将数より多い場合、兵刃被ダメージ低下効果が13%→26%に増加。"
                 "それ以外の場合、計略被ダメージ低下効果が13%→26%に増加）、与ダメージが5%低下\n"
                 "大将技：自軍全体が初めのターンに受けるダメージの15%→30%を分担"),
}
SKILL_TARGET_REPLACE = {"鬼若子": "自軍全体（3名）"}
for sname, text in SKILL_DESC_REPLACE.items():
    s = ri_skill_by.get(norm(sname))
    assert s, f"desc replace target missing: {sname}"
    for k in ("description", "description_jp", "brief_description_jp"):
        s[k] = text
for sname, text in SKILL_TARGET_REPLACE.items():
    s = ri_skill_by.get(norm(sname))
    assert s, f"target replace target missing: {sname}"
    for k in ("target", "target_jp"):
        s[k] = text

# ------------------------------------------------------------------ 書き出し
def as_template_literal(obj):
    text = json.dumps(obj, ensure_ascii=False, separators=(",", ":"))
    return text.replace("\\", "\\\\").replace("`", "\\`").replace("${", "\\${")


# ------------------------------------------------------------------ 作戦室向けの変更（計算部分）
# 勢力属性バフはゲームでは Lv1〜10 で +0.5%〜+7.0%。研究所は Lv（=%）を整数に丸めるので、
# 上昇率をそのまま渡せるようにする（factionLinkPercent / clanLinkPercent。渡さなければ研究所のまま）。
# 戦闘ログの名前もゲームの表記（勢力属性バフ・家門属性バフ）にする。
CORE_PATCHES = [
    ("s=$y(Math.round(n.factionLinkLevel??7),0,7)",
     "s=n.factionLinkPercent!=null?$y(Number(n.factionLinkPercent)||0,0,7):$y(Math.round(n.factionLinkLevel??7),0,7)"),
    ("c=$y(Math.round(n.clanLinkLevel??3),0,3)",
     "c=n.clanLinkPercent!=null?$y(Number(n.clanLinkPercent)||0,0,3):$y(Math.round(n.clanLinkLevel??3),0,3)"),
    ("name:`連携－陣営バフ`", "name:`勢力属性バフ`"),
    ("name:`連携－家門バフ`", "name:`家門属性バフ`"),
]

# NPC専用の戦法（土地守備軍）は、元の計算では見たときの戦法Lv（fixed_skill_level）で固定され、効果量も
# その戦法Lvの値が計算に直接書かれている。実際は土地Lvで戦法Lvが変わる（例：土地Lv4の稲葉重通は一鉄之守Lv5）。
# 作戦室では、渡された戦法Lvで計算する（fixed_skill_level は戦法Lvを渡さないときの値として残す）。
# 効果量はほかの戦法と同じ伸び方（Lv1＝Lv10の半分、Lv10まで同じ幅で増える。計算部分の yx）で、
# fixed_skill_level のときの値から換算する。例：一鉄之守 Lv6 武勇+31.11 → Lv5 +28.89、Lv10 +40.00
NPC_LEVEL_PATCHES = [
    ("simulation_level:$y(Math.round(e.fixed_skill_level??t[n]??10),1,10)",
     "simulation_level:$y(Math.round(t[n]??e.fixed_skill_level??10),1,10)"),
    ("\nvar ey=(e,t)=>{let n=t.skillDisplayName(e.skill)",
     "\nvar npcLvScale=e=>{let t=e?.skill,n=Number(t?.fixed_skill_level);if(!t||!n||t.simulation_level==null)return 1;"
     "let r=e=>.5+($y(Math.round(e),1,10)-1)/9*.5;return r(t.simulation_level)/r(n)};"
     "\nvar ey=(e,t)=>{let n=t.skillDisplayName(e.skill)"),
    # 一鉄之守：武勇+31.11（Lv6）
    ("t.addTimedModifier(e,n,`val`,31.11,3,1)",
     "t.addTimedModifier(e,n,`val`,Math.round(31.11*npcLvScale(e)*100)/100,3,1)"),
    ("`一鉄之守: ${n.name}へ武勇+31.11・必中を付与(3T)`",
     "`一鉄之守: ${n.name}へ武勇+${(31.11*npcLvScale(e)).toFixed(2)}・必中を付与(3T)`"),
    # 梅雪縦横：水攻め ダメージ率40%（Lv4）
    ("Fv(e,t,n,`水攻め`,2,40,`strategy`)", "Fv(e,t,n,`水攻め`,2,40*npcLvScale(e),`strategy`)"),
    # 薫兜赴義：連撃・乱舞の確率46.7%、乱舞のダメージ率50%（Lv4）
    ("t.roll(e.rng,.467)", "t.roll(e.rng,.467*npcLvScale(e))"),
    ("(Tm(e.caster,`kaorikabutoRanbuUntil`,e.turn),Q(e.logs,e,`薫兜赴義: 乱舞(ダメージ率50%)を付与(1T)`)",
     "(Tm(e.caster,`kaorikabutoRanbuUntil`,e.turn),e.caster.specialState.kaorikabutoRanbuRate=.5*npcLvScale(e),"
     "Q(e.logs,e,`薫兜赴義: 乱舞(ダメージ率${Math.round(50*npcLvScale(e))}%)を付与(1T)`)"),
    ("P=M?n.specialState.splashAttackDamageRate??1:.5",
     "P=M?n.specialState.splashAttackDamageRate??1:n.specialState.kaorikabutoRanbuRate??.5"),
    # 犬山離弦：無策の確率20%（Lv5）
    ("case`犬山離弦`:{if(!t.roll(e.rng,.2))", "case`犬山離弦`:{if(!t.roll(e.rng,.2*npcLvScale(e)))"),
    # 岡山口奮迅：回避21.6%（Lv5）
    ("Tm(t,`okayamaguchiEvasionChance`,21.6)", "Tm(t,`okayamaguchiEvasionChance`,21.6*npcLvScale(e))"),
    ("`岡山口奮迅: ${t.name}へ回避21.6% (3ターン目終了まで)を付与`",
     "`岡山口奮迅: ${t.name}へ回避${(21.6*npcLvScale(e)).toFixed(1)}% (3ターン目終了まで)を付与`"),
    # 五龍城忠弓：潰走 ダメージ率43.3%（Lv5）
    ("Fv(e,t,n,`潰走`,2,43.3,`physical`)", "Fv(e,t,n,`潰走`,2,43.3*npcLvScale(e),`physical`)"),
]
CORE_PATCHES += NPC_LEVEL_PATCHES

# 兵種大将の特性（部隊の○○レベル+3、レベル上限+1）は、同じ兵種の武将が2人以上いても上限11まで
# （模擬対戦の兵種Lvの入力・app.js の TROOP_LEVEL_MAX と同じ）。
# 元の計算は人数分だけ上限を足す（騎兵大将3人で13）ので、Tier測定（兵舎Lv5）やテンプレも11までにする。
TROOP_CAP_PATCHES = [
    ("return Object.fromEntries(La.map(e=>[e,{level:Math.min(r[e].level,10+r[e].capBonus),cap:10+r[e].capBonus}]))}",
     "return Object.fromEntries(La.map(e=>{let t=10+Math.min(1,r[e].capBonus);return[e,{level:Math.min(r[e].level,t),cap:t}]}))}"),
]
CORE_PATCHES += TROOP_CAP_PATCHES

# 振れるポイント（Ka）は、武将のLv10ごとに10（Lv50で50、Lv9までは0）＋凸数×10（＋立身出世などの特性）。
# 元の計算は Lv に関係なく 50 だった（Lv を渡す Hs でも 50 のまま）。
# oo（振り先から能力値を作る）にも武将のLvを渡せるようにする（6つ目。渡さなければ Lv50 のまま）。
LEVEL_POINT_PATCHES = [
    ("var Ka=(e,t=0,n=50)=>50+Ua(t)*10+Ga(e,t,n);",
     "var Ka=(e,t=0,n=50)=>Math.floor(Math.max(1,Math.min(50,Math.trunc(Number(n)||1)))/10)*10+Ua(t)*10+Ga(e,t,n);"),
    ("var oo=(e,t,n=5,r,i=null)=>{let a=$a(e),", "var oo=(e,t,n=5,r,i=null,lv=50)=>{let a=Qa(e,lv),"),
    ("l=Ka(e,n),u=i!==null;", "l=Ka(e,n,lv),u=i!==null;"),
]
CORE_PATCHES += LEVEL_POINT_PATCHES


# 事件戦法（PK3）。データ帳の説明どおりに動かす（汎用の処理では、敵を回復するなど正しく動かない）
# - 能鷹隠爪：通常攻撃後、2～4回ランダムに「敵軍単体に計略ダメージ142%（知略）」か「自軍単体を回復130%（知略）」
# - 身命一擲：通常攻撃後、連撃状態ではない友軍が敵軍単体にダメージ160%（その友軍の武勇・知略の高い方）、
#   連撃状態の友軍は回復172%（統率）。連撃状態は、連撃が付いているとき（確率の連撃も含む）
EVENT_SKILL_PATCHES = [
    ("case`所向無敵`:return wv(e.enemies).forEach(n=>t.dealSkillDamage(e,n,254,`physical`)),!0;",
     "case`能鷹隠爪`:{let n=2+Math.floor(e.rng()*3);for(let r=0;r<n;r++)if(e.rng()<.5){let n=Av(e,t,e.enemies);"
     "n&&t.dealSkillDamage(e,n,142,`strategy`)}else{let n=Pv(e,t,1)[0];n&&t.healBySkill(e,n,130,`strategy`)}return!0}"
     "case`身命一擲`:{let n=e.turn;return wv(e.allies).filter(t=>t.id!==e.caster.id).forEach(r=>{"
     "if((r.specialState.doubleAttackUntil??0)>=n||(r.specialState.comboChanceUntil??0)>=n&&(r.specialState.comboChance??0)>0)"
     "{t.healBySkill(e,r,172,`leadership`);return}let i=Av(e,t,e.enemies);"
     "i&&t.dealSkillDamage({...e,caster:r,damageOwner:e.caster},i,160,t.statOf(r,`val`)>=t.statOf(r,`int`)?`physical`:`strategy`)}),!0}"
     "case`所向無敵`:return wv(e.enemies).forEach(n=>t.dealSkillDamage(e,n,254,`physical`)),!0;"),
]
CORE_PATCHES += EVENT_SKILL_PATCHES


# 戦法Lvを自分で掛けている戦法のうち、ダメージ率・回復率にも掛けているもの。
# dealSkillDamage・healBySkill の中でも戦法Lvを掛ける（yx）ので、戦法Lvが10より小さいと二重に下がっていた
# （例：矢石飛交 Lv4 は 84%×0.67×0.67＝37%。正しくは 56%）。ダメージ率・回復率からだけ外す（確率・能力の増減はそのまま）。
# 矢石飛交は、ゲームのログでは1回ごとに対象が変わる（2～4回、毎回ランダムな敵軍単体）。元の計算は同じ相手に当て続けていた。
SELF_SCALED_DAMAGE_PATCHES = [
    ("case`矢石飛交`:{let n=r??Av(e,t,e.enemies);if(!n)return!0;let i=2+Math.floor(e.rng()*3),a=84*t.skillLevelEffectMultiplier(e.skill);"
     "for(let r=0;r<i&&n.hp>0;r+=1)t.dealSkillDamage(e,n,a,`physical`);return!0}",
     "case`矢石飛交`:{let i=2+Math.floor(e.rng()*3);for(let r=0;r<i;r+=1){let n=Av(e,t,e.enemies);if(!n)break;"
     "t.dealSkillDamage(e,n,84,`physical`)}return!0}"),
    ("?170:148)*t.skillLevelEffectMultiplier(e.skill);return t.dealSkillDamage(e,n,i,`physical`)",
     "?170:148);return t.dealSkillDamage(e,n,i,`physical`)"),
    ("t.dealSkillDamage(e,r,126*n,`physical`)", "t.dealSkillDamage(e,r,126,`physical`)"),
    ("t.dealSkillDamage(e,r,156*n,a)", "t.dealSkillDamage(e,r,156,a)"),
    ("t.healBySkill(e,r,96*n,`strategy`)", "t.healBySkill(e,r,96,`strategy`)"),
    ("let n=t.skillLevelEffectMultiplier(e.skill),i=102*n,a=50*n,o=10*n;", "let n=t.skillLevelEffectMultiplier(e.skill),i=102,a=50*n,o=10*n;"),
    ("let o=(70+(Jg(e.caster)?14:0))*n;", "let o=70+(Jg(e.caster)?14:0);"),
]
CORE_PATCHES += SELF_SCALED_DAMAGE_PATCHES

# 兵種相性：元の計算（Gy）は 足軽→騎兵→弓兵→鉄砲→足軽 の4すくみだけで、兵器（器械）はどれとも相性なしだった。
# ゲームでは兵器はどの兵種にも不利なので、兵器と兵器以外の組み合わせは兵器の側を不利にする（不利の倍率は bb の 0.875）。
TROOP_AFFINITY_PATCHES = [
    ("var Gy=(e,t)=>!e||!t||e===t?{allyTroopAffinity:`neutral`,enemyTroopAffinity:`neutral`}:",
     "var Gy=(e,t)=>!e||!t||e===t?{allyTroopAffinity:`neutral`,enemyTroopAffinity:`neutral`}:"
     "e===`器械`?{allyTroopAffinity:`disadvantage`,enemyTroopAffinity:`advantage`}:"
     "t===`器械`?{allyTroopAffinity:`advantage`,enemyTroopAffinity:`disadvantage`}:"),
]
CORE_PATCHES += TROOP_AFFINITY_PATCHES

# 伊達の粋：説明は「兵刃ダメージと計略ダメージをそれぞれ1回ずつ（各ダメージの対象はランダム）」。大将技の追加の1回ずつも同じ。
# 元の計算は、1人を選んで兵刃・計略の両方を当てていた。ダメージごとに対象を選び直す
# （ほかの戦法と同じ Av で選ぶので、牽制・混乱のときの対象の選び方もほかの戦法と同じになる）。
DATE_IKI_PATCHES = [
    ("let i=e.enemies.filter(e=>e.hp>0),a=i[Math.floor(e.rng()*i.length)];if(a&&(t.dealSkillDamage(e,a,92,`physical`),t.dealSkillDamage(e,a,92,`strategy`)),r){"
     "let n=e.enemies.filter(e=>e.hp>0),r=n[Math.floor(e.rng()*n.length)];r&&(Q(e.logs,e,`伊達の粋: 大将効果の追加攻撃`),t.dealSkillDamage(e,r,134,`physical`),t.dealSkillDamage(e,r,134,`strategy`))}",
     "{let a=Av(e,t,e.enemies);a&&t.dealSkillDamage(e,a,92,`physical`);let o=Av(e,t,e.enemies);o&&t.dealSkillDamage(e,o,92,`strategy`)}if(r){"
     "Q(e.logs,e,`伊達の粋: 大将効果の追加攻撃`);let n=Av(e,t,e.enemies);n&&t.dealSkillDamage(e,n,134,`physical`);let i=Av(e,t,e.enemies);i&&t.dealSkillDamage(e,i,134,`strategy`)}"),
]
CORE_PATCHES += DATE_IKI_PATCHES

# 能力値の丸め：元の計算（mb）は、兵種Lvなどを掛ける前に能力値を整数に丸めていた（105.15 → 105）。
# ゲームは丸めずに掛ける（例：加藤嘉明 Lv20 の武勇 142.55 × 兵種Lv7 の1.14 ＝ 162.51。丸めると 163.02）。
STAT_ROUNDING_PATCHES = [
    ("c=Math.round(s+n*2);", "c=s+n*2;"),
]
CORE_PATCHES += STAT_ROUNDING_PATCHES

# ダメージの兵力の部分の倍率（武将ごと）：ダメージの式（Ry：兵力の部分＋（武勇−統率）×0.9）の兵力の部分だけに掛ける。
# ダメージの最低値（Ex）には掛けない。設定の roles[役割] に
#   troopDamageLevel：{ base, slope, min?, max? } … 攻撃を受ける武将とのLv差で決める（base − slope ×（受ける側のLv − 攻撃する側のLv）、min〜max、既定 0〜1）
#   troopDamageMultiplier：決まった倍率（troopDamageLevel がないとき）
# を渡す。どちらもなければ1倍。
# 作戦室では、土地模擬の両軍に使う。ゲームの実測では、兵力の部分が小さく、攻撃を受ける武将のLvが攻撃する武将より高いほど小さかった。
# 最低値（兵力×0.0185＋0.25 に兵種相性を掛けた値）はそのままだった。
TROOP_DAMAGE_MULTIPLIER_PATCHES = [
    ("troopAffinityModifier:bb(r)}}", "troopAffinityModifier:bb(r),troopDamageMultiplier:Number(s.troopDamageMultiplier)>0?Number(s.troopDamageMultiplier):1,troopDamageLevel:s.troopDamageLevel??null}}"),
    ("var Ry=(e,t,n,r=.9,i=Iy)=>{let a=Math.max(0,n);return(a>=2e3?Math.sqrt(a)*5.59:a*.125)+(e-t)*r};",
     "var Ry=(e,t,n,r=.9,i=Iy,o=1)=>{let a=Math.max(0,n);return(a>=2e3?Math.sqrt(a)*5.59:a*.125)*o+(e-t)*r};"
     "var Rq=(e,t)=>{let n=e.troopDamageLevel;if(!n)return e.troopDamageMultiplier??1;let r=Number(n.base)-Number(n.slope)*((t?.level??e.level)-e.level);return Math.min(n.max??1,Math.max(n.min??0,r))};"),
    ("e.hp,a?.coefficient,e.damageFormula)", "e.hp,a?.coefficient,e.damageFormula,Rq(e,t))"),
]
CORE_PATCHES += TROOP_DAMAGE_MULTIPLIER_PATCHES

# 乱数の種：まとめて戦わせる eC は、渡された seed を使わず、呼ぶたびに Date.now() と Math.random() で種を決めていた。
# 1戦ずつの qS は seed（と両軍の名前）から乱数を作るので、eC でも seed があればそれを使う（なければ今までどおり）。
# 作戦室の戦法の最適化は、回ごとに全候補で同じ種を渡して、候補どうしを同じ乱数で比べる（運の差を小さくする）。
SEED_PATCHES = [
    ("S=`${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;for(let C=0;C<r;C+=1)",
     "S=n.seed!=null&&n.seed!==``?String(n.seed):`${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;for(let C=0;C<r;C+=1)"),
]
CORE_PATCHES += SEED_PATCHES

# 行動を妨げる状態（Mb：無策・封撃・武器破壊・混乱・疲弊・回復不可・挑発・牽制・麻痺・威圧・畏縮・萎縮）の消え方。
# 元の計算は、行動の後に残りターンを1減らし（BS）、0になったらすぐ消していた。
# ゲームでは、残りターンがなくなっても次の自分の行動の始め（準備期間）まで状態が残り、そこで「効果が消失」と出る。
# その間は同じ状態を付け直せない（すでに付いている状態は付かない。元の計算も Wb の zb で付かない）。
# 元の計算では、威圧で行動を止められた武将に、次のターン、先に動く武将がまた威圧を付けられて、2ターン続けて止まっていた。
# - BS：残りが0になったら、状態は消して lingeringControls（次の行動の始めまで残っている状態）に入れる
# - 行動の始め：lingeringControls を消して「○○の「威圧」効果が消失」をログに出す（気炎万丈の封撃判定などより前）
# - Wb：lingeringControls に同じ状態（畏縮・萎縮は同じもの扱い）があれば付けない
# - bS：付いている・残っている状態を付けようとしたら「すでに威圧状態のため付与されない」をログに出す（Mb の状態だけ）
# - Ub（状態を消す）：lingeringControls からも消す
# 残っている間の状態は、付け直せないことと、「〇〇状態の場合」などの戦法の条件に使う（条件は 2.10.35 から。STATE_CONDITION_PATCHES）。
# 行動の可否（麻痺・威圧で動けない）には使わない（次の行動の始めに消えるので、その行動は止めない）。
# 持続ダメージ（火傷・一揆など。Fv）は別の仕組みで、同じ武将の同じ戦法なら残りターンを付け直す（今までどおり）。
CONTROL_EXPIRY_PATCHES = [
    ("var BS=(e,t)=>{t.forEach(t=>{!Mb.has(t)||(e.statuses[t]??0)<=0||(--e.statuses[t],e.statuses[t]>0||(delete e.statuses[t],delete e.controlSources[t]))})};",
     "var BS=(e,t)=>{t.forEach(t=>{!Mb.has(t)||(e.statuses[t]??0)<=0||(--e.statuses[t],e.statuses[t]>0||(delete e.statuses[t],delete e.controlSources[t],(e.lingeringControls??={})[t]=1))})};"),
    ("g=new Set(Object.keys(n.statuses).filter(e=>Mb.has(e))),_=!1;try{",
     "g=new Set(Object.keys(n.statuses).filter(e=>Mb.has(e))),_=!1;try{if(n.lingeringControls){Object.keys(n.lingeringControls).forEach(t=>{d!==$&&d.push({turn:e,side:n.side,actor:n.name,actorHp:n.hp,effect:t,message:`${n.name}の「${t}」効果が消失`})});delete n.lingeringControls}"),
    ("zb(t,n))return null;t.statuses[n]=Math.max(1,r)",
     "zb(t,n)||Rb(n).some(x=>t.lingeringControls?.[x]))return null;t.statuses[n]=Math.max(1,r)"),
    ("let s=Wb(e.caster,t,n,r,e.skill,i);if(!s)return;",
     "if(Mb.has(n)&&(zb(t,n)||Rb(n).some(x=>t.lingeringControls?.[x]))){e.logs!==$&&e.logs.push({turn:e.turn,side:e.caster.side,actor:e.caster.name,actorHp:e.caster.hp,target:t.name,targetSide:t.side,message:`${Fx(e.skill)}: ${t.name}はすでに${n}状態のため付与されない`});return}let s=Wb(e.caster,t,n,r,e.skill,i);if(!s)return;"),
    ("var Ub=(e,t)=>{Rb(t).forEach(t=>{delete e.statuses[t],delete e.controlSources[t]})};",
     "var Ub=(e,t)=>{Rb(t).forEach(t=>{delete e.statuses[t],delete e.controlSources[t],e.lingeringControls&&delete e.lingeringControls[t]})};"),
]
CORE_PATCHES += CONTROL_EXPIRY_PATCHES

# 行動の記録に「先攻で動いたか」を付ける（actionActorFirst）。行動順は、ターンの始めに先攻のある武将を先にして、
# 次に速度の順で決めている。作戦室の1戦の結果で、速度が低いのに先に動いた武将の見出しに「先攻」と出すために使う。
FIRST_STRIKE_LOG_PATCHES = [
    ("g=new Set(Object.keys(n.statuses).filter(e=>Mb.has(e))),_=!1;try{",
     "g=new Set(Object.keys(n.statuses).filter(e=>Mb.has(e))),_=!1,actFirst=(n.statuses.先攻??0)>0;try{"),
    ("US(d,l,n,u,p,h)}}", "US(d,l,n,u,p,h,actFirst)}}"),
    ("var US=(e,t,n,r,i,a)=>{e!==$&&e.slice(t).forEach(e=>{e.actionActor=n.name,e.actionSide=n.side,e.actionActorHp=r,e.actionActorSpeed=i,e.actionActorStats=a})};",
     "var US=(e,t,n,r,i,a,o)=>{e!==$&&e.slice(t).forEach(e=>{e.actionActor=n.name,e.actionSide=n.side,e.actionActorHp=r,e.actionActorSpeed=i,e.actionActorStats=a,o&&(e.actionActorFirst=!0)})};"),
]
CORE_PATCHES += FIRST_STRIKE_LOG_PATCHES


# 速さ（計算の結果は変えない）。1戦の多くの時間が、毎回同じ答えになる計算のくり返しだった。
# - ig（武将が特性を持っているか）・rg（特性の名前）：呼ぶたびに名前を normalize("NFKC") していた（1戦の時間の3割ほど）。
#   名前ごとに、正規化した名前を覚えておく
# - ab・yv（戦法の名前・種類・説明をつないだ文字列）・Cv（準備ターン数）・ib（発動率）・fb（発動するきっかけ）・
#   A_（戦法の種類）：戦法のデータだけから決まる値を、行動のたびに文字列の検索で求め直していた。
#   戦法のオブジェクトごとに、前の答えを覚えておく（WeakMap。オブジェクトでなければ今までどおり計算）
# 同じ seed なら、500戦の結果・1戦の記録とも、変える前と同じになる（手元で確認）。PCでは1戦が1.6〜1.7倍速くなる。
def memo_patch(name, head):
    old = f"var {name}={head}"
    new = (f"var {name}=e=>{{if(e===null||typeof e!=`object`)return {name}$R(e);let c={name}$C.get(e);"
           f"return c===void 0&&!{name}$C.has(e)&&(c={name}$R(e),{name}$C.set(e,c)),c}},{name}$C=new WeakMap,{name}$R={head}")
    return (old, new)


SPEED_PATCHES = [
    ("var rg=e=>(e.name_jp||e.name).normalize(`NFKC`).trim();",
     "var rgCache=new Map,rg=e=>{let t=e.name_jp||e.name,n=rgCache.get(t);return n===void 0&&(n=t.normalize(`NFKC`).trim(),rgCache.set(t,n)),n};"),
    ("var ig=(e,t)=>e.traits.some(e=>rg(e)===t.normalize(`NFKC`));",
     "var igCache=new Map,ig=(e,t)=>{let n=igCache.get(t);return n===void 0&&(n=t.normalize(`NFKC`),igCache.set(t,n)),e.traits.some(e=>rg(e)===n)};"),
    memo_patch("ab", "e=>[e.name,e.name_jp,e.type,e.category,e.category_jp,e.description_jp,e.description,e.target_jp"),
    memo_patch("yv", "e=>[e.name,e.name_jp,e.type,e.category,e.category_jp,e.description_jp,e.description,e.target_jp"),
    memo_patch("Cv", "e=>{if(typeof e.battle?.prepTurns==`number`)"),
    memo_patch("ib", "e=>{if(typeof e.probability==`number`)"),
    memo_patch("fb", "e=>{let t=S_[e.name_jp||e.name]??[]"),
    memo_patch("A_", "e=>b_(C_(e)?.type)??b_(e.battle?.type)"),
]
CORE_PATCHES += SPEED_PATCHES

# 損害比（eC の exchangeRatio）：元の計算は、1戦ごとの「敵の減った兵力 ÷ 自軍の減った兵力」（XS。上限10）の平均だった。
# 比の平均は、損害で勝った戦闘（1〜10）が負けた戦闘（0〜1）より大きく効くので、平均残兵で自軍のほうが多く減っていても
# 1を超えることがあった（例：平均残兵 自軍 17,688・敵 21,202／各30,000 で 1.08。減った兵力の合計どうしなら 0.71）。
# 一般的な損害比（交換比・キルレシオ）と同じく、減った兵力の合計どうしの比にする（平均残兵と同じ向きになる）。
# 最大兵力は戦闘ごとに同じなので、平均残兵から XS で求める（どちらも減らなければ1、自軍だけ減らなければ10）。
# 得点の損害比の項目（JS(O,2.4)）もこの値で計算する。作戦室で戦闘をまとめ直すとき（sim.js の mergeResults）にも使うので、XS も出す。
EXCHANGE_PATCHES = [
    ("m+=r.summary.enemyHp,y+=XS(r.summary),b=r.summary.allyMaxHp", "m+=r.summary.enemyHp,b=r.summary.allyMaxHp"),
    ("D=Math.max(0,x-m/r),O=y/r,k=", "D=Math.max(0,x-m/r),O=XS({allyMaxHp:b,allyHp:p/r,enemyMaxHp:x,enemyHp:m/r}),k="),
    ("export { qS, eC, ", "export { qS, eC, XS, "),
]
CORE_PATCHES += EXCHANGE_PATCHES

# ダメージ・兵損・回復：sanguo-zhi.com の検証記事（ダメージ計算・兵損の2本）に合わせる。
# - ダメージの乱数：元の計算は ±10%（0.9〜1.1）だった。記事の実測は ±4%（0.96〜1.04）。
# - 即死（ダメージのうち、すぐ戦死になる割合）：元の計算は 10%（不死身・無傷の誇りは 8%）。記事の実測は 10.4%。
#   不死身・無傷の誇りは「兵力損害が低下する」とだけあり値が分からないので、元の計算と同じ 2割減（8.32%）にする。
# - 負傷兵の戦死：元の計算は、毎ターン開始時に負傷兵の 10% が戦死だった。
#   記事では、負傷してから最初のターン開始時が約 10.4%、それより前の負傷兵は約 15% ずつ戦死する
#   （8ターン引き分け・回復なしで、1ターン目の負傷兵が約 1/3 残る・全体の戦死が約 2/3）。
#   そこで負傷兵を「このターンに負傷した分」（specialState.freshWounded）と「それより前の分」に分け、
#   ターン開始時に前者は 10.4%、後者は 14.7% を戦死にする（0.896×0.853^6＝0.345、0.896×0.853^3＝0.556 で記事の値に合う）。
#   回復・復活で負傷兵が減るときは、両方を同じ割合で減らす（記事に書かれていないので、ここは仮の決め方）。
#   戦闘終了時の負傷兵の戦死（勝ち・負け約29%・引き分け約42%）は、戦死の数だけに効き、残兵・勝敗には効かない（下の END_SETTLE_PATCHES で入れる）。
# - 回復量：元の計算は「能力 × 2.64 × 回復率 × 乱数(0.92〜1.08)」（最低20）だった。
#   記事では乱数がなく、「回復率 × (1.02 × 能力 ＋ H(回復する側の兵力))」。H(n) は兵力 1,900 以下で 0.1n、
#   それより上で 144.4×ln(n) − 899（5,000 より上は記事でも未確認）。
#   検証点（非常の器 66%・知略229・兵力 261/1,000/2,000/3,500/5,000 → 173/222/289/342/376）に対し、171/220/285/339/373 になる。
#   説明に「〜依存」がない回復（休養・按甲休兵・魚目混珠）は能力の項を入れない（回復率 × H だけ）。
#   凸（fx）・仁愛／恩顧（wy）・被回復効果の増減は、今までどおり掛ける。
# - 休養の回復（非常の器・懐柔・休養・按甲休兵・鉄砲僧兵・一心一徳の休養）：記事では、付与した時点の能力・兵力で
#   回復量が決まる。準備ターンの後に、各武将の能力・兵力を覚えておき（specialState.restSnap）、これらの戦法の回復に使う。
#   一心一徳の休養は、付与したときの能力・兵力を覚えておく（restHealSnap）。
# - 能力差のダメージの係数がLvで変わる点（記事：Lv20 で約0.9、Lv50 で約1.44）は、式が出ていないので変えない。
ARTICLE_PATCHES = [
    ("v=.9+r()*.2,y=[]", "v=.96+r()*.08,y=[]"),
    ("var cg=e=>ig(e,`不死身`)||ig(e,`無傷の誇り`)?.08:.1;",
     "var cg=e=>ig(e,`不死身`)||ig(e,`無傷の誇り`)?.0832:.104;"),
    ("var mx=new WeakMap;",
     "var riTroopTerm=e=>e<=1900?Math.max(0,e)*.1:144.4*Math.log(e)-899;\n"
     "var riRestFixed=new Set([`非常の器`,`懐柔`,`休養`,`按甲休兵`,`鉄砲僧兵`]);\n"
     "var riStatFree=new Set([`休養`,`按甲休兵`,`魚目混珠`]);\n"
     "var riCutWounded=(e,t)=>{let n=e.wounded,r=Math.max(0,n-t);e.specialState.freshWounded=n>0?Math.round((e.specialState.freshWounded??0)*r/n):0,e.wounded=r};\n"
     "var mx=new WeakMap;"),
    ("var Ox=(e,t,n)=>{let r=Sx(t),i=t.battle_type===`leadership`?Yb(e,`lea`):t.battle_type===`bravery`?Yb(e,`val`):Yb(e,`int`),a=.92+n()*.16;return Math.max(20,i*2.64*(r/100)*a)};",
     "var Ox=(e,t,n)=>{let r=Sx(t),i=t.id===`unique-rest-heal`,a=i?``:Fx(t),o=i?t.restSnap:riRestFixed.has(a)?e.specialState.restSnap:null,"
     "s=t.battle_type===`leadership`?`lea`:t.battle_type===`bravery`?`val`:`int`,c=riStatFree.has(a)?0:1.02*(o?o[s]:Yb(e,s));"
     "return Math.max(0,(c+riTroopTerm(o?o.hp:e.hp))*(r/100))};"),
    ("if(e.wounded+=c,e.dead+=s,",
     "if(e.wounded+=c,e.specialState.freshWounded=(e.specialState.freshWounded??0)+c,e.dead+=s,"),
    ("if(e.hp=Math.min(e.maxHp,r),e.wounded=Math.max(0,e.wounded-r),e.hp>0){",
     "if(e.hp=Math.min(e.maxHp,r),riCutWounded(e,r),e.hp>0){"),
    ("return t.hp+=i,t.wounded=Math.max(0,t.wounded-i),i>0&&mx.get(t)?.(i),i};",
     "return t.hp+=i,riCutWounded(t,i),i>0&&mx.get(t)?.(i),i};"),
    ("let r=Math.min(e.wounded,Math.floor(e.wounded*.1));if(r<=0)return;",
     "let f=Math.min(e.wounded,e.specialState.freshWounded??0),r=Math.min(e.wounded,Math.floor(f*.104+(e.wounded-f)*.147));"
     "if(e.specialState.freshWounded=0,r<=0)return;"),
    ("r.specialState.restHealSourceRole=Yg(e.caster)",
     "r.specialState.restHealSourceRole=Yg(e.caster),"
     "r.specialState.restHealSnap={int:t.statOf(e.caster,`int`),lea:t.statOf(e.caster,`lea`),val:t.statOf(e.caster,`val`),hp:e.caster.hp}"),
    ("battle_type:`strategy`},l=n.hp,u=n.wounded,p=hx(a,n,kx(a,n,o,r))",
     "battle_type:`strategy`,restSnap:n.specialState.restHealSnap},l=n.hp,u=n.wounded,p=hx(a,n,kx(a,n,o,r))"),
    ("[...a,...o].forEach(e=>{Xx(e.side===`ally`?a:o)&&(e.specialState.dragonCavalryPreparationValor=",
     "[...a,...o].forEach(e=>{e.specialState.restSnap={int:Yb(e,`int`),lea:Yb(e,`lea`),val:Yb(e,`val`),hp:e.hp},"
     "Xx(e.side===`ally`?a:o)&&(e.specialState.dragonCavalryPreparationValor="),
]
CORE_PATCHES += ARTICLE_PATCHES

# 得点（eC の metrics・QS）：戦闘の結果だけで採点する（2.10.32 から）。
# - 勝敗 40%：勝ち1・負け0。引き分けは残った兵力の割合で分ける（自軍の残り割合 ÷ (自軍 ＋ 敵の残り割合)）。
# - 戦功 30%：撃破した敵の兵力 ÷ 敵の最大兵力（destruction。元は敵の最大兵力の9割で満点）。
# - 連戦 30%：自軍の残った兵力 ÷ 自軍の最大兵力（stability。元は自軍の最大兵力の8.5割で満点）。
# 火力・瞬発・多様・回復・制御・損害比は metrics に残すが、得点には入れない
# （2.10.31 までは勝利 0.25・火力 0.12・多様 0.07・回復 0.09・制御 0.1・撃破 0.09・安定 0.18・損害比 0.1）。
# 損害比は戦功と連戦の両方に表れるので別に入れない。過程の項目（火力・回復・制御など）は、結果に効いた分が勝敗・戦功・連戦に出る。
# - 引き分けの優勢・劣勢（outcomeCounts）は、両軍の残り兵力の割合の差だけで決める（元は差が5ポイント未満を「互角」にしていた）。
# - eC は引き分けの取り分の合計（drawShare）も返す（リーグ戦で、勝敗を丸めずに足し合わせるため）。
# Tier の境目（ZS）は、標準テンプレのリーグ戦（source/ri-league.json）から決める（下の LEAGUE）。
SCORE_PATCHES = [
    ("var JS=(e,t)=>",
     "var riDrawShare=e=>{let t=e.allyMaxHp>0?e.allyHp/e.allyMaxHp:0,n=e.enemyMaxHp>0?e.enemyHp/e.enemyMaxHp:0;return t+n>0?t/(t+n):.5};\n"
     "var JS=(e,t)=>"),
    ("b=0,x=0,S=n.seed!=null&&n.seed!==``", "b=0,x=0,riDS=0,S=n.seed!=null&&n.seed!==``"),
    ("r.summary.outcome===`ally`?l+=1:r.summary.outcome===`enemy`?u+=1:d+=1,Hy(c,r.summary)",
     "r.summary.outcome===`ally`?l+=1:r.summary.outcome===`enemy`?u+=1:(d+=1,riDS+=riDrawShare(r.summary)),Hy(c,r.summary)"),
    ("victory:JS((l+d*.5)/r,1)", "victory:JS((l+riDS)/r,1)"),
    ("exchange:JS(O,2.4)", "exchange:JS(O,1.5)"),
    ("destruction:JS(D,x*.9),stability:JS(p/r,b*.85)", "destruction:JS(D,x),stability:JS(p/r,b)"),
    ("return{runs:r,maxTurns:8,allyWins:l,", "return{runs:r,maxTurns:8,allyWins:l,drawShare:riDS,"),
    ("var QS=e=>Math.round(e.victory*.25+e.output*.12+e.burst*.09+e.multi*.07+e.recovery*.09+e.control*.1+e.destruction*.09+e.stability*.09+e.exchange*.1);",
     "var QS=e=>Math.round(e.victory*.4+e.destruction*.3+e.stability*.3);"),
    ("return t>.05?`advantage`:t<-.05?`disadvantage`:`draw`}", "return t>0?`advantage`:t<0?`disadvantage`:`draw`}"),
]
CORE_PATCHES += SCORE_PATCHES

# 通常攻撃と「敵軍単体」の戦法の対象（nx）。
# 元の計算は、狙われる側に剛猛・忍耐・威迫・先陣誘導・陽動の策がいなければ「兵力の割合が低い2人からランダム」で、
# その時点で兵力の割合が一番高い武将は、通常攻撃も単体戦法も受けなかった（1ターン目で誰も減っていなければ、副将2は狙われない）。
# ゲームの説明は「通常攻撃の対象に選ばれる確率が上昇する」（剛猛）などの確率の書き方で、兵力で決まるという説明はない。
# 戦報でも、1ターン目に固有戦法で大将と副将1が減り、兵力の割合が一番高い副将2に通常攻撃が当たっていた。
# そこで、いつも生きている全員から、剛猛などの重み（ex。なければ1）で選ぶ（重みのあるときの元の選び方と同じ）。
TARGET_PATCHES = [
    ("if(a.some(e=>Math.abs(e.weight-1)>1e-4)){let e=a.reduce((e,t)=>e+t.weight,0),n=t()*e;for(let e of a)if(n-=e.weight,n<=0)return e.fighter;return a[a.length-1]?.fighter??r[0]}let o=[...r].sort((e,t)=>e.hp/e.maxHp-t.hp/t.maxHp);return o[Math.floor(t()*Math.min(2,o.length))]??o[0]};",
     "let o=a.reduce((e,t)=>e+t.weight,0),s=t()*o;for(let e of a)if(s-=e.weight,s<=0)return e.fighter;return a[a.length-1]?.fighter??r[0]};"),
]
CORE_PATCHES += TARGET_PATCHES

# 罵詈雑言：「3ターン目まで、敵軍複数（2～3名）に挑発（毎ターン90%の確率で強制的に自身を通常攻撃の対象に固定）を付与。
# さらに自身が受ける通常攻撃と突撃戦法のダメージが50%低下。自身が大将の場合、挑発は付与しない」。
# 元の計算は、毎ターン「自分の行動の始め」に敵2〜3人を選び直して1ターンの挑発を付けていた。そのため
# - 遅い武将では、1ターン目は敵が動き終わった後に付き、実際に効くのは2・4ターン目になっていた
# - 3ターン目は2ターン目の挑発が残っていて付け直せなかった（CONTROL_EXPIRY_PATCHES）
# - 自身が混乱していると味方に挑発を付けていた
# - 「大将の場合」を Tv（大将、または玄謀などで大将技が有効）で判定していて、玄謀で大将技が有効になると挑発を付けなかった
# 直し方：
# - 準備ターンに、敵2〜3人に3ターンの挑発を付ける（大将＝role main のときだけ付けない）。
#   付けるときの耐性・洞察の判定は1ターン目の値で行い、記録は準備ターン（turn 0）に出す。
# - 「毎ターン90%」は、付けた時点で1〜3ターン目の当たり外れを決めておき（verbalAbuseTauntMiss）、
#   外れたターンは rx（挑発・牽制で対象を固定）で固定しない（ふつうに対象を選ぶ）。
# - 被ダメージ50%低下は今までどおり（1〜3ターン目）。
VERBAL_ABUSE_PATCHES = [
    ("case`罵詈雑言`:return e.trigger===`preparationTurn`?(e.caster.specialState.verbalAbuseReductionUntil=3,e.caster.specialState.verbalAbuseReductionPercent=50,!0):(Tv(e.caster)||e.turn<1||e.turn>3||Nv(e,t,2+Math.floor(e.rng()*2)).forEach(n=>{t.roll(e.rng,.9)&&t.addControl(e,n,`挑発`,1)}),!0);",
     "case`罵詈雑言`:{if(e.trigger!==`preparationTurn`)return!0;if(e.caster.specialState.verbalAbuseReductionUntil=3,e.caster.specialState.verbalAbuseReductionPercent=50,e.caster.role===`main`)return!0;"
     "let n=.9*skLvFactor(e.skill,.9,!1),r=e.logs!==$?e.logs.length:0,i={...e,turn:1};"
     "return Nv(e,t,2+Math.floor(e.rng()*2)).forEach(a=>{t.addControl(i,a,`挑発`,3),a.controlSources.挑発?.actorId===e.caster.id&&(a.specialState.verbalAbuseTauntMiss=[!1,e.rng()>=n,e.rng()>=n,e.rng()>=n])}),"
     "e.logs!==$&&e.logs.slice(r).forEach(a=>{a.turn=0}),!0}"),
    ("var rx=(e,t,n)=>{let r=zb(e,n===`normal`?`挑発`:`牽制`);if(!r)return null;let i=e.controlSources[r];return i?",
     "var rx=(e,t,n)=>{let r=zb(e,n===`normal`?`挑発`:`牽制`);if(!r)return null;let i=e.controlSources[r];"
     "if(i?.sourceSkill===`罵詈雑言`&&e.specialState.verbalAbuseTauntMiss?.[e.specialState.bingxueCurrentTurn??0])return null;return i?"),
]
CORE_PATCHES += VERBAL_ABUSE_PATCHES

# 相模の獅子：「2ターンの間、自軍複数（2～3名）に42.5%→85%の鉄壁（ダメージを無効化）を2回分付与。
# 対象が鉄壁状態中の場合、代わりに敵軍単体に計略ダメージ（178%）。大将技：鉄壁の発動に失敗時、兵力を回復（回復率40%、智略依存）」。
# 元の計算は、付けるときに1回分ずつ85%で当たり外れを決め（0〜2回分）、付いた鉄壁は必ず無効化していた。
# 大将技の回復も、付けるときに外れた回数だけ行っていた（満タンの味方に付けると回復が無駄になる）。
# そのため
# - 1回目の被ダメージが無効になる確率が 1−0.15² ≒ 97.75%（ゲームは85%）
# - 1回分・0回分しか付かないと鉄壁が早く切れ、「鉄壁状態中なら代わりに敵へ計略ダメージ」が出にくい
# 直し方：
# - 鉄壁はいつも2回分付ける。85%（戦法Lvで42.5%〜85%）は、ダメージを受けるたびに判定する（Dx）。
#   外れても1回分は使い、ダメージはふつうに受ける。
# - 大将技（付けた時点で大将技が有効か）なら、外れたダメージを受けた後に回復40%（氏康の智略）。
# - 当たり外れと残りの回数を記録に出す（ダメージの記録の後。dx：分担の記録を出す処理の後ろに足す）。
# 付けたときの戦法の情報（ctx）は WeakMap に置く（specialState は数値の出どころを記録する仕組みなので使わない）。
SAGAMI_PATCHES = [
    ("let r=0;for(let i=0;i<2;i+=1)t.roll(e.rng,.85)?r+=1:Tv(e.caster)&&t.healBySkill(e,n,40,`strategy`);r<=0||(n.specialState.ironWallCharges=(n.specialState.ironWallCharges??0)+r,n.specialState.sagamiIronWallCharges=(n.specialState.sagamiIronWallCharges??0)+r,n.specialState.sagamiIronWallUntil=e.turn+1,Q(e.logs,e,`相模の獅子: ${n.name}に鉄壁${r}回分を付与(2T)`,n))",
     "n.specialState.ironWallCharges=(n.specialState.ironWallCharges??0)+2,n.specialState.sagamiIronWallCharges=(n.specialState.sagamiIronWallCharges??0)+2,n.specialState.sagamiIronWallUntil=e.turn+1,"
     "riSagamiMap.set(n,{ctx:{...e},chance:.85*skLvFactor(e.skill,.85,!1),heal:Tv(e.caster),hit:0}),Q(e.logs,e,`相模の獅子: ${n.name}に鉄壁2回分を付与(2T)`,n)"),
    ("if((t.specialState[n]??0)>0){Em(t,n,()=>{--t.specialState.ironWallCharges,--t.specialState[n]}),e=!0;break}return e||--t.specialState.ironWallCharges,{amount:0,critical:!1}}",
     "if((t.specialState[n]??0)>0){Em(t,n,()=>{--t.specialState.ironWallCharges,--t.specialState[n]}),e=n===`sagamiIronWallCharges`?riSagamiRoll(t,r):!0;break}if(e!==2)return e||--t.specialState.ironWallCharges,{amount:0,critical:!1}}"),
    ("var ux=(e,t,n,r,i,a)=>{",
     "var riSagamiMap=new WeakMap;\n"
     "var riSagamiRoll=(e,t)=>{let n=riSagamiMap.get(e),r=t()<(n?.chance??.85);return n&&(n.hit=r?1:2),r?!0:2};\n"
     "var riSagamiAfterHit=(e,t)=>{let n=e.target,r=riSagamiMap.get(n);if(!r)return;let i={...r.ctx,turn:t,turnStat:e.turnStat??r.ctx.turnStat};"
     "i.logs!==$&&Q(i.logs,i,`相模の獅子: ${n.name}の鉄壁で${e.hit===1?`ダメージを無効化`:`ダメージを無効化できず`}(残り${n.specialState.sagamiIronWallCharges??0}回)`,n),"
     "e.hit===2&&r.heal&&Ab(n)&&mS(i,n,40,`strategy`)};\n"
     "var ux=(e,t,n,r,i,a)=>{let o=riUxBase(e,t,n,r,i,a),s=riSagamiMap.get(e);return s?.hit&&(o.riSagami={target:e,hit:s.hit,turnStat:a?.turnStat},s.hit=0),o};\n"
     "var riUxBase=(e,t,n,r,i,a)=>{"),
    ("var dx=(e,t,n,r,i)=>{r!==$&&i.shares.forEach(",
     "var dx=(e,t,n,r,i)=>{riDxBase(e,t,n,r,i),i.riSagami&&riSagamiAfterHit(i.riSagami,n)};\n"
     "var riDxBase=(e,t,n,r,i)=>{r!==$&&i.shares.forEach("),
]
CORE_PATCHES += SAGAMI_PATCHES

# 能力値で変わる効果（「〜依存」）の式。
# 戦報の実測（2026-12）：
# - 深慮遠謀（2026年11月の調整で基準値 28% → 30%）：知略369で 51.52%、知略303で 46.32% 低下 ≒ 30 ×（1＋（知略−100）÷375）
# - 威風凜々（基準値 42%）：武勇362（表示。小数点以下は切り捨て）で 71.45% 低下 ＝ 42 ×（1＋262.9÷375）
# - 気勢衝天（基準値 30%）：武勇403で 53.03% 低下 ＝ 30 ＋ 0.076 ×（403−100）
# - 御旗楯無の被ダメージ低下（基準値 40%）：知略174で 47.30% ＝ 40 ＋ 0.0986 ×（174−100）
# - 一領具足（基準値 12%）：武勇171で 14.01% ＝ 元の計算の 12 ＋ 0.0282 ×（武勇−100）のとおり（直さない）
# 能力1あたりの伸び（基準値に対する割合）は戦法ごとに違う（深慮遠謀・威風凜々は 1÷375、気勢衝天は 1÷395、
# 御旗楯無は 1÷406、一領具足は 1÷426）。元の計算の当てはめた式は、どれも実測と 0.25 ポイント以内だった。
# 直すもの：
# - 深慮遠謀（nh）：28＋0.0745×(知略−100) → 30 ×（1＋(知略−100)÷375）
# - 威風凛凛（dh）：42＋0.113×(武勇−100) → 42 ×（1＋(武勇−100)÷375）（差は 0.1〜0.4 ポイント）
# - 如水の奇策の確率（yh）：0.48 ＋（比翼連理の式 0.04×(知略−100)＋27.87）÷100 になっていて、知略100でも 76%。
#   比翼連理の式を足しているのは誤りとみて、48% ×（1＋(知略−100)÷375）にする（知略391で 87.5% → 85.2%、知略300で 83.9% → 73.6%）。
#   伸び（1÷375）は戦報で測れていない（確率は戦報に出ない）。深慮遠謀・威風凜々と同じとみなしている。
# - 気勢衝天（oh）：30＋0.0768×(武勇−100) → 30＋0.076×(武勇−100)（武勇403で 53.27% → 53.03%）
# - 御旗楯無の被ダメージ低下：40%＋0.1×(知略−100) → 40%＋0.0986×(知略−100)（知略174で 47.40% → 47.30%）
# - 如水の「初めて戦法回復を受けた時」：元の計算は毎ターン最初の回復で判定していた（1ターンに2回まで奇策が増える）。
#   説明どおり、戦闘で初めて回復を受けた1回だけ判定する（外れても次の回復では判定しない）。
STAT_SCALING_PATCHES = [
    ("var nh=e=>28+.0745*(e-100);", "var nh=e=>30*(1+(e-100)/375);"),
    ("var yh=e=>Math.max(0,Math.min(1,.48+(.04*(e-100)+27.87)/100));", "var yh=e=>Math.max(0,Math.min(1,.48*(1+(e-100)/375)));"),
    ("var dh=e=>42+.113*(e-100);", "var dh=e=>42*(1+(e-100)/375);"),
    ("e.trigger===`onHealed`&&e.caster.specialState.josuiHealTurn!==e.turn&&(e.caster.specialState.josuiHealTurn=e.turn,n(`このターン初めて戦法回復を受けた時`))",
     "e.trigger===`onHealed`&&!e.caster.specialState.josuiHealed&&(e.caster.specialState.josuiHealed=1,n(`初めての戦法回復`))"),
    ("var oh=e=>30+.0768*(e-100);", "var oh=e=>30+.076*(e-100);"),
    ("let e=Math.min(.8,.4+Math.max(0,Yb(t,`int`)-100)*.001);", "let e=Math.min(.8,.4+Math.max(0,Yb(t,`int`)-100)*986e-6);"),
]
CORE_PATCHES += STAT_SCALING_PATCHES

# 如水の記録の奇策率（2.10.38）。
# 奇策率は戦法ごとの分（specialState の josuiStrategyCriticalChance・seventyTwoStrategyCriticalChance など）を
# strategyCriticalChance に足し合わせていて、計算では七十二の計の50%も入っている。
# ところが如水の記録は如水の分（5%ずつ・最大40%）だけを「奇策率○%」と出していたので、七十二の計と一緒に付けると
# 「奇策率5%」のように見えて、七十二の計が効いていないように読めた。如水の分と、ダメージの判定に使う合計（戦法の分＋一時的な増減）を出す。
KISAKU_LOG_PATCHES = [
    ("Q(e.logs,e,`如水: ${n}で奇策を獲得（奇策率${a*5}%）`)",
     "Q(e.logs,e,`如水: ${n}で奇策を獲得（如水の分${a*5}%・奇策率${+(Math.max(0,e.caster.specialState.strategyCriticalChance??0)+Math.max(0,e.caster.buffs.strategyCriticalChance??0)).toFixed(2)}%）`)"),
]
CORE_PATCHES += KISAKU_LOG_PATCHES

# 肥前の熊（龍造寺隆信）の反撃の確率（2.10.38）。
# 説明は「兵刃ダメージを受けるたびに、15%→30%の確率（統率依存、戦闘不能の友軍武将が増えるほど低下）で敵軍複数（2名）に兵刃ダメージ」。
# 元の計算は 30% ＋（統率−100）× 0.1%（t_）に生き残っている友軍の割合を掛けていて、統率400で60%、自立の志などで統率が
# 600を超えると80%を超えていた（環境テンプレで判定の平均は約69%、1戦に約13回発動）。
# 戦報（2026-12、2戦）：17回の判定で4回発動・13回不発、16回の判定で5回発動・11回不発（合わせて33回で9回、27%）。
# 統率で大きく伸びるなら 60%前後になるはずで、33回で9回以下になることはまずない（0.1%未満）。30% ならよく合う。
# そこで、統率での伸びを小さくし、（30%（戦法Lvの倍率は掛ける）＋（0.0312×統率−3.1129）%）× 生き残っている友軍の割合 にする
# （その戦報の隆信は統率376で 38.62%。全員生き残っていても 33回で9回以下は 12% ほどで起きる）
# （発動率の増加量の式 Lm。統率300で +6.25%）。2026-12 に利用者の指示で、30%で止めずにこの式にした。
# 外れたときは、ゲームの戦報と同じように「不発（○%）」を出す（ゲームでも外れた判定が戦報に出る）。
KUMA_PATCHES = [
    ("let i=qg(e.allies).length/Math.max(1,e.allies.length),a=t_(.3*n,r)*i;if(!t.roll(e.rng,a))return!0;",
     "let i=qg(e.allies).length/Math.max(1,e.allies.length),a=Math.min(1,.3*n+Lm([r])/100)*i;if(!t.roll(e.rng,a))return Q(e.logs,e,`肥前の熊: 不発（${TS(a)}）`),!0;"),
]
CORE_PATCHES += KUMA_PATCHES

# 戦闘終了時の負傷兵の戦死：sanguo-zhi.com の検証記事（回復と負傷兵）では、戦闘が終わる瞬間に、残った負傷兵のうち
# 負けた側は約 29%、引き分けなら両軍とも約 42% がまとめて戦死になる（「終戦精算」）。
# 残兵・勝敗・得点には効かないが、1戦の結果の「負傷」「戦死」がゲームの戦報と合うようにする。
# 勝った側の負傷兵も戦死する（2026-12 に利用者の指示）。勝った側の値は記事にないので、利用者の指示で負けた側と同じ 29% にする。
# 戦死した分は、ほかの戦死と同じく最大兵力（maxHp）からも引く。
# 戦闘のログの最後（勝敗の行の後）に「戦闘終了：残った負傷兵のうち ○ が戦死」を出す（作戦室の1戦の結果では「戦闘終了」の欄に出す）。
END_SETTLE_PATCHES = [
    ("C=qb(a),w=C===qb(o)?`draw`:C?`ally`:`enemy`;",
     "C=qb(a),w=C===qb(o)?`draw`:C?`ally`:`enemy`;let riEndQ={ally:0,enemy:0};[...a,...o].forEach(e=>{"
     "let t=Math.round(Math.max(0,e.wounded)*(w===`draw`?.42:.29));t>0&&(e.wounded-=t,e.dead+=t,e.maxHp=Math.max(0,e.maxHp-t),riEndQ[e.side]+=t)});"),
    ("return d!==$&&d.push({turn:h,side:`system`,message:w===`draw`?`引き分け`:`${w===`ally`?e.name:t.name} の勝利`}),",
     "return d!==$&&d.push({turn:h,side:`system`,message:w===`draw`?`引き分け`:`${w===`ally`?e.name:t.name} の勝利`}),"
     "d!==$&&(riEndQ.ally>0||riEndQ.enemy>0)&&d.push({turn:h,side:`system`,message:`戦闘終了：残った負傷兵のうち${[riEndQ.ally>0?`自軍 ${riEndQ.ally.toLocaleString()}`:``,riEndQ.enemy>0?`敵軍 ${riEndQ.enemy.toLocaleString()}`:``].filter(Boolean).join(`・`)} が戦死`}),"),
]
CORE_PATCHES += END_SETTLE_PATCHES

# 勇猛無比の会心：説明は「自身が25%の会心を獲得（2ターン持続）…さらに65%の確率で再び15%の会心を獲得（この戦法による会心は合計2回まで）」。
# 元の計算は、2つ目（15%）にだけ「2回まで」を付けていて、1つ目（25%）は何回でも重なった
# （続けて発動すると 25%＋15%＋25% のように3つ目が残る）。1つ目にも同じ「2回まで」を付ける（古いものから外す）。
YUUMOU_PATCHES = [
    ("case`勇猛無比`:{t.addTimedModifier(e,e.caster,`physicalCriticalChance`,bv(t.varNumber(e.skill,`crit_rate_1`,.25)),2);",
     "case`勇猛無比`:{t.addTimedModifier(e,e.caster,`physicalCriticalChance`,bv(t.varNumber(e.skill,`crit_rate_1`,.25)),2,2);"),
]
CORE_PATCHES += YUUMOU_PATCHES

# 利用者の戦報・指示（2026-12）で直した「〜依存」の計算。
# - まろばし（転）：元の計算は、発動率 45%・下げる量 8 とも能力で伸びなかった。
#   発動率は、発動率の増加量の式（Lm：0.0312×武勇−3.1129）を足す（武勇416.74で 45%＋9.89%＝54.9%）。
#   下げる量（同じ量だけ自分の武勇が上がる）は、戦報（武勇416.74で13.96）に合わせて 8×(1＋(武勇−100)÷425)（13.96）にする。
# - 帰蝶の舞：奇数ターンに敵軍の統率・知略を下げる割合。元の計算は 22% で、知略で伸びなかった。
#   戦報（知略304で31.3%）に合わせて 22%×(1＋(知略−100)÷482)（31.31%）にする。戦法Lvの倍率も掛ける。
# - 啄木鳥：威圧を付ける確率（速度依存）は、元の計算は山本勘助（発動者）の速度だった。
#   兵刃ダメージを与える「武勇が最も高い自軍武将」の速度で計算する。
USER_REPORT_PATCHES = [
    ("r=t.varNumber(e.skill,`trigger_rate`,.45)*n;",
     "r=Math.min(1,t.varNumber(e.skill,`trigger_rate`,.45)*n+Lm([t.statOf(e.caster,`val`)])/100);"),
    ("c=t.varNumber(e.skill,`stat_down`,8)*n,",
     "c=t.varNumber(e.skill,`stat_down`,8)*n*(1+Math.max(0,t.statOf(e.caster,`val`)-100)/425),"),
    ("if(!t.roll(e.rng,t_(.4,X(e.caster,`int`))))return!0;n.forEach(n=>{t.addTimedModifier(e,n,`lea`,-X(n,`lea`)*.22,1),t.addTimedModifier(e,n,`int`,-X(n,`int`)*.22,1)})",
     "if(!t.roll(e.rng,t_(.4,X(e.caster,`int`))))return!0;let r=.22*t.skillLevelEffectMultiplier(e.skill)*(1+Math.max(0,X(e.caster,`int`)-100)/482);"
     "n.forEach(n=>{t.addTimedModifier(e,n,`lea`,-X(n,`lea`)*r,1),t.addTimedModifier(e,n,`int`,-X(n,`int`)*r,1)})"),
    ("let i=vh(t.statOf(e.caster,`spd`));n.hp>0&&t.roll(e.rng,i)&&t.addControl(e,n,`威圧`,1)",
     "let i=vh(t.statOf(r??e.caster,`spd`));n.hp>0&&t.roll(e.rng,i)&&t.addControl(e,n,`威圧`,1)"),
]
CORE_PATCHES += USER_REPORT_PATCHES

# 武将のラベル「雑賀・本願寺」：元の計算は本願寺顕如・藤林正保だけだった。
# 利用者の確認（2026-12）で、鈴木佐大夫・鈴木重朝にも付いている。一切皆空（大将技：1人につき一揆のダメージ率+12%。
# 顕如本人も数える＝今の計算どおり）・一揆の回復・求道（付いていない味方1人に付ける）に効く。
LABEL_PATCHES = [
    ("鈴木佐大夫:[]", "鈴木佐大夫:[`雑賀・本願寺`]"),
    ("鈴木重朝:[]", "鈴木重朝:[`雑賀・本願寺`]"),
]
CORE_PATCHES += LABEL_PATCHES

# 通常攻撃を回避・無効化されてダメージ0のときも「通常攻撃を受けた」扱いにする。元の計算は、ダメージが0だと
# 被通常攻撃の効果（自身の「通常攻撃を受けると」系＝古今独歩・三河魂の大将技の援護など、友軍が受けたときの
# 三河魂・三河武士など、兵法の気勢崩し）を一切判定しなかった。利用者の戦報（2026-12）で、徳川家康が回避状態で
# 兵力0損失のあとも「気勢崩し-予備」の判定と「三河魂-強化-予備」（援護付与）が出ている。
# 被ダメージ時の効果（Dg・兵刃/計略ダメージを受けた時・Kx）もここで呼ぶ（ZERO_DAMAGE_PATCHES と同じ考え方。2026-12 の利用者の確認）。
EVADE_RECEIVED_PATCHES = [
    ("Kx(n,l,g,t,a,e,d,r,f,i,m)}if(Jb(a,o)||(Wx(n,l,s,c,e,d,r,f,i,m),",
     "Kx(n,l,g,t,a,e,d,r,f,i,m)}else if(Ab(l)){let t=D,a=O;Dg(xS(l,t,a,e,d,r,f,i,m),n,null,0),My(l,n,e,r,yS(t,a,e,d,r,f,i,m)),"
     "Hx(l,`onNormalAttackReceived`,n,t,a,e,d,r,f,i,m,void 0,l),"
     "t.filter(e=>e.id!==l.id&&Ab(e)).forEach(o=>{let s=o.skills.filter(e=>I_.has(Fx(e))||I_.has(e.name));"
     "s.length!==0&&Vx(o,s,`onNormalAttackReceived`,n,t,a,e,d,r,f,i,m,void 0,l??void 0)}),"
     "Hx(l,g===`strategy`?`onStrategyDamageReceived`:`onPhysicalDamageReceived`,n,t,a,e,d,r,f,i,m),Kx(n,l,g,t,a,e,d,r,f,i,m)}"
     "if(Jb(a,o)||(Wx(n,l,s,c,e,d,r,f,i,m),"),
]
CORE_PATCHES += EVADE_RECEIVED_PATCHES

# 三河魂の全属性低下（統率依存）：元の計算は 2.5%×(1＋(統率−100)×0.1%)（統率459で3.40%）。利用者の戦報（2026-12）では
# 家康の統率459で1回4.47%（山本勘助の武勇・統率・知略の低下量から4.471〜4.474%）。2.5%×(1＋(統率−100)÷455)＝4.473%に合わせる。
# 低下量は毎回、元の能力に対する割合（戦報の2回目の低下でも同じ量）で、今の計算どおり。
MIKAWA_PATCHES = [
    ("let a=1+Math.max(0,t.statOf(e.caster,`lea`)-100)*.001,o=t.varNumber(e.skill,`stat_reduction_rate`,.025)*a;",
     "let a=1+Math.max(0,t.statOf(e.caster,`lea`)-100)/455,o=t.varNumber(e.skill,`stat_reduction_rate`,.025)*a;"),
]
CORE_PATCHES += MIKAWA_PATCHES

# ダメージ0でも「ダメージを与えた／受けた」扱いにする（利用者の確認、2026-12：回避・鉄壁でダメージが0でも、0のダメージを与えている・受けている）。
# 元の計算は、与ダメージ時・被ダメージ時の処理をダメージが入ったときだけ呼んでいた。ダメージ0のときも両方を呼ぶ。
# 与えた側：
# - Eg（特性：方円の器・一番槍・猪武者・坂東太郎・姫家督/姫城督、Tg の無形之位）
# - lv（伊達の粋・文武両道の重ねがけ、七本槍筆頭の兵刃ダメージの回数、回数付きの与ダメージ上昇の消費。会心が条件のものは、0では会心が出ないので動かない）
# - _S（三州総大将：味方がダメージを与えた後の回復判定）
# 受けた側：
# - Dg（特性：心腹之智・紅炉点雪・老功古実・死守・瓶割り）
# - 兵刃／計略ダメージを受けた時の戦法（肥前の熊・捨て身の義・犬山離弦・鬼美濃・乗敵不虞・死中求活・城盗りなど）
# - Kx（味方が受けた時の戦法：援護射撃・三河弓兵隊・所領役帳・救援・同気連枝・剛毅木訥）
# Eg・Tg・Dg は量0で呼べるよう、入口の「0以下なら戻る」を「0未満なら戻る」にする（ほかの呼び出しはすべてダメージが入ったときだけなので、変わらない）。
# 吸収（離反・心攻）は与えたダメージの割合なので0のまま。会心・奇策の回数（赤備え隊・七十二の計）も0では数えない。
# 戦法ダメージ（2か所）・兵学などのダメージ・持続ダメージの4か所はここで、通常攻撃は EVADE_RECEIVED_PATCHES（受けた側）とここ（与えた側）で。
ZERO_DAMAGE_PATCHES = [
    ("var Eg=(e,t,n,r)=>{if(r<=0)return;", "var Eg=(e,t,n,r)=>{if(r<0)return;"),
    ("var Tg=(e,t,n)=>{if(n<=0)return;", "var Tg=(e,t,n)=>{if(n<0)return;"),
    ("var Dg=(e,t,n,r)=>{if(r<=0)return;", "var Dg=(e,t,n,r)=>{if(r<0)return;"),
    ("dx(e.caster,Fx(e.skill),e.turn,e.logs,u),f>0){",
     "dx(e.caster,Fx(e.skill),e.turn,e.logs,u),f>0||(((n,i)=>{Eg(xS(e.caster,e.allies,e.enemies,e.turn,e.logs,e.rng,e.stats,e.turnStat,e.controlStats),t,r,0);"
     "Dg(xS(t,n,i,e.turn,e.logs,e.rng,e.stats,e.turnStat,e.controlStats),e.caster,A_(e.skill),0);lv(e.caster,r,e.turn,e.logs,!1);_S(e.caster,e);"
     "Hx(t,r===`strategy`?`onStrategyDamageReceived`:`onPhysicalDamageReceived`,e.caster,n,i,e.turn,e.logs,e.rng,e.stats,e.turnStat,e.controlStats);"
     "Kx(e.caster,t,r,n,i,e.turn,e.logs,e.rng,e.stats,e.turnStat,e.controlStats)})"
     "(t.side===e.caster.side?e.allies:e.enemies,t.side===e.caster.side?e.enemies:e.allies),!1)){"),
    ("dx(c,f,n,r,b),S>0){let u=m.filter(e=>e.side===c.side)",
     "dx(c,f,n,r,b),S>0||(((u,f,h,g)=>{Tg(xS(c,u,f,n,r,i,a,o,s),l,0);lv(c,d,n,r,!1);"
     "_S(c,{caster:c,target:l,allies:u,enemies:f,skill:p,trigger:`beforeAction`,turn:n,logs:r,rng:i,stats:a,turnStat:o,controlStats:s});"
     "Dg(xS(l,h,g,n,r,i,a,o,s),c,null,0);Hx(l,d===`strategy`?`onStrategyDamageReceived`:`onPhysicalDamageReceived`,c,h,g,n,r,i,a,o,s);Kx(c,l,d,h,g,n,r,i,a,o,s)})"
     "(m.filter(e=>e.side===c.side),m.filter(e=>e.side!==c.side),m.filter(e=>e.side===l.side),m.filter(e=>e.side!==l.side)),!1)){let u=m.filter(e=>e.side===c.side)"),
    ("dx(e,v,o,s,b),S>0){Eg(xS(e,n,r,o,s,c,l,u,d),t,y,x);",
     "dx(e,v,o,s,b),S>0||(((p,m)=>{Eg(xS(e,n,r,o,s,c,l,u,d),t,y,0);Dg(xS(t,p,m,o,s,c,l,u,d),e,A_(i),0);lv(e,y,o,s,!1);"
     "_S(e,{caster:e,target:t,allies:n,enemies:r,skill:i,trigger:a,turn:o,logs:s,rng:c,stats:l,turnStat:u,controlStats:d,eventSubject:f});"
     "Hx(t,y===`strategy`?`onStrategyDamageReceived`:`onPhysicalDamageReceived`,e,p,m,o,s,c,l,u,d);Kx(e,t,y,p,m,o,s,c,l,u,d)})(t.side===e.side?n:r,t.side===e.side?r:n),!1)){"
     "Eg(xS(e,n,r,o,s,c,l,u,d),t,y,x);"),
    ("dx(u,l.name,t,n,_),y>0){let c=l.dotType??`physical`",
     "dx(u,l.name,t,n,_),y>0||(((c,d,p,m,h)=>{Eg(xS(u,d,p,t,n,r,i,o,s),e,c,0);Dg(xS(e,m,h,t,n,r,i,o,s),u,null,0);lv(u,c,t,n,!1);"
     "_S(u,{caster:u,target:e,allies:d,enemies:p,skill:f,trigger:`beforeAction`,turn:t,logs:n,rng:r,stats:i,turnStat:o,controlStats:s});"
     "Hx(e,c===`strategy`?`onStrategyDamageReceived`:`onPhysicalDamageReceived`,u,m,h,t,n,r,i,o,s);Kx(u,e,c,m,h,t,n,r,i,o,s)})"
     "(l.dotType??`physical`,a.filter(e=>e.side===u.side),a.filter(e=>e.side!==u.side),a.filter(t=>t.side===e.side),a.filter(t=>t.side!==e.side)),!1)){let c=l.dotType??`physical`"),
    ("if(S>0&&(n.specialState.satsumaStrategyNormalNextTurn=e+2),C>0){let t=D,a=O;",
     "if(S>0&&(n.specialState.satsumaStrategyNormalNextTurn=e+2),C>0||(Eg(xS(n,s,c,e,d,r,f,i,m),l,g,0),lv(n,g,e,d,!1),"
     "_S(n,{caster:n,target:l,allies:s,enemies:c,skill:_??{id:`normal-attack`,name:`通常攻撃`},trigger:`afterNormalAttack`,turn:e,logs:d,rng:r,stats:f,turnStat:i,controlStats:m}),!1)){let t=D,a=O;"),
]
CORE_PATCHES += ZERO_DAMAGE_PATCHES

# 必中：鉄壁の付いた相手を必中で攻撃すると、鉄壁は1回分消費されるが、ダメージはそのまま通る（利用者の確認、2026-12）。
# 元の計算は、必中は回避だけを無視し、鉄壁では止められていた。相模の獅子の鉄壁は判定せず「無効化できず」（大将技の回復の対象）にする。
HICHU_PATCHES = [
    ("var riSagamiRoll=(e,t)=>{", "var riSagamiPierce=e=>{let n=riSagamiMap.get(e);return n&&(n.hit=2),2};var riSagamiRoll=(e,t)=>{"),
    # 鉄壁の判定の中では攻撃者の e が隠れるので、入る前に必中かを取っておく
    ("if((t.specialState.ironWallCharges??0)>0){let e=!1;",
     "let riH=(e.statuses.必中??0)>0;if((t.specialState.ironWallCharges??0)>0){let e=!1;"),
    ("e=n===`sagamiIronWallCharges`?riSagamiRoll(t,r):!0;break}if(e!==2)return e||--t.specialState.ironWallCharges,{amount:0,critical:!1}}",
     "e=n===`sagamiIronWallCharges`?(riH?riSagamiPierce(t):riSagamiRoll(t,r)):!0;break}"
     "if(e!==2){if(e||--t.specialState.ironWallCharges,!riH)return{amount:0,critical:!1}}}"),
]
CORE_PATCHES += HICHU_PATCHES

# 会心・奇策のダメージの上乗せ。
# 戦報（2026-12）：特性（気勢I）4.5%・兵学（突貫Lv2）5% の山県昌景の会心で「兵刃ダメージが59.50%上昇」＝ 50 ＋ 4.5 ＋ 5。
# 元の計算は上乗せどうしを 1 −（1 − a）（1 − b）で合わせていた（59.28%）。足し算にする。
# 破竹の勢いなどの会心ダメージ（criticalDamageBonus）も、基本の150%に足す書き方（記録は「150＋上乗せ」%）なので、
# ほかの上乗せがあっても足し算になるようにする（元の計算は (1.5＋上乗せ) × (1＋破竹÷150) の掛け算）。
CRITICAL_DAMAGE_PATCHES = [
    ("x=Ih(r===`physical`?[2.5*uy(t,`突貫`),b*100]:[2.5*uy(t,`奇謀`),y*100,b*100])/100,S=v?1.5+x:1;",
     "x=(r===`physical`?2.5*uy(t,`突貫`)+b*100:2.5*uy(t,`奇謀`)+y*100+b*100)/100,S=v?1.5+x:1;"),
    ("w=C.critical&&s===`physical`?1+Math.max(0,e.specialState.criticalDamageBonus??0)/150:1;",
     "w=C.critical&&s===`physical`?1+Math.max(0,e.specialState.criticalDamageBonus??0)/100/C.criticalMultiplier:1;"),
]
CORE_PATCHES += CRITICAL_DAMAGE_PATCHES

# 2026年10月・11月の調整（公式ニュース）。11月の分は計算部分に入っていなかった（10月の分は破陣乱舞のダメージ率のほかは入っていた）。
# - 新生（織田信長）：兵力回復は大将技でなくても付く（敵軍の総兵力が初めて70%を下回った後、毎ターン行動時、回復率65%→70%）。
#   大将技は回復を最初から付け、自身の兵力が敵味方で最多でなければ回復率を統率依存にする
# - 天下御免（前田慶次）：ダメージ率 188%→208%（大将技 248%）。副将に命中すると 2ターンの間、統率を30吸収（2回まで重ねがけ）。
#   吸収する値は「30（武勇依存）」なので、ほかの戦法と同じ Rm（能力100で0、1あたり +0.0923）を足す。大将の属性吸収も同じにする
#   （元の計算は 30 のままで武勇に依存していなかった）。統率の伸び 1.28→1.66 はデータ帳の値で入っている
# - 武田之赤備（山県昌景）：発動確率 25%→30%（武勇依存の伸びは元の式のまま、基準だけ +5%）、会心時の上乗せは 25% のまま、
#   ダメージ率 138%→152%、統率低下 15% を武勇依存に（gv：ほかの戦法と同じ、能力1あたり 0.1%）、大将技 +10%→+12%
# - 鬼若子（長宗我部元親）：自軍複数（2〜3名）の連撃 50% から、自軍全体の連撃 40% に。大将技は人数の確率アップから、
#   連撃の確率を戦法装備者の統率に依存させる（gv）に変更
# - 知者楽水：被ダメージ低下 18%→22%、増える方 24%→26%（元の式 lh・sh の能力による伸びの割合はそのまま）
# - 破陣乱舞（酒井忠次、10月）：ダメージ率 251%→254%
# データ帳の値に合わせるもの（説明の直し SKILL_DESC_FIXES を参照）
# - 越後二天（柿崎景家）：回復率 116%→78%、追加のダメージ率 98%→108%
# - 帰蝶の舞（帰蝶）：偶数ターンの混乱の確率 38%→40%
# - 直諫敢行：被ダメージ低下 26%→24%（ゲームの事件の画面の説明とデータ帳で 12%→24%）。
#   元の式 Bm（知略100で26、1あたり +0.0624）を 24/26 倍にする（知略による伸びの割合はそのまま。知者楽水と同じ）
BALANCE_PATCHES = [
    ("var Bm=e=>26+.0624*(e-100);", "var Bm=e=>24+.0576*(e-100);"),
    ("if(e.trigger===`turnEnd`){if(!Tv(e.caster)||(e.caster.specialState.newLifeThresholdReached??0)>0)return!0;",
     "if(e.trigger===`turnEnd`){if((e.caster.specialState.newLifeThresholdReached??0)>0)return!0;"),
    ("return t/Math.max(1,n)<=.7&&(e.caster.specialState.newLifeThresholdReached=1,Q(e.logs,e,`新生: 敵軍総兵力が70%以下になり、以降の行動時回復を獲得`)),!0}"
     "return e.trigger===`beforeAction`&&Tv(e.caster)&&(e.caster.specialState.newLifeThresholdReached??0)>0&&t.healBySkill(e,e.caster,65,`strategy`),!0;",
     "return t/Math.max(1,n)<.7&&(e.caster.specialState.newLifeThresholdReached=1,Q(e.logs,e,`新生: 敵軍総兵力が70%を下回り、以降の行動時回復を獲得`)),!0}"
     "return e.trigger===`beforeAction`&&(Tv(e.caster)||(e.caster.specialState.newLifeThresholdReached??0)>0)&&t.healBySkill(e,e.caster,70,"
     "Tv(e.caster)&&[...e.allies,...e.enemies].some(t=>t.id!==e.caster.id&&t.hp>e.caster.hp)?`leadership`:`strategy`),!0;"),
    ("case`天下御免`:if(!e.target||(t.dealSkillDamage(e,e.target,188,`physical`),e.target.role!==`main`))return!0;"
     "if(!f_(e.target,`混乱`))t.addControl(e,e.target,`混乱`,2);else{let t=p_(e.target);Fm(e.target,t,-30),Fm(e.caster,t,30)}return!0;",
     "case`天下御免`:{if(!e.target)return!0;t.dealSkillDamage(e,e.target,Tv(e.caster)?248:208,`physical`);let n=30+Rm([X(e.caster,`val`)]);"
     "if(e.target.role!==`main`)return Ab(e.target)&&(t.addTimedModifier(e,e.target,`lea`,-n,2,2),t.addTimedModifier(e,e.caster,`lea`,n,2,2)),!0;"
     "if(!f_(e.target,`混乱`))t.addControl(e,e.target,`混乱`,2);else{let t=p_(e.target);Fm(e.target,t,-n),Fm(e.caster,t,n)}return!0}"),
    ("a=Math.min(1,r+i+(Jg(e.caster)?.1:0)),o=Zg(e,t,e.enemies);return o&&t.roll(e.rng,a)&&(t.recordActualActivation(e),t.dealSkillDamage(e,o,138,`physical`),"
     "o.specialState.takedaRedLeadershipPenaltyTurn=e.turn+1,o.specialState.takedaRedLeadershipPenaltyPercent=15,",
     "a=Math.min(1,r+.05+i+(Jg(e.caster)?.12:0)),o=Zg(e,t,e.enemies);return o&&t.roll(e.rng,a)&&(t.recordActualActivation(e),t.dealSkillDamage(e,o,152,`physical`),"
     "o.specialState.takedaRedLeadershipPenaltyTurn=e.turn+1,o.specialState.takedaRedLeadershipPenaltyPercent=gv(15,[X(e.caster,`val`)]),"),
    ("case`鬼若子`:{let n=18+Rm([X(e.caster,`lea`)]);return Qg(e,t,e.allies,t.roll(e.rng,Jg(e.caster)?.75:.5)?3:2).forEach(r=>{Tm(r,`comboChance`,50),",
     "case`鬼若子`:{let n=18+Rm([X(e.caster,`lea`)]),i=Jg(e.caster)?gv(40,[X(e.caster,`lea`)]):40;return wv(e.allies).forEach(r=>{Tm(r,`comboChance`,i),"),
    ("i=sh(r),a=lh(r),o=n>=2?i:a,s=n>=2?a:i;", "i=sh(r)*26/24,a=lh(r)*22/18,o=n>=2?i:a,s=n>=2?a:i;"),
    ("t.dealSkillDamage(e,e.target,251,`physical`),Jg(e.caster)&&t.roll(e.rng,.35))){let n=Zg(e,t,e.enemies.filter(t=>t.id!==e.target?.id));"
     "n&&t.dealSkillDamage(e,n,251,`physical`)}",
     "t.dealSkillDamage(e,e.target,254,`physical`),Jg(e.caster)&&t.roll(e.rng,.35))){let n=Zg(e,t,e.enemies.filter(t=>t.id!==e.target?.id));"
     "n&&t.dealSkillDamage(e,n,254,`physical`)}"),
    ("n&&t.healBySkill(e,e.caster,116,`bravery`)", "n&&t.healBySkill(e,e.caster,78,`bravery`)"),
    ("t.dealSkillDamage(e,n,98,`physical`)}return e.caster.specialState.echigoTwoHeavensActivations",
     "t.dealSkillDamage(e,n,108,`physical`)}return e.caster.specialState.echigoTwoHeavensActivations"),
    ("t.roll(e.rng,t_(.38,X(e.caster,`int`)))&&n.forEach(n=>t.addControl(e,n,`混乱`,1))",
     "t.roll(e.rng,t_(.4,X(e.caster,`int`)))&&n.forEach(n=>t.addControl(e,n,`混乱`,1))"),
]
CORE_PATCHES += BALANCE_PATCHES

# 実際の戦報との比べ（2.10.48）。2026-12 の戦報24戦（武田信玄の部隊と徳川家康の部隊・伊達政宗の部隊と龍造寺隆信の部隊、両軍とも高凸）を、
# 凸・Lv・兵力・兵学・戦法を同じにして300戦ずつ計算し、戦報に出る戦法ごとの発動・撃破・救援と比べた。三州総大将・伊達の粋・攻其不備・
# 風流武者・瞬息万変などは0.95〜1.05倍で合っていて、次の3つが大きくずれていた（比＝計算÷戦報、1戦あたりの合計）。
# - 風林火山（武田信玄）：ダメージ0.54倍。元の計算は1・3・5・7ターン目にだけ旗の効果を出していた（1戦に4回）。戦報では1戦に平均7.8回
#   （早く終わった戦闘を除くと8〜9回）発動していて、旗は2ターンごとに切り替わり、効果は毎ターン出る。毎ターン出す（林・林・火・火・山・山・風・風）。
#   風・山の与ダメージ上昇／被ダメージ低下は、毎ターン付け直すので1ターンにする（同じ旗の2ターンに効く。切り替わった後に残らない）。→ 1.01倍
# - 肥前の熊（龍造寺隆信）：ダメージ1.61倍、1回の発動で約1.9倍。元の計算は攻撃側を武勇＋統率、防御側を統率にしていて、統率の分がそのまま
#   上乗せされていた。説明は「ダメージ率70%、さらに統率依存」なので、普通の兵刃ダメージ（武勇と統率）にし、ダメージ率を統率で伸ばす
#   （n_：統率100を超えた1あたり +0.1%。ほかの「○○依存」と同じ）。→ 1.12倍（伸ばさないと0.81倍）
# - 三河弓兵隊：回復0.51〜0.75倍。元の計算は回復量をダメージを受けた武将の統率で決めていて、統率の低い武将はほとんど回復しなかった。
#   ほかの回復の戦法（戮力同心など）と同じく、戦法を持つ武将の統率で決める。→ 徳川家康のもの 0.84→0.99倍
# 調べたが直していないもの：自立の志は戦報の発動が1戦1.0回、計算は約1.4回（13戦で、負けた戦闘でも1.36回）。仕組みの誤りは見つからず、
# 件数が少ないので変えない。
REPORT_CHECK_PATCHES = [
    ("if(e.turn<1||e.turn%2==0)return!0;let n=((e.caster.specialState.furinInitialPhase",
     "if(e.turn<1)return!0;let n=((e.caster.specialState.furinInitialPhase"),
    ("t.addTimedModifier(e,r,`attackDamage`,n,2,1)})}else if(n===1)Nv", "t.addTimedModifier(e,r,`attackDamage`,n,1,1)})}else if(n===1)Nv"),
    ("t.addTimedModifier(e,r,`physicalDamageTaken`,-n,2,1)})}return!0}", "t.addTimedModifier(e,r,`physicalDamageTaken`,-n,1,1)})}return!0}"),
    ("t.dealSkillDamage(e,n,o,`physical`,{attackStats:[`val`,`lea`],defenseStats:[`lea`],coefficient:.9})",
     "t.dealSkillDamage(e,n,n_(o,t.statOf(e.caster,`lea`)),`physical`)"),
    ("return t.roll(e.rng,r)&&t.healBySkill({...e,caster:n},n,65,`leadership`),!0}", "return t.roll(e.rng,r)&&t.healBySkill(e,n,65,`leadership`),!0}"),
]
CORE_PATCHES += REPORT_CHECK_PATCHES

# 実際の戦報との比べ・その2（2.10.49）。2026-12 の戦報29戦（前田利家・柴田勝家・まつの部隊、立花誾千代・北条氏康・立花道雪の部隊、
# 豊臣秀吉・ねねの部隊 対 伊達政宗の部隊）を、凸・Lv・兵力・兵学・戦法・戦法Lvを同じにして300戦ずつ計算して比べた。
#
# (1) データ帳から足した戦法のうち、能動と指揮の6つは説明だけ登録されていて、戦闘の処理がなかった
#     （能動は「発動」だけ出て効果なし、指揮は発動もしない。突撃はデータの数値で動いていた）。説明どおりに足す。
# - 武者の覚え：敵軍全体に潰走（2ターン・108%）。すでに潰走なら代わりに兵刃140%。
#   前田利家の部隊（11戦）で、戦報は1戦平均5,400・計算0 → 1.09倍。勝ち数は実戦7に対し4.1 → 6.7。
# - 戦々恐々：敵軍単体に兵刃166%と計略166%、速度-20（2ターン）。戦報は1戦1,450〜7,268（4戦）。
# - 雨夜手拍子（小早川秀包）：敵軍2名に兵刃110%。2ターンの間、固有戦法以外の能動戦法の与ダメージ+35%（武勇依存）。
#   大将技：その2ターンに固有以外の能動戦法が発動すると自身を回復（40%・武勇）。発動後1ターン再発動不可。
#   固有以外の能動だけに効く与ダメージ上昇がなかったので nonUniqueActiveDamageBonus を足す。
# - 種子島銃（種子島時堯）：大将（自身以外）のクールタイム付き固有戦法の発動率+15%（知略依存。松柏之操と同じ Lm）を、次にその戦法が
#   発動するまで。その発動のとき、自身が敵軍2名に計略152%。発動後1ターン再発動不可。発動率は専用の tanegashimaUniqueBonus で足す
#   （ほかの戦法の uniqueActivationRateBonus と期限が混ざらないように）。
# - 三階菅笠（佐々成政）：毎ターンの始め（2ターン目から）に、自身と武勇の最も高い友軍それぞれについて、前のターンに受けたダメージの
#   合計が最大兵力の20%以上なら35%（両者の武勇の平均に依存）でその武将を回復（146%・武勇）、そうでなければ35%で敵軍単体に兵刃160%。
#   大将技：発動のたびに1ターン武勇+8（武勇依存・2回まで）。前のターンに受けたダメージは lx（兵力を減らす処理）で武将ごとに数える。
#   説明は「それぞれが行動する前」だが、ターンの始めにまとめて判定する（前のターンの値を見るので結果は同じ）。
# - 南予の知将（土居清良）：3ターン目の終わりまで両軍全体の兵刃ダメージ-30%（知略依存。全員の兵刃被ダメージを下げて表す）。
#   友軍（自身以外）の通常攻撃の後、35%（知略依存）で敵軍単体に計略112%。
#
# (2) 前回の比べで仕組みがずれていたもの
# - 乱世の華：兵刃・計略とも、攻撃側の能力を2つ足して（武勇＋統率、知略＋速度）防御側の1つと比べていて、ダメージが1.28倍。
#   説明の「武勇と統率に依存」は普通の兵刃ダメージ（武勇と統率で決まる）のことなので、普通の兵刃・計略ダメージにする。→ 0.96倍
# - 啄木鳥：兵刃の部分が同じく武勇＋速度を足していた。普通の兵刃ダメージにする（1回あたり約1.1倍。残りは発動回数で戦況次第）。
# - 百術千慮：元の計算は発動に成功するたびに発動率を上げていたが、説明は「回復確率が5%上昇（最大3回）」。回復確率を上げる。
#   （運籌決勝は発動率のまま）
DATABOOK_SKILL_PATCHES = [
    ("case`千軍辟易`:",
     "case`武者の覚え`:return wv(e.enemies).forEach(n=>{d_(n,`潰走`)?t.dealSkillDamage(e,n,140,`physical`):u_(e,n,`潰走`,108,2,`physical`)}),!0;"
     "case`戦々恐々`:{let n=Zg(e,t,e.enemies);return n&&(t.dealSkillDamage(e,n,166,`physical`),n.hp>0&&t.dealSkillDamage(e,n,166,`strategy`),"
     "n.hp>0&&t.addTimedModifier(e,n,`spd`,-20*t.skillLevelEffectMultiplier(e.skill),2)),!0}"
     "case`雨夜手拍子`:{if(e.trigger===`ownSkillActivated`)return(e.caster.specialState.amayoHealUntil??0)>=e.turn&&(e.caster.specialState.currentActivatedSkillActive??0)>0"
     "&&(e.caster.specialState.currentActivatedSkillUnique??0)<=0&&t.healBySkill(e,e.caster,40,`bravery`),!0;"
     "Qg(e,t,e.enemies,2).forEach(n=>t.dealSkillDamage(e,n,110,`physical`));let n=r_(e.turn,2);"
     "return e.caster.specialState.nonUniqueActiveDamageBonus=n_(35*t.skillLevelEffectMultiplier(e.skill),X(e.caster,`val`)),"
     "e.caster.specialState.nonUniqueActiveDamageBonusUntil=n,Jg(e.caster)&&(e.caster.specialState.amayoHealUntil=n),!0}"
     "case`種子島銃`:{let n=e.allies.find(e=>e.role===`main`);if(e.trigger===`allySkillActivated`){let r=e.eventSubject;"
     "if(!r||!n||r.id!==n.id||(e.caster.specialState.tanegashimaCharge??0)<=0||(r.specialState.currentActivatedSkillUnique??0)<=0)return!0;"
     "return e.caster.specialState.tanegashimaCharge=0,r.specialState.tanegashimaUniqueBonus=0,Qg(e,t,e.enemies,2).forEach(n=>t.dealSkillDamage(e,n,152,`strategy`)),!0}"
     "if(!n||n.hp<=0||n.id===e.caster.id)return!0;let r=n.skills.find(e=>Px(e)&&[`能動`,`突撃`].includes(A_(e)));"
     "if(!r||!(k_(r)>0||/再発動不可|クールタイム/.test(yv(r))))return Q(e.logs,e,`種子島銃: 大将にクールタイム付きの固有戦法がない`),!0;"
     "let i=15*t.skillLevelEffectMultiplier(e.skill)+Lm([X(e.caster,`int`)]);return n.specialState.tanegashimaUniqueBonus=i,e.caster.specialState.tanegashimaCharge=1,"
     "Q(e.logs,e,`種子島銃: ${n.name}の「${r.name_jp||r.name}」発動率+${i.toFixed(2)}%`),!0}"
     "case`三階菅笠`:{if(e.trigger!==`turnStart`||e.turn<2)return!0;let n=e.allies.filter(t=>t.hp>0&&t.id!==e.caster.id).sort((e,t)=>X(t,`val`)-X(e,`val`))[0],"
     "r=(X(e.caster,`val`)+(n?X(n,`val`):0))/(n?2:1),i=hv(.35*skLvFactor(e.skill,.35,!1),[r]);[e.caster,...n?[n]:[]].forEach(n=>{if(e.caster.hp<=0||n.hp<=0)return;"
     "let r=n.specialState,a=r.riDmgTurn===e.turn-1?r.riDmgAmt??0:r.riDmgPrevTurn===e.turn-1?r.riDmgPrev??0:0;if(!t.roll(e.rng,i))return;t.recordActualActivation(e);"
     "if(a>=n.maxHp*.2)t.healBySkill(e,n,146,`bravery`);else{let n=Zg(e,t,e.enemies);n&&t.dealSkillDamage(e,n,160,`physical`)}"
     "Jg(e.caster)&&t.addTimedModifier(e,e.caster,`val`,n_(8*t.skillLevelEffectMultiplier(e.skill),X(e.caster,`val`)),1,2)});return!0}"
     "case`南予の知将`:{if(e.trigger===`preparationTurn`){let n=n_(30*t.skillLevelEffectMultiplier(e.skill),X(e.caster,`int`));"
     "return[...e.allies,...e.enemies].forEach(r=>t.addTimedModifier(e,r,`physicalDamageTaken`,-n,3,1)),Q(e.logs,e,`南予の知将: 3ターン目終了まで両軍の兵刃ダメージ-${n.toFixed(2)}%`),!0}"
     "if(e.trigger!==`allyNormalAttack`||!t.roll(e.rng,t_(.35*skLvFactor(e.skill,.35,!1),X(e.caster,`int`))))return!0;"
     "t.recordActualActivation(e);let n=Zg(e,t,e.enemies);return n&&t.dealSkillDamage(e,n,112,`strategy`),!0}"
     "case`千軍辟易`:"),
    ("var P_=[`千成瓢箪`,", "var P_=[`武者の覚え`,`戦々恐々`,`雨夜手拍子`,`種子島銃`,`三階菅笠`,`南予の知将`,`千成瓢箪`,"),
    ("var x_={三方挟撃:",
     "var x_={三階菅笠:Z({type:`指揮`,triggers:[`turnStart`],replaceStructuredTriggers:!0,followUpTriggers:[`turnStart`]}),"
     "南予の知将:Z({type:`指揮`,triggers:[`preparationTurn`,`allyNormalAttack`],replaceStructuredTriggers:!0,followUpTriggers:[`allyNormalAttack`]}),"
     "種子島銃:Z({type:`能動`,triggers:[`beforeAction`,`allySkillActivated`],replaceStructuredTriggers:!0,followUpTriggers:[`allySkillActivated`]}),"
     "雨夜手拍子:Z({type:`能動`,triggers:[`beforeAction`,`ownSkillActivated`],replaceStructuredTriggers:!0,followUpTriggers:[`ownSkillActivated`]}),三方挟撃:"),
    ("var Hg=new Set([`同気連枝`]);", "var Hg=new Set([`同気連枝`,`南予の知将`]);"),
    ("var Wg=new Set([`松柏之操`]);", "var Wg=new Set([`松柏之操`,`種子島銃`]);"),
    ("var Kg=new Set([`槍の又左`,", "var Kg=new Set([`雨夜手拍子`,`槍の又左`,"),
    ("var O_=new Set([`三楽犬`,", "var O_=new Set([`雨夜手拍子`,`種子島銃`,`三楽犬`,"),
    ("var lx=(e,t,n)=>{let r=Math.min(e.hp,Math.max(0,Math.round(t)));e.hp-=r;",
     "var lx=(e,t,n)=>{let r=Math.min(e.hp,Math.max(0,Math.round(t)));e.hp-=r;"
     "{let q=e.specialState,w=q.bingxueCurrentTurn??0;q.riDmgTurn===w?q.riDmgAmt=(q.riDmgAmt??0)+r:(q.riDmgPrevTurn=q.riDmgTurn,q.riDmgPrev=q.riDmgAmt,q.riDmgTurn=w,q.riDmgAmt=r)}"),
    ("_===`能動`&&n&&Px(n)&&(e.specialState.uniqueActiveDamageBonusUntil??0)>=c&&y.push(Math.max(0,e.specialState.uniqueActiveDamageBonus??0)),",
     "_===`能動`&&n&&Px(n)&&(e.specialState.uniqueActiveDamageBonusUntil??0)>=c&&y.push(Math.max(0,e.specialState.uniqueActiveDamageBonus??0)),"
     "_===`能動`&&n&&!Px(n)&&(e.specialState.nonUniqueActiveDamageBonusUntil??0)>=c&&y.push(Math.max(0,e.specialState.nonUniqueActiveDamageBonus??0)),"),
    ("g=a&&(e.specialState.uniqueActivationRateBonusUntil??0)>=n?(e.specialState.uniqueActivationRateBonus??0)/100:0",
     "g=(a&&(e.specialState.uniqueActivationRateBonusUntil??0)>=n?(e.specialState.uniqueActivationRateBonus??0)/100:0)+(a?(e.specialState.tanegashimaUniqueBonus??0)/100:0)"),
    # (2)
    ("t.dealSkillDamage(e,r,158,`physical`,{attackStats:[`val`,`lea`],defenseStats:[`lea`]});let n=t.statOf(e.caster,`int`)+t.statOf(e.caster,`spd`);"
     "return t.dealSkillDamage(e,r,Ym(n),`strategy`,{attackStats:[`int`,`spd`],defenseStats:[`int`]}),!0}",
     "t.dealSkillDamage(e,r,158,`physical`);return t.dealSkillDamage(e,r,158,`strategy`),!0}"),
    ("t.dealSkillDamage({...e,caster:r},n,160,`physical`,{attackStats:[`val`,`spd`],defenseStats:[`lea`],coefficient:.9})",
     "t.dealSkillDamage({...e,caster:r},n,160,`physical`)"),
    ("let o=t.varNumber(e.skill,`self_heal_chance`,.5);o>0&&t.roll(e.rng,o)",
     "let o=t.varNumber(e.skill,`self_heal_chance`,.5)+(n===`百術千慮`?.05*Math.min(3,e.caster.specialState.unchuKesshoActivationStacks??0):0);o>0&&t.roll(e.rng,o)"),
    ("p=r===`百術千慮`||r===`運籌決勝`?Math.min(15,", "p=r===`運籌決勝`?Math.min(15,"),
    ("Q(e.logs,e,`${n}: 発動率が${i.toFixed(2)}%上昇", "Q(e.logs,e,`${n}: ${n===`百術千慮`?`回復確率`:`発動率`}が${i.toFixed(2)}%上昇"),
]
CORE_PATCHES += DATABOOK_SKILL_PATCHES

# 実際の戦報との比べ・その3（2.10.50）
# - 槍の又左：ゲーム内戦報（前田利家が大将）では、強化された通常攻撃は「対象に通常攻撃ダメージが70.00%増加」で本願寺顕如に652、
#   続けて「槍の又左」のダメージとして、攻撃した相手以外の2人（三好実休751・鈴木佐大夫682）に通常攻撃と同じくらいのダメージが出る。
#   元の計算は、通常攻撃（増加なし）の後に敵全体（攻撃した相手も含む3人）へダメージ率70%（大将でないと50%）を足していて、
#   戦報（11戦）の0.60〜0.74倍だった。通常攻撃の与ダメージを+70%（50%）にし、攻撃した相手以外へダメージ率170%（150%）を出す。
# - 野の虎：「自身の通常攻撃が計略ダメージになる」と大将技（通常攻撃のダメージ率+15%・知略依存）がなかった（データの追加ダメージだけ）。
#   薩摩鉄砲兵と同じ計略の通常攻撃（satsumaStrategyNormalRate と同じ道）で、ダメージ率100%（大将は+15%を知略で伸ばす）にする。
#   ゲームの戦報は計略にした通常攻撃を野の虎の撃破に数えている（長宗我部国親：戦報16,076に対し、計算の野の虎は追加ダメージだけで4,151）ので、
#   ログと戦法ごとの集計の名前を「野の虎」にする（strategyNormalSource。薩摩鉄砲兵は今までどおり）。
#   また、データの数値だけで動いていた通常攻撃後の計略ダメージ（228%）が、敵ではなく自軍（自身）に当たっていた
#   （戦報1件の比べで、計算の野の虎の撃破4,151はすべて自身へのダメージだった）。専用の処理で敵軍2名に当てる。
# - 即断即決：「強化効果を2個解除」と「50%の確率でもう1回」がなかった（データのダメージだけ）。説明どおりにする。50%は戦法Lvで変わらない。
REPORT_CHECK_3_PATCHES = [
    ("return(e.caster.specialState.matazaEnhancedNormal??0)<=0||(e.caster.specialState.matazaEnhancedNormal=0,qg(e.enemies).forEach(n=>t.dealSkillDamage(e,n,Jg(e.caster)?70:50,`physical`))),!0;",
     "return(e.caster.specialState.matazaEnhancedNormal??0)<=0||(e.caster.specialState.matazaEnhancedNormal=0,qg(e.enemies).filter(n=>n.id!==e.target?.id).forEach(n=>t.dealSkillDamage(e,n,Jg(e.caster)?170:150,`physical`))),!0;"),
    ("l&&y.push(Math.max(0,e.specialState.normalAttackDamageBonus??0));",
     "l&&y.push(Math.max(0,e.specialState.normalAttackDamageBonus??0));l&&(e.specialState.matazaEnhancedNormal??0)>0&&y.push(Jg(e)?70:50);"),
    ("S=n.specialState.satsumaStrategyNormalRate??0,", "S=(n.specialState.satsumaStrategyNormalRate??0)||riNonoToraRate(n),"),
    ("effect:S>0?`薩摩鉄砲兵`:`通常攻撃`,", "effect:S>0?n.specialState.strategyNormalSource??`薩摩鉄砲兵`:`通常攻撃`,"),
    ("dx(n,S>0?`薩摩鉄砲兵`:`通常攻撃`,e,d,b)", "dx(n,S>0?n.specialState.strategyNormalSource??`薩摩鉄砲兵`:`通常攻撃`,e,d,b)"),
    ("_=S>0?{id:`troop:satsuma-strategy-normal`,name:`薩摩鉄砲兵`,name_jp:`薩摩鉄砲兵`,", "_=S>0?{id:`troop:satsuma-strategy-normal`,name:n.specialState.strategyNormalSource??`薩摩鉄砲兵`,name_jp:n.specialState.strategyNormalSource??`薩摩鉄砲兵`,"),
    ("var zv=(e,t,n)=>{",
     "var riNonoToraRate=e=>{let t=e.skills.find(e=>Fx(e)===`野の虎`);return t?(e.specialState.strategyNormalSource=`野の虎`,100+(Jg(e)?n_(15*yx(t),Yb(e,`int`)):0)):0};\nvar zv=(e,t,n)=>{"),
    ("case`武者の覚え`:",
     "case`野の虎`:return Qg(e,t,e.enemies,2).forEach(n=>t.dealSkillDamage(e,n,228,`strategy`)),!0;case`即断即決`:{let n=()=>{let n=Zg(e,t,e.enemies);n&&(zv(e,n,2),t.dealSkillDamage(e,n,206,`strategy`))};return n(),e.rng()<.5&&n(),!0}case`武者の覚え`:"),
    ("var P_=[`武者の覚え`,", "var P_=[`野の虎`,`即断即決`,`武者の覚え`,"),
]
CORE_PATCHES += REPORT_CHECK_3_PATCHES

# 戮力同心（2.10.51）：ゲーム内戦報では、装備した武将の行動開始時（準備期間）に「戮力同心-予備」が発動して回復する。
# 元の計算はターンの始めに発動していたので、自身の行動の前（beforeAction）にする。
# 1回の回復量は戦報（統率448・兵力約4,570で637・658・707）と計算（635〜699）で合っている。
# 戦報との合計の比べ（1.47倍）はほとんど変わらない（1.46倍）。
# 2026-12 の戦報（馬場信春2人、統率455と388）：1回の回復量は、統率388のほうは計算と1%以内で合う
#   （兵力5,938→622・6,463→632・3,909→572、計算 616・626・567）。統率455のほうは計算の約1.09倍（兵力9,886→797、計算733）で、
#   利用者の確認では、統率は戦闘中ずっと455で、仁愛もない。差の理由はまだ分からない（受ける側の恩顧などかもしれない）。
# 発動は、見せてもらった行動（1・3〜8ターン目、2人で12回）のすべてで出ていた。計算は 34%＋（統率−100）×0.1%（統率455で70%、388で63%）で、
#   模擬戦で武田信玄・馬場信春・山本勘助どうしを15戦すると、馬場信春の行動239回で154回（64%）。
#   利用者の確認：ゲームでも確率で、発動しないこともある。発動率は変えない。
RIKURYOKU_TIMING_PATCHES = [
    ("戮力同心:Z({type:`指揮`,triggers:[`turnStart`],replaceStructuredTriggers:!0,followUpTriggers:[`turnStart`]})",
     "戮力同心:Z({type:`指揮`,triggers:[`beforeAction`],replaceStructuredTriggers:!0,followUpTriggers:[`beforeAction`]})"),
]
CORE_PATCHES += RIKURYOKU_TIMING_PATCHES

# 剛猛（通常攻撃を受ける確率が上昇）の重み（2.10.52）：元の計算は Ⅰ/Ⅱ/Ⅲ で 1.1/1.2/1.3 倍。値の出どころは分からず、戦報でも確かめていない。
# 実際の戦報では、本多忠勝（剛猛Ⅱ）の古今独歩（通常攻撃を受けると反撃）と馬場信春（剛猛Ⅲ）の鬼美濃（ダメージを受けると回復）が
# 計算より多く発動していた。Ⅱ/Ⅲ を 1.3/1.5 倍にする（Ⅰ はそのまま）。戦報53戦との比べでは、古今独歩 0.73→0.76倍、鬼美濃の回復 0.96→0.99倍、
# 勝敗のずれは変わらない（0.292→0.293、0.206→0.205）。1.5/2/2.5 倍まで強めると、離反と鬼美濃の回復が多すぎるようになった（1.34倍・1.18倍）。
GOMOU_WEIGHT_PATCHES = [
    ("var og=e=>{let t={剛猛I:1.1,剛猛II:1.2,剛猛III:1.3,", "var og=e=>{let t={剛猛I:1.1,剛猛II:1.3,剛猛III:1.5,"),
]
CORE_PATCHES += GOMOU_WEIGHT_PATCHES

# 竜騎兵（2.10.55）：ゲームの戦法の説明と戦報に合わせる。
# - 行動の始め（準備期間）は、弾があれば撃つ判定（70%・速度依存）だけ、なければ装填（1発。25%・武勇と速度依存で2発）だけをする。
#   戦報（立花誾千代）では、撃って残り0発になった行動では装填せず、次の行動で装填していた。撃つ判定に外れたときも装填しない。
#   元の計算は、撃って0発になると同じ行動の中ですぐ装填していたので、撃つ回数が多すぎた
#   （伊達政宗の装填がない部隊で、8ターンの戦闘の1行動あたり 0.83発。戦報は 0.58発、直したあとは 0.59発）。
# - 伊達政宗が装備しているときの行動後の装填（40%・武勇と知略依存）は、上とは別に今までどおり。
# - 麻痺・威圧の武将も、行動の始めの撃つ・装填はする（そのあとに麻痺・威圧の判定）。麻痺はユーザーの確認（2026-12）、
#   威圧は戦報（三好実休：竜騎兵で2発装填 →「鬼十河」の威圧 → 行動不能）。元の計算は、麻痺・威圧で動けないと竜騎兵も止まっていた。
#   動けなかったときの行動後の装填（伊達政宗の装備効果）は、戦報でも出ていない（真田昌幸・三好実休）ので、今までどおりしない。
DRAGOON_PATCHES = [
    ("let r=e.caster.specialState[n]??0,i=Ch(t.statOf(e.caster,`spd`));if(r>0&&t.roll(e.rng,i)){",
     "let r=e.caster.specialState[n]??0,riHad=r>0,i=Ch(t.statOf(e.caster,`spd`));if(r>0&&t.roll(e.rng,i)){"),
    ("u&&t.dealSkillDamage(e,u,c,s)}if(r<=0){let i=Sh(", "u&&t.dealSkillDamage(e,u,c,s)}if(!riHad){let i=Sh("),
    ("let u=zS(n,r);if(u){",
     "let riDrg=Bb(n,`威圧`)||Bb(n,`麻痺`)?[...n.skills,...Jx(s).filter(e=>!n.skills.some(t=>Nx(t,e)))].filter(e=>[`竜騎兵`,`龍騎兵`].includes(Fx(e))).slice(0,1):[];"
     "if(riDrg.length&&(Vx(n,riDrg,`beforeAction`,l,s,c,e,d,r,f,i,m),Jb(a,o)))break;let u=zS(n,r);if(u){"),
    ("Vx(n,[...n.skills,...y].filter(e=>!p.has(gb(e))),`beforeAction`,",
     "Vx(n,[...n.skills,...y].filter(e=>!p.has(gb(e))&&!riDrg.some(t=>Nx(t,e))),`beforeAction`,"),
]
CORE_PATCHES += DRAGOON_PATCHES

# 独眼竜（2.10.59）：ゲームの戦報では、毎ターンの行動の始め（準備期間）に「独眼竜-予備」が発動し、
# 「計略与ダメージが14.36%（15.43%）増加」「兵刃与ダメージが14.36%（15.43%）増加」のように、上昇量をそのまま出す（効果は1ターン）。
# 元の計算は、前のターンの値との差だけを出していたので、2ターン目からは「0.01%低下（114.84%）」のようになり、効果が下がったように見えた。
# 計算（毎ターンその時の武勇と知略で上昇量を決め、前のターンの分と置き換える）はそのまま。戦報の出し方だけを変える。
# 差が20%を超えて効果がないときは、戦報には何も出さない。
DOKUGANRYU_LOG_PATCHES = [
    ("Kh(t,e).forEach(e=>r.log(t,`独眼竜`,e))}",
     "(()=>{let b=t.specialState.oneEyedDragonDamageBonus,w=Wh(t);b>=.005&&(r.log(t,`独眼竜`,`${t.name}の計略与ダメージが${b.toFixed(2)}%増加（${w.strategyDamageDealt.toFixed(2)}%）`),"
     "r.log(t,`独眼竜`,`${t.name}の兵刃与ダメージが${b.toFixed(2)}%増加（${w.attackDamage.toFixed(2)}%）`))})()}"),
]
CORE_PATCHES += DOKUGANRYU_LOG_PATCHES

# 兵学をゲームの説明に合わせる（2.10.61）。ゲームの兵学の説明（2026-12、真戦編年史の兵学一覧で確認）と比べて、元の計算が違っていたもの。
# - 警戒・練磨：「このターンに固有突撃戦法（固有能動戦法）が発動しなかった場合」。元の計算は固有以外の突撃・能動戦法でも
#   「発動した」として効果を止めていた。固有の戦法が発動したときだけ止める（yy に固有かどうかを渡す）。
# - 先陣誘導：「3ターン目まで、通常攻撃を受ける確率が上昇」。陽動の策：「戦闘4ターン目から、戦法の対象に選ばれる確率が上昇」。
#   元の計算はどちらも戦闘中ずっと 1.2倍だった。ターンで区切る（1.2倍はそのまま。ゲームの説明に値はない）。
# - 手当の心得：「戦法で兵力が最も低い自軍単体を回復した時」。元の計算はどの味方を回復しても効いていた。
#   回復する前の兵力が、生きている自軍でいちばん低い武将を回復したときだけにする（Ny に回復量を渡して、回復前の兵力で比べる）。
# - 七転八起：「固有の準備戦法が中断された時、70%の確率で次の発動時に準備ターンを1ターン省略」。元の計算は、固有の準備戦法の
#   発動判定に外れたときに付けていた。無策などで準備を中断されたとき（Gb）に付け、発動判定の外れでは付けない。
# - 当意即妙：「毎ターン初回の発動後、そのターン中の発動確率が半減」。元の計算は1ターン2回までだった。回数の上限をなくす（2回目からは25%）。
# 値（%）は、ほかの兵学も含めてゲームの説明と同じだった。臨機応変の先攻（説明は1ターン）は、ほかの戦法の「先攻1ターン」と同じ持ち方なのでそのまま。
BINGXUE_GAME_PATCHES = [
    ("var yy=(e,t)=>{t===`能動`&&(e.specialState.bingxueActiveUsedThisAction=1),t===`突撃`&&(e.specialState.bingxueAssaultUsedThisAction=1)}",
     "var yy=(e,t,u)=>{u&&t===`能動`&&(e.specialState.bingxueActiveUsedThisAction=1),u&&t===`突撃`&&(e.specialState.bingxueAssaultUsedThisAction=1)}"),
    ("g||yy(n,h);", "g||yy(n,h,Px(e));"),
    ("yy(e,A_(t.skill)),", "yy(e,A_(t.skill),Px(t.skill)),"),
    ("var Ey=(e,t,n)=>t===`normal`&&dy(e,`先陣誘導`)||t===`skill`&&dy(e,`陽動の策`)?1.2:1",
     "var Ey=(e,t,n)=>t===`normal`&&dy(e,`先陣誘導`)&&(e.specialState.bingxueCurrentTurn??0)<=3||t===`skill`&&dy(e,`陽動の策`)&&(e.specialState.bingxueCurrentTurn??0)>=4?1.2:1"),
    ("var Ny=(e,t,n,r,i,a=!0)=>{dy(e,`手当の心得`)&&a&&ly(",
     "var Ny=(e,t,n,r,i,a=!0,riAmt=0)=>{dy(e,`手当の心得`)&&a&&jb(n).every(e=>e.id===t.id||e.hp>=t.hp-riAmt)&&ly("),
    (",Ny(e.caster,t,e.allies,e.turn,yS(e.allies,e.enemies,e.turn,e.logs,e.rng,e.stats,e.turnStat,e.controlStats),o)",
     ",Ny(e.caster,t,e.allies,e.turn,yS(e.allies,e.enemies,e.turn,e.logs,e.rng,e.stats,e.turnStat,e.controlStats),o,s)"),
    ("Ny(e,t,n,o,yS(n,r,o,s,c,l,u,d),h)", "Ny(e,t,n,o,yS(n,r,o,s,c,l,u,d),h,_)"),
    ("var _y=(e,t,n,r)=>{n&&r&&t===`能動`&&dy(e,`七転八起`)&&(e.specialState.bingxueSevenFallsPending=1)};",
     "var _y=(e,t,n,r)=>{};"),
    ("var Gb=(e,t,n,r)=>{r!==$&&",
     "var Gb=(e,t,n,r)=>{dy(e,`七転八起`)&&t.some(e=>Px(e.skill)&&Cv(e.skill)>0)&&(e.specialState.bingxueSevenFallsPending=1),r!==$&&"),
    ("o<2&&ry(r,o===0?.5:.25)", "ry(r,o===0?.5:.25)"),
]
CORE_PATCHES += BINGXUE_GAME_PATCHES

# 心攻（2.10.61）：計略ダメージで兵力を回復する状態は、ゲームでは「心攻」（離反の計略版）。元の計算の一部の戦報の表示と
# 日本語の説明に「攻心」と書かれていたので、「心攻」にそろえる（中国語の説明の「攻心」はそのまま）。
SHINKOU_TERM_PATCHES = [
    ("Iv(e,r,`攻心`", "Iv(e,r,`心攻`"),
    ("Iv(e,n,`攻心`", "Iv(e,n,`心攻`"),
    ("Iv(e,t,`攻心`", "Iv(e,t,`心攻`"),
    ("Iv(e,e.caster,`攻心`", "Iv(e,e.caster,`心攻`"),
    ("の攻心が", "の心攻が"),
    ("{status:攻心}を付与", "{status:心攻}を付与"),
    ("確率で攻心を獲得", "確率で心攻を獲得"),
]
CORE_PATCHES += SHINKOU_TERM_PATCHES

# 海道一（2.10.63）：射撃のあと「自身の統率が6%低下し、低下した数値と同じだけ武勇と知略がそれぞれ上昇（最大8回）」。
# 計算は元からしていた（kaidoStatStacks、その時の統率の6%）が、戦報に何も出なかったので、上がったかどうかが見えなかった。
# 計算はそのままで、統率の低下と武勇・知略の上昇を戦報に出す（括弧は変化後の値と回数）。
KAIDO_LOG_PATCHES = [
    ("e.caster.specialState[i]=a+1,Fm(e.caster,`lea`,-t),Fm(e.caster,`val`,t),Fm(e.caster,`int`,t)}return!0}",
     "e.caster.specialState[i]=a+1,Fm(e.caster,`lea`,-t),Fm(e.caster,`val`,t),Fm(e.caster,`int`,t),"
     "Q(e.logs,e,`${e.caster.name}の統率が${t.toFixed(2)}低下（${X(e.caster,`lea`).toFixed(2)}）`),"
     "Q(e.logs,e,`${e.caster.name}の武勇と知略が${t.toFixed(2)}上昇（武勇${X(e.caster,`val`).toFixed(2)}・知略${X(e.caster,`int`).toFixed(2)}、${a+1}/8回）`)}return!0}"),
]
CORE_PATCHES += KAIDO_LOG_PATCHES

# 標準テンプレの直し（stat_focus：ポイントの振り先）。
# - s5-codomo-001（黒田官兵衛・豊臣秀吉・ねね）：記事の条件は「統率自軍No.1豊臣秀吉」（黒田官兵衛の玄謀で秀吉の大将技を有効にする）。
#   ねねが「統率＋魅力」振りだと、ねねの統率（202）が秀吉（180）より高く、玄謀がねねに付いていた。ねねは魅力振りにする（統率152）。
# - s5-codomo-065・066（伊達晴宗・成田甲斐／福島正則・柴田勝家）：記事の条件は「武勇No.1は成田甲斐（福島正則）に調整」。
#   柴田勝家が武勇振りだと武勇308で、成田甲斐（264）・福島正則（306）より高い。柴田勝家は統率と武勇に半分ずつ振る（武勇258）。
TEMPLATE_FOCUS_FIXES = [
    ("s5-codomo-001", "c62", "統率＋魅力", "魅力"),
    ("s5-codomo-065", "c3", "武勇", "統率＋武"),
    ("s5-codomo-066", "c3", "武勇", "統率＋武"),
]
for tid, cid, old, new in TEMPLATE_FOCUS_FIXES:
    hits = [m for t in ri_templates if t["id"] == tid for m in t["members"] if m["commander_id"] == cid]
    assert len(hits) == 1 and hits[0]["stat_focus"] == old, f"template fix target not found: {tid} {cid}"
    hits[0]["stat_focus"] = new

# 標準テンプレの行動順。計算部分は「行動順 A→B→C」（3人とも名前がある並び）だけを読み、前の武将の速度を
# 次の武将より1だけ上になるように振る。記事の「〇〇最速」は読めないので、振り方のままだと最速にならない編成に並びを足す。
# - s5-codomo-032：北条氏康最速（そのままだと北条綱成204・立花道雪170・北条氏康150）
# - s5-codomo-058：吉岡妙林自軍最速（そのままだと伊達政宗117・吉岡妙林114。速度に4振れば最速）
TEMPLATE_ORDER_FIXES = [
    ("s5-codomo-032", "北条氏康最速", "行動順 北条氏康→北条綱成→立花道雪"),
    ("s5-codomo-058", "吉岡妙林自軍最速", "行動順 吉岡妙林→伊達政宗→三好実休"),
]
for tid, must, order in TEMPLATE_ORDER_FIXES:
    hits = [t for t in ri_templates if t["id"] == tid]
    assert len(hits) == 1 and must in hits[0]["comment"] and "行動順" not in hits[0]["comment"], f"template order fix target not found: {tid}"
    hits[0]["comment"] = f"{hits[0]['comment']} {order}"

# 標準テンプレの兵種の名前。記事（S4・S5 とも）は騎兵を「騎馬」と書くが、計算部分の兵種（za）は「騎兵」しか読めず、
# 騎兵の編成は兵種なし（兵種相性・兵種Lv・騎兵の兵種戦法なし）で戦っていた（2.10.31 まで。S5 では134編成のうち43編成）。
TEMPLATE_TROOP_NAMES = {"騎馬": "騎兵"}
for t in ri_templates + std_templates:
    t["troop_types"] = [TEMPLATE_TROOP_NAMES.get(x, x) for x in t.get("troop_types") or []]
    unknown = [x for x in t["troop_types"] if x not in ("足軽", "弓兵", "騎兵", "鉄砲", "器械")]
    assert not unknown, f"テンプレの兵種が読めない: {t['id']} {unknown}"

# 標準テンプレ（元の計算に入っていた105編成。2.10.34 から、環境テンプレとは別の一覧で出す）。
# 2.10.30 まで出していたものと同じにする（下の直しのほかは source のまま。Tier は元の Tier のまま）。
# 兵種の名前（騎馬→騎兵）は上で直している（2.10.30 までは騎兵の編成が兵種なしで戦っていた。S4 では105編成のうち33編成）。
# リーグ戦・Tier測定には使わないので、リーグ戦の key にも入れない。
# - s4-codomo-001（黒田官兵衛・豊臣秀吉・ねね）：記事の条件は「統率自軍No.1豊臣秀吉」（黒田官兵衛の玄謀で秀吉の大将技を有効にする）。
#   ねねが「統率＋魅力」振りだと、ねねの統率（202）が秀吉（180）より高く、玄謀がねねに付いていた。ねねは魅力振りにする（2.10.27 から）。
STD_TEMPLATE_FOCUS_FIXES = [
    ("s4-codomo-001", "c62", "統率＋魅力", "魅力"),
]
for tid, cid, old, new in STD_TEMPLATE_FOCUS_FIXES:
    hits = [m for t in std_templates if t["id"] == tid for m in t["members"] if m["commander_id"] == cid]
    assert len(hits) == 1 and hits[0]["stat_focus"] == old, f"template fix target not found: {tid} {cid}"
    hits[0]["stat_focus"] = new
assert not {t["id"] for t in std_templates} & {t["id"] for t in ri_templates}, "標準テンプレと環境テンプレの id が重なっている"

# 戦法Lv：元の計算で戦法Lvが効くのは、ダメージ率・回復率だけ（yx：Lv1＝Lv10の半分）だった。
# 能力の増減・確率・持続ダメージのダメージ率・発動率は、戦法Lvに関係なく Lv10 の値で計算していた
# （例：土地守備軍の弓調馬服を Lv4 にしても、武勇−100・双方減少の確率20%）。
# 戦法の説明にある「50→100」のような幅（Lv1→Lv10）を使って、渡された戦法Lvの値に直す。
# - 能力の増減（addTimedModifier と、ずっと続く増減）・持続ダメージのダメージ率：
#   値が説明の幅の右の値と同じなら、その幅で直す（Lv4 なら 50＋(100−50)×3/9＝66.67）。
#   同じ値がない（能力に依存して計算した値など）ときは、説明に幅があれば yx と同じ割合で直す
# - 確率（計算に書かれた数）：説明の幅の右の値と同じときだけ直す（50% の二択などはそのまま）
# - 発動率：「20%→40%」のように幅があるときだけ直す
# 元の計算で戦法Lvを自分で掛けている戦法（skillLevelEffectMultiplier）と、NPC専用の戦法
# （ignore_skill_level_scaling。npcLvScale で直している）には掛けない。戦法Lv10 のときは何も変わらない。
def self_scaled_cases(text):
    labels = [(m.start(), m.end(), m.group(1)) for m in re.finditer(r"case`([^`]+)`:", text)]
    names = set()
    for m in re.finditer(r"skillLevelEffectMultiplier\(", text):
        prev = [lb for lb in labels if lb[0] < m.start()]
        if not prev:
            continue
        k = len(prev) - 1
        names.add(prev[k][2])
        while k > 0 and prev[k - 1][1] == prev[k][0]:  # case`A`:case`B`:{...}
            k -= 1
            names.add(prev[k][2])
    return sorted(names)


SKILL_LEVEL_HELPERS = r"""
var skLvSelf=new Set(__SELF__);
var skLvArrowCache=new Map;
var skLvArrows=e=>{let t=`${e?.description_jp??e?.description??``}\n${e?.commander_description_jp??``}`,n=skLvArrowCache.get(t);return n||(n=[...t.matchAll(/(\d+(?:\.\d+)?)[%％]?\s*→\s*(\d+(?:\.\d+)?)/g)].map(e=>[Number(e[1]),Number(e[2])]),skLvArrowCache.set(t,n)),n};
var skLvT=e=>!e||e.ignore_skill_level_scaling||e.simulation_level==null||skLvSelf.has(e.name_jp)||skLvSelf.has(e.name)||skLvSelf.has(e.dname)?null:($y(Math.round(e.simulation_level),1,10)-1)/9;
var skLvFactor=(e,t,n=!0)=>{let r=skLvT(e);if(r==null||r>=1)return 1;let i=skLvArrows(e),a=Math.abs(Number(t)||0);if(a>0){let e=i.find(([,e])=>e>0&&(Math.abs(e-a)<.011||Math.abs(e-a*100)<.011));if(e)return(e[0]+(e[1]-e[0])*r)/e[1]}return n&&i.length?.5+r*.5:1};
var skLvRate=e=>{let t=ib(e),n=skLvT(e);if(n==null||n>=1)return t;let r=String(e.activation_rate??``).match(/(\d+(?:\.\d+)?)\s*[%％]\s*→\s*(\d+(?:\.\d+)?)\s*[%％]/);if(!r)return t;let i=Number(r[1]),a=Number(r[2]);return Math.abs(a/100-t)<.005?$y((i+(a-i)*n)/100,0,1):t};"""

SKILL_LEVEL_PATCHES = [
    # 能力の増減（時間で切れるもの）
    ("var SS=(e,t,n,r,i,a=1/0,o,s)=>{if(!Ab(t)||r===0)return;",
     "var SS=(e,t,n,r,i,a=1/0,o,s)=>{if(!Ab(t)||r===0)return;r*=skLvFactor(e.skill,r);"),
    # 能力の増減（ずっと続くもの）と、そのログ
    ("var mv=(e,t,n,r)=>{", "var mv=(e,t,n,r)=>{r*=skLvFactor(e.skill,r);"),
    ("${n.name}の${a}が${Math.abs(s).toFixed(2)}",
     "${n.name}の${a}が${Math.abs(s*skLvFactor(e.skill,s)).toFixed(2)}"),
    # 持続ダメージ（火傷・水攻めなど）のダメージ率
    ("damage_rate_max:l.dotRate,battle_type:l.dotType===",
     "damage_rate_max:l.dotRate*skLvFactor(d,l.dotRate),battle_type:l.dotType==="),
    # 戦法データの確率（状態異常の付与など）
    ("var Jv=(e,t,n,r)=>{let i=Math.max(0,Math.min(1,xv(Uv(e.skill,n,1)))),a=",
     "var Jv=(e,t,n,r)=>{let i=Math.max(0,Math.min(1,xv(Uv(e.skill,n,1))));i<1&&(i*=skLvFactor(e.skill,i,!1));let a="),
    # 発動率
    ("o=r===`不意打ち`?.2+.25*bx(t):ib(t)", "o=r===`不意打ち`?.2+.25*bx(t):skLvRate(t)"),
]


def skill_level_patch(text, self_names):
    anchor = "\nvar ey=(e,t)=>{let n=t.skillDisplayName(e.skill)"
    assert text.count(anchor) == 1, "ey not found"
    helpers = SKILL_LEVEL_HELPERS.replace("__SELF__", json.dumps(self_names, ensure_ascii=False))
    text = text.replace(anchor, helpers + anchor)
    for old, new in SKILL_LEVEL_PATCHES:
        assert text.count(old) == 1, f"patch target not found: {old}"
        text = text.replace(old, new)

    # 計算に直接書かれた確率（1 未満の数）。説明の幅と同じ値のときだけ直る。
    # 戦法ごとの処理（g_・ey。e.skill がその戦法）の中だけ。ほかの処理の e.skill は別の戦法のことがある
    def roll(m):
        v = m.group(1)
        return m.group(0) if float(v) >= 1 else f"t.roll(e.rng,{v}*skLvFactor(e.skill,{v},!1))"

    def hv(m):
        v = m.group(1)
        return m.group(0) if float(v) >= 1 else f"hv({v}*skLvFactor(e.skill,{v},!1),["

    n_roll = n_hv = 0
    for head in ("\nvar g_=(e,t)=>", "\nvar ey=(e,t)=>"):
        a = text.index(head)
        b = text.index("\nvar ", a + 1)
        body, n1 = re.subn(r"t\.roll\(e\.rng,(\.\d+|\d+(?:\.\d+)?)\)", roll, text[a:b])
        body, n2 = re.subn(r"hv\((\.\d+|\d+(?:\.\d+)?),\[(?=t\.statOf\(e\.caster|X\(e\.caster)", hv, body)
        text = text[:a] + body + text[b:]
        n_roll, n_hv = n_roll + n1, n_hv + n2
    print(json.dumps({"skillLevel": {"selfScaled": len(self_names), "rolls": n_roll, "hv": n_hv}}, ensure_ascii=False))
    return text


def patch_core(text):
    for old, new in CORE_PATCHES:
        assert text.count(old) == 1, f"patch target not found: {old}"
        text = text.replace(old, new)
    return text


self_names = self_scaled_cases(core)
core = core[:start] + as_template_literal(ri_skills) + core[end:]
core = patch_core(core)
core = skill_level_patch(core, self_names)

# 「〇〇状態の場合」の条件（2.10.35）。行動を妨げる状態は、残りターンがなくなっても次の自分の行動の始めまで残り、
# その間は付け直せない（CONTROL_EXPIRY_PATCHES。ログに「すでに麻痺状態のため付与されない」）。ところが戦法の条件は
# 残りターン（statuses）だけを見ていて、残っているだけの状態を「その状態」と数えていなかった。
# 例：立花誾千代（速い）が前のターンに付けた疾風迅雷の麻痺（1ターン）は、次のターンの誾千代の行動では残っているだけなので、
# 付け直せないのに回復（対象が麻痺状態の場合）も出ない。電光雷轟（すでに麻痺なら雷鳴）・霹靂一撃（会心）も同じ。
# S5 の環境テンプレ（誾千代・道雪・氏康）で、疾風迅雷が当たった相手の29%がこの「残っているだけ」だった。
# 戦法の条件では、残っている状態もその状態と数える（riInState）。行動の可否（zS）・状態の効果（回復不可・封撃など）は今までどおり。
# - 疾風迅雷：回復と大将技（追加発動）の条件。電光雷轟：雷鳴の条件（下の DENKOU_PATCHES）。霹靂一撃：会心の条件
# - 越後二天（無策）・表裏比興／瞬息万変（混乱）・千軍辟易（封撃・無策）・殿軍奮戦／機に乗ず（挑発・牽制）・雷神斬り（自身の威圧）
STATE_CONDITION_PATCHES = [
    ("var Bb=(e,t)=>zb(e,t)!==null;",
     "var riInState=(e,t)=>Rb(t).some(x=>(e.statuses[x]??0)>0||!!e.lingeringControls?.[x]);var Bb=(e,t)=>zb(e,t)!==null;"),
    ("let r=n=>{let r=(n.statuses.麻痺??0)>0;t.dealSkillDamage(e,n,76,`physical`);",
     "let r=n=>{let r=riInState(n,`麻痺`);t.dealSkillDamage(e,n,76,`physical`);"),
    ("if(!n)return!0;let r=(n.statuses.麻痺??0)>0;return t.dealSkillDamage(e,n,228,`physical`)",
     "if(!n)return!0;let r=riInState(n,`麻痺`);return t.dealSkillDamage(e,n,228,`physical`)"),
    ("let n=(r.statuses.無策??0)>0;t.dealSkillDamage(e,r,108,`physical`);",
     "let n=riInState(r,`無策`);t.dealSkillDamage(e,r,108,`physical`);"),
    ("i=(r.statuses.混乱??0)>0;if(t.dealSkillDamage(e,r,Xm(n),`strategy`)",
     "i=riInState(r,`混乱`);if(t.dealSkillDamage(e,r,Xm(n),`strategy`)"),
    ("let n=(r.statuses.混乱??0)>0;if(t.dealSkillDamage(e,r,qm(",
     "let n=riInState(r,`混乱`);if(t.dealSkillDamage(e,r,qm("),
    ("let r=(n.statuses.封撃??0)>0||(n.statuses.無策??0)>0;t.dealSkillDamage(e,n,106,`physical`)",
     "let r=riInState(n,`封撃`)||riInState(n,`無策`);t.dealSkillDamage(e,n,106,`physical`)"),
    ("let r=(n.statuses.挑発??0)>0,i=(n.statuses.牽制??0)>0;",
     "let r=riInState(n,`挑発`),i=riInState(n,`牽制`);"),
    ("(n.statuses.挑発??0)>0||(n.statuses.牽制??0)>0?(e.caster.specialState.skillEvasionCh",
     "riInState(n,`挑発`)||riInState(n,`牽制`)?(e.caster.specialState.skillEvasionCh"),
    ("n<2||(e.caster.statuses.威圧??0)>0||(e.caster.specialState.thunderSlashCharges=0,",
     "n<2||riInState(e.caster,`威圧`)||(e.caster.specialState.thunderSlashCharges=0,"),
]

# 電光雷轟（2.10.35）。ゲームの戦報では、1回の発動で「対象」と「ほかの敵1人」の2人に、順に麻痺の判定をする。
# それぞれ、麻痺でなければ麻痺（2ターン）を付ける。すでに麻痺なら「[武将]すでに「麻痺」状態」と出て雷鳴（敵全体に52%。大将なら60%）、
# そのあと麻痺でない敵1人に麻痺（戦法の説明の「さらに麻痺状態でない敵単体に麻痺を付与」）。ほかの1人は、麻痺かどうかに関係なくランダムに選ぶ。
# 戦報の例：麻痺の誾千代（対象）→ 雷鳴 → 道雪に麻痺 → ほかの1人が道雪（いま麻痺になった）→ 雷鳴 → 氏康に麻痺。
# 2つ目の判定の1人は、対象と同じ武将のこともある（2.10.55。戦報：麻痺の伊達政宗 → 雷鳴 → また伊達政宗 → 雷鳴。ユーザーの確認、2026-12）。
# 2.10.54 までは、対象以外から選んでいた。
# 元の計算は対象だけを判定していて、ほかの1人で雷鳴が出ることはなかった（対象が麻痺でなければ、対象と麻痺でない敵1人に麻痺）。
# ログも、雷鳴の前の「すでに麻痺」がなく、いきなり全体のダメージになっていた。
# 麻痺かどうかは、残っているだけの麻痺も数える（riInState。上の STATE_CONDITION_PATCHES）。
DENKOU_PATCHES = [
    ("case`電光雷轟`:{let n=e.target&&e.target.hp>0?e.target:null;if(!n)return!0;if((n.statuses.麻痺??0)>0){let n=Tv(e.caster)?60:52;e.enemies.filter(e=>e.hp>0).forEach(r=>{t.dealSkillDamage(e,r,n,`physical`)});let r=t.aliveRandom(e.enemies,e.rng,e).find(e=>(e.statuses.麻痺??0)<=0);return r&&t.addControl(e,r,`麻痺`,2),!0}t.addControl(e,n,`麻痺`,2);let r=t.aliveRandom(e.enemies,e.rng,e).find(e=>e.id!==n.id&&(e.statuses.麻痺??0)<=0);return r&&t.addControl(e,r,`麻痺`,2),!0}",
     "case`電光雷轟`:{let n=e.target&&e.target.hp>0?e.target:null;if(!n)return!0;let i=n=>{if(riInState(n,`麻痺`)){Q(e.logs,e,`電光雷轟: ${n.name}はすでに麻痺状態のため付与されない`,n),Q(e.logs,e,`電光雷轟: 雷鳴を発動`);let r=Tv(e.caster)?60:52;e.enemies.filter(e=>e.hp>0).forEach(n=>{t.dealSkillDamage(e,n,r,`physical`)});let a=t.aliveRandom(e.enemies,e.rng,e).find(e=>!riInState(e,`麻痺`));a&&t.addControl(e,a,`麻痺`,2);return}t.addControl(e,n,`麻痺`,2)};i(n);let r=t.aliveRandom(e.enemies,e.rng,e)[0];return r&&i(r),!0}"),
]

# 疾風迅雷（2.10.35）
# - 発動の数（戦法ごとの平均・1戦の表の「発動」）：ゲームの戦報では、誾千代の行動の始め（準備期間）に「疾風迅雷-予備」が
#   確率（武勇で決まる。元の計算の xh。武勇406で84%）を判定し、当たれば「効果を発動」、外れれば「確率により不発」と出る。
#   ゲームの発動の数は、この判定の回数（発動＋不発）で、大将技の追加発動は数えない
#   （6ターンで決着した戦闘：1・3〜6ターン目に発動、2ターン目に不発、追加発動3回 → ゲームの表示は6回）。
#   元の計算と同じ数え方（行動のたびに1回。指揮・発動率100%）なので、数え方は変えない（2.10.35 で変えたのを戻した）。
#   外れたときは、ログに「疾風迅雷: 不発（確率）」を出す（能動戦法の不発と同じ形）。
#   ※ゲームでは、行動したのに「疾風迅雷-予備」の判定が出ないターンもある（8ターンの戦闘で6回など）。
#     理由は萎縮（指揮・受動戦法が発動しない）だった（2026-12・利用者の確認）。計算でも萎縮のときは指揮戦法を止めている（MS）ので、直すことはない。
# - 大将技の追加発動の確率：元の計算のまま 16% ＋（武勇 − 100）× 0.1%（hv。武勇406で47%）。
#   2.10.35 で「8ターンで7〜9回」に合わせて 16% ×（1 ＋（武勇 − 100）÷ 375）（武勇406で29%）にしたが、
#   その回数はゲームの数え方を取り違えていた（上）ので、2.10.36 で元に戻した。
# - 大将技の追加発動の回数（2.10.36）：説明は「対象がすでに麻痺状態の場合、16%の確率で、追加で敵軍単体にこの戦法を1回発動（重複発動不可）」。
#   元の計算は、1回の発動で追加は1回まで（2人のどちらかで当たれば終わり）で、2人を攻撃し終わってから追加していた。
#   ゲームの戦報では、対象ごとに判定して、当たればその場で追加が出る（1ターンに 徳川家康 → 追加で徳川家康 → 本多正信 → 追加で本多忠勝 の4回）。
#   対象ごとに判定し、その対象のすぐあとに追加する。追加の攻撃からは、さらに追加しない（重複発動不可）。
SHIPPU_PATCHES = [
    ("case`疾風迅雷`:{let n=xh(t.statOf(e.caster,`val`));if(!t.roll(e.rng,n))return!0;let r=n=>{",
     "case`疾風迅雷`:{let n=xh(t.statOf(e.caster,`val`));if(!t.roll(e.rng,n))return Q(e.logs,e,`疾風迅雷: 不発（${TS(n)}）`),!0;let r=n=>{"),
    ("return r},i=!1;if(t.aliveRandom(e.enemies,e.rng,e).slice(0,Math.round(t.varNumber(e.skill,`target_count`,2))).forEach(n=>{let a=r(n);Tv(e.caster)&&a&&!i&&t.roll(e.rng,hv(t.varNumber(e.skill,`extra_trigger_chance`,.16),[t.statOf(e.caster,`val`)]))&&(i=!0)}),i){let n=t.aliveRandom(e.enemies,e.rng,e)[0];n&&(Q(e.logs,e,`疾風迅雷: 大将効果でもう1回発動`),r(n))}return!0}case`表裏比興`:",
     "return r};t.aliveRandom(e.enemies,e.rng,e).slice(0,Math.round(t.varNumber(e.skill,`target_count`,2))).forEach(n=>{if(n.hp<=0)return;let a=r(n);if(Tv(e.caster)&&a&&t.roll(e.rng,hv(t.varNumber(e.skill,`extra_trigger_chance`,.16),[t.statOf(e.caster,`val`)]))){let n=t.aliveRandom(e.enemies,e.rng,e)[0];n&&(Q(e.logs,e,`疾風迅雷: 大将効果でもう1回発動`),r(n))}});return!0}case`表裏比興`:"),
]
for old, new in STATE_CONDITION_PATCHES + DENKOU_PATCHES + SHIPPU_PATCHES:
    assert core.count(old) == 1, f"patch target not found: {old}"
    core = core.replace(old, new)
fa = re.search(r"var Fa=\{.*?\};\n", core, re.S)
assert fa, "Fa not found"
core = core[:fa.start()] + "var Fa=JSON.parse(`" + as_template_literal(growth) + "`);\n" + core[fa.end():]
header = ("// 模擬戦の計算部分（ビルド済みファイルから復元）。tools/ri-restore/build_ri_data.py で生成。\n"
          "// 能力値は真戦データ帳を正とし、計算部分のデータにない武将・戦法はデータ帳から同じ形式で追加している。\n")
core += "export { ja as RI_SKILLS };\n"
core_text = header + core.split("\n", 1)[1]
heroes_text = json.dumps(ri_heroes, ensure_ascii=False, separators=(",", ":"))

# ------------------------------------------------------------ リーグ戦（標準テンプレの総当たり）で Tier を決める
# league/league.html が、標準テンプレ（上の直しを入れたもの。league/ri-templates-all.json）の全組み合わせを
# 1組200戦（両方の陣営で100戦ずつ）戦わせ、結果を source/ri-league.json に保存する。ここでは、その結果から
# 1. 各編成の、相手1編成ごとの点（勝敗40%・戦功30%・連戦30%。サイトの得点 QS と同じ式。200戦をまとめて計算）を出す。
# 2. まず全編成との平均点で順位を付け、上位 LEAGUE_TOP（Tier0・Tier0.5 の割合）の編成との平均点で付け直す。
#    上位の顔ぶれが変わらなくなるまで繰り返す（強い編成が集まる環境での強さ。流行の予想は入れない）。
#    相性の三すくみ（鉄砲・弓・足軽など）で、境目の数編成が入れ替わりをくり返して止まらないことがある
#    （S5 の134編成では、上位27編成のうち8〜9編成が4回ごとに同じ顔ぶれに戻った）。そのときは、くり返しの間の上位に
#    入った割合を相手の重みにした平均点にする（例：4回のうち2回上位に入った相手は重み0.5）。止まったときは重み1か0。
# 3. 順位の割合で Tier を決める（上位5%まで Tier0・20%まで Tier0.5・55%まで Tier1・85%まで Tier1.5・残り Tier2）。
# 4. Tier の境目（ZS）：サイトの Tier測定は、標準テンプレ（Tier0・Tier0.5）と同じ重みで戦わせる（自分と同じ編成は除く）。
#    リーグ戦の点（相手の重みが上の2.のもの）とは少しずれるので、各編成をサイトの Tier測定と同じ相手で測った点
#    （リーグ戦の結果から計算）で、リーグ戦の Tier と同じになる編成が最も多くなる境目にする（同じ数なら、その範囲の真ん中）。
#    最下位の編成のその点より低い点は Tier3。
# 5. サイトの標準テンプレは Tier0・Tier0.5 の編成だけにする（Tier測定の相手もこれ）。名前の頭の Tier はリーグの Tier にし、
#    記事の Tier は article_tier に残す。league には順位と苦手（上位の編成のうち、5割以上負ける相手）を入れる。
# リーグ戦の結果は、計算部分・武将データ・標準テンプレが同じときのもの（key）。違えば知らせる（作り直すまで前の結果を使う）。
LEAGUE_TIERS = [("tier0", 0.05), ("tier05", 0.20), ("tier1", 0.55), ("tier15", 0.85), ("tier2", 1.0)]
LEAGUE_TOP = 0.20
LEAGUE_COUNTER_LOSS = 0.5
TIER_TEXT = {"tier0": "Tier0", "tier05": "Tier0.5", "tier1": "Tier1", "tier15": "Tier1.5", "tier2": "Tier2"}
ZS_TEXT = {"tier0": "T0", "tier05": "T0.5", "tier1": "T1", "tier15": "T1.5", "tier2": "T2"}

# リーグ戦の key は、Tier の境目（ZS）を除いた計算部分・武将データ・標準テンプレから作る（境目はリーグ戦の結果で決まるため）。
# 武将データの兵学の候補（bingxue）も除く。候補は画面で兵学を選ぶときだけ使い、戦闘はテンプレに入れた兵学で計算するため。
templates_all_text = json.dumps(ri_templates, ensure_ascii=False, separators=(",", ":"))
heroes_key_text = json.dumps([{k: v for k, v in h.items() if k != "bingxue"} for h in ri_heroes], ensure_ascii=False, separators=(",", ":"))
league_key = hashlib.sha256("\n".join([re.sub(r"^var ZS=.*$", "var ZS;", core_text, flags=re.M), heroes_key_text, templates_all_text]).encode("utf-8")).hexdigest()[:16]

# ------------------------------------------------------------ 1戦の記録に、効果を受けた武将を残す（2.10.44）
# 画面の1戦の結果は、文中の武将名を自軍は青・敵軍は赤にする。同じ武将が両軍にいるとき（同じ編成どうしなど）は、
# 記録の target（効果を受けた武将）で見分ける。ダメージ・回復・状態異常の記録には target があるが、
# 兵学・特性の記録の一部（右往左往・搦手の策など、相手に付ける効果）にはなかったので、ここで残す。
# 記録を書くだけで、乱数を引かず、戦闘の状態も変えない（同じ種なら結果は同じ）。
# そのため、リーグ戦の key はこれを入れる前の計算部分から作る（上で作った key）。
LOG_TARGET_PATCHES = [
    # 兵学の記録（yS の log）と、特性などの記録（xS の log）に、効果を受けた武将を渡せるようにする（渡さないときは今までどおり）
    ("log:(e,t)=>{r!==$&&r.push({turn:n,side:e.side,actor:e.name,actorHp:e.hp,effect:`兵学`,message:t})}",
     "log:(e,t,u)=>{r!==$&&r.push({turn:n,side:e.side,actor:e.name,actorHp:e.hp,...(u&&{target:u.name,targetSide:u.side}),effect:`兵学`,message:t})}"),
    ("log:(e,t,n)=>{i!==$&&i.push({turn:r,side:e.side,actor:e.name,actorHp:e.hp,effect:t,message:n})}",
     "log:(e,t,n,u)=>{i!==$&&i.push({turn:r,side:e.side,actor:e.name,actorHp:e.hp,...(u&&{target:u.name,targetSide:u.side}),effect:t,message:n})}"),
    # 兵学：相手に付ける効果（右往左往・軍律擾乱・搦手の策・気勢崩し）と、回復した相手に付ける効果（不惑・手当の心得・鼓舞激励。混乱中は相手を回復することがある）
    ("o.log(e,`右往左往: ${t.name}の与ダメージ-8%`)", "o.log(e,`右往左往: ${t.name}の与ダメージ-8%`,t)"),
    ("o.log(e,`軍律擾乱: ${t.name}の統率・知略-8%`)", "o.log(e,`軍律擾乱: ${t.name}の統率・知略-8%`,t)"),
    ("ly(t,iy(`搦手の策`),8,i+1,`搦手の策`,t=>o.log(e,t))", "ly(t,iy(`搦手の策`),8,i+1,`搦手の策`,riMsg=>o.log(e,riMsg,t))"),
    ("`不惑${n}`,t=>o.log(e,t))", "`不惑${n}`,riMsg=>o.log(e,riMsg,t))"),
    ("i.log(e,`気勢崩し: ${t.name}の武勇・知略-18(1T)`)", "i.log(e,`気勢崩し: ${t.name}の武勇・知略-18(1T)`,t)"),
    ("`手当の心得`,t=>i.log(e,t))", "`手当の心得`,riMsg=>i.log(e,riMsg,t))"),
    ("i.log(e,`鼓舞激励: ${t.name}の与ダメージ+4%`)", "i.log(e,`鼓舞激励: ${t.name}の与ダメージ+4%`,t)"),
    # 特性：相手に付ける効果（無形之位・雄略絶倫・老功古実・赤備え・波風）と、回復した相手に付ける効果（人たらし）
    ("n.forEach(e=>o.log(r,`無形之位`,`${e}（1ターン）`)):o.log(r,`無形之位`,`${t.name}の被ダメージ+7%を更新（1ターン）`)",
     "n.forEach(e=>o.log(r,`無形之位`,`${e}（1ターン）`,t)):o.log(r,`無形之位`,`${t.name}の被ダメージ+7%を更新（1ターン）`,t)"),
    ("a.log(n,`雄略絶倫`,`${t.name}から${e===`lea`?`統率`:e===`val`?`武勇`:`知略`}を2吸収`)",
     "a.log(n,`雄略絶倫`,`${t.name}から${e===`lea`?`統率`:e===`val`?`武勇`:`知略`}を2吸収`,t)"),
    ("a.log(i,`老功古実`,`${t.name}の知略が15低下（${a.statOf(t,`int`).toFixed(2)}）`)",
     "a.log(i,`老功古実`,`${t.name}の知略が15低下（${a.statOf(t,`int`).toFixed(2)}）`,t)"),
    ("a.log(n,`赤備え`,`${t.name}の統率が18低下（${a.statOf(t,`lea`).toFixed(2)}）`)",
     "a.log(n,`赤備え`,`${t.name}の統率が18低下（${a.statOf(t,`lea`).toFixed(2)}）`,t)"),
    ("a.log(n,`波風`,`${t.name}から知略を2吸収（${n.name}: ${a.statOf(n,`int`).toFixed(2)}）`)",
     "a.log(n,`波風`,`${t.name}から知略を2吸収（${n.name}: ${a.statOf(n,`int`).toFixed(2)}）`,t)"),
    ("s.log(i,`人たらし`,`${t.name}の主要属性が15上昇`)", "s.log(i,`人たらし`,`${t.name}の主要属性が15上昇`,t)"),
]
for old, new in LOG_TARGET_PATCHES:
    assert core_text.count(old) == 1, f"log target patch not found: {old}"
    core_text = core_text.replace(old, new)

league_dir = Path(__file__).resolve().parent / "league"
(league_dir / "ri-templates-all.json").write_text(json.dumps({"key": league_key, "templates": ri_templates}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

# リーグ戦の結果から順位・Tier・境目を出す（5凸の ri-league.json と、3凸の ri-league-bt3.json で同じ手順）
def rank_league(league, by_id):
    ids = [i for i in league["templates"] if i in by_id]
    missing = [i for i in by_id if i not in league["templates"]]
    assert not missing, f"リーグ戦の結果にない標準テンプレ: {missing}"
    n = len(ids)
    # pairs: [i, j, 陣営1, 陣営2]（i, j は templates の番号）。陣営1は i が自軍、陣営2は j が自軍。各陣営は
    # [戦闘数, 自軍の勝ち, 敵軍の勝ち, 引き分けの自軍の取り分の合計, 戦功（撃破した敵の兵力の割合の平均）, 連戦（自軍の残り兵力の割合の平均）]
    res = {}
    for i, j, a, b in league["pairs"]:
        ti, tj = league["templates"][i], league["templates"][j]
        if ti not in by_id or tj not in by_id:
            continue
        runs = a[0] + b[0]
        # i から見た値（b は j から見た値なので、勝ち負け・戦功と連戦を入れ替える。引き分けの取り分は両軍で1）
        win = (a[1] + b[2]) / runs
        loss = (a[2] + b[1]) / runs
        draws_b = b[0] - b[1] - b[2]
        victory = (a[1] + a[3] + b[2] + (draws_b - b[3])) / runs
        merit = (a[4] * a[0] + (1 - b[5]) * b[0]) / runs
        endure = (a[5] * a[0] + (1 - b[4]) * b[0]) / runs
        res[(ti, tj)] = {"win": win, "loss": loss, "score": 100 * (0.4 * victory + 0.3 * merit + 0.3 * endure)}
        res[(tj, ti)] = {"win": loss, "loss": win, "score": 100 * (0.4 * (1 - victory) + 0.3 * (1 - endure) + 0.3 * (1 - merit))}
    assert len(res) == n * (n - 1), f"リーグ戦の組み合わせが足りない: {len(res)} / {n * (n - 1)}"

    def scores(weight):
        # 相手の重み付きの平均点（自分自身とは戦わない）
        out = {}
        for i in ids:
            total = sum(weight[j] for j in ids if j != i)
            out[i] = sum(res[(i, j)]["score"] * weight[j] for j in ids if j != i) / total
        return out

    k = round(n * LEAGUE_TOP)
    history = [frozenset(ids)]
    while True:
        sc = scores({j: 1.0 if j in history[-1] else 0.0 for j in ids})
        new_top = frozenset(sorted(ids, key=lambda i: -sc[i])[:k])
        if new_top in history:
            cycle = history[history.index(new_top):]
            break
        history.append(new_top)
    rounds = len(history)
    weight = {j: sum(1 for s in cycle if j in s) / len(cycle) for j in ids}
    sc = scores(weight)
    ranked = sorted(ids, key=lambda i: -sc[i])
    cuts = [(tier, round(n * share)) for tier, share in LEAGUE_TIERS]
    tier_of = {}
    for rank, i in enumerate(ranked):
        tier_of[i] = next(tier for tier, c in cuts if rank < c)
    site_ids = [i for i in ranked if tier_of[i] in ("tier0", "tier05")]
    measured = scores({j: 1.0 if j in site_ids else 0.0 for j in ids})
    level = {tier: n_ for n_, (tier, _) in enumerate(LEAGUE_TIERS)}
    thresholds = []
    for b, (tier, _) in enumerate(LEAGUE_TIERS[:-1]):
        # 境目 b：Tier が b 以上（上）の編成は t 点以上、b より下の編成は t 点未満になってほしい
        top_v = math.ceil(max(measured.values()))
        errors = {t: sum(1 for i in ids if (level[tier_of[i]] <= b) != (round(measured[i]) >= t)) for t in range(0, top_v + 2)}
        best = min(errors.values())
        ts = [t for t, e in errors.items() if e == best]
        if thresholds:
            ts = [t for t in ts if t < thresholds[-1][1]] or [thresholds[-1][1] - 1]
        thresholds.append((ZS_TEXT[tier], ts[len(ts) // 2]))
    thresholds.append(("T2", min(math.floor(min(measured.values())), thresholds[-1][1] - 1)))
    zs_of = lambda v: next((name for name, t in thresholds if v >= t), "T3")
    agree = sum(1 for i in ids if zs_of(round(measured[i])) == ZS_TEXT[tier_of[i]])
    report = {
        "templates": n, "top": k, "rounds": rounds, "cycle": len(cycle),
        "partial": {j: weight[j] for j in ranked if 0 < weight[j] < 1},
        "thresholds": dict(thresholds), "measuredSameTier": agree,
        "tiers": {TIER_TEXT[tier]: sum(1 for i in ids if tier_of[i] == tier) for tier, _ in LEAGUE_TIERS},
    }
    return {"n": n, "res": res, "ranked": ranked, "tier_of": tier_of, "sc": sc, "measured": measured,
            "thresholds": thresholds, "zs_of": zs_of, "report": report}


def zs_function(name, thresholds):
    return f"var {name}=e=>" + "".join(f"e>={v}?`{label}`:" for label, v in thresholds) + "`T3`;"


def league_templates(L, by_id, bt=None):
    """リーグ戦の順に、Tier・名前の頭の Tier・順位・苦手を入れたテンプレ（bt があれば全員をその凸にする）。
    苦手（上位の編成のうち、5割以上負ける相手）は Tier0・Tier0.5 の編成だけに入れる"""
    out = []
    for rank, i in enumerate(L["ranked"]):
        tier = L["tier_of"][i]
        t = json.loads(json.dumps(by_id[i], ensure_ascii=False))
        if bt is not None:
            for m in t["members"]:
                m["breakthrough"] = str(bt)
        t["article_tier"] = t["tier"]
        t["tier"] = tier
        t["name"] = re.sub(r"^Tier[0-9.]+ ", TIER_TEXT[tier] + " ", t["name"])
        t["league"] = {"rank": rank + 1, "of": L["n"]}
        if tier in ("tier0", "tier05"):
            t["league"]["counters"] = sorted(
                (j for j in L["ranked"] if L["tier_of"][j] in ("tier0", "tier05") and j != i and L["res"][(i, j)]["loss"] >= LEAGUE_COUNTER_LOSS),
                key=lambda j: -L["res"][(i, j)]["loss"])
        out.append(t)
    return out


def print_league(L, by_id, head=""):
    print(json.dumps({f"league{head}": L["report"]}, ensure_ascii=False))
    for rank, i in enumerate(L["ranked"]):
        t = by_id[i]
        m = L["measured"][i]
        print(f"{head}{rank + 1:3d} {TIER_TEXT[L['tier_of'][i]]:7s} {L['sc'][i]:5.1f} 測定{m:5.1f} {L['zs_of'](round(m)):4s} 記事{TIER_TEXT.get(t['tier'], t['tier']):7s} {i} {re.sub(r'^Tier[0-9.]+ ', '', t['name'])}")


def load_league(path, bt=None):
    league = json.loads(path.read_text(encoding="utf-8"))
    assert league.get("breakthrough") == bt, f"{path.name} の凸が違う: {league.get('breakthrough')}（{bt} のはず）"
    if league["key"] != league_key:
        print(f"（注意）{path.name} は、いまと違う計算部分・武将データ・標準テンプレのものです（結果 {league['key']}・いま {league_key}）。"
              f"league/league.html{'' if bt is None else f'?bt={bt}'} で作り直してください。今回は前の結果で Tier を決めます。")
    return league


all_by_id = {t["id"]: t for t in ri_templates}
league_path = src / "ri-league.json"
league_report = None
if not league_path.exists():
    print("リーグ戦の結果（source/ri-league.json）がないので、標準テンプレをすべて出し、Tier の境目は元のままにします。")
else:
    L5 = rank_league(load_league(league_path), all_by_id)
    assert len(re.findall(r"^var ZS=.*$", core_text, flags=re.M)) == 1
    core_text = re.sub(r"^var ZS=.*$", zs_function("ZS", L5["thresholds"]), core_text, flags=re.M)
    # サイトの環境テンプレは Tier0・Tier0.5 の編成だけ
    ri_templates = [t for t in league_templates(L5, all_by_id) if t["tier"] in ("tier0", "tier05")]
    league_report = L5["report"]
    print_league(L5, all_by_id)

# ------------------------------------------------------------ 3凸のリーグ戦（2.10.41）
# league/league.html?bt=3 で、標準テンプレ（134編成）の武将を両軍とも全員3凸にして同じ総当たりをし、source/ri-league-bt3.json に保存する。
# ここでは 5凸と同じ手順で順位・Tier・境目を出し、次を作る。
# - ri-templates-bt3.json：3凸の環境テンプレ（Tier0・Tier0.5。全員3凸。Tier測定の3凸の相手と、模擬対戦の「3凸環境テンプレ」）
# - 計算部分の ZS3：3凸の Tier の境目（Tier測定を3凸で測るとき）。結果がなければ ZS と同じ
# ZS3 はリーグ戦の key を作った後に足すので、key は変わらない。
league3_path = src / "ri-league-bt3.json"
league3_report = None
templates_bt3 = []
zs3 = "var ZS3=ZS;"
if not league3_path.exists():
    print("3凸のリーグ戦の結果（source/ri-league-bt3.json）がないので、3凸の環境テンプレは空、3凸の Tier の境目は5凸と同じにします。")
else:
    L3 = rank_league(load_league(league3_path, 3), all_by_id)
    zs3 = zs_function("ZS3", L3["thresholds"])
    templates_bt3 = [t for t in league_templates(L3, all_by_id, 3) if t["tier"] in ("tier0", "tier05")]
    league3_report = L3["report"]
    print_league(L3, all_by_id, "3凸")
zs_line = re.search(r"^var ZS=.*$", core_text, flags=re.M)
assert zs_line and "var ZS3=" not in core_text
core_text = core_text[:zs_line.end()] + "\n" + zs3 + core_text[zs_line.end():]
assert core_text.count(" ZS, QS,") == 1
core_text = core_text.replace(" ZS, QS,", " ZS, ZS3, QS,")

(out / "ri-core.js").write_text(core_text, encoding="utf-8")
(out / "ri-heroes.json").write_text(heroes_text, encoding="utf-8")
(out / "ri-templates.json").write_text(json.dumps(ri_templates, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
(out / "ri-templates-standard.json").write_text(json.dumps(std_templates, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
(out / "ri-templates-bt3.json").write_text(json.dumps(templates_bt3, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
report = {
    "league": league_report,
    "leagueBt3": league3_report,
    "heroes": {"ri": len(ri_heroes) - len(added_h), "matched": matched_h, "added": added_h},
    "skills": {"ri": len(ri_skills) - len(added_s), "matched": matched_s, "added": added_s},
    "databookHeroesWithoutStats": [d["name"] for d in db_heroes if not d.get("stats") and not ri_hero_by.get(norm(d["name"]))],
}
(out / "ri-build-report.json").write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
print(json.dumps({k: (v if not isinstance(v, dict) else {kk: (vv if not isinstance(vv, list) else len(vv)) for kk, vv in v.items()}) for k, v in report.items()}, ensure_ascii=False))
