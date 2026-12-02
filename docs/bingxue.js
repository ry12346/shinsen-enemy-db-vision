// 真戦 作戦室：兵学（系統・主兵法・副兵法）の入力と表示。マイ編成と模擬戦で使う。
// 形と決まりは研究所（真戦シミュレーター）と同じ：
//   { direction: "機略", major: "破陣の勢い", minors: [{ name: "鬼気", level: 2 }, ...] }
//   主兵法は武将ごと・系統ごとの候補から1つ。副兵法は候補から選び、1つLv1〜2、重複なし、合計5まで。
// 候補は ri/ri-heroes.json の hero.bingxue（{ 武略: { major: [...], minor: [...] }, ... }）。

export const BINGXUE_DIRECTIONS = ["武略", "陣立", "機略", "臨戦"];
export const MINOR_TOTAL = 5;
export const MINOR_LEVEL_MAX = 2;
const RI_DATA_VERSION = "2.7.1";

let heroesPromise = null;
let heroIndex = null;
const key = (s) => String(s ?? "").normalize("NFKC").replace(/\s+/gu, "");

// 研究所の武将データ（模擬戦と同じファイル。2回目からはブラウザのキャッシュ）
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

// 武将名（データ帳・Qookka・研究所のどの名前でも）→ 兵学の候補。データがなければ null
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
  const opt = (v, text, selected) => `<option value="${escapeAttr(v)}" ${selected ? "selected" : ""}>${escapeHtml(text)}</option>`;
  const level = (name) => current?.minors?.find((m) => m.name === name)?.level ?? 0;
  const total = minorTotal(current);
  // 読み込んだ兵学（テンプレなど）に、この武将の候補にない項目があるか（並び順は見ない）
  const sig = (b) => (b ? `${b.direction}|${b.major ?? ""}|${b.minors.map((m) => `${m.name}:${m.level}`).sort().join(",")}` : "");
  const outside = Boolean(value?.direction) && sig(cleanBingxue(value, options)) !== sig(cleanBingxue(value));
  return `<div class="bingxue-editor">
    ${outside ? `<p class="muted bingxue-empty">読み込んだ兵学：${escapeHtml(bingxueText(value))}（この武将の候補にない項目は、変更すると外れます）</p>` : ""}
    <div class="bingxue-row">
      <label class="field"><span class="field-label">兵学の系統</span><select ${attr("direction")}>${opt("", "未設定", !current)}${directions.map((d) => opt(d, d, current?.direction === d)).join("")}</select></label>
      <label class="field"><span class="field-label">主兵法</span><select ${attr("major")} ${pool ? "" : "disabled"}>${opt("", pool ? "未選択" : "系統を選んでください", !current?.major)}${(pool?.major ?? []).map((n) => opt(n, n, current?.major === n)).join("")}</select></label>
    </div>
    ${pool ? `<div class="bingxue-minor-head"><span>副兵法</span><small class="${total > MINOR_TOTAL ? "danger-text" : ""}">合計 ${total} / ${MINOR_TOTAL}（1つLv${MINOR_LEVEL_MAX}まで）</small></div>
    <div class="bingxue-minor-grid">${pool.minor
      .map((n) => `<label class="bingxue-minor ${level(n) ? "on" : ""}"><span>${escapeHtml(n)}</span><select ${attr(`minor:${n}`)}>${[0, 1, 2].map((lv) => opt(String(lv), lv ? `Lv${lv}` : "—", level(n) === lv)).join("")}</select></label>`)
      .join("")}</div>` : ""}
  </div>`;
}
