// 標準テンプレのリーグ戦（総当たり）。
// build_ri_data.py が作る ri-templates-all.json（直しを入れた標準テンプレ全部）のすべての組み合わせを、
// 1組200戦（両方の陣営で100戦ずつ）戦わせ、build_ri_data.py が読む source/ri-league.json の形で保存する。
// 戦わせ方はサイトの Tier測定と同じ：テンプレの編成は sim.js の builtinToLineup・playable と同じ作り方、
// 兵種相性は計算部分の Gy、計算はサイトの計算係（docs/sim-worker.js）を端末のCPUの数だけ動かす。
// 乱数の種は組み合わせごとに決めてあるので、同じ計算部分・データなら何度やっても同じ結果になる。
// 途中経過はブラウザ（localStorage）に残すので、途中で閉じても、同じ key なら続きから計算する。
// ?bt=3 を付けると、両軍とも全員をその凸（0〜4）にして戦わせ、ri-league-bt3.json の形で保存する（3凸のリーグ戦。2.10.41）。
// 凸で変わるのは、能力の振り分けの点・凸の条件がある特性（兵種大将など）・凸のボーナス。戦法・振り方・兵学はテンプレのまま。
import * as RI from "../../../docs/ri/ri-core.js";

const RUNS_PER_SIDE = 100;
const ROLES = ["main", "vice1", "vice2"];
const WORKER_URL = new URL("../../../docs/sim-worker.js", import.meta.url);
const SAVE_EVERY = 25; // この組数が終わるごとに途中経過を残す
const params = new URLSearchParams(location.search);
const LIMIT = Number(params.get("limit")) || 0; // 試しに最初の何編成だけで回す（保存しない）
const BT = /^[0-4]$/.test(params.get("bt") ?? "") ? Number(params.get("bt")) : null; // 全員の凸（なければテンプレのまま＝5凸）
const SUFFIX = BT === null ? "" : `-bt${BT}`;

const $ = (id) => document.getElementById(id);
let heroMap;
let skillMap;

const heroOf = (name) => (name ? heroMap.get(name) ?? null : null);
const skillOf = (name) => (name ? skillMap.get(name) ?? null : null);
const emptyBingxue = () => ({ direction: "", major: null, minors: [] });

// sim.js の skillTroop：兵種戦法が使える兵種
const TROOP_WORD = { 足軽: "足軽", 足輕: "足軽", 弓兵: "弓兵", 騎兵: "騎兵", 鉄砲: "鉄砲", 鐵炮: "鉄砲", 鐵砲: "鉄砲" };
function skillTroop(skill) {
  if (!skill || RI.A_(skill) !== "兵種") return null;
  for (const text of [skill.description_jp, skill.description, skill.raw_text]) {
    if (!text) continue;
    const m = text.match(/適應兵種：(足軽|足輕|弓兵|騎兵|鉄砲|鐵炮|鐵砲)/) || text.match(/^\s*將?(足軽|足輕|弓兵|騎兵|鉄砲|鐵炮|鐵砲)(?:が|進階)/);
    if (m) return TROOP_WORD[m[1]];
  }
  return null;
}

// sim.js の playable：兵種が合わない兵種戦法を外す
function playable(lineup) {
  let copy = null;
  for (const role of ROLES) {
    for (const slot of ["skill1", "skill2"]) {
      const troop = skillTroop(lineup[role]?.[slot]);
      if (!troop || troop === lineup.troopType) continue;
      copy ??= { ...lineup };
      copy[role] = { ...copy[role], [slot]: null };
    }
  }
  return copy ?? lineup;
}

// sim.js の dedupeSkills：同じ種類の戦法（兵種戦法など）が重ならないようにする
function dedupeSkills(lineup) {
  const seen = new Set();
  for (const role of ROLES) {
    for (const slot of ["skill1", "skill2"]) {
      const skill = lineup[role]?.[slot];
      if (!skill || !RI.N_(skill)) continue;
      const kind = RI.A_(skill);
      if (seen.has(kind)) lineup[role][slot] = null;
      else seen.add(kind);
    }
  }
}

// sim.js の builtinToLineup：標準テンプレ → 計算部分の編成
function builtinToLineup(t) {
  const members = t.members ?? [];
  const heroes = members.map((m) => heroOf(m.commander_id));
  const bt = (m) => BT ?? (Number.isFinite(Number(m.breakthrough)) ? Math.max(0, Math.min(5, Number(m.breakthrough))) : 5);
  const stats = RI.co(members.map((m, i) => ({ hero: heroes[i], focus: m.stat_focus, breakthrough: bt(m) })), t.comment, 5);
  const lineup = { name: t.name, troopType: RI.za(t.troop_types?.[0] ?? "") };
  ROLES.forEach((role, i) => {
    const m = members[i] ?? {};
    lineup[role] = heroes[i]
      ? {
          hero: heroes[i],
          skill1: m.skill1_id ? skillOf(m.skill1_id) : null,
          skill2: m.skill2_id ? skillOf(m.skill2_id) : null,
          stats: stats[i] ?? RI.oo(heroes[i], m.stat_focus, bt(m)),
          statsFocus: m.stat_focus ?? "",
          level: 50,
          breakthrough: bt(m),
          bingxue: m.bingxue ? JSON.parse(JSON.stringify(m.bingxue)) : emptyBingxue(),
          equipment: {},
        }
      : RI.fi();
  });
  dedupeSkills(lineup);
  return playable(lineup);
}

// 1陣営100戦の結果 → [戦闘数, 自軍の勝ち, 敵軍の勝ち, 引き分けの自軍の取り分の合計, 戦功, 連戦]
const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d;
function sideOf(r) {
  return [
    r.runs,
    r.allyWins,
    r.enemyWins,
    round(r.drawShare, 4),
    round(r.enemyMaxHp > 0 ? 1 - r.averageEnemyHp / r.enemyMaxHp : 0, 5),
    round(r.allyMaxHp > 0 ? r.averageAllyHp / r.allyMaxHp : 0, 5),
  ];
}

// jobs を計算係 size 個で計算する。1つ終わるたびに onDone(job, result)
function runAll(jobs, size, onDone) {
  return new Promise((resolve, reject) => {
    if (!jobs.length) return resolve();
    let next = 0;
    let finished = 0;
    const feed = (w) => {
      if (next >= jobs.length) return w.terminate();
      w.job = jobs[next++];
      w.postMessage({ id: w.job.id, a: w.job.a, b: w.job.b, options: w.job.options });
    };
    for (let k = 0; k < Math.min(size, jobs.length); k += 1) {
      const w = new Worker(WORKER_URL, { type: "module" });
      w.onmessage = (event) => {
        const d = event.data ?? {};
        if (d.ready) return feed(w);
        if (d.error) return reject(new Error(`${w.job.id}: ${d.error}`));
        onDone(w.job, d.result);
        finished += 1;
        if (finished === jobs.length) resolve();
        feed(w);
      };
      w.onerror = (e) => reject(new Error(e.message || "計算係を読み込めませんでした"));
    }
  });
}

function download(name, text) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  a.download = name;
  a.textContent = `${name} をダウンロード`;
  return a;
}

async function main() {
  const [heroes, all] = await Promise.all([
    fetch(new URL("../../../docs/ri/ri-heroes.json", import.meta.url), { cache: "no-store" }).then((r) => r.json()),
    fetch(new URL("./ri-templates-all.json", import.meta.url), { cache: "no-store" }).then((r) => {
      if (!r.ok) throw new Error("ri-templates-all.json がありません。先に build_ri_data.py を動かしてください。");
      return r.json();
    }),
  ]);
  heroMap = RI.fo(heroes);
  skillMap = RI.fo(RI.RI_SKILLS);
  const templates = LIMIT ? all.templates.slice(0, LIMIT) : all.templates;
  const lineups = templates.map(builtinToLineup);
  const n = templates.length;
  const storeKey = `shinsen-league-${all.key}${SUFFIX}`;
  const saved = LIMIT ? {} : JSON.parse(localStorage.getItem(storeKey) || "{}");
  const pairs = new Map(Object.entries(saved)); // "i-j" → [陣営1, 陣営2]
  const total = (n * (n - 1)) / 2;
  const size = Math.max(1, (Number(navigator.hardwareConcurrency) || 2) - 1);
  $("info").textContent = `${BT === null ? "" : `全員${BT}凸・`}標準テンプレ ${n}編成・${total.toLocaleString()}組（1組 ${RUNS_PER_SIDE * 2}戦）・計算係 ${size}個・key ${all.key}${pairs.size ? `・前回の続き（${pairs.size}組終わっています）` : ""}${LIMIT ? "・試し（保存しません）" : ""}`;

  const half = new Map();
  const jobs = [];
  for (let i = 0; i < n; i += 1) {
    for (let j = i + 1; j < n; j += 1) {
      if (pairs.has(`${i}-${j}`)) continue;
      const a = lineups[i];
      const b = lineups[j];
      const seed = `league-${templates[i].id}-${templates[j].id}`;
      jobs.push({ id: `${i}-${j}-0`, pair: `${i}-${j}`, side: 0, a, b, options: { runs: RUNS_PER_SIDE, seed: `${seed}-a`, ...RI.Gy(a.troopType, b.troopType) } });
      jobs.push({ id: `${i}-${j}-1`, pair: `${i}-${j}`, side: 1, a: b, b: a, options: { runs: RUNS_PER_SIDE, seed: `${seed}-b`, ...RI.Gy(b.troopType, a.troopType) } });
    }
  }

  const state = { done: pairs.size, total, started: Date.now(), startDone: pairs.size, finished: false, error: "" };
  window.league = state;
  const show = () => {
    const sec = (Date.now() - state.started) / 1000;
    const rate = (state.done - state.startDone) / Math.max(1, sec);
    const left = rate > 0 ? (state.total - state.done) / rate : 0;
    $("status").textContent = `${state.done.toLocaleString()} / ${state.total.toLocaleString()}組（${Math.round(sec)}秒・1秒あたり ${rate.toFixed(1)}組・残り約${Math.round(left / 60)}分）`;
  };
  const persist = () => {
    if (!LIMIT) localStorage.setItem(storeKey, JSON.stringify(Object.fromEntries(pairs)));
  };

  $("start").disabled = false;
  $("start").onclick = async () => {
    $("start").disabled = true;
    const timer = setInterval(show, 1000);
    let sinceSave = 0;
    try {
      await runAll(jobs, size, (job, result) => {
        const got = half.get(job.pair) ?? [null, null];
        got[job.side] = sideOf(result);
        if (got[0] && got[1]) {
          half.delete(job.pair);
          pairs.set(job.pair, got);
          state.done += 1;
          sinceSave += 1;
          if (sinceSave >= SAVE_EVERY) {
            sinceSave = 0;
            persist();
          }
        } else half.set(job.pair, got);
      });
    } catch (error) {
      state.error = String(error?.message ?? error);
      $("status").textContent = `止まりました：${state.error}`;
      persist();
      clearInterval(timer);
      return;
    }
    clearInterval(timer);
    show();
    persist();
    const out = {
      key: all.key,
      runs_per_side: RUNS_PER_SIDE,
      ...(BT === null ? {} : { breakthrough: BT }),
      made: new Date().toISOString().slice(0, 10),
      templates: templates.map((t) => t.id),
      pairs: [...pairs.entries()]
        .map(([k, v]) => [...k.split("-").map(Number), ...v])
        .sort((x, y) => x[0] - y[0] || x[1] - y[1]),
    };
    const text = JSON.stringify(out);
    state.finished = true;
    state.output = out;
    if (LIMIT) {
      $("save").textContent = "試しなので保存しません。";
      return;
    }
    $("save").textContent = "";
    $("save").append(download(`ri-league${SUFFIX}.json`, text), " を tools/ri-restore/source/ に置いて、build_ri_data.py を動かしてください。");
  };
}

main().catch((error) => {
  $("info").textContent = `読み込めませんでした：${error.message}`;
});
