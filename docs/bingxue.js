// 真戦 作戦室：兵学（系統・主兵法・副兵法）の入力と表示。マイ編成と模擬戦で使う。
// 形と決まりは計算部分と同じ：
//   { direction: "機略", major: "破陣の勢い", minors: [{ name: "鬼気", level: 2 }, ...] }
//   主兵法は武将ごと・系統ごとの候補から1つ。副兵法は候補から選び、1つLv1〜2、重複なし、合計5まで。
// 候補は ri/ri-heroes.json の hero.bingxue（{ 武略: { major: [...], minor: [...] }, ... }）。

export const BINGXUE_DIRECTIONS = ["武略", "陣立", "機略", "臨戦"];
export const MINOR_TOTAL = 5;
export const MINOR_LEVEL_MAX = 2;
const RI_DATA_VERSION = "2.10.10";

let heroesPromise = null;
let heroIndex = null;
const key = (s) => String(s ?? "").normalize("NFKC").replace(/\s+/gu, "");

// 計算部分の武将データ（模擬戦と同じファイル。2回目からはブラウザのキャッシュ）
export function loadRiHeroes() {
  heroesPromise ??= fetch(new URL(`./ri/ri-heroes.json?v=${RI_DATA_VERSION}`, import.meta.url))
    .then((r) => {
      if (!r.ok) throw new Error(`ri-heroes.json ${r.status}`);
      return r.json();
    })
    .then((heroes) => {
      heroIndex = new Map();
      for (const h of heroes) {
        for (const name of [h.dname, h.name_jp, h.name, h.sim_id, ...(h.aliases ?? [])]) {
          if (name && !heroIndex.has(key(name))) heroIndex.set(key(name), h);
        }
      }
      return heroes;
    })
    .catch((error) => {
      heroesPromise = null;
      throw error;
    });
  return heroesPromise;
}

export const riHeroesReady = () => heroIndex !== null;

// 兵学の効果の説明（入力欄でマウスを乗せたときと、選んだ兵学の下に出す）。
// ゲームの兵学の説明（2026-12 に確認）に合わせて書いたもの。模擬戦の計算（ri/ri-core.js の兵学の処理）も同じ動きにしている（2.10.61）。
// {3%} は副兵法のLv1の値。Lv2はその2倍（例：{3%} → Lv1は3%、Lv2は6%）。主兵法はLvがないので {} を使わない。
const BINGXUE_EFFECTS = {
  // 武略
  兵勢連鎖: "突撃戦法の与ダメージが5%上昇。突撃戦法を発動するたびに、さらに5%上昇（4回まで）",
  冷静沈着: "行動の後に封撃を受けていると、80%の確率で封撃を受けなくなる（1ターン）",
  当意即妙: "通常攻撃の後、50%の確率で自身の兵力を回復（回復率60%）。そのターンに1回発動した後は、確率が半分になる",
  智勇兼備: "行動の始めに75%の確率で、知略が武勇の8%分上昇（戦闘中1回）",
  舟中敵国: "行動の始めに50%の確率で、そのターンの間、離反6%を得る",
  表裏一体: "行動の始めに確率で、そのターンの間、連撃を得る（10%、知略依存、最大45%）",
  剛力: "通常攻撃の与ダメージが{3%}上昇",
  奇謀: "計略ダメージの会心ダメージが{2.5%}上昇",
  妙策: "計略ダメージの会心率が{2%}上昇（知略依存）",
  活路: "突撃戦法の発動率が{1%}上昇。そのかわり突撃戦法の与ダメージが{2%}低下",
  突貫: "兵刃ダメージの会心ダメージが{2.5%}上昇",
  胆力: "突撃戦法を発動すると、そのターンの間、被ダメージが{3%}低下",
  警戒: "固有の突撃戦法が発動しなかったターンは、行動の後、与ダメージ{3%}上昇か被ダメージ{3%}低下のどちらか（1ターン）",
  豪勇: "兵刃ダメージの会心率が{2%}上昇",
  // 陣立
  先陣誘導: "3ターン目まで、敵の通常攻撃の対象に選ばれやすくなる",
  勇猛果敢: "計略被ダメージが8%低下（武勇依存、最大12%）",
  右往左往: "敵に状態異常を与えると、その敵の与ダメージが8%低下（2ターン）",
  気勢崩し: "通常攻撃を受けると50%の確率で、攻撃してきた敵の武勇と知略が18低下（1ターン）",
  生々流転: "行動の始めに40%の確率で自身の兵力を回復（回復率50%）",
  返り討ちの計: "状態異常を受けると90%の確率で、敵単体にダメージ（ダメージ率85%。武勇と知略の高いほうで兵刃か計略）。戦闘中3回まで",
  陽動の策: "4ターン目から、敵の戦法の対象に選ばれやすくなる",
  不敵: "能動戦法から受けるダメージが{3.5%}低下",
  乱戦: "兵種相性で不利な敵から受けるダメージが{3%}低下",
  俊才: "兵刃被ダメージが{1%}低下",
  兵心: "指揮戦法・受動戦法から受けるダメージが{3.5%}低下",
  恩顧: "受ける回復量が{4%}上昇",
  慧眼: "大将のとき、3ターン目までの回避率が{2.5%}上昇",
  才気: "計略被ダメージが{1.8%}低下",
  逆境: "通常攻撃と突撃戦法から受けるダメージが{3%}低下",
  // 機略
  七転八起: "準備が必要な固有戦法の準備を中断されると、次に発動するとき70%の確率で準備が1ターン短くなる",
  破陣の勢い: "兵力が最も多い敵への与ダメージが6%上昇",
  臨機応変: "準備が必要な能動戦法を発動すると、40%の確率で先攻（1ターン）を得る",
  詭計百出: "持続ダメージの与ダメージが18%上昇",
  軍律擾乱: "敵に状態異常を与えると60%の確率で、その敵の統率と知略が8%低下（2ターン）",
  離間の計: "能動戦法を発動するたびに、離反と心攻が1.25%ずつ上昇（4回まで）",
  多謀: "計略の与ダメージが{1%}上昇（知略依存）",
  大勇: "準備が必要な能動戦法の与ダメージが{1.5%}上昇",
  強靭: "5ターン目に、兵力が50%より多ければ与ダメージが{3%}上昇、そうでなければ被ダメージが{3%}低下（戦闘の終わりまで）",
  早駆: "1ターン目の速度が{20}上昇",
  神秘: "行動の始めに、そのターンの間、兵刃被ダメージか計略被ダメージのどちらか（半々）が{3%}低下",
  神算: "能動戦法の与ダメージが{1.25%}上昇",
  練磨: "固有の能動戦法が発動しなかったターンは、行動の後、与ダメージ{2.5%}上昇か被ダメージ{2.5%}低下のどちらか（1ターン）",
  鬼気: "与ダメージが{1%}上昇",
  // 臨戦
  心頭滅却: "3ターン目に、自身の不利な効果を1つ取り除く",
  手当の心得: "戦法で兵力が最も低い味方を回復すると、その味方の被ダメージが6%低下（1ターン）",
  搦手の策: "敵に状態異常を与えると60%の確率で、その敵の被ダメージが8%上昇（2ターン）",
  殿軍救護: "戦闘中、ほかの味方の与ダメージが4%上昇。そのかわり自身の被ダメージが10%上昇",
  脱兎の如し: "被ダメージが3%低下（速度依存、最大6%）",
  達人大観: "4ターン目に、ほかの味方1人の不利な効果を2つ取り除く",
  鼓舞激励: "戦法でほかの味方を回復すると、その味方の与ダメージが4%上昇（1ターン）",
  不惑: "ほかの味方が状態異常を受けると、そのターンの間、その味方の被ダメージが{4.5%}低下（1ターンに1回）",
  仁愛: "与える回復量が{2.5%}上昇",
  兵家: "固有の突撃戦法の発動率が{1%}上昇",
  内助: "戦闘中、大将の被ダメージが{2.5%}低下。そのかわり自身の被ダメージが{1.5%}上昇",
  協同: "戦闘の始めに、ほかの味方1人の与ダメージが{1.5%}上昇（戦闘中）",
  地利: "回避率が{1.5%}上昇",
  天時: "与ダメージと被ダメージがどちらも{2%}低下",
  明鏡: "状態異常を受けると、ほかの味方1人の兵力を回復（回復率{25%}）。戦闘中2回まで（1ターン目から）",
  果敢: "固有の能動戦法の発動率が{1%}上昇",
  機動: "速度が{10}上昇",
};

const fmt = (v) => String(Math.round(v * 100) / 100);

// 兵学の効果の説明。level（副兵法のLv）を渡すとそのLvの値、渡さなければ「3%（Lv2は6%）」の形。知らない名前は ""
export function bingxueEffect(name, level = null) {
  const text = BINGXUE_EFFECTS[name];
  if (!text) return "";
  return text.replace(/\{([\d.]+)(%?)\}/gu, (_, v, unit) => {
    const n = Number(v);
    return level ? `${fmt(n * level)}${unit}` : `${fmt(n)}${unit}（Lv2は${fmt(n * 2)}${unit}）`;
  });
}

// 武将名（データ帳・Qookka・計算部分のどの名前でも）→ 兵学の候補。データがなければ null
export function bingxueOptionsFor(name) {
  const hero = heroIndex?.get(key(name));
  return hero?.bingxue && Object.keys(hero.bingxue).length ? hero.bingxue : null;
}

// 保存・計算に使える形にそろえる。options（武将の候補）があれば候補にないものを外す
export function cleanBingxue(value, options = null) {
  if (!value || typeof value !== "object") return null;
  const direction = BINGXUE_DIRECTIONS.includes(value.direction) ? value.direction : "";
  if (!direction) return null;
  const pool = options?.[direction] ?? null;
  if (options && !pool) return null;
  const major = typeof value.major === "string" && value.major && (!pool || pool.major?.includes(value.major)) ? value.major : null;
  const picked = [];
  let total = 0;
  for (const m of Array.isArray(value.minors) ? value.minors : []) {
    const name = typeof m?.name === "string" ? m.name : "";
    const level = Math.min(MINOR_LEVEL_MAX, Math.trunc(Number(m?.level) || 0), MINOR_TOTAL - total);
    if (!name || level < 1 || picked.some((x) => x.name === name)) continue;
    if (pool && !pool.minor?.includes(name)) continue;
    picked.push({ name, level });
    total += level;
  }
  if (pool) picked.sort((a, b) => pool.minor.indexOf(a.name) - pool.minor.indexOf(b.name));
  return { direction, major, minors: picked };
}

export const minorTotal = (b) => (b?.minors ?? []).reduce((s, m) => s + (Number(m.level) || 0), 0);

// 例：機略：破陣の勢い／鬼気Lv2・神算Lv2・強靭Lv1
export function bingxueText(b) {
  if (!b?.direction) return "";
  const minors = (b.minors ?? []).map((m) => `${m.name}Lv${m.level}`).join("・");
  return `${b.direction}：${b.major || "主兵法なし"}${minors ? `／${minors}` : ""}`;
}

// 入力欄の1か所を変えたあとの兵学。key は direction / major / minor:<名前>
export function updateBingxue(current, field, raw, options) {
  const value = String(raw ?? "");
  if (field === "direction") {
    if (!value) return null;
    if (current?.direction === value) return cleanBingxue(current, options);
    return cleanBingxue({ direction: value, major: null, minors: [] }, options);
  }
  const base = cleanBingxue(current, options);
  if (!base) return null;
  if (field === "major") return cleanBingxue({ ...base, major: value || null }, options);
  if (field.startsWith("minor:")) {
    const name = field.slice("minor:".length);
    const others = base.minors.filter((m) => m.name !== name);
    // 合計5を超える分は、いま変えた副兵法の側で切り詰める
    const room = MINOR_TOTAL - minorTotal({ minors: others });
    const level = Math.max(0, Math.min(MINOR_LEVEL_MAX, Math.trunc(Number(value) || 0), room));
    return cleanBingxue({ ...base, minors: level ? [...others, { name, level }] : others }, options);
  }
  return base;
}

// 入力欄。attr(field) は各 select に付ける属性（例：data-sim-bingxue="A.0" data-bingxue-field="major"）
export function bingxueEditorHtml({ options, value, attr, escapeHtml, escapeAttr }) {
  if (!options) {
    return `<p class="muted bingxue-empty">この武将の兵学の候補データがありません。${value?.direction ? `読み込んだ兵学（${escapeHtml(bingxueText(value))}）はそのまま使います。` : ""}</p>`;
  }
  const directions = BINGXUE_DIRECTIONS.filter((d) => options[d]);
  const current = value?.direction && options[value.direction] ? value : null;
  const pool = current ? options[current.direction] : null;
  const opt = (v, text, selected, tip = "") => `<option value="${escapeAttr(v)}" ${selected ? "selected" : ""}${tip ? ` title="${escapeAttr(tip)}"` : ""}>${escapeHtml(text)}</option>`;
  const level = (name) => current?.minors?.find((m) => m.name === name)?.level ?? 0;
  const total = minorTotal(current);
  // 読み込んだ兵学（テンプレなど）に、この武将の候補にない項目があるか（並び順は見ない）
  const sig = (b) => (b ? `${b.direction}|${b.major ?? ""}|${b.minors.map((m) => `${m.name}:${m.level}`).sort().join(",")}` : "");
  const outside = Boolean(value?.direction) && sig(cleanBingxue(value, options)) !== sig(cleanBingxue(value));
  return `<div class="bingxue-editor">
    ${outside ? `<p class="muted bingxue-empty">読み込んだ兵学：${escapeHtml(bingxueText(value))}（この武将の候補にない項目は、変更すると外れます）</p>` : ""}
    <div class="bingxue-row">
      <label class="field"><span class="field-label">兵学の系統</span><select ${attr("direction")}>${opt("", "未設定", !current)}${directions.map((d) => opt(d, d, current?.direction === d)).join("")}</select></label>
      <label class="field"><span class="field-label">主兵法</span><select ${attr("major")} ${pool ? `title="${escapeAttr((pool.major ?? []).map((n) => `${n}：${bingxueEffect(n)}`).join("\n"))}"` : "disabled"}>${opt("", pool ? "未選択" : "系統を選んでください", !current?.major)}${(pool?.major ?? []).map((n) => opt(n, n, current?.major === n, bingxueEffect(n))).join("")}</select></label>
    </div>
    ${pool ? `<div class="bingxue-minor-head"><span>副兵法</span><small class="${total > MINOR_TOTAL ? "danger-text" : ""}">合計 ${total} / ${MINOR_TOTAL}（1つLv${MINOR_LEVEL_MAX}まで）</small></div>
    <div class="bingxue-minor-grid">${pool.minor
      .map((n) => `<label class="bingxue-minor ${level(n) ? "on" : ""}" title="${escapeAttr(`${n}：${bingxueEffect(n)}`)}"><span>${escapeHtml(n)}</span><select ${attr(`minor:${n}`)}>${[0, 1, 2].map((lv) => opt(String(lv), lv ? `Lv${lv}` : "—", level(n) === lv)).join("")}</select></label>`)
      .join("")}</div>` : ""}
    ${effectsHtml(current, Boolean(pool), escapeHtml)}
  </div>`;
}

// 選んでいる主兵法・副兵法の効果（スマホではマウスを乗せられないので、選んだものは下に出す）
function effectsHtml(current, hasPool, escapeHtml) {
  const rows = [
    ...(current?.major ? [[current.major, "主兵法", bingxueEffect(current.major)]] : []),
    ...(current?.minors ?? []).map((m) => [`${m.name}Lv${m.level}`, "副兵法", bingxueEffect(m.name, m.level)]),
  ].filter(([, , text]) => text);
  const list = rows.length
    ? `<ul class="bingxue-effects">${rows.map(([name, kind, text]) => `<li><b>${escapeHtml(name)}</b><small>${kind}</small><span>${escapeHtml(text)}</span></li>`).join("")}</ul>`
    : "";
  // マウスを乗せられる画面（PC）だけに出す（styles.css の @media (hover: none) で隠す）
  return `${list}${hasPool ? `<p class="bingxue-hint muted">主兵法の欄や副兵法の候補にマウスを乗せると、効果が出ます。</p>` : ""}`;
}
