// 真戦 作戦室：模擬戦（模擬対戦・土地模擬・Tier測定・テンプレ候補登録）の画面
// 計算は sim-engine.js（独自の近似モデル）。武将・戦法・公式おすすめ編成は真戦データ帳の data/ を読む。
import {
  ENGINE_VERSION,
  prepareData,
  simulateBattle,
  simulateMany,
  buildUnit,
  armyTroopLevel,
  tierScore,
  describeParsedSkill,
} from "./sim-engine.js?v=2.5.0";

export const TROOP_NAMES = ["足軽", "騎兵", "弓兵", "鉄砲", "兵器"];
const TROOP_FROM_APP = { infantry: "足軽", cavalry: "騎兵", bow: "弓兵", gun: "鉄砲", siege: "兵器" };
const DATA_BASE = window.SHINSEN_DATA_BASE || new URL("/data/", window.location.origin).href;
const STORAGE_KEY = "shinsen-sim-teams-v1";
const ALLOC_LABELS = { auto: "自動", bu: "武勇", chi: "知略", tou: "統率", spd: "速度" };
const TIER_ORDER = ["S", "A", "B", "C", "D"];

function blankMember() {
  return { hero: "", level: 50, dupe: 0, skills: ["", ""], troops: 10000, alloc: "auto" };
}

export function blankTeam(name = "") {
  return { name, troopType: "騎兵", troopLevel: 5, troopLevelTotal: null, members: [blankMember(), blankMember(), blankMember()] };
}

function cloneTeam(team) {
  const t = JSON.parse(JSON.stringify(team ?? blankTeam()));
  t.members = [0, 1, 2].map((i) => ({ ...blankMember(), ...(t.members?.[i] ?? {}) }));
  for (const m of t.members) m.skills = [m.skills?.[0] ?? "", m.skills?.[1] ?? ""];
  if (!TROOP_NAMES.includes(t.troopType)) t.troopType = "騎兵";
  t.troopLevel = Math.max(0, Math.min(10, Number(t.troopLevel ?? 5) || 0));
  t.troopLevelTotal = t.troopLevelTotal == null || t.troopLevelTotal === "" ? null : Math.max(0, Math.min(15, Number(t.troopLevelTotal) || 0));
  return t;
}

function teamLabel(team) {
  return team.members.map((m) => m.hero || "未設定").join("・");
}

function teamKey(team) {
  return JSON.stringify({
    t: team.troopType,
    m: team.members.map((m) => [m.hero, ...(m.skills ?? [])].join("/")),
  });
}

function troopFromName(text) {
  const map = { 鉄砲: "鉄砲", 騎兵: "騎兵", 騎馬: "騎兵", 弓: "弓兵", 足軽: "足軽", 兵器: "兵器", 槍: "足軽" };
  for (const [word, troop] of Object.entries(map)) if (String(text).includes(word)) return troop;
  return "騎兵";
}

export function createSimulator(deps) {
  const { app, state, pageHtml, escapeHtml, escapeAttr, apiRequest, showToast } = deps;
  const isAdmin = () => state.member?.role === "admin";
  const sim = {
    tab: "mock",
    data: null,
    dataError: "",
    loading: null,
    teams: { A: blankTeam("自軍"), B: blankTeam("敵軍") },
    result: null,
    many: null,
    official: [],
    templates: [],
    lands: [],
    candidates: [],
    serverError: "",
    landId: "",
    tier: null,
    tierRuns: 20,
    tierSubmit: true,
    busy: false,
    progress: "",
  };
  state.sim = sim;
  try {
    const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "null");
    if (saved?.A) sim.teams.A = cloneTeam(saved.A);
    if (saved?.B) sim.teams.B = cloneTeam(saved.B);
  } catch {
    // 保存がなくても動く
  }
  const persist = () => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(sim.teams));
    } catch {
      // 保存できない環境でも計算は使える
    }
  };

  // ------------------------------------------------------------ データ読み込み
  async function ensureData() {
    if (sim.data) return sim.data;
    if (!sim.loading) {
      sim.loading = (async () => {
        const get = (name) => fetch(new URL(name, DATA_BASE), { cache: "no-cache" }).then((r) => {
          if (!r.ok) throw new Error(`${name} ${r.status}`);
          return r.json();
        });
        const [heroes, skills, formations] = await Promise.all([get("heroes.json"), get("skills.json"), get("formations.json").catch(() => null)]);
        sim.data = prepareData(heroes, skills);
        sim.official = officialTemplates(formations, sim.data);
        return sim.data;
      })();
    }
    try {
      return await sim.loading;
    } catch (error) {
      sim.loading = null;
      sim.dataError = `真戦データ帳のデータを読み込めませんでした（${error.message}）`;
      throw error;
    }
  }

  function officialTemplates(formations, data) {
    const list = [];
    const sources = new Map((formations?.出典 ?? []).map((s) => [s.id, s]));
    for (const f of formations?.編制 ?? []) {
      const members = (f.武将 ?? []).slice(0, 3).map((g) => {
        const picks = [g.第一?.[0], g.第二?.[0]].filter(Boolean);
        const recommended = (g.推奨 ?? []).filter((n) => n && n !== data.heroByName.get(g.武将)?.uniqueSkill);
        const skills = (picks.length ? picks : recommended).slice(0, 2);
        return { ...blankMember(), hero: g.武将, skills: [skills[0] ?? "", skills[1] ?? ""] };
      });
      if (members.length < 3 || members.some((m) => !data.heroByName.has(m.hero))) continue;
      const main = (f.武将 ?? []).findIndex((g) => g.役割 === "大将");
      if (main > 0) members.unshift(members.splice(main, 1)[0]);
      list.push({
        id: `official:${list.length}`,
        source: "official",
        name: f.名前 || teamLabel({ members }),
        tier: "",
        note: sources.get(f.出典)?.シーズン ?? "",
        team: cloneTeam({ name: f.名前, troopType: troopFromName(`${f.名前}${f.備考 ?? ""}`), troopLevel: 5, members }),
      });
    }
    return list;
  }

  async function loadServer({ force = false } = {}) {
    if (!force && sim.serverLoaded) return;
    try {
      const response = await apiRequest("sim_bootstrap");
      sim.templates = (response.templates ?? []).map((t) => ({ ...t, source: "db", team: cloneTeam(t.team) }));
      sim.lands = (response.lands ?? []).map((l) => ({ ...l, team: cloneTeam(l.team) }));
      sim.serverError = "";
      sim.serverLoaded = true;
    } catch (error) {
      sim.serverError = `テンプレ・土地守備軍を読み込めませんでした（${error.message}）。公式おすすめ編成だけで動きます。`;
    }
    if (isAdmin() && sim.tab === "admin") {
      try {
        sim.candidates = (await apiRequest("admin_sim_candidates")).candidates ?? [];
      } catch (error) {
        sim.candidates = [];
        sim.serverError = error.message;
      }
    }
  }

  const allTemplates = () => [...sim.templates, ...sim.official];

  // ------------------------------------------------------------ 画面
  async function render() {
    app.innerHTML = pageHtml({
      title: "模擬戦",
      subtitle: "独自の近似計算（参考値）",
      activeNav: "sim",
      content: `<section class="page-content"><div class="card"><p class="muted" style="margin:0">データを読み込み中...</p></div></section>`,
    });
    try {
      await ensureData();
      await loadServer();
    } catch {
      // 下で表示する
    }
    renderBody();
  }

  function tabsHtml() {
    const tabs = [
      ["mock", "模擬対戦"],
      ["land", "土地模擬"],
      ["tier", "Tier測定"],
      ...(isAdmin() ? [["admin", "テンプレ候補登録"]] : []),
    ];
    return `<div class="segmented sim-tabs" role="tablist">${tabs
      .map(([id, label]) => `<button type="button" role="tab" aria-selected="${sim.tab === id}" class="${sim.tab === id ? "active" : ""}" data-action="sim-tab" data-tab="${id}">${label}</button>`)
      .join("")}</div>`;
  }

  function renderBody() {
    const content = document.querySelector(".page-content");
    if (!content) return;
    if (!sim.data) {
      content.innerHTML = `<div class="notice danger">${escapeHtml(sim.dataError || "データを読み込めませんでした。")}</div>
        <button type="button" class="primary-button" data-action="sim-retry">再読み込み</button>`;
      return;
    }
    const body =
      sim.tab === "land" ? landHtml() : sim.tab === "tier" ? tierHtml() : sim.tab === "admin" && isAdmin() ? adminHtml() : mockHtml();
    content.innerHTML = `
      ${tabsHtml()}
      ${datalistsHtml()}
      ${sim.serverError ? `<div class="notice warning">${escapeHtml(sim.serverError)}</div>` : ""}
      ${body}
      <p class="muted sim-footnote">計算式は公式に公開されていないため、真戦データ帳の戦法説明（Lv10の値）を読み取った近似です。戦法ごとの解釈は各武将の「戦法の解釈」で確認できます。エンジン v${ENGINE_VERSION}</p>`;
  }

  function datalistsHtml() {
    if (sim.datalists) return sim.datalists;
    const heroes = sim.data.heroes.map((h) => `<option value="${escapeAttr(h.name)}">${escapeHtml(`${h.faction} ★${h.star} ${h.kana}`)}</option>`).join("");
    const skills = sim.data.skills
      .filter((s) => s.source !== "固有戦法" || s.teachers?.length)
      .map((s) => `<option value="${escapeAttr(s.name)}">${escapeHtml(`${s.grade} ${s.kind}`)}</option>`)
      .join("");
    sim.datalists = `<datalist id="sim-hero-list">${heroes}</datalist><datalist id="sim-skill-list">${skills}</datalist>`;
    return sim.datalists;
  }

  function coverageBadge(def) {
    if (!def) return `<span class="badge danger">データなし</span>`;
    if (def.coverage === "full") return `<span class="badge success">対応</span>`;
    if (def.coverage === "partial") return `<span class="badge warning">一部</span>`;
    return `<span class="badge danger">未対応</span>`;
  }

  function teamEditorHtml(side, title, sources) {
    const team = sim.teams[side];
    const slot = (m, i) => {
      const hero = sim.data.heroByName.get(m.hero);
      const unique = hero?.uniqueSkill ?? "";
      const names = [unique, ...m.skills].filter(Boolean);
      const f = (key) => `data-sim-field="${side}.${i}.${key}"`;
      return `<div class="sim-slot">
        <div class="sim-slot-head"><strong>${i === 0 ? "大将" : `副将${i}`}</strong>${m.hero && !hero ? `<span class="badge danger">データにない武将</span>` : ""}</div>
        <label class="field"><span class="field-label">武将</span><input ${f("hero")} list="sim-hero-list" value="${escapeAttr(m.hero)}" placeholder="武将名" autocomplete="off" /></label>
        <div class="sim-row3">
          <label class="field"><span class="field-label">Lv</span><input ${f("level")} type="number" inputmode="numeric" min="1" max="50" value="${escapeAttr(m.level)}" /></label>
          <label class="field"><span class="field-label">凸</span><select ${f("dupe")}>${[0, 1, 2, 3, 4, 5].map((d) => `<option value="${d}" ${Number(m.dupe) === d ? "selected" : ""}>${d}凸</option>`).join("")}</select></label>
          <label class="field"><span class="field-label">兵力</span><input ${f("troops")} type="number" inputmode="numeric" min="1" max="30000" value="${escapeAttr(m.troops)}" /></label>
        </div>
        <div class="sim-skill-line"><span class="muted">固有</span> ${escapeHtml(unique || "—")}</div>
        <label class="field"><span class="field-label">第1戦法</span><input ${f("skill0")} list="sim-skill-list" value="${escapeAttr(m.skills[0])}" placeholder="戦法名" autocomplete="off" /></label>
        <label class="field"><span class="field-label">第2戦法</span><input ${f("skill1")} list="sim-skill-list" value="${escapeAttr(m.skills[1])}" placeholder="戦法名" autocomplete="off" /></label>
        <label class="field"><span class="field-label">振り分け（Lvと凸のポイント）</span><select ${f("alloc")}>${Object.entries(ALLOC_LABELS).map(([k, v]) => `<option value="${k}" ${m.alloc === k ? "selected" : ""}>${v}</option>`).join("")}</select></label>
        ${names.length ? `<details class="sim-interpret"><summary>戦法の解釈</summary>${names
          .map((n) => {
            const def = sim.data.parsed.get(n);
            return `<div class="sim-interpret-row">${coverageBadge(def)} <strong>${escapeHtml(n)}</strong>${def ? `<small>${escapeHtml(def.kind)}・${escapeHtml(describeParsedSkill(def) || "効果を読み取れませんでした")}</small>` : ""}${def?.unparsed?.length ? `<small class="muted">読めなかった部分：${escapeHtml(def.unparsed.join(" ／ "))}</small>` : ""}</div>`;
          })
          .join("")}</details>` : ""}
      </div>`;
    };
    return `<div class="card sim-team">
      <div class="card-header"><div><h2>${escapeHtml(title)}</h2><small>${escapeHtml(teamLabel(team))}</small></div></div>
      ${sources}
      <div class="sim-row2">
        <label class="field"><span class="field-label">兵種</span><select data-sim-field="${side}.team.troopType">${TROOP_NAMES.map((t) => `<option ${team.troopType === t ? "selected" : ""}>${t}</option>`).join("")}</select></label>
        <label class="field"><span class="field-label">基礎の兵種Lv</span><input data-sim-field="${side}.team.troopLevel" type="number" min="0" max="10" inputmode="numeric" value="${escapeAttr(team.troopLevel)}" /></label>
      </div>
      <p class="muted sim-troop-note">部隊の兵種Lv ${armyLevelText(team)}${team.troopLevelTotal != null ? `（戦報・編成の値 ${team.troopLevelTotal} を使用 <button type="button" class="link-button" data-action="sim-clear-total" data-side="${side}">計算に戻す</button>）` : ""}</p>
      <div>
      </div>
      <div class="sim-slots">${team.members.map(slot).join("")}</div>
    </div>`;
  }

  // 「基礎5＋特性2＝7」のような説明
  function armyLevelText(team) {
    const units = team.members.map((m, i) => buildUnit(sim.data, m, "X", i, team));
    const level = armyTroopLevel(team, units);
    const traits = units.reduce((sum, u) => sum + (u.troopLevelBonus || 0), 0);
    if (team.troopLevelTotal != null) return `${level}`;
    return `${level}（基礎${team.troopLevel}＋特性${traits}${level < team.troopLevel + traits ? "、上限で切り捨て" : ""}）`;
  }

  function sourceSelectHtml(side, options, label) {
    if (!options.length) return "";
    return `<label class="field"><span class="field-label">${escapeHtml(label)}</span>
      <select data-action-change="sim-load" data-side="${side}">
        <option value="">選ぶと読み込みます</option>
        ${options.map((o) => `<option value="${escapeAttr(o.value)}">${escapeHtml(o.label)}</option>`).join("")}
      </select></label>`;
  }

  function myFormationOptions() {
    return (state.myFormations ?? []).map((f) => ({ value: `my:${f.id}`, label: `マイ編成：${f.name || teamLabel(formationToTeam(f))}` }));
  }

  function templateOptions() {
    return allTemplates().map((t) => ({ value: `tpl:${t.id}`, label: `${t.source === "official" ? "公式" : `テンプレ${t.tier ? `・${t.tier}` : ""}`}：${t.name}` }));
  }

  function landOptions() {
    return sim.lands.map((l) => ({ value: `land:${l.id}`, label: `土地Lv${l.land_level}：${l.name}` }));
  }

  function formationToTeam(f) {
    const members = [1, 2, 3].map((slot) => {
      const m = (f.members ?? []).find((x) => Number(x.slot) === slot) ?? {};
      return { ...blankMember(), hero: m.generalName || "", skills: [m.tactic1Name || "", m.tactic2Name || ""] };
    });
    const total = f.troopLevel === "" || f.troopLevel == null ? null : Number(f.troopLevel);
    return cloneTeam({ name: f.name, troopType: TROOP_FROM_APP[f.troopType] || f.troopType || "騎兵", troopLevel: 5, troopLevelTotal: Number.isFinite(total) ? total : null, members });
  }

  function loadSource(side, value) {
    if (!value) return;
    const [kind, id] = [value.slice(0, value.indexOf(":")), value.slice(value.indexOf(":") + 1)];
    let team = null;
    if (kind === "my") {
      const f = (state.myFormations ?? []).find((x) => String(x.id) === id);
      if (f) team = formationToTeam(f);
    } else if (kind === "tpl") team = allTemplates().find((t) => String(t.id) === id)?.team ?? null;
    else if (kind === "land") team = sim.lands.find((l) => String(l.id) === id)?.team ?? null;
    if (!team) return;
    sim.teams[side] = cloneTeam(team);
    sim.result = null;
    sim.many = null;
    persist();
    renderBody();
  }

  function resultHtml(result, many, labels = ["自軍", "敵軍"]) {
    if (!result && !many) return "";
    const parts = [];
    if (many) {
      parts.push(`<div class="card sim-result">
        <div class="card-header"><div><h2>${many.runs}戦の結果</h2><small>同じ条件で乱数だけを変えて計算</small></div></div>
        <div class="sim-stats">
          <div><strong>${Math.round(many.winRate * 100)}%</strong><span>勝利</span></div>
          <div><strong>${Math.round(many.drawRate * 100)}%</strong><span>引き分け</span></div>
          <div><strong>${Math.round(many.lossRate * 100)}%</strong><span>敗北</span></div>
          <div><strong>${many.exchange.toFixed(2)}</strong><span>損害比（与/被）</span></div>
        </div>
        <p class="muted" style="margin:0">平均損害：${labels[0]} ${many.avgLostA.toLocaleString()} ／ ${labels[1]} ${many.avgLostB.toLocaleString()}</p>
      </div>`);
    }
    if (result) {
      const outcome = result.winner === "A" ? "勝利" : result.winner === "B" ? "敗北" : "引き分け";
      const cls = result.winner === "A" ? "success" : result.winner === "B" ? "danger" : "info";
      const unitRow = (u) => `<tr class="${u.side === "A" ? "sim-a" : "sim-b"}"><td>${u.side === "A" ? labels[0] : labels[1]}${u.isMain ? "・大将" : ""}</td><td>${escapeHtml(u.name)}</td><td>${u.troops.toLocaleString()} / ${u.maxTroops.toLocaleString()}</td><td>${u.dealt.toLocaleString()}</td><td>${u.healed.toLocaleString()}</td><td class="muted">武${u.stats.bu} 知${u.stats.chi} 統${u.stats.tou} 速${u.stats.spd}</td></tr>`;
      const notes = result.units.flatMap((u) => u.notes.map((n) => `${u.name}：${n}`));
      const byTurn = new Map();
      for (const line of result.log) {
        if (!byTurn.has(line.turn)) byTurn.set(line.turn, []);
        byTurn.get(line.turn).push(line);
      }
      parts.push(`<div class="card sim-result">
        <div class="card-header"><div><h2>1戦の結果 <span class="badge ${cls}">${outcome}</span></h2><small>${result.turns}ターン・残兵 ${labels[0]} ${result.A.left.toLocaleString()} ／ ${labels[1]} ${result.B.left.toLocaleString()}・兵種Lv ${labels[0]} ${result.troopLevels?.A ?? "-"} ／ ${labels[1]} ${result.troopLevels?.B ?? "-"}</small></div></div>
        ${notes.length ? `<div class="notice warning">${notes.map(escapeHtml).join("<br>")}</div>` : ""}
        <div class="table-scroll"><table class="sim-table"><thead><tr><th></th><th>武将</th><th>残兵</th><th>与ダメ</th><th>回復</th><th>戦闘中の属性</th></tr></thead><tbody>${result.units.map(unitRow).join("")}</tbody></table></div>
        <div class="sim-log">${[...byTurn.entries()]
          .map(([turn, lines]) => `<details ${turn <= 1 ? "open" : ""}><summary>${turn === 0 ? "準備ターン" : `${turn}ターン目`}（${lines.length}）</summary>${lines
            .map((l) => `<div class="sim-log-line ${l.side === "A" ? "sim-a" : l.side === "B" ? "sim-b" : ""}"><span>${escapeHtml(l.actor.replace(/^自・/, `${labels[0]}・`).replace(/^敵・/, `${labels[1]}・`))}</span>${escapeHtml(l.text)}</div>`)
            .join("")}</details>`)
          .join("")}</div>
      </div>`);
    }
    return parts.join("");
  }

  function mockHtml() {
    return `
      ${teamEditorHtml("A", "自軍", sourceSelectHtml("A", [...myFormationOptions(), ...templateOptions()], "マイ編成・テンプレから読み込む"))}
      ${teamEditorHtml("B", "敵軍", sourceSelectHtml("B", [...templateOptions(), ...landOptions(), ...myFormationOptions()], "テンプレ・土地守備軍から読み込む"))}
      <div class="button-row sim-actions">
        <button type="button" class="secondary-button" data-action="sim-swap">自軍と敵軍を入れ替え</button>
        <button type="button" class="secondary-button" data-action="sim-run-many">100戦の勝率</button>
        <button type="button" class="primary-button" data-action="sim-run-one">1戦する</button>
      </div>
      <p class="muted">敵一覧の部隊からも「模擬対戦」で読み込めます。</p>
      ${resultHtml(sim.result, sim.many)}`;
  }

  function landHtml() {
    const land = sim.lands.find((l) => String(l.id) === String(sim.landId)) ?? null;
    const byLevel = [...sim.lands].sort((a, b) => a.land_level - b.land_level || a.name.localeCompare(b.name, "ja"));
    return `
      <div class="card">
        <div class="card-header"><div><h2>土地守備軍</h2><small>管理者が登録した守備軍と戦います</small></div></div>
        ${byLevel.length
          ? `<label class="field"><span class="field-label">守備軍</span><select data-action-change="sim-land-select"><option value="">選んでください</option>${byLevel
              .map((l) => `<option value="${escapeAttr(l.id)}" ${String(l.id) === String(sim.landId) ? "selected" : ""}>土地Lv${l.land_level}：${escapeHtml(l.name)}（${escapeHtml(teamLabel(l.team))}）</option>`)
              .join("")}</select></label>`
          : `<div class="empty-state"><span>まだ登録された土地守備軍がありません。${isAdmin() ? "「テンプレ候補登録」タブから登録できます。" : "管理者に登録を依頼してください。"}</span></div>`}
        ${land ? `<p class="muted" style="margin:0">${escapeHtml(land.note || "")}</p><div class="sim-land-team">${land.team.members
          .map((m, i) => `<div><strong>${i === 0 ? "大将" : "副将"}：${escapeHtml(m.hero || "未設定")}</strong><small>Lv${m.level}・兵力${Number(m.troops).toLocaleString()}・${escapeHtml(m.skills.filter(Boolean).join("／") || "戦法なし")}</small></div>`)
          .join("")}<small>${escapeHtml(land.team.troopType)} Lv${land.team.troopLevel}</small></div>` : ""}
      </div>
      ${teamEditorHtml("A", "自軍", sourceSelectHtml("A", [...myFormationOptions(), ...templateOptions()], "マイ編成・テンプレから読み込む"))}
      <div class="button-row sim-actions">
        <button type="button" class="secondary-button" data-action="sim-land-many" ${land ? "" : "disabled"}>100戦の勝率</button>
        <button type="button" class="primary-button" data-action="sim-land-one" ${land ? "" : "disabled"}>1戦する</button>
      </div>
      ${resultHtml(sim.landResult, sim.landMany, ["自軍", "守備軍"])}`;
  }

  function tierHtml() {
    const templates = allTemplates();
    const tier = sim.tier;
    return `
      ${teamEditorHtml("A", "測定する編成", sourceSelectHtml("A", [...myFormationOptions(), ...templateOptions()], "マイ編成・テンプレから読み込む"))}
      <div class="card">
        <div class="card-header"><div><h2>Tier測定</h2><small>テンプレ${templates.length}編成と戦わせて点数を出します</small></div></div>
        <div class="sim-row2">
          <label class="field"><span class="field-label">1テンプレあたりの戦闘回数</span><select data-sim-field="tierRuns">${[10, 20, 50].map((n) => `<option value="${n}" ${sim.tierRuns === n ? "selected" : ""}>${n}回</option>`).join("")}</select></label>
          <label class="field sim-check"><input type="checkbox" data-sim-field="tierSubmit" ${sim.tierSubmit ? "checked" : ""} /> <span>S・Aなら「テンプレ候補」として管理者に送る</span></label>
        </div>
        <button type="button" class="primary-button" style="width:100%" data-action="sim-tier-run" ${sim.busy || !templates.length ? "disabled" : ""}>${sim.busy ? escapeHtml(sim.progress || "測定中...") : "測定する"}</button>
        <p class="muted" style="margin:.5rem 0 0">点数：勝率×70＋引き分け率×25＋損害比の評価（最大30）の平均。S 80以上・A 65以上・B 50以上・C 35以上。</p>
      </div>
      ${tier ? `<div class="card sim-result">
        <div class="card-header"><div><h2>結果 <span class="badge ${tier.tier === "S" || tier.tier === "A" ? "success" : tier.tier === "B" ? "info" : "warning"}">${tier.tier}</span> ${tier.score}点</h2><small>${escapeHtml(tier.label)}・${tier.totalRuns}戦</small></div></div>
        ${tier.submitted ? `<div class="notice success">${escapeHtml(tier.submitted)}</div>` : ""}
        <div class="table-scroll"><table class="sim-table"><thead><tr><th>相手</th><th>勝率</th><th>引分</th><th>損害比</th></tr></thead><tbody>${tier.rows
          .map((r) => `<tr><td>${escapeHtml(r.name)}<small class="muted">${escapeHtml(r.sourceLabel)}</small></td><td>${Math.round(r.winRate * 100)}%</td><td>${Math.round(r.drawRate * 100)}%</td><td>${r.exchange.toFixed(2)}</td></tr>`)
          .join("")}</tbody></table></div>
      </div>` : ""}`;
  }

  function adminHtml() {
    const candidates = sim.candidates ?? [];
    const teamLine = (team) => escapeHtml(team.members.map((m) => `${m.hero}（${m.skills.filter(Boolean).join("・") || "-"}）`).join(" ／ "));
    return `
      <div class="card">
        <div class="card-header"><div><h2>テンプレ候補</h2><small>Tier測定でS・Aになった編成（${candidates.length}件）</small></div>
          <button type="button" class="secondary-button compact-button" data-action="sim-admin-refresh">更新</button></div>
        ${candidates.length ? candidates.map((c) => `<div class="sim-candidate">
            <div><strong>${escapeHtml(c.tier)} ${Number(c.score)}点</strong> <small class="muted">勝率${Math.round(Number(c.win_rate) * 100)}%・損害比${Number(c.exchange_ratio).toFixed(2)}・${Number(c.submit_count || 1)}回送信</small></div>
            <div class="sim-team-line">${escapeHtml(cloneTeam(c.team).troopType)}：${teamLine(cloneTeam(c.team))}</div>
            <div class="sim-row3">
              <input data-candidate-name="${escapeAttr(c.id)}" value="${escapeAttr(teamLabel(cloneTeam(c.team)))}" placeholder="テンプレ名" />
              <select data-candidate-tier="${escapeAttr(c.id)}">${TIER_ORDER.map((t) => `<option ${t === c.tier ? "selected" : ""}>${t}</option>`).join("")}</select>
              <div class="button-row"><button type="button" class="primary-button compact-button" data-action="sim-candidate-approve" data-id="${escapeAttr(c.id)}">テンプレに登録</button>
              <button type="button" class="secondary-button compact-button" data-action="sim-candidate-delete" data-id="${escapeAttr(c.id)}">削除</button></div>
            </div>
          </div>`).join("") : `<div class="empty-state"><span>候補はありません。</span></div>`}
      </div>

      <div class="card">
        <div class="card-header"><div><h2>テンプレを手動で登録</h2><small>「模擬対戦」の自軍の編成を登録します</small></div></div>
        <div class="sim-team-line">${escapeHtml(sim.teams.A.troopType)}：${teamLine(sim.teams.A)}</div>
        <div class="sim-row3">
          <input id="sim-template-name" placeholder="テンプレ名" value="${escapeAttr(teamLabel(sim.teams.A))}" />
          <select id="sim-template-tier">${TIER_ORDER.map((t) => `<option>${t}</option>`).join("")}</select>
          <button type="button" class="primary-button compact-button" data-action="sim-template-save">登録</button>
        </div>
      </div>

      <div class="card">
        <div class="card-header"><div><h2>登録済みテンプレ</h2><small>${sim.templates.length}件（このほかに公式おすすめ編成${sim.official.length}件を自動で使います）</small></div></div>
        ${sim.templates.length ? sim.templates.map((t) => `<div class="sim-candidate"><div><strong>${escapeHtml(t.tier || "-")}</strong> ${escapeHtml(t.name)} <small class="muted">${t.source_kind === "candidate" ? "候補から登録" : "手動登録"}</small></div>
            <div class="sim-team-line">${escapeHtml(t.team.troopType)}：${teamLine(t.team)}</div>
            <button type="button" class="secondary-button compact-button" data-action="sim-template-delete" data-id="${escapeAttr(t.id)}">削除</button></div>`).join("") : `<div class="empty-state"><span>まだありません。</span></div>`}
      </div>

      <div class="card">
        <div class="card-header"><div><h2>土地守備軍の登録</h2><small>「模擬対戦」の敵軍の編成を、土地守備軍として登録します</small></div></div>
        <div class="sim-team-line">${escapeHtml(sim.teams.B.troopType)} Lv${sim.teams.B.troopLevel}：${teamLine(sim.teams.B)}（兵力 ${sim.teams.B.members.map((m) => Number(m.troops).toLocaleString()).join("・")}）</div>
        <div class="sim-row3">
          <input id="sim-land-name" placeholder="名前（例：仙石権兵衛軍）" value="${escapeAttr(sim.teams.B.members[0]?.hero ? `${sim.teams.B.members[0].hero}軍` : "")}" />
          <select id="sim-land-level">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => `<option value="${n}" ${n === 5 ? "selected" : ""}>土地Lv${n}</option>`).join("")}</select>
          <button type="button" class="primary-button compact-button" data-action="sim-land-save">登録</button>
        </div>
        <input id="sim-land-note" placeholder="メモ（任意）" style="width:100%;margin-top:.5rem" />
        ${sim.lands.length ? `<div style="margin-top:.75rem">${sim.lands.map((l) => `<div class="sim-candidate"><div><strong>土地Lv${l.land_level}</strong> ${escapeHtml(l.name)}</div><div class="sim-team-line">${teamLine(l.team)}</div>
          <button type="button" class="secondary-button compact-button" data-action="sim-land-delete" data-id="${escapeAttr(l.id)}">削除</button></div>`).join("")}</div>` : ""}
      </div>`;
  }

  // ------------------------------------------------------------ 計算
  function checkTeam(team, label) {
    if (!team.members[0]?.hero) throw new Error(`${label}の大将を選んでください。`);
    const unknown = team.members.filter((m) => m.hero && !sim.data.heroByName.has(m.hero)).map((m) => m.hero);
    if (unknown.length) throw new Error(`${label}：データにない武将です（${unknown.join("・")}）。`);
  }

  function runOne(teamA, teamB) {
    return simulateBattle(sim.data, teamA, teamB, { seed: Math.floor(Math.random() * 2 ** 31) });
  }

  async function runTier() {
    const team = sim.teams.A;
    checkTeam(team, "測定する編成");
    const templates = allTemplates().filter((t) => teamKey(t.team) !== teamKey(team));
    sim.busy = true;
    sim.tier = null;
    const rows = [];
    const seed = Math.floor(Math.random() * 1e6);
    for (const [index, t] of templates.entries()) {
      sim.progress = `測定中 ${index + 1}/${templates.length}`;
      const button = document.querySelector('[data-action="sim-tier-run"]');
      if (button) button.textContent = sim.progress;
      await new Promise((resolve) => setTimeout(resolve, 0));
      const r = simulateMany(sim.data, team, t.team, sim.tierRuns, seed + index * 1013);
      rows.push({ ...r, name: t.name, sourceLabel: t.source === "official" ? "公式" : `テンプレ${t.tier ? `・${t.tier}` : ""}` });
    }
    const { score, tier } = tierScore(rows);
    const totalRuns = rows.reduce((s, r) => s + r.runs, 0);
    const winRate = rows.reduce((s, r) => s + r.winRate, 0) / Math.max(1, rows.length);
    const lostA = rows.reduce((s, r) => s + r.avgLostA, 0);
    const lostB = rows.reduce((s, r) => s + r.avgLostB, 0);
    sim.tier = {
      score,
      tier,
      totalRuns,
      label: teamLabel(team),
      rows: rows.sort((a, b) => a.winRate - b.winRate),
      winRate,
      exchange: lostA > 0 ? lostB / lostA : 1,
      submitted: "",
    };
    sim.busy = false;
    sim.progress = "";
    if (sim.tierSubmit && (tier === "S" || tier === "A")) {
      try {
        await apiRequest("sim_candidate_submit", {
          team,
          score,
          tier,
          winRate: Number(winRate.toFixed(4)),
          exchange: Number(sim.tier.exchange.toFixed(4)),
          runs: totalRuns,
          engineVersion: ENGINE_VERSION,
        });
        sim.tier.submitted = "テンプレ候補として管理者に送りました。";
      } catch (error) {
        sim.tier.submitted = `候補の送信に失敗しました（${error.message}）`;
      }
    }
  }

  // ------------------------------------------------------------ 入力・操作
  function handleField(target) {
    const path = target.dataset.simField;
    if (!path) return false;
    if (path === "tierRuns") {
      sim.tierRuns = Number(target.value) || 20;
      return true;
    }
    if (path === "tierSubmit") {
      sim.tierSubmit = Boolean(target.checked);
      return true;
    }
    const [side, index, key] = path.split(".");
    const team = sim.teams[side];
    if (!team) return false;
    if (index === "team") {
      if (key === "troopType") team.troopType = target.value;
      if (key === "troopLevel") {
        team.troopLevel = Math.max(0, Math.min(10, Number(target.value) || 0));
        team.troopLevelTotal = null;
      }
    } else {
      const m = team.members[Number(index)];
      if (!m) return false;
      if (key === "hero") m.hero = target.value.trim();
      else if (key === "level") m.level = Math.max(1, Math.min(50, Number(target.value) || 50));
      else if (key === "dupe") m.dupe = Number(target.value) || 0;
      else if (key === "troops") m.troops = Math.max(1, Math.min(30000, Number(target.value) || 10000));
      else if (key === "alloc") m.alloc = target.value;
      else if (key === "skill0") m.skills[0] = target.value.trim();
      else if (key === "skill1") m.skills[1] = target.value.trim();
    }
    persist();
    return true;
  }

  async function handleChange(target) {
    if (target.dataset.actionChange === "sim-load") {
      loadSource(target.dataset.side, target.value);
      return true;
    }
    if (target.dataset.actionChange === "sim-land-select") {
      sim.landId = target.value;
      sim.landResult = null;
      sim.landMany = null;
      renderBody();
      return true;
    }
    if (target.dataset.simField) {
      handleField(target);
      // 武将・戦法を変えたら固有戦法や解釈を出し直す
      if (/\.(hero|skill0|skill1)$/.test(target.dataset.simField)) {
        const y = window.scrollY;
        renderBody();
        window.scrollTo({ top: y });
      }
      return true;
    }
    return false;
  }

  async function handleAction(action, button) {
    try {
      if (action === "sim-tab") {
        sim.tab = button.dataset.tab;
        if (sim.tab === "admin") await loadServer({ force: true });
        renderBody();
      } else if (action === "sim-retry") {
        await render();
      } else if (action === "sim-clear-total") {
        const team = sim.teams[button.dataset.side];
        if (team) team.troopLevelTotal = null;
        persist();
        renderBody();
      } else if (action === "sim-swap") {
        [sim.teams.A, sim.teams.B] = [sim.teams.B, sim.teams.A];
        sim.result = null;
        sim.many = null;
        persist();
        renderBody();
      } else if (action === "sim-run-one" || action === "sim-run-many") {
        checkTeam(sim.teams.A, "自軍");
        checkTeam(sim.teams.B, "敵軍");
        if (action === "sim-run-one") sim.result = runOne(sim.teams.A, sim.teams.B);
        else sim.many = simulateMany(sim.data, sim.teams.A, sim.teams.B, 100, Math.floor(Math.random() * 1e6));
        renderBody();
        document.querySelector(".sim-result")?.scrollIntoView({ behavior: "smooth", block: "start" });
      } else if (action === "sim-land-one" || action === "sim-land-many") {
        const land = sim.lands.find((l) => String(l.id) === String(sim.landId));
        if (!land) return true;
        checkTeam(sim.teams.A, "自軍");
        if (action === "sim-land-one") sim.landResult = runOne(sim.teams.A, land.team);
        else sim.landMany = simulateMany(sim.data, sim.teams.A, land.team, 100, Math.floor(Math.random() * 1e6));
        renderBody();
        document.querySelector(".sim-result")?.scrollIntoView({ behavior: "smooth", block: "start" });
      } else if (action === "sim-tier-run") {
        if (sim.busy) return true;
        try {
          await runTier();
        } finally {
          sim.busy = false;
        }
        renderBody();
        document.querySelector(".sim-result")?.scrollIntoView({ behavior: "smooth", block: "start" });
      } else if (action === "sim-admin-refresh") {
        await loadServer({ force: true });
        renderBody();
      } else if (action === "sim-candidate-approve") {
        const id = button.dataset.id;
        const name = document.querySelector(`[data-candidate-name="${CSS.escape(id)}"]`)?.value.trim() ?? "";
        const tier = document.querySelector(`[data-candidate-tier="${CSS.escape(id)}"]`)?.value ?? "A";
        await apiRequest("admin_sim_candidate_approve", { id, name, tier });
        showToast("テンプレに登録しました。", "success");
        await loadServer({ force: true });
        renderBody();
      } else if (action === "sim-candidate-delete") {
        if (!window.confirm("この候補を削除しますか？")) return true;
        await apiRequest("admin_sim_candidate_delete", { id: button.dataset.id });
        await loadServer({ force: true });
        renderBody();
      } else if (action === "sim-template-save") {
        checkTeam(sim.teams.A, "自軍");
        await apiRequest("admin_sim_template_save", {
          name: document.getElementById("sim-template-name")?.value.trim() ?? "",
          tier: document.getElementById("sim-template-tier")?.value ?? "A",
          team: sim.teams.A,
        });
        showToast("テンプレを登録しました。", "success");
        await loadServer({ force: true });
        renderBody();
      } else if (action === "sim-template-delete") {
        if (!window.confirm("このテンプレを削除しますか？")) return true;
        await apiRequest("admin_sim_template_delete", { id: button.dataset.id });
        await loadServer({ force: true });
        renderBody();
      } else if (action === "sim-land-save") {
        checkTeam(sim.teams.B, "敵軍");
        await apiRequest("admin_sim_land_save", {
          name: document.getElementById("sim-land-name")?.value.trim() ?? "",
          landLevel: Number(document.getElementById("sim-land-level")?.value ?? 5),
          note: document.getElementById("sim-land-note")?.value.trim() ?? "",
          team: sim.teams.B,
        });
        showToast("土地守備軍を登録しました。", "success");
        await loadServer({ force: true });
        renderBody();
      } else if (action === "sim-land-delete") {
        if (!window.confirm("この土地守備軍を削除しますか？")) return true;
        await apiRequest("admin_sim_land_delete", { id: button.dataset.id });
        await loadServer({ force: true });
        renderBody();
      } else return false;
    } catch (error) {
      showToast(error.message, "error");
    }
    return true;
  }

  // 敵一覧の観測記録を敵軍として読み込む
  function loadObservation(observation) {
    const rows = [...(observation?.observation_generals ?? [])].sort((a, b) => a.slot - b.slot);
    const summary = observation?.report_summary ?? {};
    const members = [1, 2, 3].map((slot) => {
      const row = rows.find((r) => Number(r.slot) === slot) ?? {};
      return {
        ...blankMember(),
        hero: row.general_name ?? "",
        level: Number(row.general_level) || 50,
        dupe: Number(row.red_level) || 0,
        skills: [row.tactic_1 ?? "", row.tactic_2 ?? ""],
      };
    });
    sim.teams.B = cloneTeam({
      name: "敵部隊",
      troopType: TROOP_FROM_APP[summary.troopType] || summary.troopType || "騎兵",
      troopLevel: 5,
      // 戦報に出ている部隊の兵種Lv（特性込みの値）をそのまま使う
      troopLevelTotal: Number(summary.troopLevel) || null,
      members,
    });
    sim.tab = "mock";
    sim.result = null;
    sim.many = null;
    persist();
  }

  return { render, renderBody, handleAction, handleChange, handleField, loadObservation };
}
