// 真戦 作戦室 戦闘シミュレーター（独自実装の近似モデル）
//
// - 武将・戦法のデータは真戦データ帳（https://ry12346.github.io/data/）の heroes.json / skills.json を使う。
// - 戦法の効果は skills.json の説明文（Lv10の値）を読み取って処理する。説明文の書き方に合わないものは「未対応」として無視する。
// - ダメージ・回復の計算式は公式に公開されていないため、下の SIM_CONSTANTS で調整できる近似式を使う。
//   戦報の実際の結果と比べて、定数を合わせていく前提。
// DOMを使わないので、画面からもWorkerからも読み込める。

export const ENGINE_VERSION = "1.0.0";

export const SIM_CONSTANTS = {
  maxTurns: 8,
  troopDamage: 6.5, // 兵力項：係数 × √兵力
  attrDamage: 1.8, // 属性差項：（攻撃側の武勇/知略 − 防御側の統率/知略）× 係数
  minDamageRatio: 0.15, // 属性差で下がっても兵力項のこの割合は残す
  healTroop: 2.5, // 回復：係数 × √兵力
  healAttr: 1.2, // 回復：知略（または武勇）× 係数
  critMultiplier: 1.5, // 会心・奇策のダメージ倍率
  // 部隊の兵種Lv＝兵舎Lv（既定5）＋3人の特性（槍術Ⅱなど）の合計。上限は10（＋「レベル上限+N」の特性）。
  // 研究所（真戦シミュレーター）と同じ決め方。戦報の部隊表示も「全員0なら5」「1+3+2なら上限の10」になる。
  troopLevelStat: 0.02, // 兵種Lv1につき武勇・知略・統率 +2%
  baseTroopLevel: 5,
  troopLevelCap: 10,
  pointsPerTenLevels: 10, // 10レベルごとの振り分けポイント
  pointsPerDupe: 10, // 凸1回ごとの振り分けポイント
  defaultTroops: 10000,
  defaultActiveRate: 0.35, // 発動確率が不明な能動戦法
  woundedRatio: 0.9, // ダメージのうち負傷兵（回復で戻せる兵）になる割合
};

// ---------------------------------------------------------------- 乱数
export function makeRng(seed = Date.now()) {
  let a = (Number(seed) >>> 0) || 1;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    chance: (p) => next() < p,
    pick: (list) => list[Math.floor(next() * list.length)],
    range: (min, max) => min + next() * (max - min),
  };
}

// ---------------------------------------------------------------- 説明文の読み取り
const KIND_PASSIVE = new Set(["指揮", "受動", "兵種", "陣法"]);
const STAT_NAMES = { 武勇: "bu", 知略: "chi", 統率: "tou", 速度: "spd" };
const STATUS_WORDS = {
  威圧: "stun",
  混乱: "confuse",
  無策: "silence",
  封撃: "disarm",
  挑発: "taunt",
  洞察: "insight",
  先攻: "first",
  連撃: "double",
  回避: "evade",
};
export const STATUS_LABELS = {
  stun: "威圧",
  confuse: "混乱",
  silence: "無策",
  disarm: "封撃",
  taunt: "挑発",
  insight: "洞察",
  first: "先攻",
  double: "連撃",
  evade: "回避",
  counter: "反撃",
};
const CONTROL_STATUSES = new Set(["stun", "confuse", "silence", "disarm", "taunt"]);
const DOT_WORDS = ["火傷", "燃焼", "水攻め", "中毒", "消沈", "潰走", "一撃状態"];
const MOD_LABELS = {
  dmgDealt: "与ダメージ",
  physDealt: "兵刃与ダメージ",
  stratDealt: "計略与ダメージ",
  dmgTaken: "被ダメージ",
  physTaken: "兵刃被ダメージ",
  stratTaken: "計略被ダメージ",
  healRecv: "回復効果",
  crit: "会心",
  critS: "奇策",
  critDmg: "会心ダメージ",
  rateUp: "発動確率",
  lifesteal: "与ダメージ回復",
};

const NUM = String.raw`([\d.]+)\s*%?\s*(?:→\s*([\d.]+)\s*%?)?`;

function lv10(a, b) {
  const v = Number(b ?? a);
  return Number.isFinite(v) ? v : null;
}

function normalizeDesc(text) {
  return String(text ?? "")
    .replace(/\r/g, "")
    .replace(/\(/g, "（")
    .replace(/\)/g, "）")
    .replace(/[～~〜]/g, "～")
    .replace(/撤軍/g, "敵軍")
    .replace(/\s*→\s*/g, "→")
    .replace(/(\d)\s+(ターン)/g, "$1$2")
    .replace(/(\d)\s+%/g, "$1%")
    .replace(/[ \t]+/g, " ")
    // 括弧の中の「。」で文が切れないようにする
    .replace(/（[^）]*）/g, (m) => m.replace(/。/g, "、").replace(/\n/g, ""))
    // 値の直後の「（統率依存）」などは計算に使わないので外す（「増加」「低下」までの距離を縮める）
    .replace(/([\d%])（[^）（]*依存[^）（]*）/g, "$1")
    .replace(/([\d%])（重ねがけ[^）]*）/g, "$1");
}

// 対象の言い方 → { side, min, max }
// side: enemy / ally（自身を含む）/ others（自身以外の味方）/ self / target（直前の対象）/ enemyMain / allyMain / all
const TARGET_RE =
  /(敵軍大将|敵軍全体(?:（3名）)?|敵軍単体\/複数（(\d)～(\d)名）|敵軍複数（(\d)(?:～(\d))?名）|敵軍単体|自軍大将|友軍大将|自軍全体(?:（3名）)?|自軍複数（(\d)(?:～(\d))?名）|友軍複数（(\d)(?:～(\d))?名）|自軍単体|友軍単体|自身|攻撃対象|対象|双方全体|敵軍・自軍全体|敵軍武将|敵武将|攻撃者)/g;

function targetFromMatch(m) {
  const word = m[1];
  if (word === "敵軍大将") return { side: "enemyMain", min: 1, max: 1 };
  if (word.startsWith("敵軍全体")) return { side: "enemy", min: 3, max: 3 };
  if (word.startsWith("敵軍単体/複数")) return { side: "enemy", min: Number(m[2]), max: Number(m[3]) };
  if (word.startsWith("敵軍複数")) return { side: "enemy", min: Number(m[4]), max: Number(m[5] ?? m[4]) };
  if (word === "敵軍単体") return { side: "enemy", min: 1, max: 1 };
  if (word === "自軍大将" || word === "友軍大将") return { side: "allyMain", min: 1, max: 1 };
  if (word.startsWith("自軍全体")) return { side: "ally", min: 3, max: 3 };
  if (word.startsWith("自軍複数")) return { side: "ally", min: Number(m[6]), max: Number(m[7] ?? m[6]) };
  if (word.startsWith("友軍複数")) return { side: "others", min: Number(m[8]), max: Number(m[9] ?? m[8]) };
  if (word === "自軍単体") return { side: "ally", min: 1, max: 1 };
  if (word === "友軍単体") return { side: "others", min: 1, max: 1 };
  if (word === "自身") return { side: "self", min: 1, max: 1 };
  if (word === "双方全体" || word === "敵軍・自軍全体") return { side: "all", min: 6, max: 6 };
  if (word === "敵軍武将" || word === "敵武将" || word === "攻撃者") return { side: "enemy", min: 1, max: 1 };
  return { side: "target", min: 1, max: 1 };
}

function targetFromText(text) {
  TARGET_RE.lastIndex = 0;
  const m = TARGET_RE.exec(normalizeDesc(text));
  return m ? targetFromMatch(m) : null;
}

function findTargets(sentence, sentenceIndex = 0) {
  const list = [];
  TARGET_RE.lastIndex = 0;
  let m;
  while ((m = TARGET_RE.exec(sentence))) list.push({ index: m.index, end: m.index + m[0].length, sentence: sentenceIndex, target: targetFromMatch(m) });
  return list;
}

function nearestTarget(targets, index, fallback) {
  let found = null;
  for (const t of targets) {
    if (t.index <= index) found = t;
    else break;
  }
  // 同じ言い方の対象を指す効果は、発動時に同じ武将へかける（key が同じものは選び直さない）
  if (found) return { ...found.target, key: `${found.sentence}:${found.index}` };
  return fallback ? { ...fallback, key: fallback.key ?? "default" } : fallback;
}

function turnsNear(sentence, index, fallback) {
  // 効果の前にある「Nターンの間」を優先し、なければ後ろの「Nターン持続」。
  const before = sentence.slice(0, index);
  const after = sentence.slice(index);
  const b = [...before.matchAll(/(\d+)ターンの間/g)].pop();
  if (b) return Number(b[1]);
  const a = after.match(/^[^。]*?(\d+)ターン(?:持続|の間)/);
  if (a) return Number(a[1]);
  return fallback;
}

function chanceNear(sentence, index) {
  const before = sentence.slice(Math.max(0, index - 30), index);
  const m = [...before.matchAll(/([\d.]+)%(?:→([\d.]+)%)?の確率/g)].pop();
  return m ? lv10(m[1], m[2]) / 100 : null;
}

function statDependence(text) {
  if (/武勇と知略のうち高い方|武勇または知略の高い方|高い方に依存/.test(text)) return "max";
  if (/武勇依存/.test(text)) return "bu";
  if (/統率依存/.test(text)) return "tou";
  if (/速度依存/.test(text)) return "spd";
  return "chi";
}

// 1文から効果を拾う。拾った範囲は masked で隠して二重に拾わないようにする。
function parseSentence(sentence, ctx) {
  const effects = [];
  let masked = sentence;
  const mask = (start, end) => {
    masked = masked.slice(0, start) + "＿".repeat(end - start) + masked.slice(end);
  };
  // 「溜め」「最大時は〜」のような重ねがけの上限の説明は、常に効く値ではないので読まない
  if (/最大時|「溜め」|スタック|撃破した場合|兵力の損失/.test(sentence)) return { effects: [], unparsed: sentence };
  // 条件（「対象が封撃状態の場合」など）は状態付与と誤読しやすいので先に隠す
  for (const m of [...masked.matchAll(/(?:対象|自身|敵軍|自軍)[^、。]{0,12}?が(?:すでに)?[^、。]{0,16}?(?:状態|中)(?:の場合|であれば)/g)]) {
    mask(m.index, m.index + m[0].length);
  }
  // 「封撃・無策・威圧のいずれかに対する耐性」は状態の付与ではない
  for (const m of [...masked.matchAll(/[^、。（]{0,30}?(?:に対する耐性|への耐性|耐性を)/g)]) {
    mask(m.index, m.index + m[0].length);
  }
  const targets = findTargets(sentence, ctx.sentenceIndex ?? 0);
  const defTarget = ctx.defaultTarget;
  const defTurns = ctx.passive ? 99 : 1;

  // 持続ダメージ
  for (const word of DOT_WORDS) {
    const re = new RegExp(`${word}[^（。、]{0,4}(?:（([^）]*)）)?`, "g");
    for (const m of [...masked.matchAll(re)]) {
      const inner = m[1] ?? "";
      let rm = inner.match(new RegExp(`ダメージ率\\s*${NUM}`));
      if (!rm) rm = sentence.match(new RegExp(`ダメージ率\\s*${NUM}`));
      // 「以下のいずれか1種を付与（ダメージ率56%）：火傷（知略依存）、水攻め…」のように前の文に値がある書き方
      const listed = /依存/.test(inner) && ctx.descRate != null;
      if (!rm && !listed && !/付与|状態/.test(sentence)) continue;
      const rate = rm ? lv10(rm[1], rm[2]) : listed ? ctx.descRate : 50;
      if (rate == null) continue;
      const stat = word === "潰走" || word === "一撃状態" ? (/高い方/.test(inner) ? "max" : "bu") : statDependence(inner || sentence);
      effects.push({
        t: "dot",
        name: word.replace("状態", ""),
        target: nearestTarget(targets, m.index, ctx.carryTarget ?? defTarget),
        rate: rate / 100,
        stat,
        turns: turnsNear(sentence, m.index, ctx.passive ? 99 : 2),
        chance: chanceNear(sentence, m.index),
        ignoreDef: /防御無視/.test(inner),
      });
      mask(m.index, m.index + m[0].length);
      if (word === "火傷" && /水攻め|中毒|消沈|潰走/.test(sentence)) break; // 「いずれか1種」は最初の1つだけ
    }
  }

  // 反撃
  for (const m of [...masked.matchAll(new RegExp(`反撃[^（。]{0,20}（ダメージ率\\s*${NUM}[^）]*）`, "g"))]) {
    const rate = lv10(m[1], m[2]);
    if (rate == null) continue;
    effects.push({ t: "status", status: "counter", target: nearestTarget(targets, m.index, { side: "self", min: 1, max: 1 }), turns: turnsNear(sentence, m.index, defTurns), rate: rate / 100 });
    mask(m.index, m.index + m[0].length);
  }

  // ダメージ
  const dmgRes = [
    new RegExp(`(兵刃|計略)?(?:ダメージ|攻撃)[^（。、]{0,6}（(?:ダメージ率\\s*)?${NUM}([^）]*)）`, "g"),
    new RegExp(`${NUM}の(兵刃|計略)ダメージ`, "g"),
  ];
  for (const [ri, re] of dmgRes.entries()) {
    for (const m of [...masked.matchAll(re)]) {
      const [rate, dword, extra] = ri === 0 ? [lv10(m[2], m[3]), m[1], m[4] ?? ""] : [lv10(m[1], m[2]), m[3], ""];
      if (rate == null || rate <= 0) continue;
      const before = masked.slice(Math.max(0, m.index - 8), m.index);
      if (/被|与$/.test(before)) continue; // 「与ダメージ」「被ダメージ」は別処理
      const dtype = dword === "兵刃" ? "phys" : dword === "計略" ? "strat" : /高い方|武勇または知略/.test(extra) ? "max" : /兵略/.test(extra) ? "max" : "phys";
      const hits = (() => {
        const hm = sentence.slice(m.index, m.index + 30).match(/(\d)～(\d)回/);
        return hm ? [Number(hm[1]), Number(hm[2])] : [1, 1];
      })();
      effects.push({
        t: "damage",
        dtype,
        target: nearestTarget(targets, m.index, defTarget),
        rate: rate / 100,
        hits,
        ignoreDef: /防御無視/.test(extra),
        chance: chanceNear(sentence, m.index),
      });
      mask(m.index, m.index + m[0].length);
    }
  }

  // 回復・休養・回生
  const healRes = [
    new RegExp(`(休養|回生)?[^（。]{0,12}回復(?:効果)?[^（。]{0,4}（(?:回復率\\s*)?${NUM}([^）]*)）`, "g"),
    new RegExp(`(休養|回生)[^（。]{0,10}（[^）]{0,12}?回復率\\s*${NUM}([^）]*)）`, "g"),
  ];
  for (const re of healRes) {
    for (const m of [...masked.matchAll(re)]) {
      const rate = lv10(m[2], m[3]);
      if (rate == null) continue;
      const keyAt = m.index + Math.max(0, m[0].search(/回復|休養|回生/));
      const around = sentence.slice(Math.max(0, m.index - 12), m.index + m[0].length);
      const kind = /休養/.test(around) ? "hot" : /回生/.test(around) ? "regen" : "heal";
      const countMatch = around.match(/回生を(\d+)回/);
      effects.push({
        t: kind,
        target: nearestTarget(targets, keyAt, kind === "heal" ? { side: "self", min: 1, max: 1 } : defTarget),
        rate: rate / 100,
        stat: /武勇依存/.test(m[4] ?? "") || /武勇依存/.test(sentence.slice(keyAt, keyAt + 40)) ? "bu" : "chi",
        turns: kind === "heal" ? 0 : turnsNear(sentence, keyAt, ctx.passive ? 99 : 2),
        charges: countMatch ? Number(countMatch[1]) : 0,
        chance: chanceNear(sentence, keyAt),
      });
      mask(m.index, m.index + m[0].length);
    }
  }

  // 会心・奇策・与ダメージ回復
  for (const m of [...masked.matchAll(new RegExp(`${NUM}の(会心|奇策|暗心攻|離反)`, "g"))]) {
    const v = lv10(m[1], m[2]);
    if (v == null) continue;
    const mod = m[3] === "会心" ? "crit" : m[3] === "奇策" ? "critS" : "lifesteal";
    effects.push({ t: "mod", mod, target: nearestTarget(targets, m.index, defTarget), value: v / 100, turns: turnsNear(sentence, m.index, defTurns) });
    mask(m.index, m.index + m[0].length);
  }
  for (const m of [...masked.matchAll(new RegExp(`(会心ダメージ|会心ダメージ率)[がを]?\\s*\\+?${NUM}`, "g"))]) {
    const v = lv10(m[2], m[3]);
    if (v == null) continue;
    effects.push({ t: "mod", mod: "critDmg", target: nearestTarget(targets, m.index, defTarget), value: v / 100, turns: turnsNear(sentence, m.index, defTurns) });
    mask(m.index, m.index + m[0].length);
  }

  // 与ダメージ・被ダメージ・回復効果・発動確率
  const modRe = new RegExp(`(兵刃|計略)?(与ダメージ|被ダメージ|回復効果|発動確率|発動率)(?:上昇効果)?[がを]?\\s*${NUM}\\s*(増加|上昇|低下|減少)?`, "g");
  for (const m of [...masked.matchAll(modRe)]) {
    const v = lv10(m[3], m[4]);
    if (v == null) continue;
    const after = masked.slice(m.index + m[0].length, m.index + m[0].length + 6);
    const word = m[5] || (after.match(/^[^。]{0,4}(増加|上昇|低下|減少)/)?.[1] ?? "");
    if (!word) continue;
    const sign = /低下|減少/.test(word) ? -1 : 1;
    let mod;
    if (m[2] === "与ダメージ") mod = m[1] === "兵刃" ? "physDealt" : m[1] === "計略" ? "stratDealt" : "dmgDealt";
    else if (m[2] === "被ダメージ") mod = m[1] === "兵刃" ? "physTaken" : m[1] === "計略" ? "stratTaken" : "dmgTaken";
    else if (m[2] === "回復効果") mod = "healRecv";
    else mod = "rateUp";
    const pre = masked.slice(Math.max(0, m.index - 4), m.index);
    const target = /対象の$|対象が$/.test(pre) ? { side: "target", min: 1, max: 1 } : nearestTarget(targets, m.index, mod === "rateUp" ? { side: "self", min: 1, max: 1 } : defTarget);
    effects.push({ t: "mod", mod, target, value: (sign * v) / 100, turns: turnsNear(sentence, m.index, defTurns) });
    mask(m.index, m.index + m[0].length);
  }
  // 「X%の与ダメージ上昇効果を付与」
  for (const m of [...masked.matchAll(new RegExp(`${NUM}の(兵刃|計略)?(与ダメージ|被ダメージ)(上昇|低下)`, "g"))]) {
    const v = lv10(m[1], m[2]);
    if (v == null) continue;
    const sign = m[5] === "低下" ? -1 : 1;
    const mod = (m[3] === "兵刃" ? "phys" : m[3] === "計略" ? "strat" : "dmg") + (m[4] === "与ダメージ" ? "Dealt" : "Taken");
    effects.push({ t: "mod", mod, target: nearestTarget(targets, m.index, defTarget), value: (sign * v) / 100, turns: turnsNear(sentence, m.index, defTurns) });
    mask(m.index, m.index + m[0].length);
  }

  // 属性の増減
  const statRe = new RegExp(`((?:武勇|知略|統率|速度|全属性)(?:[・と、](?:武勇|知略|統率|速度))*)が\\s*${NUM}(%)?\\s*(増加|上昇|減少|低下)`, "g");
  for (const m of [...masked.matchAll(statRe)]) {
    const v = lv10(m[2], m[3]);
    if (v == null) continue;
    const pct = Boolean(m[4]) || /%/.test(m[0]);
    const sign = /減少|低下/.test(m[5]) ? -1 : 1;
    const pre = masked.slice(Math.max(0, m.index - 4), m.index);
    const target = /対象の$/.test(pre) ? { side: "target", min: 1, max: 1 } : nearestTarget(targets, m.index, defTarget);
    const words = m[1].includes("全属性") ? Object.keys(STAT_NAMES) : m[1].split(/[・と、]/);
    for (const word of words.filter((w) => STAT_NAMES[w])) {
      effects.push({ t: "stat", stat: STAT_NAMES[word], target, value: sign * v, pct, turns: turnsNear(sentence, m.index, defTurns) });
    }
    mask(m.index, m.index + m[0].length);
  }
  for (const m of [...masked.matchAll(new RegExp(`${NUM}の(武勇|知略|統率|速度)`, "g"))]) {
    const v = lv10(m[1], m[2]);
    if (v == null) continue;
    effects.push({ t: "stat", stat: STAT_NAMES[m[3]], target: nearestTarget(targets, m.index, defTarget), value: v, pct: false, turns: turnsNear(sentence, m.index, defTurns) });
    mask(m.index, m.index + m[0].length);
  }

  // 状態（制御・強化）
  for (const [word, status] of Object.entries(STATUS_WORDS)) {
    const re = new RegExp(word, "g");
    for (const m of [...masked.matchAll(re)]) {
      const around = masked.slice(m.index, m.index + 20);
      const before = masked.slice(Math.max(0, m.index - 6), m.index);
      if (/状態でない|免疫|解除|浄化|耐性|しない/.test(around) || /耐性/.test(sentence.slice(m.index, m.index + 20)) || /効果|の確率/.test(around.slice(word.length, word.length + 3))) continue;
      if (!/付与|獲得|にする|状態|を得|になる/.test(masked.slice(Math.max(0, m.index - 10), m.index + 24))) continue;
      if (/^[をにの]?無効/.test(around.slice(word.length))) continue;
      effects.push({
        t: "status",
        status,
        target: nearestTarget(targets, m.index, CONTROL_STATUSES.has(status) ? defTarget : { side: "self", min: 1, max: 1 }),
        turns: turnsNear(sentence, m.index, status === "evade" || status === "insight" || status === "first" ? defTurns : ctx.passive ? 1 : 1),
        chance: chanceNear(sentence, m.index),
      });
      mask(m.index, m.index + word.length);
      void before;
    }
  }

  // 浄化
  if (/浄化/.test(masked) && !/浄化不可/.test(masked)) {
    const i = masked.indexOf("浄化");
    effects.push({ t: "cleanse", target: nearestTarget(targets, i, { side: "self", min: 1, max: 1 }) });
  }

  for (const e of effects) {
    if ((e.t === "damage" || e.t === "dot") && ["ally", "others", "self", "allyMain"].includes(e.target?.side)) {
      e.target = { side: "enemy", min: 1, max: 1, key: `${ctx.sentenceIndex ?? 0}:enemy` };
    }
  }

  // 拾えなかった重要語
  const leftovers = masked.match(/ダメージ|回復|付与|獲得|増加|上昇|低下|減少/g);
  return { effects, unparsed: leftovers && !effects.length ? sentence : "" };
}

// 戦法1つを、シミュレーターが使う形に変える
export function parseSkill(skill) {
  const kind = skill?.kind ?? "能動";
  const passive = KIND_PASSIVE.has(kind);
  const desc = normalizeDesc(skill?.desc ?? "");
  const main = desc.split(/大将技[：:]/)[0];
  const rateMatch = String(skill?.rate ?? "").match(/([\d.]+)%(?:→([\d.]+)%)?/);
  const rateKnown = Boolean(rateMatch);
  let rate = rateMatch ? lv10(rateMatch[1], rateMatch[2]) / 100 : passive ? 1 : SIM_CONSTANTS.defaultActiveRate;
  const inlineRate = main.match(/発動確率\s*([\d.]+)%(?:→([\d.]+)%)?）/);
  if (inlineRate) rate = lv10(inlineRate[1], inlineRate[2]) / 100;

  const defaultTarget = targetFromText(skill?.target ?? "") ?? { side: kind === "突撃" ? "target" : "enemy", min: 1, max: 1 };
  const prepMatch = main.match(/(\d+)ターンの準備後/);
  const fromMatch = main.match(/(\d+)ターン目(?:以降|から)/);
  const untilMatch = main.match(/(\d+)ターン目まで|最初の(\d+)ターン|戦闘開始後(?:の)?(\d+)ターン(?:の間|目まで)/);
  const placeholder = /○/.test(main);
  const descRateMatch = main.match(new RegExp(`ダメージ率\\s*${NUM}`));
  const descRate = descRateMatch ? lv10(descRateMatch[1], descRateMatch[2]) : null;
  // 「風・林・火・山の順で」のように、行ごとの効果を順番に1つずつ発動する戦法
  const rotate = /の順で/.test(main) && (main.match(/\n[^\n：]{1,3}：/g) ?? []).length >= 2;
  const everyMatch = main.match(/(\d+)ターンごと/);

  const effects = [];
  const unparsed = [];
  const ctx = { passive, defaultTarget };
  let carryTarget = null;
  let group = -1;
  for (const [sentenceIndex, raw] of main.split(/[。\n；;]/).entries()) {
    const sentence = raw.trim();
    if (!sentence) continue;
    const label = rotate ? sentence.match(/^([^：]{1,3})：/) : null;
    if (label) group += 1;
    // 受動・指揮で「毎ターン」「行動する前」とある文は、毎ターンの行動時に判定する
    const repeat = passive && /毎ターン|ターンごと|行動する前|行動前|行動時|行動が終了するたび|行動後|受けた際|受けると|受けた時|受けるたび|を受けた|発動時|発動した際|通常攻撃後/.test(sentence);
    const result = parseSentence(sentence, { ...ctx, sentenceIndex, descRate, carryTarget });
    for (const e of result.effects) {
      if (repeat) e.repeat = true;
      if (label) e.group = group;
      if ((repeat || label) && e.turns === 99) e.turns = 1;
    }
    effects.push(...result.effects);
    if (result.unparsed) unparsed.push(result.unparsed);
    const found = findTargets(sentence, sentenceIndex);
    if (found.length) {
      const last = found[found.length - 1];
      carryTarget = { ...last.target, key: `${sentenceIndex}:${last.index}` };
    }
  }
  if (/いずれか1[種つ]/.test(main)) for (const e of effects) if (e.t === "dot" || e.t === "status") e.pickOne = true;
  const perTurn = passive && (rotate || effects.some((e) => e.repeat));
  const perTurnChance = 1;

  // 「◯ターン目まで」は持続ターンに読み替える
  const until = untilMatch ? Number(untilMatch[1] ?? untilMatch[2] ?? untilMatch[3]) : null;
  if (passive && until) for (const e of effects) if (e.turns === 99) e.turns = until;

  let coverage = "full";
  if (placeholder || !effects.length) coverage = "none";
  else if (unparsed.length || !rateKnown && !passive) coverage = "partial";

  return {
    name: skill?.name ?? "",
    kind,
    passive,
    rate,
    rateKnown,
    troops: Array.isArray(skill?.troops) ? skill.troops : [],
    prep: prepMatch ? Number(prepMatch[1]) : 0,
    fromTurn: fromMatch ? Number(fromMatch[1]) : passive ? 0 : 1,
    perTurn,
    perTurnChance,
    rotate,
    groups: rotate ? group + 1 : 0,
    every: everyMatch ? Number(everyMatch[1]) : 1,
    effects,
    unparsed,
    coverage,
  };
}

// 特性（凸で解放）を読み取る。属性・与/被ダメージ・会心など、戦闘中ずっと効くものだけ。
export function parseTrait(effectText) {
  const text = normalizeDesc(effectText);
  const out = [];
  if (/ターン目|の場合|確率|毎ターン/.test(text)) return out; // 条件付きは対象外
  // 「武勇+2.5%」「知略が2.5%上昇」
  for (const m of text.matchAll(/(武勇|知略|統率|速度)(?:\+|が\s*)([\d.]+)(%)?(?:\s*(?:上昇|増加))?/g)) {
    out.push({ t: "stat", stat: STAT_NAMES[m[1]], value: Number(m[2]), pct: Boolean(m[3]) });
  }
  // 「与ダメージが1.6%増加」（「与ダメージ+1.6%」は下で読む）
  for (const m of text.matchAll(/(兵刃|計略)?(与ダメージ|被ダメージ)が\s*([\d.]+)%\s*(増加|上昇|低下|減少)/g)) {
    const kind = m[2] === "与ダメージ" ? "Dealt" : "Taken";
    const mod = (m[1] === "兵刃" ? "phys" : m[1] === "計略" ? "strat" : "dmg") + kind;
    out.push({ t: "mod", mod, value: ((/低下|減少/.test(m[4]) ? -1 : 1) * Number(m[3])) / 100 });
  }
  for (const m of text.matchAll(/(兵刃|計略)?(与ダメージ|被ダメージ)([+\-−])([\d.]+)%/g)) {
    const kind = m[2] === "与ダメージ" ? "Dealt" : "Taken";
    const mod = (m[1] === "兵刃" ? "phys" : m[1] === "計略" ? "strat" : "dmg") + kind;
    const sign = m[3] === "+" ? 1 : -1;
    out.push({ t: "mod", mod, value: (sign * Number(m[4])) / 100 });
  }
  for (const m of text.matchAll(/(会心ダメージ率|会心率|奇策率)\+([\d.]+)%/g)) {
    const mod = m[1] === "会心ダメージ率" ? "critDmg" : m[1] === "会心率" ? "crit" : "critS";
    out.push({ t: "mod", mod, value: Number(m[2]) / 100 });
  }
  // 「部隊の足軽レベル+2」「部隊の足軽・弓兵レベル+2」「部隊の足軽レベルが2増加」
  for (const m of text.matchAll(/部隊の((?:足軽|騎兵|弓兵|鉄砲|兵器)(?:[・と](?:足軽|騎兵|弓兵|鉄砲|兵器))*)レベル(?:が)?\s*\+?\s*(\d+)/g)) {
    const cap = text.slice(m.index).match(/レベル上限(?:が)?\s*\+?\s*(\d+)/);
    for (const troop of m[1].split(/[・と]/)) out.push({ t: "troopLevel", troop, value: Number(m[2]), cap: cap ? Number(cap[1]) : 0 });
  }
  return out;
}

// ---------------------------------------------------------------- データ
export function prepareData(heroes, skills) {
  const heroByName = new Map();
  for (const h of heroes ?? []) if (h?.name) heroByName.set(h.name, h);
  const skillByName = new Map();
  const parsed = new Map();
  for (const s of skills ?? []) {
    if (!s?.name) continue;
    skillByName.set(s.name, s);
    parsed.set(s.name, parseSkill(s));
  }
  return { heroes: heroes ?? [], skills: skills ?? [], heroByName, skillByName, parsed };
}

export function statAtLevel(hero, key, level) {
  const pair = hero?.stats?.[key];
  if (!Array.isArray(pair)) return 0;
  return Number(pair[0] || 0) + Number(pair[1] || 0) * (Math.max(1, level) - 1);
}

const DUPE_TRAIT_RANKS = { 無凸: 0, "1凸": 1, "2凸": 2, "3凸": 3, "4凸": 4, "5凸": 5 };

// 編成の1枠（武将名・レベル・凸・戦法・兵力・振り先）を、戦闘用の武将に変える
export function buildUnit(data, member, side, slot, team) {
  const hero = data.heroByName.get(member?.hero ?? member?.name ?? "") ?? null;
  const level = clampInt(member?.level ?? 50, 1, 50);
  const dupe = clampInt(member?.dupe ?? 0, 0, 5);
  const base = {};
  for (const key of ["bu", "chi", "tou", "spd"]) base[key] = hero ? statAtLevel(hero, key, level) : Number(member?.stats?.[key] ?? 0);
  if (!hero && member?.stats) for (const key of ["bu", "chi", "tou", "spd"]) base[key] = Number(member.stats[key] ?? 0);
  // 振り分けポイント
  const points = Math.floor(level / 10) * SIM_CONSTANTS.pointsPerTenLevels + dupe * SIM_CONSTANTS.pointsPerDupe;
  const alloc = member?.alloc && member.alloc !== "auto" ? member.alloc : base.bu >= base.chi ? "bu" : "chi";
  if (hero && points && STAT_KEYS.has(alloc)) base[alloc] += points;

  const notes = [];
  const traitEffects = [];
  // 兵種レベルの加算は、凸で解放される特性（槍術Ⅱなど）から。兵種ボーナス（troopBonus）は同じ特性を
  // まとめた値なので重ねて足さない。特性に兵種レベルの記述が無い武将だけ troopBonus を使う。
  // この武将が部隊の兵種Lvに足す値（解放済みの特性の合計）と、上限の上乗せ
  let troopLevelBonus = 0;
  let troopLevelCapBonus = 0;
  for (const trait of hero?.traits ?? []) {
    const need = DUPE_TRAIT_RANKS[trait.rank] ?? 0;
    if (dupe < need) continue;
    for (const e of parseTrait(trait.effect)) {
      if (e.t === "troopLevel") {
        if (e.troop === team?.troopType) {
          troopLevelBonus += e.value;
          troopLevelCapBonus += e.cap || 0;
        }
      } else traitEffects.push({ ...e, source: trait.name });
    }
  }

  const skills = [];
  const names = Array.isArray(member?.skills) ? member.skills : [];
  const unique = hero?.uniqueSkill && !names.includes(hero.uniqueSkill) ? [hero.uniqueSkill] : [];
  for (const name of [...unique, ...names].slice(0, 3)) {
    if (!name) continue;
    const def = data.parsed.get(name);
    if (!def) {
      notes.push(`戦法「${name}」がデータにありません`);
      continue;
    }
    if (def.kind === "兵種" && def.troops.length && !def.troops.includes(team?.troopType)) {
      notes.push(`兵種戦法「${name}」は${team?.troopType || "兵種未設定"}では使えません`);
      continue;
    }
    skills.push(def);
  }
  const maxTroops = clampInt(member?.troops ?? SIM_CONSTANTS.defaultTroops, 1, 30000);
  return {
    id: `${side}${slot}`,
    side,
    slot,
    isMain: slot === 0,
    name: hero?.name ?? member?.hero ?? member?.name ?? "（不明）",
    known: Boolean(hero),
    level,
    dupe,
    base,
    troopLevel: 0, // 部隊全体の値。simulateBattle で3人分を合計して入れる
    troopLevelBonus,
    troopLevelCapBonus,
    troops: maxTroops,
    maxTroops,
    wounded: 0,
    skills,
    traitEffects,
    notes,
    statBuffs: [],
    mods: [],
    statuses: [],
    dots: [],
    hots: [],
    prep: new Map(),
    regen: [],
    totals: { dealt: 0, healed: 0, taken: 0 },
  };
}

const STAT_KEYS = new Set(["bu", "chi", "tou", "spd"]);

// 部隊の兵種Lv。戦報や観測から部隊の値（troopLevelTotal）が分かっていればそれを使い、
// なければ「基礎（team.troopLevel、既定5）＋3人の特性の合計」を上限で切る。
export function armyTroopLevel(team, units) {
  const capBonus = units.reduce((sum, u) => sum + (u.troopLevelCapBonus || 0), 0);
  const cap = SIM_CONSTANTS.troopLevelCap + capBonus;
  if (team?.troopLevelTotal != null && team.troopLevelTotal !== "") return clampInt(team.troopLevelTotal, 0, cap);
  const base = team?.troopLevel == null || team.troopLevel === "" ? SIM_CONSTANTS.baseTroopLevel : Number(team.troopLevel);
  const traits = units.reduce((sum, u) => sum + (u.troopLevelBonus || 0), 0);
  return clampInt(base + traits, 0, cap);
}

function clampInt(value, min, max) {
  const n = Math.trunc(Number(value));
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

// ---------------------------------------------------------------- 戦闘
function alive(u) {
  return u.troops > 0;
}

function stat(u, key) {
  let v = u.base[key] ?? 0;
  if (key !== "spd") v *= 1 + u.troopLevel * SIM_CONSTANTS.troopLevelStat;
  let pct = 0;
  for (const b of u.statBuffs) if (b.stat === key) {
    if (b.pct) pct += b.value / 100;
    else v += b.value;
  }
  for (const e of u.traitEffects) if (e.t === "stat" && e.stat === key) {
    if (e.pct) pct += e.value / 100;
    else v += e.value;
  }
  return Math.max(0, v * (1 + pct));
}

function modSum(u, mod) {
  let v = 0;
  for (const m of u.mods) if (m.mod === mod) v += m.value;
  for (const e of u.traitEffects) if (e.t === "mod" && e.mod === mod) v += e.value;
  return v;
}

function hasStatus(u, status) {
  return u.statuses.some((s) => s.status === status);
}

function statusOf(u, status) {
  return u.statuses.find((s) => s.status === status) ?? null;
}

export function simulateBattle(data, teamA, teamB, options = {}) {
  const rng = makeRng(options.seed ?? Math.floor(Math.random() * 2 ** 31));
  const withLog = options.log !== false;
  const log = [];
  const units = [
    ...teamA.members.slice(0, 3).map((m, i) => buildUnit(data, m, "A", i, teamA)),
    ...teamB.members.slice(0, 3).map((m, i) => buildUnit(data, m, "B", i, teamB)),
  ].filter((u) => u.maxTroops > 0);
  const sideUnits = (side) => units.filter((u) => u.side === side);
  const troopLevels = {};
  for (const [side, team] of [["A", teamA], ["B", teamB]]) {
    troopLevels[side] = armyTroopLevel(team, sideUnits(side));
    for (const u of sideUnits(side)) u.troopLevel = troopLevels[side];
  }
  const enemiesOf = (u) => units.filter((x) => x.side !== u.side && alive(x));
  const alliesOf = (u) => units.filter((x) => x.side === u.side && alive(x));
  let turn = 0;
  const write = (actor, text) => {
    if (withLog) log.push({ turn, actor: actor ? `${actor.side === "A" ? "自" : "敵"}・${actor.name}` : "", side: actor?.side ?? "", text });
  };

  const pickTargets = (u, target, ctx) => {
    const n = target.min === target.max ? target.min : rng.chance(0.5) ? target.min : target.max;
    const take = (list, count) => {
      const pool = [...list];
      const out = [];
      while (pool.length && out.length < count) out.push(pool.splice(Math.floor(rng.next() * pool.length), 1)[0]);
      return out;
    };
    switch (target.side) {
      case "self":
        return [u];
      case "enemyMain": {
        const main = units.find((x) => x.side !== u.side && x.isMain && alive(x));
        return main ? [main] : take(enemiesOf(u), 1);
      }
      case "allyMain": {
        const main = units.find((x) => x.side === u.side && x.isMain && alive(x));
        return main ? [main] : [u];
      }
      case "ally":
        return take(alliesOf(u), n);
      case "others": {
        const others = alliesOf(u).filter((x) => x !== u);
        return others.length ? take(others, n) : [u];
      }
      case "all":
        return units.filter(alive);
      case "target":
        if (ctx?.targets?.length) return ctx.targets.filter(alive);
        return take(enemiesOf(u), 1);
      case "enemy":
      default: {
        if (hasStatus(u, "confuse")) return take(units.filter((x) => alive(x) && x !== u), n);
        return take(enemiesOf(u), n);
      }
    }
  };

  const damage = (src, tgt, rate, dtype, label, opts = {}) => {
    if (!alive(tgt) || rate <= 0) return 0;
    if (hasStatus(tgt, "evade") && rng.chance(0.5)) {
      write(tgt, `${label}を回避`);
      return 0;
    }
    let type = dtype;
    if (type === "max") type = stat(src, "bu") >= stat(src, "chi") ? "phys" : "strat";
    const atk = type === "phys" ? stat(src, "bu") : stat(src, "chi");
    const def = opts.ignoreDef ? 0 : type === "phys" ? stat(tgt, "tou") : stat(tgt, "chi");
    const troopTerm = SIM_CONSTANTS.troopDamage * Math.sqrt(Math.max(1, src.troops));
    const basic = Math.max(troopTerm * SIM_CONSTANTS.minDamageRatio, troopTerm + SIM_CONSTANTS.attrDamage * (atk - def));
    const dealt = Math.max(0.1, 1 + modSum(src, "dmgDealt") + modSum(src, type === "phys" ? "physDealt" : "stratDealt"));
    const taken = Math.max(0.1, 1 + modSum(tgt, "dmgTaken") + modSum(tgt, type === "phys" ? "physTaken" : "stratTaken"));
    const critRate = modSum(src, type === "phys" ? "crit" : "critS");
    const crit = critRate > 0 && rng.chance(Math.min(1, critRate));
    const critMul = crit ? SIM_CONSTANTS.critMultiplier + modSum(src, "critDmg") : 1;
    let amount = Math.round(basic * rate * dealt * taken * critMul * rng.range(0.94, 1.06));
    amount = Math.max(1, Math.min(amount, tgt.troops));
    tgt.troops -= amount;
    tgt.wounded += Math.round(amount * SIM_CONSTANTS.woundedRatio);
    src.totals.dealt += amount;
    tgt.totals.taken += amount;
    write(src, `${label} → ${tgt.name} に${type === "phys" ? "兵刃" : "計略"}${amount}${crit ? "（会心）" : ""}（残り${tgt.troops}）`);
    const steal = modSum(src, "lifesteal");
    if (steal > 0 && alive(src)) heal(src, src, 0, "与ダメージ回復", amount * steal);
    if (alive(tgt) && tgt.regen.length) {
      const r = tgt.regen[0];
      heal(r.from, tgt, r.rate, "回生", 0, r.stat);
      r.charges -= 1;
      if (r.charges <= 0) tgt.regen.shift();
    }
    if (!alive(tgt)) write(tgt, tgt.isMain ? "大将が撤退" : "撤退");
    return amount;
  };

  const heal = (src, tgt, rate, label, fixed = 0, statKey = "chi") => {
    if (!alive(tgt)) return 0;
    let amount = fixed;
    if (!amount) {
      const base = SIM_CONSTANTS.healTroop * Math.sqrt(Math.max(1, src.troops)) + SIM_CONSTANTS.healAttr * stat(src, statKey === "bu" ? "bu" : "chi");
      amount = base * rate * Math.max(0, 1 + modSum(tgt, "healRecv"));
    }
    amount = Math.round(Math.min(amount, tgt.wounded, tgt.maxTroops - tgt.troops));
    if (amount <= 0) return 0;
    tgt.troops += amount;
    tgt.wounded -= amount;
    src.totals.healed += amount;
    write(src, `${label} → ${tgt.name} を${amount}回復（${tgt.troops}）`);
    return amount;
  };

  const addTimed = (list, entry) => {
    list.push(entry);
  };

  const applyEffects = (u, def, ctx, effects = def.effects) => {
    let lastTargets = ctx.targets ?? [];
    const picked = new Map();
    // 「以下のいずれか1種を付与」は1つだけ選ぶ
    const oneOf = effects.filter((e) => e.pickOne);
    if (oneOf.length > 1) {
      const chosen = rng.pick(oneOf);
      effects = effects.filter((e) => !e.pickOne || e === chosen);
    }
    for (const e of effects) {
      if (!alive(u)) return;
      const perTarget = e.t === "status" || e.t === "dot";
      if (!perTarget && e.chance != null && !rng.chance(e.chance)) continue;
      const key = e.target.side === "target" ? "" : e.target.key ?? "";
      const targets = key && picked.has(key) ? picked.get(key).filter(alive) : pickTargets(u, e.target, { targets: lastTargets });
      if (key && !picked.has(key)) picked.set(key, targets);
      if (!targets.length) continue;
      if (e.target.side === "enemy" || e.target.side === "enemyMain" || e.target.side === "all") lastTargets = targets;
      for (const t of targets) {
        if (perTarget && e.chance != null && !rng.chance(e.chance)) continue;
        if (e.t === "damage") {
          const hits = e.hits[0] === e.hits[1] ? e.hits[0] : e.hits[0] + Math.floor(rng.next() * (e.hits[1] - e.hits[0] + 1));
          for (let i = 0; i < hits; i += 1) damage(u, t, e.rate, e.dtype, def.name, e);
        } else if (e.t === "heal") heal(u, t, e.rate, def.name, 0, e.stat);
        else if (e.t === "hot") addTimed(t.hots, { from: u, rate: e.rate, stat: e.stat, turns: e.turns, name: def.name });
        else if (e.t === "regen") t.regen.push({ from: u, rate: e.rate, stat: e.stat, charges: Math.max(1, e.charges || 1) });
        else if (e.t === "dot") {
          if (hasStatus(t, "insight") && false) continue;
          t.dots = t.dots.filter((d) => d.name !== e.name);
          addTimed(t.dots, { from: u, rate: e.rate, stat: e.stat, turns: e.turns, name: e.name, ignoreDef: e.ignoreDef });
          write(u, `${def.name}：${t.name}に${e.name}（${e.turns >= 99 ? "戦闘中" : `${e.turns}ターン`}）`);
        } else if (e.t === "status") {
          if (CONTROL_STATUSES.has(e.status) && t.side !== u.side && hasStatus(t, "insight")) {
            write(t, `洞察で${STATUS_LABELS[e.status]}を無効化`);
            continue;
          }
          t.statuses = t.statuses.filter((s) => s.status !== e.status);
          t.statuses.push({ status: e.status, turns: e.turns, from: u, rate: e.rate ?? 0 });
          write(u, `${def.name}：${t.name}に${STATUS_LABELS[e.status]}（${e.turns >= 99 ? "戦闘中" : `${e.turns}ターン`}）`);
        } else if (e.t === "stat") {
          addTimed(t.statBuffs, { stat: e.stat, value: e.value, pct: e.pct, turns: e.turns, name: def.name });
        } else if (e.t === "mod") {
          addTimed(t.mods, { mod: e.mod, value: e.value, turns: e.turns, name: def.name });
        } else if (e.t === "cleanse") {
          t.statuses = t.statuses.filter((s) => !CONTROL_STATUSES.has(s.status));
          t.dots = [];
          t.statBuffs = t.statBuffs.filter((b) => b.value >= 0);
          t.mods = t.mods.filter((m) => !(m.value < 0 && /Dealt$/.test(m.mod)) && !(m.value > 0 && /Taken$/.test(m.mod)));
        }
      }
    }
  };

  const staticEffects = (def) => def.effects.filter((e) => !e.repeat && e.group === undefined);
  const describeStatic = (u, def) => {
    const parts = [];
    for (const e of staticEffects(def)) {
      if (e.t === "mod") parts.push(`${MOD_LABELS[e.mod] ?? e.mod}${e.value > 0 ? "+" : ""}${Math.round(e.value * 1000) / 10}%`);
      else if (e.t === "stat") parts.push(`${Object.keys(STAT_NAMES).find((k) => STAT_NAMES[k] === e.stat)}${e.value > 0 ? "+" : ""}${e.value}${e.pct ? "%" : ""}`);
    }
    return parts.length ? `（${parts.join("、")}）` : "";
  };

  // 準備ターン：指揮・受動・兵種・陣法と、特性
  const bySpeed = () =>
    units
      .filter(alive)
      .map((u) => ({ u, key: (hasStatus(u, "first") ? 10000 : 0) + stat(u, "spd") + rng.next() * 0.01 }))
      .sort((a, b) => b.key - a.key)
      .map((x) => x.u);
  for (const u of bySpeed()) {
    for (const def of u.skills) {
      if (!def.passive || def.fromTurn > 1) continue;
      const list = staticEffects(def);
      if (!list.length) continue;
      write(u, `【${def.kind}】${def.name}${describeStatic(u, def)}`);
      applyEffects(u, def, {}, list);
    }
  }

  const tickStart = (u) => {
    for (const d of u.dots) {
      if (!alive(u)) break;
      damage(d.from, u, d.rate, d.stat === "bu" ? "phys" : d.stat === "max" ? "max" : "strat", d.name, { ignoreDef: d.ignoreDef });
    }
    for (const h of u.hots) heal(h.from, u, h.rate, h.name, 0, h.stat);
  };
  const tickEnd = (u) => {
    const dec = (list) => list.filter((x) => (x.turns >= 99 ? true : (x.turns -= 1) > 0));
    u.statuses = dec(u.statuses);
    u.statBuffs = dec(u.statBuffs);
    u.mods = dec(u.mods);
    u.dots = dec(u.dots);
    u.hots = dec(u.hots);
  };

  const normalAttack = (u) => {
    let target = null;
    const taunt = statusOf(u, "taunt");
    if (taunt && alive(taunt.from)) target = taunt.from;
    else if (hasStatus(u, "confuse")) target = rng.pick(units.filter((x) => alive(x) && x !== u));
    else {
      const list = enemiesOf(u);
      target = list.length ? rng.pick(list) : null;
    }
    if (!target) return null;
    damage(u, target, 1, "phys", "通常攻撃");
    const counter = statusOf(target, "counter");
    if (counter && alive(target) && alive(u)) damage(target, u, counter.rate || 0.5, "phys", "反撃");
    for (const def of u.skills) {
      if (def.kind !== "突撃" || !alive(u) || !alive(target)) continue;
      const rate = Math.min(1, def.rate + modSum(u, "rateUp"));
      if (rng.chance(rate)) {
        write(u, `【突撃】${def.name} 発動`);
        applyEffects(u, def, { targets: [target] });
      }
    }
    return target;
  };

  const isOver = () => {
    const mainA = units.find((u) => u.side === "A" && u.isMain);
    const mainB = units.find((u) => u.side === "B" && u.isMain);
    return !mainA || !mainB || !alive(mainA) || !alive(mainB);
  };

  for (turn = 1; turn <= SIM_CONSTANTS.maxTurns && !isOver(); turn += 1) {
    // このターンから効き始める指揮・受動
    for (const u of units.filter(alive)) {
      for (const def of u.skills) {
        if (def.passive && def.fromTurn === turn && turn > 1) {
          const list = staticEffects(def);
          if (!list.length) continue;
          write(u, `【${def.kind}】${def.name}${describeStatic(u, def)}`);
          applyEffects(u, def, {}, list);
        }
      }
    }
    for (const u of bySpeed()) {
      if (!alive(u) || isOver()) continue;
      tickStart(u);
      if (!alive(u) || isOver()) continue;
      if (hasStatus(u, "stun")) {
        write(u, "威圧で行動できない");
        tickEnd(u);
        continue;
      }
      // 毎ターン判定する受動・指揮
      for (const def of u.skills) {
        if (!def.perTurn || turn < Math.max(1, def.fromTurn)) continue;
        const start = Math.max(1, def.fromTurn);
        if ((turn - start) % Math.max(1, def.every) !== 0) continue;
        let list;
        if (def.rotate && def.groups) {
          const index = Math.floor((turn - start) / Math.max(1, def.every)) % def.groups;
          list = def.effects.filter((e) => e.group === index);
        } else list = def.effects.filter((e) => e.repeat);
        if (!list.length) continue;
        write(u, `【${def.kind}】${def.name}`);
        applyEffects(u, def, {}, list);
      }
      // 能動戦法
      if (!hasStatus(u, "silence")) {
        for (const def of u.skills) {
          if (def.kind !== "能動" || !alive(u) || turn < def.fromTurn) continue;
          const waiting = u.prep.get(def.name);
          if (waiting) {
            u.prep.delete(def.name);
            write(u, `【能動】${def.name} 発動`);
            applyEffects(u, def, {});
            continue;
          }
          const rate = Math.min(1, def.rate + modSum(u, "rateUp"));
          if (!rng.chance(rate)) continue;
          if (def.prep > 0) {
            u.prep.set(def.name, true);
            write(u, `【能動】${def.name} 準備`);
          } else {
            write(u, `【能動】${def.name} 発動`);
            applyEffects(u, def, {});
          }
        }
      } else write(u, "無策で能動戦法を使えない");
      // 通常攻撃
      if (!hasStatus(u, "disarm")) {
        normalAttack(u);
        if (hasStatus(u, "double") && alive(u) && !isOver()) normalAttack(u);
      } else write(u, "封撃で通常攻撃できない");
      tickEnd(u);
    }
  }

  const mainA = units.find((u) => u.side === "A" && u.isMain);
  const mainB = units.find((u) => u.side === "B" && u.isMain);
  let winner = "draw";
  if (mainA && !alive(mainA)) winner = "B";
  else if (mainB && !alive(mainB)) winner = "A";
  const summary = (side) => {
    const list = sideUnits(side);
    const max = list.reduce((s, u) => s + u.maxTroops, 0);
    const left = list.reduce((s, u) => s + Math.max(0, u.troops), 0);
    return { max, left, lost: max - left };
  };
  return {
    winner,
    troopLevels,
    turns: Math.min(turn, SIM_CONSTANTS.maxTurns + 1) - 1,
    A: summary("A"),
    B: summary("B"),
    units: units.map((u) => ({
      id: u.id,
      side: u.side,
      name: u.name,
      isMain: u.isMain,
      known: u.known,
      troops: Math.max(0, u.troops),
      maxTroops: u.maxTroops,
      stats: { bu: Math.round(stat(u, "bu")), chi: Math.round(stat(u, "chi")), tou: Math.round(stat(u, "tou")), spd: Math.round(stat(u, "spd")) },
      dealt: u.totals.dealt,
      healed: u.totals.healed,
      taken: u.totals.taken,
      skills: u.skills.map((s) => ({ name: s.name, kind: s.kind, coverage: s.coverage })),
      notes: u.notes,
    })),
    log,
  };
}

// 同じ対戦を何回も行い、勝率・損害比をまとめる
export function simulateMany(data, teamA, teamB, runs = 50, seed = 1) {
  let win = 0;
  let draw = 0;
  let loss = 0;
  let lostA = 0;
  let lostB = 0;
  for (let i = 0; i < runs; i += 1) {
    const r = simulateBattle(data, teamA, teamB, { seed: seed + i * 7919, log: false });
    if (r.winner === "A") win += 1;
    else if (r.winner === "B") loss += 1;
    else draw += 1;
    lostA += r.A.lost;
    lostB += r.B.lost;
  }
  return {
    runs,
    win,
    draw,
    loss,
    winRate: win / runs,
    drawRate: draw / runs,
    lossRate: loss / runs,
    avgLostA: Math.round(lostA / runs),
    avgLostB: Math.round(lostB / runs),
    exchange: lostA > 0 ? lostB / lostA : lostB > 0 ? 9.99 : 1,
  };
}

// Tier測定の点数（0〜100）とランク
export function tierScore(results) {
  if (!results.length) return { score: 0, tier: "-" };
  let total = 0;
  for (const r of results) {
    const ex = Math.max(0.2, Math.min(5, r.exchange));
    const exScore = Math.max(0, Math.min(1, (Math.log(ex) / Math.log(5) + 1) / 2));
    total += r.winRate * 70 + r.drawRate * 25 + exScore * 30 - r.lossRate * 0;
  }
  const score = Math.max(0, Math.min(100, Math.round((total / results.length) * (100 / 100))));
  const tier = score >= 80 ? "S" : score >= 65 ? "A" : score >= 50 ? "B" : score >= 35 ? "C" : "D";
  return { score, tier };
}

// 戦法の読み取り結果を人が読める短い文にする（画面の「戦法の解釈」表示用）
export function describeParsedSkill(def) {
  const side = (t) =>
    ({ enemy: "敵", enemyMain: "敵大将", ally: "自軍", others: "友軍", self: "自身", allyMain: "自軍大将", target: "対象", all: "全員" })[t.side] +
    (t.min > 1 || t.max > 1 ? `${t.min}${t.max !== t.min ? `～${t.max}` : ""}名` : "");
  const turns = (n) => (n >= 99 ? "戦闘中" : n ? `${n}T` : "");
  const items = def.effects.map((e) => {
    const chance = (e.repeat ? "毎T " : "") + (e.group !== undefined ? `[${e.group + 1}] ` : "") + (e.pickOne ? "いずれか：" : "") + (e.chance != null ? `${Math.round(e.chance * 100)}%で` : "");
    if (e.t === "damage") return `${chance}${side(e.target)}に${e.dtype === "phys" ? "兵刃" : e.dtype === "strat" ? "計略" : "兵刃/計略"}${Math.round(e.rate * 100)}%${e.hits[1] > 1 ? `×${e.hits[0]}～${e.hits[1]}` : ""}`;
    if (e.t === "heal") return `${chance}${side(e.target)}を回復${Math.round(e.rate * 100)}%`;
    if (e.t === "hot") return `${side(e.target)}に休養${Math.round(e.rate * 100)}%（${turns(e.turns)}）`;
    if (e.t === "regen") return `${side(e.target)}に回生${Math.round(e.rate * 100)}%×${e.charges || 1}`;
    if (e.t === "dot") return `${chance}${side(e.target)}に${e.name}${Math.round(e.rate * 100)}%（${turns(e.turns)}）`;
    if (e.t === "status") return `${chance}${side(e.target)}に${STATUS_LABELS[e.status]}${e.rate ? `${Math.round(e.rate * 100)}%` : ""}（${turns(e.turns)}）`;
    if (e.t === "stat") return `${side(e.target)}の${Object.keys(STAT_NAMES).find((k) => STAT_NAMES[k] === e.stat)}${e.value > 0 ? "+" : ""}${e.value}${e.pct ? "%" : ""}（${turns(e.turns)}）`;
    if (e.t === "mod") return `${side(e.target)}の${MOD_LABELS[e.mod] ?? e.mod}${e.value > 0 ? "+" : ""}${Math.round(e.value * 1000) / 10}%（${turns(e.turns)}）`;
    if (e.t === "cleanse") return `${side(e.target)}を浄化`;
    return "";
  });
  const head = [];
  if (!def.passive) head.push(`発動${Math.round(def.rate * 100)}%${def.rateKnown ? "" : "（不明・仮）"}`);
  if (def.prep) head.push(`準備${def.prep}T`);
  if (def.fromTurn > 1) head.push(`${def.fromTurn}T目以降`);
  if (def.rotate) head.push(`${def.every}ターンごとに順番に発動`);
  else if (def.every > 1 && def.perTurn) head.push(`${def.every}ターンごと`);
  return [head.join("・"), items.filter(Boolean).join(" / ")].filter(Boolean).join("：");
}
