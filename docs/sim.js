// 真戦 作戦室：模擬戦（模擬対戦・模擬開拓・Tier測定・テンプレ候補登録）
// 計算は、ビルド済みのファイルから復元した計算部分 ri/ri-core.js をそのまま使う。
// 能力値は真戦データ帳を正とし、計算部分のデータにない武将・戦法はデータ帳から同じ形式で追加済み（tools/ri-restore）。
// 手順も計算部分に合わせる：
//   Tier測定  … tier0・tier05 のテンプレそれぞれと300戦（100戦ずつ）、兵種相性あり、結果をまとめて T0〜T3
//              相手は環境テンプレ（環境テンプレどうしのリーグ戦（tools/ri-restore の league）で Tier0・Tier0.5 になった編成。2.10.32 から）と
//              追加テンプレ（tier0・tier05）。標準テンプレ（元の計算に入っていた105編成）は相手にしない
//   テンプレ  … 読み込むときは「標準テンプレ」「環境テンプレ」「マイ編成」を別々のプルダウンで出す（2.10.34 から。模擬開拓の自軍はマイ編成だけ）
//              標準テンプレ：元の計算に入っていた105編成（S4 のテンプレ記事。ri/ri-templates-standard.json。名前の頭の Tier も元のまま）
//              環境テンプレ：S5 のテンプレ記事の134編成をリーグ戦で戦わせて Tier0・Tier0.5 になった編成（ri/ri-templates.json）。
//              2.10.31〜2.10.33 は、これを「標準テンプレ」として出していた。管理者が登録した追加テンプレも、環境テンプレのプルダウンに出す
//              得点は勝敗40%・戦功（撃破した敵の兵力）30%・連戦（自軍の残り兵力）30%（計算部分の QS）。Tier の境目もリーグ戦から（ZS）。
//              相手ごとの表で、5割以上負けた相手に「苦手」の印を付ける（COUNTER_LOSS。2.10.32 から。表の上の一覧は 2.10.39 でやめた）
//              測定する編成は、Tier測定のタブで読み込むと、どの編成でも武将Lv50にする（applyTierLevel。2.10.39 から）
//              武将・戦法・兵種が測る編成と同じテンプレとは戦わせない（リーグ戦と同じく自分とは戦わない。2.10.32 から）
//              兵種Lvは両軍とも武将の兵種Lv（3人の特性）＋施設の兵種Lv5（上限10、兵種大将の特性があれば11）。勢力属性バフLv10・家門属性バフLv3
//              T0・T0.5、または勝率70%以上ならテンプレ候補として送る
//              「5凸同士」「3凸同士」を切り替えられる（sim.tierBt。2.10.41 から。選んだほうを端末に残す）。3凸同士では、相手を
//              3凸環境テンプレ（134編成の武将を両軍とも全員3凸にしたリーグ戦で Tier0・Tier0.5 になった編成。ri/ri-templates-bt3.json）、
//              Tier の境目を ZS3 にする。追加テンプレ（管理者が登録したもの）とは戦わせず、テンプレ候補も送らない（候補は5凸のテンプレとして登録するため）
//              測る編成は、切り替えたとき・Tier測定のタブで読み込んだときに全員をその凸にする（applyTierBt。凸はあとから変えられる）。
//              Tier測定のタブで5凸／3凸のテンプレ（std・env／std3・env3）を読み込んだときは、切り替えもそのテンプレの凸にする（2.10.45 から）。
//              マイ編成・追加テンプレは凸を持たないので、選んでいる凸のまま
//              組み込みテンプレはその凸で能力を振り直し、ほかの「読み込んだ値のまま」の能力値は、振ったポイントを同じ割合で増減する（rebtKept）
//   模擬開拓  … 守備軍は勢力・家門属性バフなし、兵種Lvは登録した値（未登録なら3人の特性の分だけ）、戦闘中の凸ボーナスなし
//              兵種相性あり（有利な側の与えるダメージ×1.125、不利な側×0.875。計算部分の Gy・bb。兵器はどの兵種にも不利）
//              両軍のダメージの兵力の部分に、攻撃を受ける武将とのLv差で決まる倍率（LAND_TROOP_DAMAGE）を掛ける。
//              ゲームの実測に合わせた補正。ダメージの最低値には掛けない。画面には出さない
//              自軍の武将Lv・兵力は、守備軍を選んだとき・マイ編成を読み込んだときに土地Lvの初期値にする（LAND_ALLY_DEFAULTS）
//              自軍の兵力は武将Lv×100が下限（Lvを変えたら兵力をLv×100にする。下げることもある。2.10.55 から）
//              自軍の第2戦法はLv20から（Lv20未満の武将の第2戦法は欄を止めて、戦闘・最適化に入れない。2.10.55 から）
//              自軍の兵学はLv30から（Lv30未満の武将の兵学は、設定は残すが、速度・戦闘に入れない。2.10.55 から）
//              マイ編成に兵種Lvがなければ、施設の兵種Lvは0（模擬対戦では5）
//              自軍はマイ編成（共存編成・自由編成）から読み込む（テンプレは出さない）
//              自軍の勢力・家門属性バフは模擬対戦とは別に持つ（スタダが多いので初期値はなし）
//              守備軍（NPC）は管理者が武将・戦法・戦法Lvを1人ずつ入れて登録する（NPC専用の武将・戦法も選べる）
//              NPC専用の戦法も戦法Lvを選べる（戦法データの固定Lvは、選んだときの初期値。効果量は戦法Lvで換算）
//   凸のテンプレ … テンプレのプルダウンを5凸と3凸で分ける（2.10.41 から）：5凸標準テンプレ・3凸標準テンプレ（標準テンプレの全員を3凸にして
//              能力を振り直したもの。名前の頭の Tier は元のまま）・5凸環境テンプレ（追加テンプレもここ）・3凸環境テンプレ・マイ編成
//              タブの名前は 2.10.46 から「模擬開拓」（それまでは「土地模擬」）
//   記録      … 模擬開拓の500戦の結果を、そのときの自軍（武将・戦法・兵学・振り先など）と一緒に守備軍ごとに端末へ残す（2.10.46 から）。
//              その守備軍の最高点を超えたら自動で残し（最初の1件も）、ほかは結果の「この結果を記録」で残す。守備軍ごとに LAND_RECORDS_MAX 件まで
//              （超えたら点の低い記録から消す。最高点の記録は消さない）。
//              記録の欄と、記録1件ずつを閉じられる（2.10.53 から。1件ずつは初めは閉じていて、点・勝敗・武将だけ出す）。
//              2.10.52 までは、ひとつ前の記録から変えたところと点の差も出していた。2.10.53 までは、記録した日時と「自動で記録」も出していた。
//              「自軍に読み込む」で、その記録の自軍と属性バフに戻せる。並びは点数順か新しい順（選んだほうを残す）
//              Discord連携していれば、記録をアカウントにも保存する（API sim_land_records / sim_land_records_sync）。
//              開いたときにアカウントの記録を読み、端末の記録はその写し。この端末で初めて連携したときは、端末の記録をアカウントへ送る。
//              送れなかった変更（dirty：足した・書き換えた記録、deleted：消した記録）は端末に残し、次に開いたときに送る
//   模擬対戦  … 敵軍はテンプレ・マイ編成から読み込む（土地守備軍は模擬開拓で使うので出さない。2.10.17 から）
//              入力欄は模擬開拓と同じく、敵軍が先・自軍が後
//   最適化    … 戦法の最適化は模擬対戦（相手は敵軍）と模擬開拓（相手は守備軍）の両方にある。条件はそれぞれの1戦・500戦と同じ。
//              自軍の1人の第1・第2戦法の1つを、チェックしたS戦法に1つずつ入れ替えて相手と戦わせる。
//              ほかの武将・戦法は今のまま。得点の高い候補ほど多く戦わせる（2.10.20 から）：
//                候補が10個より多いときは、全候補を200戦ずつ（ふるい分け）→ 得点の高い10個を500戦×2回 →
//                平均点の高い6個を500戦×5回まで戦わせ、平均点の高い上位5つを出す（候補が6個以下なら全部を500戦×5回）。
//              2.10.19 までは、全候補を500戦ずつ → 上位10個を500戦×5回だった。手元で25候補を比べたところ、
//              500戦1回の点と500戦×5回の平均点の差は±1点ほどで、上位5つは200戦・500戦×2回の時点の上位に入っていた。
//              回ごとの乱数の種（seed）は全候補で同じにして、候補どうしを同じ乱数で比べる（運の差が点の差に混ざりにくい）。
//              1回の500戦は100戦ずつの塊で計算し、塊の種は「種-回-何戦目から」。ふるい分けの200戦は1回目の最初の2塊と同じ戦闘なので、
//              残った候補は1回目の残りの300戦だけを足す（500戦×5回の結果は、2.10.19 までの計算と同じ戦闘になる）。
//              計算部分の eC が seed を使うのは 2.10.15 から（それまでは呼ぶたびに種を決めていた。tools/ri-restore の SEED_PATCHES）
//              自軍・入れ替える戦法・候補のチェックは両方のタブで同じもの。結果はタブごとに持つ（sim.optResults.mock / land）
//              候補の一覧は、所持戦法（同期した所持情報 state.myInventory.tactics）だけを出す。「未所持の戦法も出す」で全部（2.10.19 から）。
//              所持情報がない（同期していない・読み込めない）ときは、チェック欄を出さずに全部を出す。
//              隠れている戦法のチェックは残すが、数えず・比べない（「すべて選ぶ／外す」も見えている戦法だけ）
//   状態異常  … 行動を妨げる状態（威圧・無策・封撃・混乱など）は、残りターンがなくなっても次の自分の行動の始めまで残り、
//              その間は同じ状態を付け直せない（ゲームと同じ。2.10.18 から。tools/ri-restore の CONTROL_EXPIRY_PATCHES）。
//              1戦の結果には「○○の「威圧」効果が消失」「すでに威圧状態のため付与されない」と出る。持続ダメージ（火傷・一揆など）は今までどおり
//              残っている状態は「〇〇状態の場合」などの戦法の条件でも、その状態と数える（2.10.35 から。STATE_CONDITION_PATCHES）
//   引き分け  … 500戦・Tier測定の結果は、引き分けを優勢と劣勢に分けて出す（2.10.37 から）。計算部分の outcomeCounts
//              （両軍の残った兵力の割合を比べる。tools/ri-restore の SCORE_PATCHES）を足し合わせる。割合が同じ（互角）が1%以上のときだけ、下に別に出す
//   500戦     … 結果に Tier は出さない（相手が1編成だけなので、どの相手かで Tier の意味が変わるため。2.10.33 から）。Tier は Tier測定だけ
//   1戦の結果 … 先攻で動いた武将の見出しに「先攻」、兵力が0になった行に「撤退」、勝敗は「戦闘終了」の欄（大将の撤退で終わったときは、まだ行動していない武将も）
//   兵種Lv    … 部隊の兵種Lv＝武将の兵種Lv（3人の特性。兵種大将など）＋施設の兵種Lv（0〜5）。上限10、兵種大将の特性があれば11（計算部分の Gl・ql）。
//              画面は武将の兵種Lv（変えられない）と施設の兵種Lv（0〜5を選ぶ）を分けて出す（2.10.40 から。それまでは部隊の兵種Lvを1つ選んでいた）。
//              計算部分へは施設の兵種Lvを兵舎Lvとして渡す。以前の保存・マイ編成・敵部隊の観測の「部隊の兵種Lv」は、武将の兵種Lvを引いて施設の兵種Lvにする（settleTroop）。
//              土地守備軍（NPC）の登録は、施設がないので今までどおり部隊の兵種Lvを入れる
//   能力値    … 武将のLvの能力値（Lv1の値＋成長値×(Lv−1)）＋振れるポイント（Lv10ごとに10＋凸数×10。Lv9までは凸数×10だけ）。
//              読み込んだ能力値（「読み込んだ値のまま」）は、Lvを変えるとそのLvの値に直す（計算部分の Hs）
//   属性バフ  … 勢力属性バフ Lv1〜10＝+0.5%〜+7.0%、家門属性バフ Lv1〜3＝+1%〜+3%（3人の勢力・家門がそろったときだけ）
//   登録      … 部隊の「マイ編成に登録」で、その部隊を入れた新しい編成の画面を開く（2.10.55 から。保存は編成の画面で）。
//              武将・戦法は所持武将・所持戦法から名前で探す（app.js の openFormationDraftFromSim）。兵種Lvは部隊の兵種Lv
//   入れ替え  … 武将・戦法の欄の ⋮⋮ をドラッグして、同じ部隊の中で入れ替える（2.10.55 から。武将はLv・凸・兵力・兵学ごと、戦法は戦法Lvごと）。
//              ドラッグの処理は app.js の編成の入れ替えと同じもの（data-dnd-context="sim"）で、入れ替えは swapDnd
//   速度順    … 「最初に行動」「2番目に行動」を選ぶと、自軍3人の中でその順に動ける速度まで速度に振り、残りを振り先へ
//              （組み込みテンプレの「行動順」と同じく、相手を上回る最小の分を振る）
//              比べるのは1ターン目の速度（凸ボーナス・兵種Lv・属性バフ・兵学の機動と早駆を計算部分と同じ順に足したもの）
import * as RI from "./ri/ri-core.js?v=2.10.64";
import { loadRiHeroes, cleanBingxue, bingxueText, bingxueEditorHtml, updateBingxue } from "./bingxue.js?v=2.10.64";

const TROOPS = ["足軽", "弓兵", "騎兵", "鉄砲", "器械"];
// 施設の兵種Lvの上限（0〜5）
const FACILITY_MAX = 5;
const TROOP_FROM_APP = { infantry: "足軽", cavalry: "騎兵", bow: "弓兵", gun: "鉄砲", siege: "器械" };
const TROOP_ALIAS = { 兵器: "器械", 馬: "騎兵", 弓: "弓兵" };
const ROLES = ["main", "vice1", "vice2"];
const ROLE_LABEL = { main: "大将", vice1: "副将1", vice2: "副将2" };
// ポイントの振り先（読み込んだテンプレなどは「読み込んだ値のまま」も選べる）
// 「武勇＋知略」は半分ずつ（計算部分の oo：割り切れない1ポイントは知略へ。速度順で速度に振った残りを分ける）
const FOCUS = ["武勇", "知略", "武勇＋知略", "統率", "速度"];
const FOCUS_LABEL = { "武勇＋知略": "武勇＋知略（半分ずつ）" };
const SPEED_ORDER = { "": "未指定", first: "最初に行動", second: "2番目に行動" };
const TIER_OPTIONS = ["tier0", "tier05", "tier1", "tier15", "tier2", "tier3"];
const TIER_LABEL = { tier0: "Tier0", tier05: "Tier0.5", tier1: "Tier1", tier15: "Tier1.5", tier2: "Tier2", tier3: "Tier3" };
const TIER_RUNS = 300; // 1テンプレあたり
const TIER_CHUNK = 100;
const TIER_TEMPLATE_TIERS = new Set(["tier0", "tier05"]);
// Tier測定の凸（5凸同士・3凸同士）。選んだほうを端末に残す
const TIER_BTS = [5, 3];
const TIER_BT_KEY = "shinsen-sim-tier-bt-v1";
const COUNTER_LOSS = 0.5; // Tier測定で、負けがこの割合以上の相手を「苦手」として出す（リーグ戦の苦手と同じ。build_ri_data.py の LEAGUE_COUNTER_LOSS）
const STORAGE_KEY = "shinsen-sim-ri-teams-v1";
const LAND_DRAFT_KEY = "shinsen-sim-land-draft-v1";
// 模擬開拓の自軍の勢力・家門属性バフLv（模擬対戦とは別。初期値はなし）
const LAND_ALLY_KEY = "shinsen-sim-land-ally-v1";
// 戦法の最適化（候補にチェックしたS戦法・最適化する戦法の欄）。模擬対戦・模擬開拓で同じもの（名前は模擬開拓だけだったころのまま）
const LAND_OPT_KEY = "shinsen-sim-land-opt-v1";
// 模擬開拓の記録（守備軍ごとの500戦の結果と、そのときの自軍。端末に残す。2.10.46 から）
const LAND_RECORDS_KEY = "shinsen-sim-land-records-v1";
const LAND_RECORDS_MAX = 50; // 守備軍ごとに残す数。超えたら点の低い記録から消す（最高点の記録は残す）
const LAND_RECORDS_SHOW = 5; // 最初から見せる数（残りは「ほか○件」を開くと出る）
const OPT_RUNS = 500; // 1回あたりの戦闘数
const OPT_ROUNDS = 5; // 最後まで残った候補をくり返す回数
const OPT_SCREEN_RUNS = 200; // ふるい分けの戦闘数（1回目の最初の200戦。残った候補は1回目の続きに使う）
const OPT_FINALISTS = 10; // ふるい分けで残す数
const OPT_EARLY_ROUNDS = 2; // ふるい分けで残った候補を、まず何回まで戦わせるか
const OPT_KEEP = 6; // OPT_EARLY_ROUNDS 回の平均点で残し、OPT_ROUNDS 回まで戦わせる数（結果に出す5つ＋1）
const OPT_SHOW = 5; // 結果に出す数
// 勢力属性バフ：Lv → 上昇率（%）
const FACTION_BUFF = [0, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 4.0, 5.0, 6.0, 7.0];
// 家門属性バフ：Lv → 上昇率（%）
const CLAN_BUFF = [0, 1, 2, 3];
const factionLvFromPercent = (percent) => {
  let lv = 0;
  FACTION_BUFF.forEach((v, i) => {
    if (v <= Number(percent) + 1e-9) lv = i;
  });
  return lv;
};
const pctText = (v, digits = 1) => `+${Number(v).toFixed(digits)}%`;
// 1ターン目の速度（小数第1位まで）
const speedText = (v) => String(Math.round(Number(v) * 10) / 10);

// 模擬開拓の自軍の初期値（土地Lvごとの武将Lv・兵力）。守備軍を選んだとき・マイ編成を読み込んだときに入れる（あとから変えられる）
const LAND_ALLY_DEFAULTS = { 4: { level: 8, troops: 800 }, 5: { level: 16, troops: 1600 } };
// 模擬開拓の自軍：兵力の下限（武将Lv×100）と、第2戦法が使える武将Lv
const LAND_TROOPS_PER_LEVEL = 100;
const LAND_SKILL2_LEVEL = 20;
const LAND_BINGXUE_LEVEL = 30;
const landLevelOf = (m) => Math.max(1, Math.min(50, Number(m?.level) || 50));
const landTroopsMin = (m) => landLevelOf(m) * LAND_TROOPS_PER_LEVEL;
const landSkill2Locked = (m) => landLevelOf(m) < LAND_SKILL2_LEVEL;
const landBingxueLocked = (m) => landLevelOf(m) < LAND_BINGXUE_LEVEL;
// 模擬開拓の、ダメージの兵力の部分の倍率（両軍）。ダメージの式は「兵力の部分＋（武勇−統率）×0.9」で、
// ゲームの実測では、兵力の部分だけが小さく、攻撃を受ける武将のLvが攻撃する武将より高いほど小さかった。
// 倍率＝0.82 − 0.012 ×（受ける側のLv − 攻撃する側のLv）、1倍まで。土地Lv4〜Lv6の守備軍の攻撃30件から（ゲーム÷計算は0.87〜1.25）。
// こちらの攻撃（7件）も同じ倍率でゲーム÷計算が0.80〜1.15（平均0.99）だった（補正なしでは土地Lv6の5件が0.56〜0.75）。
//   受ける側が10低い：約0.94（実測 0.89〜1.02）／7低い：約0.90（土地Lv5、0.84〜0.94）／1高い：約0.81（0.71）
//   5〜6高い：約0.75（土地Lv4、0.66〜0.82）／7高い：約0.73（0.72〜0.92）／15高い：約0.64（0.56〜0.57）
// ダメージの最低値（兵力×0.0185＋0.25 に兵種相性を掛けた値）には掛けない（Lv50の自軍と武田義信軍の実測で、最低値どおりだった）。
const LAND_TROOP_DAMAGE = { base: 0.82, slope: 0.012, max: 1 };

// ------------------------------------------------------------ 計算係（Web Worker）
// 500戦・戦法の最適化・Tier測定は、100戦ずつの塊にして計算係（sim-worker.js）へ配る。
// 計算係は端末のCPUの数に合わせて複数動かし、塊を同時に計算する（画面の処理とは別なので、計算中も画面が固まらない。
// 見えていないタブでも遅くなりにくい）。計算係も画面側と同じ計算部分を使い、同じ seed なら同じ結果になる。
// 500戦・Tier測定は押すたびに新しい種（seed()）なので、結果は今までどおり毎回少しずつ違う。
// 計算係を使えないブラウザ（読み込みに失敗したとき）は、今までどおり画面側で1塊ずつ計算する。
// 1戦（戦闘の記録を出す）は短いので、画面側のまま。
const WORKER_URL = new URL("./sim-worker.js?v=2.10.64", import.meta.url);
const WORKER_IDLE_MS = 60000; // 使い終わってからこの時間がたったら計算係を止めて、メモリを返す
const WORKER_READY_MS = 20000; // この時間内に1つも読み込めなければ、画面側の計算に切り替える
const WORKER_MAX_CRASHES = 3; // 計算中に落ちた回数がこれを超えたら、画面側の計算に切り替える

class BattlesCancelled extends Error {
  constructor() {
    super("止めました");
  }
}

const pool = { workers: [], queue: [], nextId: 1, everReady: false, unavailable: typeof Worker === "undefined", crashes: 0, idleTimer: 0, readyTimer: 0, local: false };

// 計算係の数：CPUの数−1（画面の分を残す）。スマホは熱で遅くなりやすくメモリも少ないので3つまで、メモリ2GB以下は2つまで
function poolSize() {
  const cores = Number(navigator.hardwareConcurrency) || 2;
  const touch = Boolean(window.matchMedia?.("(pointer: coarse)").matches);
  const memory = Number(navigator.deviceMemory) || 0;
  const cap = memory > 0 && memory <= 2 ? 2 : touch ? 3 : 6;
  return Math.max(1, Math.min(cores - 1, cap));
}

function spawnWorker() {
  let worker;
  try {
    worker = new Worker(WORKER_URL, { type: "module" });
  } catch {
    return null;
  }
  const slot = { worker, ready: false, job: null };
  worker.onmessage = (event) => {
    const data = event.data ?? {};
    if (data.ready) {
      slot.ready = true;
      pool.everReady = true;
      window.clearTimeout(pool.readyTimer);
      pumpBattles();
      return;
    }
    const job = slot.job;
    if (!job || job.id !== data.id) return;
    slot.job = null;
    if (data.error) job.reject(new Error(data.error));
    else job.resolve(data.result);
    pumpBattles();
  };
  worker.onerror = (event) => {
    event.preventDefault?.();
    workerFailed(slot);
  };
  worker.onmessageerror = () => workerFailed(slot);
  return slot;
}

// 計算係が読み込めない・落ちた：計算中だった塊は配り直す。読み込めないときや何度も落ちるときは画面側の計算に切り替える
function workerFailed(slot) {
  slot.worker.terminate();
  pool.workers = pool.workers.filter((s) => s !== slot);
  if (slot.job) pool.queue.unshift(slot.job);
  slot.job = null;
  if (slot.ready) pool.crashes += 1;
  if ((!slot.ready && !pool.everReady) || pool.crashes > WORKER_MAX_CRASHES) switchToLocal();
  pumpBattles();
}

function switchToLocal() {
  pool.unavailable = true;
  window.clearTimeout(pool.readyTimer);
  for (const s of pool.workers) {
    s.worker.terminate();
    if (s.job) pool.queue.unshift(s.job);
  }
  pool.workers = [];
}

function stopWorkers() {
  window.clearTimeout(pool.idleTimer);
  window.clearTimeout(pool.readyTimer);
  for (const s of pool.workers) s.worker.terminate();
  pool.workers = [];
}

function runJobHere(job) {
  try {
    job.resolve(RI.eC(job.task.a, job.task.b, job.task.options));
  } catch (error) {
    job.reject(error);
  }
}

// 画面側で1塊ずつ計算する（塊の合間に画面を動かす）
async function drainHere() {
  if (pool.local) return;
  pool.local = true;
  try {
    while (pool.queue.length) {
      runJobHere(pool.queue.shift());
      await new Promise((resolve) => window.setTimeout(resolve, 0));
    }
  } finally {
    pool.local = false;
  }
}

function pumpBattles() {
  if (pool.unavailable) {
    drainHere();
    return;
  }
  window.clearTimeout(pool.idleTimer);
  const busy = pool.workers.filter((s) => s.job).length;
  const want = Math.min(poolSize(), busy + pool.queue.length);
  while (pool.workers.length < want) {
    const slot = spawnWorker();
    if (!slot) {
      switchToLocal();
      drainHere();
      return;
    }
    pool.workers.push(slot);
    if (!pool.everReady && pool.workers.length === 1) {
      window.clearTimeout(pool.readyTimer);
      pool.readyTimer = window.setTimeout(() => {
        if (pool.everReady) return;
        switchToLocal();
        drainHere();
      }, WORKER_READY_MS);
    }
  }
  for (const s of pool.workers) {
    if (!pool.queue.length) break;
    if (!s.ready || s.job) continue;
    const job = pool.queue.shift();
    s.job = job;
    try {
      s.worker.postMessage({ id: job.id, ...job.task });
    } catch {
      // 計算係へ渡せない形のデータ（ふつうは起きない）は、画面側で計算する
      s.job = null;
      runJobHere(job);
    }
  }
  if (!pool.queue.length && pool.workers.every((s) => !s.job)) pool.idleTimer = window.setTimeout(stopWorkers, WORKER_IDLE_MS);
}

// 1塊（a 対 b を options.runs 戦）を計算係に頼む。結果は計算部分の eC と同じ
function runBattles(task) {
  return new Promise((resolve, reject) => {
    pool.queue.push({ id: pool.nextId++, task, resolve, reject });
    pumpBattles();
  });
}

// 頼んである塊をすべて取り消す（計算中の計算係は止めて、次に頼んだときに作り直す）
function cancelBattles() {
  const jobs = [...pool.queue, ...pool.workers.map((s) => s.job).filter(Boolean)];
  pool.queue = [];
  if (!pool.unavailable) stopWorkers();
  for (const job of jobs) job.reject(new BattlesCancelled());
}

function blankMember() {
  // statsLv：stats（読み込んだ能力値）が何Lvの値か
  // statsFocus：読み込んだ能力値の振り方（標準テンプレ・環境テンプレのポイントの振り先。「読み込んだ値のまま」の横に出す）
  return { hero: "", level: 50, bt: 0, skills: ["", ""], skillLevels: [10, 10, 10], troops: 10000, focus: "auto", speedOrder: "", bingxue: null, stats: null, statsLv: null, statsFocus: "" };
}

// 土地守備軍の入力（管理者）。NPCの守備軍は武将・戦法・戦法Lv（固有・第1・第2）を1人ずつ入れる
function blankLandMember() {
  return { hero: "", level: 50, bt: 0, troops: 10000, skills: ["", ""], skillLevels: [10, 10, 10] };
}

// troopLv：部隊の兵種Lv（null は「特性の分だけ」。2.8.1 より前に登録した守備軍と同じ）
function blankLandDraft() {
  return { id: "", name: "", landLevel: 5, troopType: "騎兵", troopLv: null, note: "", members: [blankLandMember(), blankLandMember(), blankLandMember()] };
}

// 土地守備軍の条件（conditions）の形式。2：NPC専用の戦法の戦法Lvも入力した値・兵種Lvあり
const LAND_CONDITIONS_VERSION = 2;

function clampInt(v, min, max, def) {
  const n = Math.trunc(Number(v));
  return v != null && v !== "" && Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : def;
}

function cleanLandAlly(raw) {
  return { factionLv: clampInt(raw?.factionLv, 0, 10, 0), clan: clampInt(raw?.clan, 0, 3, 0) };
}

// 模擬開拓の記録 1件。team は自軍（cloneTeam の形）、ally は自軍の属性バフ、result は500戦の結果の要点
function cleanLandRecord(raw) {
  if (!raw || typeof raw !== "object" || !raw.team) return null;
  const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const r = raw.result ?? {};
  const c = r.counts && typeof r.counts === "object" ? r.counts : null;
  return {
    id: String(raw.id || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`),
    at: n(raw.at) || Date.now(),
    auto: Boolean(raw.auto),
    memo: String(raw.memo ?? "").slice(0, 200),
    team: cloneTeam(raw.team),
    ally: cleanLandAlly(raw.ally),
    result: {
      runs: n(r.runs),
      score: n(r.score),
      win: n(r.win),
      draw: n(r.draw),
      lose: n(r.lose),
      counts: c ? { win: n(c.win), advantage: n(c.advantage), draw: n(c.draw), disadvantage: n(c.disadvantage), loss: n(c.loss) } : null,
      exchange: n(r.exchange),
      allyHp: n(r.allyHp),
      allyMaxHp: n(r.allyMaxHp),
      enemyHp: n(r.enemyHp),
      enemyMaxHp: n(r.enemyMaxHp),
    },
  };
}

function cleanLandDraft(raw) {
  const d = blankLandDraft();
  if (!raw || typeof raw !== "object") return d;
  const troop = TROOP_ALIAS[raw.troopType] ?? raw.troopType;
  d.id = typeof raw.id === "string" ? raw.id : "";
  d.name = String(raw.name ?? "").trim().slice(0, 60);
  d.landLevel = clampInt(raw.landLevel, 1, 10, 5);
  d.troopType = TROOPS.includes(troop) ? troop : "騎兵";
  d.troopLv = clampInt(raw.troopLv, 1, 11, null);
  d.note = String(raw.note ?? "").trim().slice(0, 300);
  d.members = [0, 1, 2].map((i) => {
    const m = raw.members?.[i] ?? {};
    return {
      hero: String(m.hero ?? "").trim(),
      level: clampInt(m.level, 1, 50, 50),
      bt: clampInt(m.bt, 0, 5, 0),
      troops: clampInt(m.troops, 1, 10000, 10000),
      skills: [String(m.skills?.[0] ?? "").trim(), String(m.skills?.[1] ?? "").trim()],
      skillLevels: [0, 1, 2].map((k) => clampInt(m.skillLevels?.[k], 1, 10, 10)),
    };
  });
  return d;
}

export function blankTeam(name = "") {
  return { name, troopType: "騎兵", troopLv: null, barracks: FACILITY_MAX, factionLv: 10, clan: 3, members: [blankMember(), blankMember(), blankMember()] };
}

function cloneTeam(team) {
  const t = JSON.parse(JSON.stringify(team ?? blankTeam()));
  t.members = [0, 1, 2].map((i) => ({ ...blankMember(), ...(t.members?.[i] ?? {}) }));
  for (const m of t.members) {
    m.skills = [m.skills?.[0] ?? "", m.skills?.[1] ?? ""];
    m.skillLevels = [0, 1, 2].map((k) => clampInt(m.skillLevels?.[k], 1, 10, 10));
    if (!(m.speedOrder in SPEED_ORDER)) m.speedOrder = "";
  }
  t.troopType = TROOP_ALIAS[t.troopType] ?? t.troopType;
  if (!TROOPS.includes(t.troopType)) t.troopType = "騎兵";
  const num = (v, min, max, def) => {
    const n = Number(v);
    return v != null && v !== "" && Number.isFinite(n) ? Math.max(min, Math.min(max, Math.trunc(n))) : def;
  };
  // 以前の保存（陣営連携Lv＝上昇率%、兵舎Lv）からの置き換え
  if (t.factionLv == null && t.faction != null) t.factionLv = factionLvFromPercent(t.faction);
  delete t.faction;
  t.factionLv = num(t.factionLv, 0, 10, 10);
  t.clan = num(t.clan, 0, 3, 3);
  // barracks：施設の兵種Lv（0〜5）。troopLv：以前の保存などの部隊の兵種Lv（0 は「なし」）。
  // 部隊の兵種Lvから施設の兵種Lvへは、武将の特性が要るので画面側で直す（settleTroop）
  t.troopLv = num(t.troopLv, 0, 11, null);
  t.barracks = num(t.barracks, 0, FACILITY_MAX, null);
  return t;
}

const label = (x) => x?.dname || x?.name_jp || x?.name || "";
// 戦法を選んだときの戦法Lv。NPC専用の戦法は戦法データの戦法Lv（見たときの値）、ほかは10
const defaultSkillLv = (skill) => clampInt(skill?.fixed_skill_level, 1, 10, 10);
// 兵種：計算の中は「器械」のまま、画面はゲームの表記「兵器」
const troopLabel = (t) => (t === "器械" ? "兵器" : t || "");
// 戦法の種類：戦法データには中国語の表記（主動・被動・突擊）が残っているので、ゲームの表記に直して出す
const KIND_JP = { 主動: "能動", 被動: "受動", 突擊: "突撃" };
const kindLabel = (s) => {
  const k = s?.category_jp || s?.type || "";
  return KIND_JP[k] ?? k;
};

// 戦闘ログ・集計は計算部分の名前で出てくるので、データ帳の名前に直す（例：如水 → 水の如し）
function makeRenamer(items) {
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pairs = items
    .filter((x) => x?.dname && x?.name_jp && x.dname !== x.name_jp)
    .map((x) => [x.name_jp, x.dname])
    .sort((a, b) => b[0].length - a[0].length);
  const rules = pairs.map(([from, to]) => {
    if (from.length === 1) {
      // 1文字の名前（転 → まろばし）は、ほかの言葉（回天転運など）の中では置き換えない
      return [new RegExp(`(^|[「『（(・、\\s])${esc(from)}(?=$|[:：」』）)・、でのはがをにへ\\s])`, "g"), `$1${to}`];
    }
    // 荷駄崩 → 荷駄崩し のように、すでに直っている所はそのまま
    const tail = to.startsWith(from) ? `(?!${esc(to.slice(from.length))})` : "";
    return [new RegExp(`${esc(from)}${tail}`, "g"), to];
  });
  return (text) => {
    let s = String(text ?? "");
    for (const [re, to] of rules) s = s.replace(re, to);
    return s;
  };
}

export function createSimulator(deps) {
  const { app, state, pageHtml, escapeHtml, escapeAttr, apiRequest, showToast, loadMyFormationData } = deps;
  const isAdmin = () => state.member?.role === "admin";
  const sim = {
    tab: "mock",
    ready: false,
    error: "",
    heroes: [],
    skills: RI.RI_SKILLS,
    heroMap: null,
    skillMap: null,
    standardTemplates: [], // 標準テンプレ（ri-templates-standard.json）
    envTemplates: [], // 環境テンプレ（ri-templates.json。Tier測定の相手）
    envTemplates3: [], // 3凸環境テンプレ（ri-templates-bt3.json。3凸同士の Tier測定の相手）
    rename: (s) => String(s ?? ""),
    templates: [],
    lands: [],
    candidates: [],
    serverError: "",
    teams: { A: blankTeam("自軍"), B: blankTeam("敵軍") },
    result: null,
    many: null,
    landId: "",
    landResult: null,
    landMany: null,
    landDraft: blankLandDraft(),
    landAlly: cleanLandAlly(null),
    landEditorOpen: null,
    // 模擬開拓の記録：守備軍のid → 記録の配列（時刻順）。landRecordSort：score＝点数順、new＝新しい順
    landRecords: {},
    landRecordSort: "score",
    // 記録の欄を開いているか（端末に残す）と、開いている記録のid（画面を開いている間だけ）
    landRecordsOpen: true,
    landRecordOpen: new Set(),
    // アカウントへの保存。recordAccount：今つながっている連携アカウントのid（つながっていなければ null）。
    // recordSync：local＝連携していない、linked＝アカウントに保存している、error＝つながらない（端末だけ）、null＝まだ確かめていない
    // recordSyncedAccount：端末の記録が、どのアカウントの写しか。recordDirty・recordDeleted：まだアカウントに送れていない記録のid
    recordAccount: null,
    recordSync: null,
    recordSyncedAccount: null,
    recordDirty: new Set(),
    recordDeleted: new Set(),
    recordSyncWarned: false,
    tier: null,
    tierSubmit: true,
    tierBt: 5,
    busy: false,
    progress: "",
    // showUnowned：候補の一覧に未所持の戦法も出す（初期値は所持戦法だけ）
    opt: { target: "0.0", byHero: {}, legacy: null, listOpen: false, open: false, showUnowned: false },
    // 戦法の最適化の結果（タブごと）。optRunning：計算中のタブ（mock・land）
    optResults: { mock: null, land: null },
    optRunning: "",
    optCancel: false,
  };
  state.sim = sim;
  try {
    sim.landDraft = cleanLandDraft(JSON.parse(window.localStorage.getItem(LAND_DRAFT_KEY) || "null"));
  } catch {
    // 下書きがなくても動く
  }
  // 土地守備軍の入力欄の開閉を覚えておく（toggle は伝わらないので capture で拾う）
  document.addEventListener("toggle", (event) => {
    if (event.target?.matches?.("[data-sim-land-editor]")) sim.landEditorOpen = event.target.open;
    if (event.target?.matches?.("[data-sim-records-card]") && sim.landRecordsOpen !== event.target.open) {
      sim.landRecordsOpen = event.target.open;
      persistLandRecords();
    }
    if (event.target?.matches?.("[data-sim-record-id]")) {
      const id = event.target.dataset.simRecordId;
      if (event.target.open) sim.landRecordOpen.add(id);
      else sim.landRecordOpen.delete(id);
    }
    // 1戦の結果のカード：閉じたことを、今出している結果に覚えておく（描き直しても閉じたまま）
    if (event.target?.matches?.("[data-sim-report]")) {
      const result = sim.tab === "land" ? sim.landResult : sim.result;
      if (result) result.closed = !event.target.open;
    }
    if (event.target?.matches?.("[data-sim-opt-list]")) sim.opt.listOpen = event.target.open;
    if (event.target?.matches?.("[data-sim-opt-card]") && sim.opt.open !== event.target.open) {
      sim.opt.open = event.target.open;
      persistOpt();
    }
  }, true);
  try {
    const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "null");
    if (saved?.A) sim.teams.A = cloneTeam(saved.A);
    if (saved?.B) sim.teams.B = cloneTeam(saved.B);
  } catch {
    // 保存がなくても動く
  }
  try {
    if (window.localStorage.getItem(TIER_BT_KEY) === "3") sim.tierBt = 3;
  } catch {
    // 保存がなければ5凸同士
  }
  try {
    const saved = JSON.parse(window.localStorage.getItem(LAND_RECORDS_KEY) || "null");
    for (const [id, list] of Object.entries(saved?.byLand ?? {})) {
      const clean = (Array.isArray(list) ? list : []).map(cleanLandRecord).filter(Boolean).sort((a, b) => a.at - b.at);
      if (clean.length) sim.landRecords[id] = clean.slice(-LAND_RECORDS_MAX);
    }
    if (saved?.sort === "new") sim.landRecordSort = "new";
    if (saved?.open === false) sim.landRecordsOpen = false;
    if (typeof saved?.account === "string" && saved.account) {
      sim.recordSyncedAccount = saved.account;
      for (const id of Array.isArray(saved.dirty) ? saved.dirty : []) sim.recordDirty.add(String(id));
      for (const id of Array.isArray(saved.deleted) ? saved.deleted : []) sim.recordDeleted.add(String(id));
    }
  } catch {
    // 記録がなくても動く
  }
  try {
    sim.landAlly = cleanLandAlly(JSON.parse(window.localStorage.getItem(LAND_ALLY_KEY) || "null"));
  } catch {
    // 保存がなくても動く（属性バフなし）
  }
  try {
    const saved = JSON.parse(window.localStorage.getItem(LAND_OPT_KEY) || "null");
    const names = (list) => (Array.isArray(list) ? list.filter((n) => typeof n === "string").slice(0, 300) : null);
    // 候補は武将ごと。2.10.11 の保存（全員で1つ）は、最初に開いた武将の候補として引き継ぐ
    if (saved?.byHero && typeof saved.byHero === "object") {
      for (const [hero, list] of Object.entries(saved.byHero)) if (names(list)) sim.opt.byHero[hero] = names(list);
    }
    sim.opt.legacy = names(saved?.legacy ?? saved?.skills);
    if (/^[012]\.[01]$/.test(saved?.target ?? "")) sim.opt.target = saved.target;
    sim.opt.open = Boolean(saved?.open);
    sim.opt.showUnowned = Boolean(saved?.showUnowned);
  } catch {
    // 保存がなくても動く（候補なし）
  }
  // 入れ替える枠の武将と、その武将の候補（チェックした戦法名）
  const optHero = () => sim.teams.A.members[Number(sim.opt.target.split(".")[0])]?.hero || "";
  function optChecked() {
    const hero = optHero();
    if (!hero) return [];
    if (!sim.opt.byHero[hero] && sim.opt.legacy) {
      sim.opt.byHero[hero] = sim.opt.legacy;
      sim.opt.legacy = null;
      persistOpt();
    }
    return sim.opt.byHero[hero] ?? [];
  }
  function setOptChecked(list) {
    const hero = optHero();
    if (!hero) return;
    sim.opt.byHero[hero] = list;
    persistOpt();
  }
  const persistOpt = () => {
    try {
      window.localStorage.setItem(LAND_OPT_KEY, JSON.stringify({ byHero: sim.opt.byHero, legacy: sim.opt.legacy, target: sim.opt.target, open: sim.opt.open, showUnowned: sim.opt.showUnowned }));
    } catch {
      // 保存できない環境でも最適化はできる
    }
  };
  const persistLand = () => {
    try {
      window.localStorage.setItem(LAND_DRAFT_KEY, JSON.stringify(sim.landDraft));
    } catch {
      // 保存できない環境でも入力はできる
    }
  };
  const persistLandAlly = () => {
    try {
      window.localStorage.setItem(LAND_ALLY_KEY, JSON.stringify(sim.landAlly));
    } catch {
      // 保存できない環境でも計算は使える
    }
  };
  // 残せたら true（容量いっぱいなどで残せないときは、画面で知らせる）
  const persistLandRecords = () => {
    try {
      window.localStorage.setItem(LAND_RECORDS_KEY, JSON.stringify({
        byLand: sim.landRecords,
        sort: sim.landRecordSort,
        open: sim.landRecordsOpen,
        account: sim.recordSyncedAccount,
        dirty: [...sim.recordDirty],
        deleted: [...sim.recordDeleted],
      }));
      return true;
    } catch {
      return false;
    }
  };
  const persist = () => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(sim.teams));
    } catch {
      // 保存できない環境でも計算は使える
    }
  };

  // ------------------------------------------------------------ データ
  async function ensureData() {
    if (sim.ready) return;
    const get = (name) => fetch(new URL(`./ri/${name}?v=2.10.64`, import.meta.url)).then((r) => {
      if (!r.ok) throw new Error(`${name} ${r.status}`);
      return r.json();
    });
    const [heroes, envTemplates, standardTemplates, envTemplates3] = await Promise.all([
      loadRiHeroes(), get("ri-templates.json"), get("ri-templates-standard.json"), get("ri-templates-bt3.json"),
    ]);
    sim.heroes = heroes;
    sim.heroMap = RI.fo(heroes);
    sim.skillMap = RI.fo(sim.skills);
    // 同じ名前のテンプレ（戦法違い）は「その2」を付けて見分けられるようにする（一覧ごと）
    const labelled = (templates) => {
      const seen = new Map();
      for (const t of templates) {
        const n = (seen.get(t.name) ?? 0) + 1;
        seen.set(t.name, n);
        t.label = n > 1 ? `${t.name}（その${n}）` : t.name;
      }
      return templates;
    };
    sim.envTemplates = labelled(envTemplates);
    sim.standardTemplates = labelled(standardTemplates);
    sim.envTemplates3 = labelled(envTemplates3);
    sim.rename = makeRenamer([...heroes, ...sim.skills]);
    sim.ready = true;
  }

  async function loadServer({ force = false } = {}) {
    if (!force && sim.serverLoaded) return;
    try {
      const response = await apiRequest("sim_bootstrap");
      sim.templates = response.templates ?? [];
      sim.lands = response.lands ?? [];
      sim.serverError = "";
      sim.serverLoaded = true;
    } catch (error) {
      sim.serverError = `登録済みのテンプレ・土地守備軍を読み込めませんでした（${error.message}）。標準テンプレ・環境テンプレだけで動きます。`;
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

  const heroOf = (name) => (name ? sim.heroMap.get(name) ?? null : null);
  const skillOf = (name) => (name ? sim.skillMap.get(name) ?? null : null);

  // 兵種戦法が使える兵種（「鉄砲が、…に進化」「適應兵種：鐵炮」などから読む）。兵種戦法でなければ null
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

  // 会盟の陣の発動条件（計算部分と同じ：3人の所属勢力がすべて違い、大将の固有戦法が能動・突撃）。満たしていれば ""
  function allianceProblem(heroes) {
    const factions = heroes.map((h) => h?.faction).filter(Boolean);
    if (factions.length !== 3 || new Set(factions).size !== 3) return "3人の所属勢力がすべて違うときのみ";
    const unique = skillOf(heroes[0]?.unique_skill);
    const type = unique ? RI.A_(unique) : "";
    if (type !== "能動" && type !== "突撃") return "大将の固有戦法が能動・突撃のときのみ";
    return "";
  }

  // この編成ではゲームで効かない戦法なら、その理由（効くなら ""）。
  // 兵種が合わない兵種戦法・条件を満たさない会盟の陣・ほかの武将と重なる兵種／陣法戦法。i, k は戦法を入れる枠（重なりの確認で自分を除く）
  function skillProblem(team, i, k, name) {
    const skill = skillOf(name);
    if (!skill) return "";
    const troop = skillTroop(skill);
    if (troop && troop !== team.troopType) return `${troopLabel(troop)}の部隊のみ`;
    if (label(skill) === "会盟の陣") {
      const why = allianceProblem(team.members.map((m) => heroOf(m.hero)));
      if (why) return why;
    }
    if (RI.N_(skill)) {
      const kind = RI.A_(skill);
      const clash = team.members.some((m, j) => m.hero && m.skills.some((n, kk) => n && !(j === i && kk === k) && label(skillOf(n)) !== label(skill) && skillOf(n) && RI.A_(skillOf(n)) === kind));
      if (clash) return `ほかの${kind}戦法と重なるため`;
    }
    return "";
  }

  // 戦う前に、兵種が合わない兵種戦法を外す（ゲームでは発動しない。計算部分は兵種を確かめないため）
  function playable(lineup) {
    if (!lineup) return lineup;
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
  // ゲームに未実装の戦法（データ帳で「公式データのみ」）。候補に出さず、入っていれば戦えない
  const unreleasedOf = (names) => names.filter((n) => n && skillOf(n)?.unreleased);
  const riData = () => ({ heroes: sim.heroes, skills: sim.skills });
  const emptyBingxue = () => ({ direction: "", major: null, minors: [] });

  // ポイントの振り先。未選択（以前の「自動」）は武勇と知略の高いほう、以前の「統率＋魅力」は統率
  function focusOf(hero, m) {
    if (m.focus === "keep" && m.stats) return "keep";
    if (FOCUS.includes(m.focus)) return m.focus;
    if (m.focus === "統率＋魅力") return "統率";
    const base = hero ? RI.$a(hero) : null;
    return base && base.int > base.val ? "知略" : "武勇";
  }

  // 読み込んだ能力値（statsLv のときの値）を、Lv lv の値に直す（計算部分の Hs）
  function keptStats(hero, m, bt, lv) {
    const from = Math.max(1, Math.min(50, Number(m.statsLv) || lv));
    if (from === lv) return { ...m.stats };
    const tmp = { hero, breakthrough: bt, stats: { ...m.stats } };
    RI.Hs(tmp, from, lv);
    return tmp.stats;
  }

  // 属性バフのLv。模擬開拓の自軍は模擬対戦とは別に持つ（初期値はなし）。Tier測定は勢力属性バフLv10・家門属性バフLv3
  function teamBuffs(team, mode) {
    if (mode === "land") return sim.landAlly;
    if (mode === "tier") return { factionLv: 10, clan: 3 };
    return team;
  }

  // 兵学の速度（計算部分の my）：機動 Lv1ごとに+10、早駆 Lv1ごとに+20（1ターン目だけ）
  function bingxueSpeed(bx) {
    const lv = (name) => (bx?.major === name ? 1 : Number(bx?.minors?.find((n) => n.name === name)?.level) || 0);
    return { move: 10 * lv("機動"), dash: 20 * lv("早駆") };
  }

  // 1ターン目の速度を、計算部分（mb → KS → Yb）と同じ順に出すための条件（兵種Lvを掛ける前に整数へ丸めない。ゲームと同じ）。
  //   凸ボーナス（全能力+凸数×2。模擬開拓はなし）→ 兵種Lv（全能力+Lv×2%）→ 勢力・家門属性バフ（3人そろったとき）→ 兵学
  // mode：mock＝模擬対戦、land＝模擬開拓の自軍、tier＝Tier測定・テンプレや守備軍の保存（兵種Lvは特性＋5、属性バフはLv10・Lv3）
  function battleTerms(team, mode) {
    const lite = troopLite(team);
    const troopLevel = mode === "tier" ? RI.ql(lite, [], RI.IG().barracksLevel) : troopInfo(team, lite).level;
    const buffs = teamBuffs(team, mode);
    const match = linkMatch(lite);
    return {
      btBonus: mode !== "land",
      troopMult: 1 + troopLevel * 0.02,
      linkPct: (match.faction ? FACTION_BUFF[buffs.factionLv] ?? 0 : 0) + (match.clan ? CLAN_BUFF[buffs.clan] ?? 0 : 0),
    };
  }

  // 能力値。武将のLvの能力値に、振れるポイント（Lv10ごとに10＋凸数×10＋特性）を振り先へ振る。
  // 「読み込んだ値のまま」は、読み込んだときのLv（statsLv）と今のLvが違えば、今のLvの値に直す（振ったポイントは残し、Lvの上限で減らす）。
  // 速度順を選んだ武将は、自軍3人の中でその順に動ける速度まで速度に振り、残りを振り先へ。
  // 組み込みテンプレの「行動順」（co）と同じく、後ろの武将から順に決め、相手を上回る最小の分を振る。
  // 比べるのは1ターン目の速度（凸ボーナス・兵種Lv・属性バフ・兵学の機動と早駆を含む）。戦法による速度の増減は含めない。
  function teamStats(team, mode = "mock") {
    const terms = battleTerms(team, mode);
    const rows = team.members.map((m, i) => {
      const hero = heroOf(m.hero);
      const bt = Math.max(0, Math.min(5, Number(m.bt) || 0));
      const lv = Math.max(1, Math.min(50, Number(m.level) || 50));
      const bx = bingxueSpeed(mode === "land" && landBingxueLocked(m) ? null : m.bingxue);
      const focus = focusOf(hero, m);
      return { m, i, hero, bt, lv, bx: bx.move + bx.dash, focus, keep: hero && focus === "keep" ? keptStats(hero, m, bt, lv) : null, base: hero ? RI.Qa(hero, lv) : null, free: hero ? RI.Ka(hero, bt, lv) : 0 };
    });
    // 能力値の速度 → 1ターン目の速度
    const startSpeed = (r, spd) => {
      let v = Math.round((spd + (terms.btBonus ? r.bt * 2 : 0)) * terms.troopMult * 100) / 100;
      if (terms.linkPct) v = Math.round(v * (1 + terms.linkPct / 100) * 100) / 100;
      return v + r.bx;
    };
    const live = rows.filter((r) => r.hero);
    const who = (r) => ROLE_LABEL[ROLES[r.i]];
    const notes = [];
    const pick = (order) => {
      const list = live.filter((r) => r.m.speedOrder === order);
      for (const r of list.filter((x) => x.focus === "keep")) notes.push(`${who(r)}は能力値が読み込んだ値のままなので、速度順は使っていません（ポイントの振り先を選ぶと使えます）。`);
      const usable = list.filter((r) => r.focus !== "keep");
      for (const r of usable.slice(1)) notes.push(`「${SPEED_ORDER[order]}」が${who(usable[0])}と${who(r)}で重なっているので、${who(usable[0])}を優先しました。`);
      return usable[0] ?? null;
    };
    const first = pick("first");
    const second = pick("second");
    const spdPoints = new Map();
    const statSpd = (r) => (r.focus === "keep" ? Number(r.keep.spd ?? 0) : r.base.spd + (r.focus === "速度" ? r.free : spdPoints.get(r) ?? 0));
    const speedOf = (r) => startSpeed(r, statSpd(r));
    // target を上回る（同じ速度は先に動けるとは限らないので上回るまで）最小のポイント。全部振っても届かなければ全部
    const need = (r, target) => {
      for (let p = 0; p <= r.free; p += 1) if (startSpeed(r, r.base.spd + p) > target + 1e-6) return p;
      return r.free;
    };
    if (second && second.focus !== "速度") {
      const rest = live.filter((r) => r !== second && r !== first).map(speedOf).sort((a, b) => a - b);
      // 最初に動く武将を決めていなければ、残り2人のうち遅いほうだけを上回る
      const target = first ? rest[rest.length - 1] : rest.length >= 2 ? rest[0] : undefined;
      spdPoints.set(second, target === undefined ? 0 : need(second, target));
    }
    if (first && first.focus !== "速度") {
      const rest = live.filter((r) => r !== first).map(speedOf);
      spdPoints.set(first, rest.length ? need(first, Math.max(...rest)) : 0);
    }
    const stats = rows.map((r) => {
      if (!r.hero) return null;
      if (r.focus === "keep") return r.keep;
      return RI.oo(r.hero, r.focus, r.bt, undefined, r.focus !== "速度" && spdPoints.has(r) ? spdPoints.get(r) : null, r.lv);
    });
    const start = rows.map((r) => (r.hero ? startSpeed(r, Number(stats[r.i].spd) || 0) : null));
    // 結果の確認（同じ速度は先に動けるとは限らないので「届いていない」扱い）
    const ahead = (r) => live.filter((x) => x !== r && start[x.i] >= start[r.i] - 1e-6);
    if (first && ahead(first).length) {
      const top = ahead(first).sort((a, b) => start[b.i] - start[a.i])[0];
      notes.push(`${who(first)}は速度に全部振っても最初に行動できません（${who(top)}の速度${speedText(start[top.i])}に届きません）。`);
    }
    if (second && live.length >= 3) {
      const n = ahead(second).length;
      if (n === 0) notes.push(`${who(second)}は速度に振らなくても最初に行動します。`);
      else if (n >= 2) notes.push(`${who(second)}は速度に全部振っても2番目に行動できません。`);
    }
    // ゲームで効かない戦法（兵種が合わない兵種戦法・条件を満たさない会盟の陣）
    for (const r of live) {
      r.m.skills.forEach((name, k) => {
        const skill = skillOf(name);
        if (!skill) return;
        const troop = skillTroop(skill);
        if (troop && troop !== team.troopType) notes.push(`${who(r)}の${label(skill)}は${troopLabel(troop)}の部隊でしか効かないため、この兵種では発動しません。`);
        else if (label(skill) === "会盟の陣") {
          const why = allianceProblem(team.members.map((m) => heroOf(m.hero)));
          if (why) notes.push(`${who(r)}の会盟の陣は発動しません（${why}）。`);
        }
      });
    }
    const order = [...live].sort((a, b) => start[b.i] - start[a.i] || a.i - b.i);
    return {
      stats,
      notes,
      order: order.map((r) => ({ index: r.i, role: who(r), spd: start[r.i] })),
      spdPoints: rows.map((r) => (!r.hero || r.focus === "keep" ? null : r.focus === "速度" ? r.free : spdPoints.get(r) ?? 0)),
      free: rows.map((r) => r.free),
      focus: rows.map((r) => r.focus),
      bingxueSpd: rows.map((r) => r.bx),
      btBonus: terms.btBonus,
      ranked: new Set([first?.i, second?.i].filter((x) => x != null)),
    };
  }

  // 編集用の編成 → 計算部分の編成（lineup）
  function toLineup(team, computed = teamStats(team)) {
    const lineup = { name: team.name || "編成", troopType: team.troopType };
    team.members.forEach((m, i) => {
      const hero = heroOf(m.hero);
      const bt = Math.max(0, Math.min(5, Number(m.bt) || 0));
      lineup[ROLES[i]] = hero
        ? {
            hero,
            skill1: skillOf(m.skills[0]),
            skill2: skillOf(m.skills[1]),
            stats: computed.stats[i],
            level: Math.max(1, Math.min(50, Number(m.level) || 50)),
            breakthrough: bt,
            bingxue: m.bingxue ? JSON.parse(JSON.stringify(m.bingxue)) : emptyBingxue(),
            equipment: {},
          }
        : RI.fi();
    });
    return lineup;
  }

  // 兵種Lvの計算に要る分だけの編成（武将・凸・兵種）
  function troopLite(team) {
    const lite = { troopType: team.troopType };
    team.members.forEach((m, i) => {
      lite[ROLES[i]] = { hero: heroOf(m.hero), breakthrough: Math.max(0, Math.min(5, Number(m.bt) || 0)) };
    });
    return lite;
  }

  // 兵種Lv＝武将の兵種Lv（traits：3人の特性。兵種大将など）＋施設の兵種Lv（facility：0〜5）。
  // 上限は10、兵種大将の特性（上限+1）があれば11（計算部分の Gl・ql）。計算部分へは施設の兵種Lvを兵舎Lvとして渡す。
  // 以前の保存などの部隊の兵種Lv（troopLv）があれば、武将の兵種Lvを引いた分を施設の兵種Lvにする
  function troopInfo(team, lineup) {
    const g = lineup.troopType ? RI.Gl(lineup)[lineup.troopType] : null;
    const traits = g ? g.level : 0;
    const cap = g ? Math.min(11, g.cap) : 10;
    const facility = Math.max(0, Math.min(FACILITY_MAX, team.troopLv != null ? team.troopLv - traits : team.barracks ?? FACILITY_MAX));
    const level = Math.min(traits + facility, cap);
    return { traits, cap, facility, level, barracks: facility };
  }

  // 部隊の兵種Lv（以前の保存・マイ編成・敵部隊の観測）を施設の兵種Lvに直す。武将を変える前に呼ぶ（武将の兵種Lvが変わるため）
  function settleTroop(team) {
    if (team.troopLv != null || team.barracks == null) {
      team.barracks = troopInfo(team, troopLite(team)).facility;
      team.troopLv = null;
    }
    return team;
  }

  // Tier測定の兵種Lv（武将の兵種Lv＋施設の兵種Lv5。上限10、兵種大将の特性があれば11）の内訳。
  // 兵種大将の特性を持つ武将がいるのに上限が上がっていないとき（兵種が違う・凸が足りない）は、変えたときの兵種Lvも出す
  function tierTroopNote(team, lineup) {
    const type = lineup.troopType;
    const g = type ? RI.Gl(lineup)[type] : null;
    if (!g) return "";
    const plus = RI.IG().barracksLevel;
    const level = RI.ql(lineup, [], plus);
    const lines = [`この編成の兵種Lvは${level}です（武将の兵種Lv${g.level}＋施設の兵種Lv${plus}${g.level + plus > g.cap ? `、上限${g.cap}` : ""}）。`];
    ROLES.forEach((role, i) => {
      const slot = lineup[role];
      (slot?.hero?.traits ?? []).forEach((trait, k) => {
        const aff = trait.affinity;
        const need = RI.Ia[k];
        if (!(Number(aff?.level_cap_bonus) > 0) || need === undefined) return;
        const lacking = slot.breakthrough < need;
        const name = team.members[i].hero;
        const traitName = trait.name_jp || trait.name;
        (aff.troop_types ?? []).map(RI.za).filter(Boolean).forEach((t) => {
          if (t === type && !lacking) return;
          const alt = RI.ql({ ...lineup, troopType: t, [role]: { ...slot, breakthrough: Math.max(slot.breakthrough, need) } }, [], plus);
          const how = [t === type ? "" : `兵種を${troopLabel(t)}に`, lacking ? `${name}を${need}凸に` : ""].filter(Boolean).join("して");
          lines.push(`${how}すると、${lacking ? "" : `${name}の`}${traitName}で兵種Lv${alt}になります。`);
        });
      });
    });
    if (g.cap > 10 && level < g.cap) lines.push(`上限はLv${g.cap}ですが、Lv${g.cap}には武将の兵種Lvが${g.cap - plus}以上必要です。`);
    return [...new Set(lines)].join("");
  }

  // 勢力属性バフ・家門属性バフは3人の勢力・家門がそろったときだけ（計算部分の KS と同じ判定）
  function linkMatch(lineup) {
    const heroes = ROLES.map((r) => lineup[r]?.hero).filter(Boolean);
    if (heroes.length !== 3) return { faction: "", clan: "" };
    const f = heroes.map((h) => String(h.faction_jp || h.faction || "").normalize("NFKC").trim());
    const c = heroes.map((h) => String(h.clan_jp || h.clan || "").normalize("NFKC").trim().replace(/家+$/, ""));
    return {
      faction: f.every(Boolean) && new Set(f).size === 1 ? f[0] : "",
      clan: c.every(Boolean) && new Set(c).size === 1 ? c[0] : "",
    };
  }

  // land：土地守備軍の登録（属性バフなし・兵舎Lv0）。mode：属性バフLvの出どころ（teamBuffs）
  function toSettings(team, { land = false, mode = "mock" } = {}) {
    const troop = troopInfo(team, toLineup(team));
    const buffs = teamBuffs(team, mode);
    const factionPercent = FACTION_BUFF[buffs.factionLv] ?? 0;
    const clanPercent = CLAN_BUFF[buffs.clan] ?? 0;
    return {
      factionLinkLevel: land ? 0 : Math.round(factionPercent),
      factionLinkPercent: land ? 0 : factionPercent,
      clanLinkLevel: land ? 0 : buffs.clan,
      clanLinkPercent: land ? 0 : clanPercent,
      barracksLevel: land ? 0 : troop.barracks,
      roles: Object.fromEntries(ROLES.map((role, i) => [role, {
        level: Math.max(1, Math.min(50, Number(team.members[i].level) || 50)),
        troops: Math.max(1, Math.min(10000, Number(team.members[i].troops) || 10000)),
        skillLevels: [0, 1, 2].map((k) => clampInt(team.members[i].skillLevels?.[k], 1, 10, 10)),
      }])),
    };
  }

  // 計算部分の保存形式（serializeLineup）。テンプレ・候補・土地守備軍はこの形で保存する。
  // 能力値は武将のLvの値（計算部分と同じく、保存した Lv の能力値）。速度順は Tier測定の条件で決める
  function toBlob(team) {
    return RI.Gs(riData()).serializeLineup(toLineup(team, teamStats(team, "tier")));
  }

  // 計算部分の保存形式 → 編集用の編成
  function fromBlob(blob, extra = {}) {
    const { team: lineup } = RI.tc(blob ?? {}, 0, riData());
    return fromLineup(lineup, extra);
  }

  function fromLineup(lineup, extra = {}) {
    const team = blankTeam(lineup.name || extra.name || "");
    team.troopType = TROOPS.includes(lineup.troopType) ? lineup.troopType : "騎兵";
    ROLES.forEach((role, i) => {
      const m = lineup[role];
      if (!m?.hero) return;
      team.members[i] = {
        ...blankMember(),
        hero: label(m.hero),
        level: m.level ?? 50,
        bt: m.breakthrough ?? 0,
        skills: [label(m.skill1), label(m.skill2)],
        bingxue: m.bingxue?.direction ? m.bingxue : null,
        stats: m.stats ? { ...m.stats } : null,
        statsLv: m.stats ? m.level ?? 50 : null,
        statsFocus: m.stats ? m.statsFocus ?? "" : "",
        focus: m.stats ? "keep" : "auto",
        troops: extra.roles?.[role]?.troops ?? 10000,
        skillLevels: extra.roles?.[role]?.skillLevels ?? [10, 10, 10],
      };
      if (extra.roles?.[role]?.level) {
        team.members[i].level = extra.roles[role].level;
        // 土地守備軍は能力値を登録したLvの値にしてある（landOpponent）
        if (team.members[i].stats) team.members[i].statsLv = extra.roles[role].level;
      }
    });
    // 土地守備軍など：兵種Lvは兵舎Lv（登録した兵種Lv−特性）＋特性から計算する
    if (extra.barracksLevel != null) {
      team.barracks = extra.barracksLevel;
      team.troopLv = null;
    }
    if (extra.factionLinkLevel != null) team.factionLv = factionLvFromPercent(extra.factionLinkLevel);
    if (extra.clanLinkLevel != null) team.clan = extra.clanLinkLevel;
    return cloneTeam(team);
  }

  // 組み込みテンプレ（commander_id・skill1_id は計算部分の sim_id）→ 計算部分の編成（Tier測定の Xe と同じ手順）
  // forceBt：全員をその凸にする（3凸標準テンプレ・Tier測定。能力もその凸で振る）
  function builtinToLineup(t, forceBt = null) {
    const members = t.members ?? [];
    const heroes = members.map((m) => heroOf(m.commander_id));
    const bt = (m) => forceBt ?? (Number.isFinite(Number(m.breakthrough)) ? Math.max(0, Math.min(5, Number(m.breakthrough))) : 5);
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
    return lineup;
  }

  // 計算部分の Je：同じ種類の戦法（兵種戦法など）が重ならないようにする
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

  // Tier測定の相手：環境テンプレ（組み込み。tier0・tier05）＋追加テンプレ。標準テンプレは相手にしない。
  // 3凸同士では3凸環境テンプレだけ（追加テンプレは5凸のテンプレなので相手にしない）
  function tierTemplates() {
    const list = [];
    const three = sim.tierBt === 3;
    const pool = three ? sim.envTemplates3 : sim.envTemplates;
    for (const t of pool) {
      if (!TIER_TEMPLATE_TIERS.has(t.tier ?? "")) continue;
      list.push({ id: `${three ? "env3" : "env"}:${t.id}`, name: t.label ?? t.name, tier: t.tier, source: three ? "3凸環境" : "環境", pool, foci: (t.members ?? []).map((m) => m.stat_focus ?? ""), league: t.league, lineup: () => builtinToLineup(t) });
    }
    if (three) return list;
    for (const t of sim.templates) {
      if (!TIER_TEMPLATE_TIERS.has(t.tier ?? "")) continue;
      list.push({
        id: `db:${t.id}`,
        name: t.name,
        tier: t.tier,
        source: "追加",
        lineup: () => {
          const l = RI.tc(t.team ?? {}, 0, riData()).team;
          dedupeSkills(l);
          return l;
        },
      });
    }
    return list;
  }

  function landOpponent(land) {
    const team = land.team ?? {};
    const conditions = team.conditions ?? {};
    const lineup = RI.tc(team.lineup ?? team, 0, riData()).team;
    const settings = landSettings(conditions, lineup);
    if (!team.statsAtConfiguredLevel) {
      for (const role of ROLES) RI.Hs(lineup[role], 50, settings.roles[role].level);
    }
    lineup.name = land.name;
    return { lineup, settings };
  }

  // 計算部分の pt / mt：守備軍の条件（武将ごとのレベル・兵力・戦法Lv）。勢力・家門属性バフなし。
  // 兵種Lvは登録した値（計算部分へは「兵種Lv−特性」を兵舎Lvとして渡す）。登録していなければ兵舎Lv0（特性の分だけ）
  function landSettings(conditions, lineup) {
    const clamp = (v, min, max, def) => {
      const n = Number(v);
      return Math.max(min, Math.min(max, Math.round(Number.isFinite(n) ? n : def)));
    };
    const s = RI.IG();
    for (const role of ROLES) {
      const r = conditions?.roles?.[role];
      const skillLevels = [0, 1, 2].map((i) => clamp(r?.skillLevels?.[i], 1, 10, 10));
      // 2.8.1 より前の登録は、NPC専用の戦法の戦法Lvを選べなかった（10のまま保存）。戦法データの固定Lvとして読む
      if (conditions?.version !== LAND_CONDITIONS_VERSION) {
        const m = lineup?.[role];
        [m?.hero ? skillOf(m.hero.unique_skill) : null, m?.skill1, m?.skill2].forEach((skill, i) => {
          if (skill?.fixed_skill_level && skillLevels[i] === 10) skillLevels[i] = defaultSkillLv(skill);
        });
      }
      s.roles[role] = {
        level: clamp(r?.level, 1, 50, 50),
        troops: clamp(r?.troops, 1, 10000, 10000),
        skillLevels,
      };
    }
    s.factionLinkLevel = 0;
    s.clanLinkLevel = 0;
    const troopLevel = clampInt(conditions?.troopLevel, 1, 11, null);
    const g = troopLevel != null && lineup?.troopType ? RI.Gl(lineup)[lineup.troopType] : null;
    s.barracksLevel = g ? Math.max(0, troopLevel - g.level) : 0;
    return s;
  }

  // 土地守備軍の兵種Lv（計算に使う値）
  const landTroopLevel = (lineup, settings) => RI.ql(lineup, [], settings.barracksLevel);

  // ------------------------------------------------------------ 土地守備軍の入力（管理者）
  // 入力 → 模擬戦の部隊（勢力・家門属性バフなし、兵舎Lv0＝兵種Lvは特性の分だけ）
  function landDraftToTeam(d) {
    const team = blankTeam(d.name);
    team.troopType = d.troopType;
    team.factionLv = 0;
    team.clan = 0;
    team.troopLv = null;
    team.barracks = 0;
    team.members = d.members.map((m) => ({ ...blankMember(), hero: m.hero, level: m.level, bt: m.bt, troops: m.troops, skills: [...m.skills], skillLevels: [...m.skillLevels] }));
    return cloneTeam(team);
  }

  // 登録済みの守備軍 → 入力（編集用）
  function landDraftFromLand(land) {
    const { lineup, settings } = landOpponent(land);
    return cleanLandDraft({
      id: String(land.id ?? ""),
      name: land.name ?? "",
      landLevel: land.land_level,
      troopType: lineup.troopType,
      troopLv: land.team?.conditions?.troopLevel ?? null,
      note: land.note ?? "",
      members: ROLES.map((role) => {
        const m = lineup[role];
        const r = settings.roles[role];
        return m?.hero ? { hero: label(m.hero), level: r.level, bt: m.breakthrough ?? 0, troops: r.troops, skills: [label(m.skill1), label(m.skill2)], skillLevels: r.skillLevels } : {};
      }),
    });
  }

  function landDraftErrors(d) {
    const errors = [];
    if (!d.members[0].hero) errors.push("大将の武将を入れてください。");
    const seen = new Set();
    d.members.forEach((m, i) => {
      const role = ROLE_LABEL[ROLES[i]];
      if (!m.hero) {
        if (m.skills.some(Boolean)) errors.push(`${role}：武将を入れてください。`);
        return;
      }
      const hero = heroOf(m.hero);
      if (!hero) errors.push(`${role}：「${m.hero}」はデータにない武将です。`);
      else if (seen.has(hero)) errors.push(`${role}：${m.hero}が重なっています。`);
      if (hero) seen.add(hero);
      m.skills.forEach((s) => {
        if (s && !skillOf(s)) errors.push(`${role}：「${s}」はデータにない戦法です。`);
        else if (s && skillOf(s).unreleased) errors.push(`${role}：「${s}」はゲームに未実装の戦法です。`);
      });
      if (m.skills[0] && m.skills[0] === m.skills[1]) errors.push(`${role}：第1戦法と第2戦法が同じです。`);
    });
    return errors;
  }

  // NPC専用の武将・戦法、固有戦法も選べる候補（土地守備軍の入力だけで使う）
  function landDatalistsHtml() {
    if (sim.landDatalists) return sim.landDatalists;
    const npcFirst = (a, b) => (b.npc_only ? 1 : 0) - (a.npc_only ? 1 : 0);
    const heroes = [...sim.heroes]
      .sort((a, b) => npcFirst(a, b) || (b.rarity ?? 0) - (a.rarity ?? 0))
      .map((h) => `<option value="${escapeAttr(label(h))}">${escapeHtml(`${h.npc_only ? "NPC専用 " : ""}★${h.rarity ?? ""} ${h.faction_jp || h.faction || ""}`)}</option>`)
      .join("");
    const skills = [...sim.skills]
      .filter((s) => !s.unreleased)
      .sort(npcFirst)
      .map((s) => `<option value="${escapeAttr(label(s))}">${escapeHtml(`${s.npc_only ? "NPC専用 " : ""}${s.is_unique && !s.is_teachable ? "固有 " : ""}${s.rarity ?? ""} ${kindLabel(s)}`)}</option>`)
      .join("");
    sim.landDatalists = `<datalist id="sim-land-hero-list">${heroes}</datalist><datalist id="sim-land-skill-list">${skills}</datalist>`;
    return sim.landDatalists;
  }

  function landEditorHtml(open) {
    const d = sim.landDraft;
    const f = (key) => `data-sim-land="${escapeAttr(key)}"`;
    const opt = (v, text, selected) => `<option value="${escapeAttr(v)}" ${selected ? "selected" : ""}>${escapeHtml(text)}</option>`;
    // NPC専用の戦法も選べる（選んだときは戦法データの戦法Lvが入る。土地Lvで変わるので見た値に直す）
    const lvSelect = (key, value) => `<select ${f(key)}>${Array.from({ length: 10 }, (_, k) => 10 - k).map((n) => opt(n, `Lv${n}`, value === n)).join("")}</select>`;
    // 兵種Lv：3人の特性の分が下限、上限は10（兵種大将の特性があれば11）
    const draftTeam = landDraftToTeam(d);
    const troop = troopInfo(draftTeam, toLineup(draftTeam));
    const troopMax = Math.max(troop.cap, d.troopLv ?? 0);
    const troopNote = d.troopLv == null
      ? ""
      : d.troopLv < troop.traits
        ? `3人の特性だけで兵種Lv${troop.traits}になるので、Lv${troop.traits}で計算します。`
        : d.troopLv > troop.cap
          ? `兵種Lv${d.troopLv}には兵種大将の特性（兵種と凸の条件）が要るので、Lv${troop.cap}で計算します。`
          : "";
    const slot = (m, i) => {
      const hero = heroOf(m.hero);
      const unique = hero ? skillOf(hero.unique_skill) : null;
      const sk = m.skills.map(skillOf);
      const bad = [m.hero && !hero ? "データにない武将" : "", ...m.skills.map((s, k) => (s && !sk[k] ? `データにない戦法：${s}` : s && sk[k].unreleased ? `未実装の戦法：${s}` : ""))].filter(Boolean);
      return `<div class="sim-slot">
        <div class="sim-slot-head"><strong>${ROLE_LABEL[ROLES[i]]}</strong>${hero?.npc_only ? `<span class="badge info">NPC専用</span>` : ""}${bad.map((b) => `<span class="badge danger">${escapeHtml(b)}</span>`).join("")}</div>
        <label class="field"><span class="field-label">武将</span><input ${f(`${i}.hero`)} list="sim-land-hero-list" value="${escapeAttr(m.hero)}" placeholder="${i ? "いなければ空のまま" : "武将名"}" autocomplete="off" /></label>
        <div class="sim-row3">
          <label class="field"><span class="field-label">Lv</span><input ${f(`${i}.level`)} type="number" inputmode="numeric" min="1" max="50" value="${escapeAttr(m.level)}" /></label>
          <label class="field"><span class="field-label">凸</span><select ${f(`${i}.bt`)}>${[0, 1, 2, 3, 4, 5].map((n) => opt(n, `${n}凸`, m.bt === n)).join("")}</select></label>
          <label class="field"><span class="field-label">兵力</span><input ${f(`${i}.troops`)} type="number" inputmode="numeric" min="1" max="10000" value="${escapeAttr(m.troops)}" /></label>
        </div>
        <div class="sim-skill-lv">
          <div class="field"><span class="field-label">固有戦法</span><div class="sim-unique-name">${escapeHtml(unique ? label(unique) : hero?.unique_skill || "—")}</div></div>
          <div class="field"><span class="field-label">戦法Lv</span>${hero ? lvSelect(`${i}.sl0`, m.skillLevels[0]) : `<span class="sim-lv-fixed">—</span>`}</div>
        </div>
        ${[0, 1]
          .map((k) => `<div class="sim-skill-lv">
          <label class="field"><span class="field-label">第${k + 1}戦法</span><input ${f(`${i}.skill${k}`)} list="sim-land-skill-list" value="${escapeAttr(m.skills[k])}" placeholder="なければ空のまま" autocomplete="off" /></label>
          <div class="field"><span class="field-label">戦法Lv</span>${lvSelect(`${i}.sl${k + 1}`, m.skillLevels[k + 1])}</div>
        </div>`)
          .join("")}
      </div>`;
    };
    return `<details class="card sim-land-editor" data-sim-land-editor ${open ? "open" : ""}>
      <summary><strong>${d.id ? `土地守備軍を編集：${escapeHtml(d.name || "名前なし")}` : "土地守備軍を登録"}</strong><small class="muted">管理者だけに表示</small></summary>
      <p class="muted sim-troop-note">NPCの守備軍を、武将・戦法・戦法Lvを1人ずつ選んで登録します。NPC専用の武将・戦法も選べます（候補の先頭）。副将はいなければ空のままで構いません。<br />NPC専用の戦法は、選ぶと戦法データの戦法Lv（一鉄之守ならLv6）が入ります。土地Lvで変わるので、見た値に直してください。</p>
      ${landDatalistsHtml()}
      <div class="sim-row4">
        <label class="field"><span class="field-label">名前</span><input ${f("name")} maxlength="60" value="${escapeAttr(d.name)}" placeholder="空なら大将名＋軍" /></label>
        <label class="field"><span class="field-label">土地Lv</span><select ${f("landLevel")}>${Array.from({ length: 10 }, (_, k) => k + 1).map((n) => opt(n, `土地Lv${n}`, d.landLevel === n)).join("")}</select></label>
        <label class="field"><span class="field-label">兵種</span><select ${f("troopType")}>${TROOPS.map((t) => opt(t, troopLabel(t), d.troopType === t)).join("")}</select></label>
        <label class="field"><span class="field-label">兵種Lv</span><select ${f("troopLv")}><option value="" ${d.troopLv == null ? "selected" : ""}>特性の分だけ（Lv${troop.traits}）</option>${Array.from({ length: troopMax }, (_, k) => k + 1).map((n) => opt(n, `Lv${n}`, d.troopLv === n)).join("")}</select></label>
      </div>
      ${troopNote ? `<p class="muted sim-troop-note">${escapeHtml(troopNote)}</p>` : ""}
      <div class="sim-slots">${d.members.map(slot).join("")}</div>
      <label class="field"><span class="field-label">メモ（任意）</span><input ${f("note")} maxlength="300" value="${escapeAttr(d.note)}" placeholder="注意点など" /></label>
      <div class="button-row sim-actions">
        <button type="button" class="secondary-button" data-action="sim-land-copy-enemy">模擬対戦の敵軍を写す</button>
        <button type="button" class="secondary-button" data-action="sim-land-clear">${d.id ? "編集をやめる" : "入力を消す"}</button>
        ${d.id ? `<button type="button" class="secondary-button" data-action="sim-land-save" data-as-new="1">別の守備軍として登録</button>` : ""}
        <button type="button" class="primary-button" data-action="sim-land-save">${d.id ? "上書き保存" : "登録"}</button>
      </div>
    </details>`;
  }

  // 入力欄だけ描き直す（開閉と、いま入力している欄はそのまま）
  function rerenderLandEditor() {
    const el = document.querySelector("[data-sim-land-editor]");
    if (!el) return;
    const active = document.activeElement?.dataset?.simLand;
    el.outerHTML = landEditorHtml(el.open);
    if (active) document.querySelector(`[data-sim-land="${CSS.escape(active)}"]`)?.focus({ preventScroll: true });
  }

  // 計算部分の Ft：テンプレごとの結果を、戦闘回数で重みを付けてまとめ直す。zs：Tier の境目（3凸同士の Tier測定は ZS3）
  function mergeResults(list, zs = RI.ZS) {
    if (!list.length) return null;
    const runs = list.reduce((s, r) => s + r.runs, 0);
    const avg = (f) => list.reduce((s, r) => s + f(r) * r.runs, 0) / Math.max(1, runs);
    // 損害比は、減った兵力の合計どうしの比（計算部分の eC と同じ。2.10.23 から。それまでは1戦ごとの比の平均）。
    // Tier測定ではテンプレごとに最大兵力が違うので、塊ごとに減った兵力を出してから平均する。
    // XS は「最大 − 残り」どうしの比なので、減った兵力を最大・残りを0として渡す（上限10、どちらも減らなければ1）
    const exchange = RI.XS({
      allyMaxHp: avg((r) => r.allyMaxHp - r.averageAllyHp),
      allyHp: 0,
      enemyMaxHp: avg((r) => r.enemyMaxHp - r.averageEnemyHp),
      enemyHp: 0,
    });
    const metrics = {
      victory: Math.round(avg((r) => r.metrics.victory)),
      output: Math.round(avg((r) => r.metrics.output)),
      burst: Math.round(avg((r) => r.metrics.burst)),
      multi: Math.round(avg((r) => r.metrics.multi)),
      recovery: Math.round(avg((r) => r.metrics.recovery)),
      control: Math.round(avg((r) => r.metrics.control)),
      destruction: Math.round(avg((r) => r.metrics.destruction)),
      stability: Math.round(avg((r) => r.metrics.stability)),
      // 損害比の項目は 1.5 で満点（計算部分の eC と同じ。2.10.25 から。それまでは 2.4）
      exchange: Math.min(100, Math.max(0, Math.round((exchange / 1.5) * 100))),
    };
    const scoreValue = RI.QS(metrics);
    const skillMap = new Map();
    for (const r of list) {
      for (const s of r.skillStats ?? []) {
        const e = skillMap.get(s.key) ?? { ...s, damage: 0, healing: 0, activations: 0 };
        e.damage += s.avgDamage * r.runs;
        e.healing += s.avgHealing * r.runs;
        e.activations += s.avgActivations * r.runs;
        skillMap.set(s.key, e);
      }
    }
    // 1戦あたりは全部の戦闘数で割る（塊の中で一度も発動しなかった戦法は、その塊の結果に入っていないため。2.10.22 までは入っていた塊の戦闘数で割っていた）
    const skillStats = [...skillMap.values()].map((e) => ({ ...e, avgDamage: e.damage / runs, avgHealing: e.healing / runs, avgActivations: e.activations / runs }));
    return {
      runs,
      allyWinRate: avg((r) => r.allyWinRate),
      enemyWinRate: avg((r) => r.enemyWinRate),
      drawRate: avg((r) => r.drawRate),
      outcomeCounts: list.every((r) => r.outcomeCounts)
        ? Object.fromEntries(["win", "advantage", "draw", "disadvantage", "loss"].map((k) => [k, list.reduce((x, r) => x + (r.outcomeCounts[k] ?? 0), 0)]))
        : null,
      averageAllyHp: avg((r) => r.averageAllyHp),
      averageEnemyHp: avg((r) => r.averageEnemyHp),
      allyMaxHp: list[0].allyMaxHp,
      enemyMaxHp: list[0].enemyMaxHp,
      exchangeRatio: exchange,
      metrics,
      scoreValue,
      scoreTier: zs(scoreValue),
      skillStats,
    };
  }

  // total 戦を100戦ずつの塊にして計算係へ配り、終わったらまとめる。塊ごとの乱数の種は「種-何戦目から」。
  // onProgress(終わった戦闘数, total) は塊が1つ終わるたびに呼ぶ（塊は同時に進むので、終わる順は決まっていない）
  async function runMany(lineupA, lineupB, options, total, onProgress) {
    const a = playable(lineupA);
    const b = playable(lineupB);
    let finished = 0;
    const jobs = [];
    for (let done = 0; done < total; done += TIER_CHUNK) {
      const runs = Math.min(TIER_CHUNK, total - done);
      jobs.push(runBattles({ a, b, options: { ...options, runs, seed: `${options.seed}-${done}` } }).then((result) => {
        finished += runs;
        onProgress?.(finished, total);
        return result;
      }));
    }
    return mergeResults(await Promise.all(jobs));
  }

  // 何組かの runMany をまとめて進めるときの進み具合（全体で何戦終わったか）
  function progressCounter(total, onChange) {
    let finished = 0;
    return () => {
      let last = 0;
      return (done) => {
        finished += done - last;
        last = done;
        onChange(finished, total);
      };
    };
  }

  // ------------------------------------------------------------ 画面
  async function render() {
    app.innerHTML = pageHtml({
      title: "模擬戦",
      activeNav: "sim",
      content: `<section class="page-content"><div class="card"><p class="muted" style="margin:0">データを読み込み中...</p></div></section>`,
    });
    // 2回目からは、読み込んであるデータですぐ出す（2.10.57 から。それまでは開くたびに記録をサーバーから読み終えるまで待っていた）。
    // 記録だけは裏で読み直し、変わっていたら描き直す
    if (sim.ready && sim.serverLoaded && Array.isArray(state.myFormations) && state.myInventory) {
      renderBody();
      refreshLandRecordsLater();
      return;
    }
    try {
      await ensureData();
      await Promise.all([loadServer(), loadLandRecords()]);
    } catch (error) {
      sim.error = `模擬戦のデータを読み込めませんでした（${error.message}）`;
    }
    await loadFormations();
    renderBody();
  }

  // 記録をサーバーから読み直し、変わっていれば今の画面のまま描き直す。
  // 入力欄を使っている途中・計算中は描き直さない（次に描き直すときに出る）
  function refreshLandRecordsLater() {
    const sign = () => JSON.stringify([sim.recordSync, sim.recordAccount, sim.landRecords]);
    const before = sign();
    loadLandRecords().then(() => {
      if (state.view !== "sim" || sim.busy || sign() === before) return;
      const active = document.activeElement;
      if (active?.closest?.(".page-content") && active.matches("input, select, textarea")) return;
      renderInPlace();
    });
  }

  // マイ編成（共存編成・自由編成）。編成の画面をまだ開いていなければ、ここで読む（所持武将のLvも使う）
  async function loadFormations() {
    if (Array.isArray(state.myFormations) && state.myInventory) return;
    try {
      await loadMyFormationData?.();
      sim.formationError = "";
    } catch (error) {
      sim.formationError = `マイ編成を読み込めませんでした（${error.message}）`;
    }
  }

  function tabsHtml() {
    const tabs = [["mock", "模擬対戦"], ["land", "模擬開拓"], ["tier", "Tier測定"], ...(isAdmin() ? [["admin", "テンプレ候補登録"]] : [])];
    return `<div class="segmented sim-tabs" role="tablist">${tabs
      .map(([id, text]) => `<button type="button" role="tab" aria-selected="${sim.tab === id}" class="${sim.tab === id ? "active" : ""}" data-action="sim-tab" data-tab="${id}">${text}</button>`)
      .join("")}</div>`;
  }

  // PCで入力欄に打ち込んだあと、そのままボタンを押すと、マウスを押した時点で入力欄の change が来る（入力欄から離れたとき）。
  // そこで画面を描き直すと押したボタンが入れ替わり、マウスを離しても click が起きない（1回目の押下が効かない）。
  // 値はすぐ反映し、マウスを押している間の描き直しだけを、離して click が済んでから行う。
  // 選択欄（select）・チェックは選んだ時点で change が来るので、今までどおりすぐ描き直す。
  // 選択欄の一覧などでマウスを離したことが届かなかったときは、ボタンを押していないマウスの動きで戻す。
  let mouseHeld = false;
  let heldRender = null;
  const releaseMouse = () => {
    mouseHeld = false;
    if (!heldRender) return;
    const run = heldRender;
    heldRender = null;
    setTimeout(run, 0);
  };
  document.addEventListener("mousedown", () => { mouseHeld = true; }, true);
  document.addEventListener("mouseup", releaseMouse, true);
  document.addEventListener("mousemove", (event) => { if (mouseHeld && !event.buttons) releaseMouse(); }, { capture: true, passive: true });
  window.addEventListener("blur", releaseMouse);
  const renderWhenReleased = (target, run) => {
    if (mouseHeld && target.matches('input:not([type="checkbox"]):not([type="radio"]), textarea')) heldRender = run;
    else run();
  };

  function renderBody() {
    // ほかのページへ移ったあと（戻るボタンなど）に計算が終わっても、そのページを書き換えない
    if (state.view !== "sim") return;
    const content = document.querySelector(".page-content");
    if (!content) return;
    if (!sim.ready) {
      content.innerHTML = `<div class="notice danger">${escapeHtml(sim.error || "データを読み込めませんでした。")}</div>
        <button type="button" class="primary-button" data-action="sim-retry">再読み込み</button>`;
      return;
    }
    const body = sim.tab === "land" ? landHtml() : sim.tab === "tier" ? tierHtml() : sim.tab === "admin" && isAdmin() ? adminHtml() : mockHtml();
    content.innerHTML = `
      ${tabsHtml()}
      ${datalistsHtml()}
      ${sim.serverError ? `<div class="notice warning">${escapeHtml(sim.serverError)}</div>` : ""}
      ${body}`;
  }

  function datalistsHtml() {
    if (sim.datalists) return sim.datalists;
    const heroes = [...sim.heroes]
      .filter((h) => !h.npc_only)
      .sort((a, b) => (b.rarity ?? 0) - (a.rarity ?? 0))
      .map((h) => `<option value="${escapeAttr(label(h))}">${escapeHtml(`★${h.rarity ?? ""} ${h.faction_jp || h.faction || ""}`)}</option>`)
      .join("");
    const skills = sim.skills
      .filter((s) => !s.npc_only && !s.unreleased && !(s.is_unique && !s.is_teachable))
      .map((s) => `<option value="${escapeAttr(label(s))}">${escapeHtml(`${s.rarity ?? ""} ${kindLabel(s)}`)}</option>`)
      .join("");
    sim.datalists = `<datalist id="sim-hero-list">${heroes}</datalist><datalist id="sim-skill-list">${skills}</datalist>`;
    return sim.datalists;
  }

  // 兵学：内容の表示と、開くと変えられる入力欄
  // locked：模擬開拓の自軍でLv30未満（兵学は使えない。設定は残す）
  function bingxueBoxHtml(side, i, open = false, locked = false) {
    const m = sim.teams[side].members[i];
    const hero = heroOf(m.hero);
    if (!hero) return "";
    const text = bingxueText(m.bingxue);
    if (locked) return `<div class="sim-bingxue" data-sim-bingxue-box="${side}.${i}"><div class="sim-skill-line"><span class="muted">兵学</span> <span class="muted">Lv${LAND_BINGXUE_LEVEL}から使えます</span></div></div>`;
    const attr = (field) => `data-sim-bingxue="${side}.${i}" data-bingxue-field="${escapeAttr(field)}"`;
    return `<div class="sim-bingxue" data-sim-bingxue-box="${side}.${i}">
      <div class="sim-skill-line"><span class="muted">兵学</span> ${escapeHtml(text || "未設定")}</div>
      <details class="sim-bingxue-edit" ${open ? "open" : ""}><summary>兵学を${text ? "変更" : "設定"}</summary>
        ${bingxueEditorHtml({ options: hero.bingxue && Object.keys(hero.bingxue).length ? hero.bingxue : null, value: m.bingxue, attr, escapeHtml, escapeAttr })}
      </details>
    </div>`;
  }

  // ------------------------------------------------------------ 武将・戦法のドラッグでの入れ替え（2.10.55 から）
  // ドラッグの処理は app.js（編成の入れ替えと同じ）。ここは欄に付ける印と、入れ替えそのもの（swapDnd）。
  // kind："drop-type"（落とす先）か "type"（つかむ ⋮⋮）。field：戦法なら skill0・skill1
  function dndAttrs(kind, type, side, i, field = null) {
    return `data-dnd-${kind}="${type}" data-dnd-context="sim" data-sim-side="${side}" data-slot="${i}"${field ? ` data-field="${field}"` : ""}`;
  }
  function dndHandle(type, side, i, field, name) {
    return `<button type="button" class="formation-dnd-handle sim-dnd-handle" data-action="formation-dnd-handle" draggable="true" ${dndAttrs("type", type, side, i, field)} data-dnd-label="${escapeAttr(name)}" aria-label="${escapeAttr(`${name}をドラッグして入れ替え`)}">⋮⋮</button>`;
  }

  // source・target：{ side, slot, field }。武将は欄ごと（Lv・凸・兵力・兵学・振り先も）、戦法は戦法Lvごと入れ替える
  function swapDnd(source, target) {
    const team = sim.teams[source?.side];
    if (!team || source.side !== target?.side) return false;
    const a = Number(source.slot), b = Number(target.slot);
    if (!team.members[a] || !team.members[b]) return false;
    if (source.type === "general") {
      if (a === b) return false;
      [team.members[a], team.members[b]] = [team.members[b], team.members[a]];
      // 戦法の最適化で選んでいた欄も、武将についていく
      if (source.side === "A") {
        const [ti, tk] = String(sim.opt.target).split(".").map(Number);
        if (ti === a || ti === b) sim.opt.target = `${ti === a ? b : a}.${tk}`;
      }
    } else {
      const ka = source.field === "skill1" ? 1 : 0, kb = target.field === "skill1" ? 1 : 0;
      if (a === b && ka === kb) return false;
      const ma = team.members[a], mb = team.members[b];
      [ma.skills[ka], mb.skills[kb]] = [mb.skills[kb], ma.skills[ka]];
      [ma.skillLevels[ka + 1], mb.skillLevels[kb + 1]] = [mb.skillLevels[kb + 1], ma.skillLevels[ka + 1]];
    }
    persist();
    renderInPlace();
    return true;
  }

  // mode：mock＝模擬対戦、land＝模擬開拓の自軍（属性バフは別の値）、tier＝Tier測定
  function teamEditorHtml(side, title, sources, { mode = "mock" } = {}) {
    const tier = mode === "tier";
    const team = sim.teams[side];
    const computed = teamStats(team, mode);
    const lineup = toLineup(team, computed);
    const troop = troopInfo(team, lineup);
    const hasHero = ROLES.some((r) => lineup[r]?.hero);
    const match = linkMatch(lineup);
    const buffs = teamBuffs(team, mode);
    // 模擬開拓の自軍の属性バフは sim.landAlly（handleField の land.factionLv・land.clan）
    const buffField = mode === "land" ? "land" : `${side}.team`;
    const land = mode === "land";
    const slot = (m, i) => {
      const hero = heroOf(m.hero);
      const unique = hero ? label(skillOf(hero.unique_skill)) || hero.unique_skill || "" : "";
      const f = (key) => `data-sim-field="${side}.${i}.${key}"`;
      const stats = lineup[ROLES[i]]?.stats;
      const focus = computed.focus[i];
      const rank = computed.order.findIndex((o) => o.index === i) + 1;
      const spd = computed.spdPoints[i];
      const spdNote = spd == null ? "" : computed.ranked.has(i) || (focus === "速度" && spd) ? `・速度に${spd}／${computed.free[i]}振り` : "";
      const bxSpd = computed.bingxueSpd[i];
      const missing = [m.skills[0] && !skillOf(m.skills[0]) ? m.skills[0] : "", m.skills[1] && !skillOf(m.skills[1]) ? m.skills[1] : ""].filter(Boolean);
      const skill2Locked = land && landSkill2Locked(m);
      const unreleased = unreleasedOf(m.skills);
      return `<div class="sim-slot" ${dndAttrs("drop-type", "general", side, i)}>
        <div class="sim-slot-head"><strong>${ROLE_LABEL[ROLES[i]]}</strong>${m.hero && !hero ? `<span class="badge danger">データにない武将</span>` : ""}${missing.length ? `<span class="badge danger">データにない戦法：${escapeHtml(missing.join("・"))}</span>` : ""}${unreleased.length ? `<span class="badge danger">未実装の戦法：${escapeHtml(unreleased.join("・"))}</span>` : ""}${m.hero ? dndHandle("general", side, i, null, m.hero) : ""}</div>
        <label class="field"><span class="field-label">武将</span><input ${f("hero")} list="sim-hero-list" value="${escapeAttr(m.hero)}" placeholder="武将名" autocomplete="off" /></label>
        <div class="sim-row3">
          <label class="field"><span class="field-label">Lv</span><input ${f("level")} type="number" inputmode="numeric" min="1" max="50" value="${escapeAttr(m.level)}" /></label>
          <label class="field"><span class="field-label">凸</span><select ${f("bt")}>${[0, 1, 2, 3, 4, 5].map((d) => `<option value="${d}" ${Number(m.bt) === d ? "selected" : ""}>${d}凸</option>`).join("")}</select></label>
          <label class="field"><span class="field-label">兵力</span><input ${f("troops")} type="number" inputmode="numeric" min="${land ? landTroopsMin(m) : 1}" max="10000" value="${escapeAttr(m.troops)}" /></label>
        </div>
        <div class="sim-skill-line"><span class="muted">固有</span> ${escapeHtml(unique || "—")}</div>
        <div class="sim-skill-dnd" ${dndAttrs("drop-type", "tactic", side, i, "skill0")}><label class="field"><span class="field-label">第1戦法</span><input ${f("skill0")} list="sim-skill-list" value="${escapeAttr(m.skills[0])}" placeholder="戦法名" autocomplete="off" /></label>${m.skills[0] ? dndHandle("tactic", side, i, "skill0", m.skills[0]) : ""}</div>
        <div class="sim-skill-dnd" ${dndAttrs("drop-type", "tactic", side, i, "skill1")}><label class="field"><span class="field-label">第2戦法${skill2Locked ? `<small class="muted">（Lv${LAND_SKILL2_LEVEL}から使えます）</small>` : ""}</span><input ${f("skill1")} list="sim-skill-list" value="${escapeAttr(m.skills[1])}" placeholder="${skill2Locked ? `Lv${LAND_SKILL2_LEVEL}から使えます` : "戦法名"}" autocomplete="off" ${skill2Locked ? "disabled" : ""} /></label>${m.skills[1] ? dndHandle("tactic", side, i, "skill1", m.skills[1]) : ""}</div>
        ${m.skillLevels.some((n) => n < 10) ? `<small class="muted">戦法Lv：固有 ${m.skillLevels[0]}・第1 ${m.skillLevels[1]}・第2 ${m.skillLevels[2]}（土地守備軍の設定）</small>` : ""}
        <label class="field"><span class="field-label">ポイントの振り先</span><select ${f("focus")}>${[...(m.stats ? [["keep", m.statsFocus ? `読み込んだ値のまま（${m.statsFocus}振り）` : "読み込んだ値のまま"]] : []), ...FOCUS.map((k) => [k, FOCUS_LABEL[k] ?? k])].map(([k, v]) => `<option value="${escapeAttr(k)}" ${focus === k ? "selected" : ""}>${escapeHtml(v)}</option>`).join("")}</select></label>
        <label class="field"><span class="field-label">速度順</span><select ${f("speedOrder")}>${Object.entries(SPEED_ORDER).map(([k, v]) => `<option value="${escapeAttr(k)}" ${(m.speedOrder || "") === k ? "selected" : ""}>${escapeHtml(v)}</option>`).join("")}</select></label>
        ${stats && hero ? `<small class="muted">武勇${Math.round(stats.val)} 知略${Math.round(stats.int)} 統率${Math.round(stats.lea)} 速度${Math.round(stats.spd)}${bxSpd ? `＋兵学${bxSpd}` : ""}${rank && computed.order.length > 1 ? `（${rank}番目に行動${spdNote}）` : ""}</small>` : ""}
        ${bingxueBoxHtml(side, i, false, land && landBingxueLocked(m))}
      </div>`;
    };
    const orderLine = computed.order.length > 1
      ? `<p class="muted sim-troop-note">開始時の行動順：${computed.order.map((o) => `${escapeHtml(o.role)}（速度${speedText(o.spd)}）`).join(" → ")}<br /><small>1ターン目の速度です（${computed.btBonus ? "凸ボーナス・" : ""}兵種Lv・属性バフ・兵学の機動と早駆を含みます。戦法による増減は含みません）。</small></p>`
      : "";
    const notes = computed.notes.length ? `<div class="notice warning">${computed.notes.map(escapeHtml).join("<br />")}</div>` : "";
    return `<div class="card sim-team">
      <div class="card-header"><div><h2>${escapeHtml(title)}</h2><small>${escapeHtml(team.members.map((m) => m.hero || "未設定").join("・"))}</small></div>${hasHero && deps.openFormationDraft ? `<button type="button" class="secondary-button compact-button" data-action="sim-save-formation" data-side="${side}">マイ編成に登録</button>` : ""}</div>
      ${sources}
      <div class="${tier ? "sim-row4" : "sim-row3 sim-troop-row"}">
        <label class="field"><span class="field-label">兵種</span><select data-sim-field="${side}.team.troopType">${TROOPS.map((t) => `<option value="${t}" ${team.troopType === t ? "selected" : ""}>${troopLabel(t)}</option>`).join("")}</select></label>
        ${tier ? "" : `<label class="field"><span class="field-label">武将の兵種Lv</span><input class="sim-fixed-value" value="Lv${troop.traits}" readonly tabindex="-1" aria-readonly="true" data-sim-troop-traits /></label>
        <label class="field"><span class="field-label">施設の兵種Lv</span><select data-sim-field="${side}.team.barracks">${Array.from({ length: FACILITY_MAX + 1 }, (_, n) => n).map((n) => `<option value="${n}" ${troop.facility === n ? "selected" : ""}>Lv${n}</option>`).join("")}</select></label>`}
      </div>
      ${tier ? "" : `<div class="sim-row2 sim-buff-row">
        <label class="field"><span class="field-label">勢力属性バフLv</span><select data-sim-field="${buffField}.factionLv">${FACTION_BUFF.map((v, n) => `<option value="${n}" ${buffs.factionLv === n ? "selected" : ""}>${n ? `Lv${n} ${pctText(v)}` : "なし"}</option>`).join("")}</select></label>
        <label class="field"><span class="field-label">家門属性バフLv</span><select data-sim-field="${buffField}.clan">${CLAN_BUFF.map((v, n) => `<option value="${n}" ${buffs.clan === n ? "selected" : ""}>${n ? `Lv${n} ${pctText(v, 0)}` : "なし"}</option>`).join("")}</select></label>
      </div>`}
      ${tier ? `<p class="muted sim-troop-note">Tier測定では、両軍とも兵種Lvを「武将の兵種Lv＋施設の兵種Lv5」（上限10、兵種大将の特性があれば11）、勢力属性バフをLv10（${pctText(FACTION_BUFF[10])}）、家門属性バフをLv3（${pctText(CLAN_BUFF[3], 0)}）にして測ります。${hasHero ? escapeHtml(tierTroopNote(team, lineup)) : ""}</p>` : ""}
      ${hasHero && !tier ? `<p class="muted sim-troop-note">部隊の兵種Lv ${troop.level}（武将${troop.traits}＋施設${troop.facility}${troop.traits + troop.facility > troop.cap ? `、上限${troop.cap}` : ""}。戦闘開始時に全能力+${troop.level * 2}%）${troop.cap > 10 ? "・兵種大将の特性で上限11" : ""}<br />勢力属性バフ ${match.faction ? `${pctText(FACTION_BUFF[buffs.factionLv] ?? 0)}（${escapeHtml(match.faction)}勢力）` : "なし（3人の勢力がそろっていません）"}・家門属性バフ ${match.clan ? `${pctText(CLAN_BUFF[buffs.clan] ?? 0, 0)}（${escapeHtml(match.clan)}家）` : "なし（3人の家門がそろっていません）"}${mode === "land" ? "<br /><small>模擬開拓の勢力・家門属性バフは、模擬対戦とは別に設定します（初めはなし）。自軍の戦法は、すべて戦法Lv10で計算します。</small>" : ""}</p>` : ""}
      ${orderLine}
      ${notes}
      <div class="sim-slots">${team.members.map(slot).join("")}</div>
    </div>`;
  }

  // options の group があれば、まとまりごとに分けて出す。
  // empty があれば、選べるものがないときも、その文を出した押せないプルダウンにする（なければ何も出さない）
  function sourceSelectHtml(side, options, text, empty = "") {
    if (!options.length && !empty) return "";
    const optionHtml = (o) => `<option value="${escapeAttr(o.value)}">${escapeHtml(o.label)}</option>`;
    const groups = [...new Set(options.map((o) => o.group ?? ""))];
    const body = groups.length > 1 || groups[0]
      ? groups.map((g) => `<optgroup label="${escapeAttr(g || "その他")}">${options.filter((o) => (o.group ?? "") === g).map(optionHtml).join("")}</optgroup>`).join("")
      : options.map(optionHtml).join("");
    return `<label class="field"><span class="field-label">${escapeHtml(text)}</span>
      <select data-action-change="sim-load" data-side="${side}" ${options.length ? "" : "disabled"}>
        <option value="">${escapeHtml(options.length ? "選ぶと読み込みます" : empty)}</option>
        ${body}
      </select></label>`;
  }

  // 模擬対戦・Tier測定の読み込む元：標準テンプレ・環境テンプレ・マイ編成を別々のプルダウンで出す（2.10.34 から）。
  // テンプレは5凸と3凸を分ける（2.10.41 から）
  function sourceSelectsHtml(side) {
    const formationEmpty = sim.formationError || "マイ編成に編成がありません";
    return `<div class="sim-sources">
      ${sourceSelectHtml(side, standardOptions(5), "5凸標準テンプレ", "標準テンプレがありません")}
      ${sourceSelectHtml(side, standardOptions(3), "3凸標準テンプレ", "標準テンプレがありません")}
      ${sourceSelectHtml(side, envOptions(5), "5凸環境テンプレ", "環境テンプレがありません")}
      ${sourceSelectHtml(side, envOptions(3), "3凸環境テンプレ", "3凸環境テンプレがありません")}
      ${sourceSelectHtml(side, myFormationOptions({ grouped: true }), "マイ編成", formationEmpty)}
    </div>`;
  }

  // 模擬開拓の自軍：マイ編成の共存編成・自由編成から選ぶ（テンプレは出さない）
  function landAllySourceHtml() {
    const options = myFormationOptions({ grouped: true });
    if (options.length) return sourceSelectHtml("A", options, "マイ編成から読み込む");
    const why = sim.formationError
      ? escapeHtml(sim.formationError)
      : "マイ編成に編成がありません。「編成」で共存編成・自由編成を登録すると、ここから読み込めます。";
    return `<p class="muted sim-troop-note">${why}</p>`;
  }

  // 自由編成（API 2.9.0 より前は「スタダ」タグの編成）には印を付ける。
  // grouped：共存編成・自由編成のまとまりに分ける（模擬開拓）
  function myFormationOptions({ grouped = false } = {}) {
    const isFree = (f) => f.kind === "free" || (!f.kind && (f.tags ?? []).includes("スタダ"));
    const nameOf = (f) => f.name || (f.members ?? []).map((m) => m.generalName).join("・");
    const list = (state.myFormations ?? []).map((f) => ({ f, free: isFree(f) }));
    if (!grouped) return list.map(({ f, free }) => ({ value: `my:${f.id}`, label: `マイ編成${free ? "（自由編成）" : ""}：${nameOf(f)}` }));
    return [...list.filter((x) => !x.free), ...list.filter((x) => x.free)].map(({ f, free }) => ({ value: `my:${f.id}`, label: nameOf(f), group: free ? "自由編成" : "共存編成" }));
  }

  // 標準テンプレ（元の計算に入っていた105編成）。3凸は全員を3凸にして読み込む（std3:）
  function standardOptions(bt = 5) {
    return sim.standardTemplates.map((t) => ({ value: `${bt === 3 ? "std3" : "std"}:${t.id}`, label: t.label ?? t.name }));
  }

  // 環境テンプレ。5凸は、管理者が登録した追加テンプレがあれば、まとまりを分けて後ろに出す。3凸は3凸環境テンプレ（env3:）
  function envOptions(bt = 5) {
    if (bt === 3) return sim.envTemplates3.map((t) => ({ value: `env3:${t.id}`, label: t.label ?? t.name }));
    const env = sim.envTemplates.map((t) => ({ value: `env:${t.id}`, label: t.label ?? t.name }));
    if (!sim.templates.length) return env;
    return [
      ...env.map((o) => ({ ...o, group: "環境テンプレ" })),
      ...sim.templates.map((t) => ({ value: `db:${t.id}`, label: `${t.name}（${TIER_LABEL[t.tier] ?? t.tier ?? "-"}）`, group: "追加テンプレ" })),
    ];
  }

  // land：模擬開拓で読み込むとき。編成に兵種Lvがなければ施設の兵種Lvは0（模擬対戦では5）。
  // 編成の兵種Lvは部隊の兵種Lv（ゲームの表示）なので、読み込んだあとで施設の兵種Lvに直す（loadSource の settleTroop）
  function formationToTeam(f, { land = false } = {}) {
    const team = blankTeam(f.name || "");
    team.troopType = TROOP_FROM_APP[f.troopType] || "騎兵";
    if (Number(f.troopLevel) >= 1) team.troopLv = Number(f.troopLevel);
    else if (land) team.barracks = 0;
    [1, 2, 3].forEach((slot, i) => {
      const m = (f.members ?? []).find((x) => Number(x.slot) === slot) ?? {};
      // 凸は所持武将の凸数（マイ編成の dupeCount）
      const bt = Math.max(0, Math.min(5, Math.trunc(Number(m.dupeCount) || 0)));
      // Lvは所持武将のLv（取り込んだ値。なければ50）
      const owned = (state.myInventory?.generals ?? []).find((g) => m.generalQookkaId != null && String(g.qookkaId) === String(m.generalQookkaId));
      const level = Number(owned?.level) >= 1 ? clampInt(owned.level, 1, 50, 50) : 50;
      team.members[i] = { ...blankMember(), hero: m.generalName || "", level, bt, skills: [m.tactic1Name || "", m.tactic2Name || ""], bingxue: cleanBingxue(m.bingxue) };
    });
    return cloneTeam(team);
  }

  // 模擬開拓：選んだ守備軍の土地Lvに合わせて、自軍の武将Lv・兵力を初期値にする
  function applyLandAllyDefaults() {
    const land = sim.lands.find((l) => String(l.id) === String(sim.landId));
    const d = land ? LAND_ALLY_DEFAULTS[Number(land.land_level)] : null;
    if (!d) return;
    sim.teams.A.members.forEach((m) => {
      if (m.stats && m.statsLv == null) m.statsLv = m.level;
      m.level = d.level;
      m.troops = d.troops;
    });
  }

  // Tier測定：どの編成を読み込んでも、武将Lvは50にする（相手の環境テンプレと同じ。マイ編成の所持Lvや追加テンプレのLvは使わない）
  function applyTierLevel() {
    sim.teams.A.members.forEach((m) => {
      if (m.stats && m.statsLv == null) m.statsLv = m.level;
      m.level = 50;
    });
  }

  // Tier測定の「5凸同士」「3凸同士」を切り替える（選んだほうを端末に残す。前の結果は凸が違うので消す）
  function setTierBt(bt) {
    if (bt === sim.tierBt) return;
    sim.tierBt = bt;
    try {
      window.localStorage.setItem(TIER_BT_KEY, String(bt));
    } catch {
      // 残せなくても切り替えはできる
    }
    sim.tier = null;
  }

  // Tier測定：切り替えたとき・読み込んだときは、測る編成の全員を選んでいる凸（5凸か3凸）にする（相手と同じ条件。あとから変えられる）
  function applyTierBt() {
    sim.teams.A.members.forEach((m) => {
      const hero = heroOf(m.hero);
      if (hero && m.stats && Number(m.bt) !== sim.tierBt) rebtKept(m, hero, sim.tierBt);
      m.bt = sim.tierBt;
    });
  }

  // 「読み込んだ値のまま」の能力値の凸を変える：振ったポイントを、凸で増減する振れるポイントと同じ割合で増減する
  // （割り切れない分は端数の大きい能力へ。計算部分の Hs がLvで振れるポイントが減ったときにするのと同じ配り方）
  function rebtKept(m, hero, bt) {
    const lv = Math.max(1, Math.min(50, Number(m.statsLv) || Number(m.level) || 50));
    const base = RI.Qa(hero, lv);
    const keys = Object.keys(base).filter((k) => k in m.stats);
    const before = RI.Ka(hero, Math.max(0, Math.min(5, Number(m.bt) || 0)), lv);
    const after = RI.Ka(hero, bt, lv);
    const points = keys.map((k) => Math.max(0, Math.round(Number(m.stats[k]) - base[k])));
    const used = points.reduce((s, p) => s + p, 0);
    if (!used || !before || before === after) return;
    const total = Math.min(after, Math.round((used * after) / before));
    const exact = points.map((p) => (p * total) / used);
    const next = exact.map(Math.floor);
    const order = exact.map((v, i) => ({ i, f: v - Math.floor(v) })).sort((a, b) => b.f - a.f || a.i - b.i);
    for (let k = 0; k < total - next.reduce((s, p) => s + p, 0); k += 1) next[order[k].i] += 1;
    keys.forEach((k, i) => {
      m.stats[k] = Number((base[k] + next[i]).toFixed(2));
    });
    m.statsLv = lv;
  }

  function loadSource(side, value) {
    if (!value) return;
    const kind = value.slice(0, value.indexOf(":"));
    const id = value.slice(value.indexOf(":") + 1);
    let team = null;
    if (kind === "my") {
      const f = (state.myFormations ?? []).find((x) => String(x.id) === id);
      if (f) team = formationToTeam(f, { land: side === "A" && sim.tab === "land" });
    } else if (kind === "db") {
      const t = sim.templates.find((x) => String(x.id) === id);
      if (t) team = fromBlob(t.team, { name: t.name });
    } else if (["env", "std", "env3", "std3"].includes(kind)) {
      const list = kind === "env" ? sim.envTemplates : kind === "env3" ? sim.envTemplates3 : sim.standardTemplates;
      const t = list.find((x) => String(x.id) === id);
      // Tier測定のタブでは、テンプレの凸（3凸標準・3凸環境テンプレなら3凸）に切り替えて、その凸で能力を振る
      if (t && side === "A" && sim.tab === "tier") setTierBt(kind.endsWith("3") ? 3 : 5);
      const bt = side === "A" && sim.tab === "tier" ? sim.tierBt : kind === "std3" ? 3 : null;
      if (t) team = fromLineup(builtinToLineup(t, bt));
    }
    if (!team) return;
    sim.teams[side] = settleTroop(team);
    if (side === "A" && sim.tab === "land") applyLandAllyDefaults();
    if (side === "A" && sim.tab === "tier") {
      applyTierLevel();
      applyTierBt();
    }
    sim.result = null;
    sim.many = null;
    // 模擬対戦の最適化の結果は、その時の敵軍に対するもの
    if (side === "B") sim.optResults.mock = null;
    if (side === "A") {
      sim.landResult = null;
      sim.landMany = null;
    }
    persist();
    renderBody();
  }

  const pct = (v) => `${Math.round((v ?? 0) * 100)}%`;

  // 勝敗の欄。引き分けは優勢・劣勢に分ける（outcomeCounts がない古い結果は、引き分けをまとめて出す）
  function outcomeStatsHtml(r) {
    const c = r.outcomeCounts;
    const total = c ? c.win + c.advantage + c.draw + c.disadvantage + c.loss : 0;
    const exchange = `<div><strong>${Number(r.exchangeRatio ?? 0).toFixed(2)}</strong><span>損害比</span></div>`;
    if (!total) {
      return `<div class="sim-stats">
        <div><strong>${pct(r.allyWinRate)}</strong><span>勝利</span></div>
        <div><strong>${pct(r.drawRate)}</strong><span>引き分け</span></div>
        <div><strong>${pct(r.enemyWinRate)}</strong><span>敗北</span></div>
        ${exchange}
      </div>`;
    }
    const share = (n) => pct(n / total);
    return `<div class="sim-stats sim-stats5">
        <div><strong>${share(c.win)}</strong><span>勝利</span></div>
        <div><strong>${share(c.advantage)}</strong><span>優勢引き分け</span></div>
        <div><strong>${share(c.disadvantage)}</strong><span>劣勢引き分け</span></div>
        <div><strong>${share(c.loss)}</strong><span>敗北</span></div>
        ${exchange}
      </div>${share(c.draw) !== "0%" ? `<p class="muted" style="margin:0 0 8px">互角の引き分け ${share(c.draw)}</p>` : ""}`;
  }

  // extra：結果のカードの下に足すもの（模擬開拓の「この結果を記録」）
  function manyHtml(many, labels, extra = "") {
    if (!many) return "";
    const top = [...(many.skillStats ?? [])]
      .sort((a, b) => b.avgDamage + b.avgHealing - (a.avgDamage + a.avgHealing))
      .slice(0, 12);
    return `<div class="card sim-result">
      <div class="card-header"><div><h2>${many.runs}戦の結果 ${many.scoreValue}点</h2><small>勝敗・戦功（撃破した兵力）・連戦（残った兵力）で採点</small></div></div>
      ${outcomeStatsHtml(many)}
      <p class="muted" style="margin:0 0 8px">平均残兵：${labels[0]} ${Math.round(many.averageAllyHp).toLocaleString()} / ${Number(many.allyMaxHp).toLocaleString()} ・ ${labels[1]} ${Math.round(many.averageEnemyHp).toLocaleString()} / ${Number(many.enemyMaxHp).toLocaleString()}</p>
      ${top.length ? `<details><summary>戦法ごとの平均（1戦あたり）</summary><div class="table-scroll"><table class="sim-table"><thead><tr><th></th><th>武将</th><th>戦法</th><th>発動</th><th>ダメージ</th><th>回復</th></tr></thead><tbody>${top
        .map((s) => `<tr class="${s.side === "ally" ? "sim-a" : "sim-b"}"><td>${s.side === "ally" ? labels[0] : labels[1]}</td><td>${escapeHtml(sim.rename(s.actorName))}</td><td>${escapeHtml(sim.rename(s.skillName))}</td><td>${s.avgActivations.toFixed(1)}</td><td>${Math.round(s.avgDamage).toLocaleString()}</td><td>${Math.round(s.avgHealing).toLocaleString()}</td></tr>`)
        .join("")}</tbody></table></div></details>` : ""}
      ${extra}
    </div>`;
  }

  // ------------------------------------------------------------ 1戦の結果
  // 明るい紙面に、両軍の兵力・武将ごとの戦法の成績・ターンごとの詳細を出す。
  // ターンは最初はすべて閉じる（見出しに、そのターンの両軍の与ダメージ・回復を出す）。
  // 詳細は、準備ターンを種類ごと（開始・兵種・属性バフ・特性・兵学・戦法）、1ターン目からは武将の行動ごとにまとめ、
  // 武将名（自軍は青・敵軍は赤。同じ武将が両軍にいるときは、効果を受けた側の色）・ダメージ・回復・状態異常に色を付ける。
  const LOG_STATUS = "武器破壊|回復不可|水攻め|疲弊|混乱|封撃|挑発|牽制|威圧|無策|麻痺|畏縮|潰走|火傷|消沈|中毒|一揆|恐慌|反乱";
  const SIDE_LABEL = { ally: "自軍", enemy: "敵軍" };
  const reEscape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const intText = (v) => Math.round(Number(v) || 0).toLocaleString();

  function battleHtml(result, labels) {
    if (!result) return "";
    const s = result.summary;
    const name = (x) => sim.rename(x ?? "");
    const units = [...(result.ally ?? []), ...(result.enemy ?? [])];
    const sideName = (side) => (side === "ally" ? labels[0] : side === "enemy" ? labels[1] : "");
    // 武将名 → 陣営（同じ武将が両軍にいるときは両方）
    const sidesOf = new Map();
    for (const u of units) sidesOf.set(name(u.name), new Set([...(sidesOf.get(name(u.name)) ?? []), u.side]));
    const tokenRe = new RegExp(
      [
        ...[...sidesOf.keys()].filter(Boolean).sort((a, b) => b.length - a.length).map(reEscape),
        "\\d[\\d,]*(?:\\.\\d+)?\\s*ダメージ",
        "負傷兵\\s*\\d[\\d,]*\\s*復帰",
        "\\d[\\d,]*(?:\\.\\d+)?\\s*(?:回復|蓄積)",
        "負傷(?:兵)?\\s*\\d[\\d,]*",
        "戦死\\s*\\d[\\d,]*",
        "（[\\d,]+ ⇒ [\\d,]+）",
        "^発動",
        "^不発",
        LOG_STATUS,
      ].join("|"),
      "g",
    );
    // 同じ武将が両軍にいるときは、その行の記録で決める。
    // 1. 三河魂の「…の通常攻撃を引き受ける」の前の武将は、攻撃した相手（その行と逆の軍）
    // 2. 波風の「（明智光秀: 434.71）」のように、名前のすぐ後ろに「: 数値」があるのは、行動した武将自身の値（その行の軍）
    // 3. 効果を受けた武将（target）なら、その武将の軍（「立花誾千代に632ダメージ」など。行動した武将と同じ名前でも、受けた側を優先する）
    // 4. それ以外（行動した武将自身・味方への効果）は、その行の軍
    const toneOf = (text, l, rest = "") => {
      const sides = sidesOf.get(text);
      if (sides) {
        if (sides.size === 1) return `tk-${[...sides][0]}`;
        const own = SIDE_LABEL[l.side] ? l.side : "";
        if (own && /^の通常攻撃を引き受ける/.test(rest)) return `tk-${own === "ally" ? "enemy" : "ally"}`;
        if (own && /^[:：]\s*\d/.test(rest) && name(l.actor) === text) return `tk-${own}`;
        if (name(l.target) === text && SIDE_LABEL[l.targetSide]) return `tk-${l.targetSide}`;
        return own ? `tk-${own}` : "";
      }
      if (/ダメージ|負傷|戦死/.test(text) && !/復帰/.test(text)) return "tk-dmg";
      if (/回復|蓄積|復帰/.test(text)) return "tk-heal";
      if (/^（/.test(text)) return "tk-hp";
      if (text === "発動") return "tk-ok";
      if (text === "不発") return "tk-miss";
      return "tk-status";
    };
    const tokens = (msg, l) => {
      let html = "";
      let at = 0;
      for (const m of msg.matchAll(tokenRe)) {
        if (!m[0]) continue;
        html += escapeHtml(msg.slice(at, m.index));
        const tone = toneOf(m[0], l, msg.slice(m.index + m[0].length));
        html += tone ? `<span class="${tone}">${escapeHtml(m[0])}</span>` : escapeHtml(m[0]);
        at = m.index + m[0].length;
      }
      return html + escapeHtml(msg.slice(at));
    };
    const tag = (side) => (SIDE_LABEL[side] ? `<span class="rep-tag side-${side}">${SIDE_LABEL[side]}</span>` : "");

    // 両軍の兵力（計算部分では戦死した分だけ上限 maxHp が下がるので、開始時の兵力は「上限＋戦死」）
    const total = (side) => {
      const list = result[side] ?? [];
      const hp = list.reduce((a, u) => a + Math.max(0, u.hp), 0);
      const max = list.reduce((a, u) => a + (u.maxHp ?? 0) + (u.dead ?? 0), 0);
      return { hp, max, wounded: list.reduce((a, u) => a + (u.wounded ?? 0), 0), dead: list.reduce((a, u) => a + (u.dead ?? 0), 0) };
    };
    const sideBox = (side) => {
      const t = total(side);
      const rate = t.max > 0 ? Math.max(0, Math.min(100, (t.hp / t.max) * 100)) : 0;
      return `<div class="rep-side side-${side}">
        <span class="rep-side-name">${escapeHtml(sideName(side))}</span>
        <strong>${intText(t.hp)}<small> / ${intText(t.max)}</small></strong>
        <div class="rep-bar"><i style="width:${rate.toFixed(1)}%"></i></div>
        <small>負傷 ${intText(t.wounded)}・戦死 ${intText(t.dead)}</small>
      </div>`;
    };
    const outcome = s.outcome === "ally" ? "勝利" : s.outcome === "enemy" ? "敗北" : "引き分け";

    // 武将ごとの戦法の成績（固有・第1・第2の順。通常攻撃はログから数える）
    const memberHtml = (u) => {
      const stats = (result.skillStats ?? []).filter((x) => x.side === u.side && x.role === u.role);
      const normal = (result.logs ?? []).filter((l) => l.side === u.side && l.actor === u.name && l.effect === "通常攻撃" && l.valueType === "damage");
      const rows = [
        ...stats.map((x) => ({ name: name(x.skillName), n: x.activations, dmg: x.damage, heal: x.healing })),
        { name: "通常攻撃", n: normal.length, dmg: normal.reduce((a, l) => a + (l.amount ?? 0), 0), heal: 0 },
      ];
      const start = (u.maxHp ?? 0) + (u.dead ?? 0);
      return `<section class="rep-member side-${u.side}">
        <header><span class="rep-role">${escapeHtml(ROLE_LABEL[u.role] ?? u.roleLabel ?? "")}</span><strong>${escapeHtml(name(u.name))}</strong><small>Lv${u.level ?? 50}・${u.breakthrough ?? 0}凸</small></header>
        <div class="rep-hp"><span>兵力 <b>${intText(Math.max(0, u.hp))}</b> / ${intText(start)}</span><small>負傷 ${intText(u.wounded)}・戦死 ${intText(u.dead)}</small></div>
        <table class="rep-skills"><thead><tr><th>戦法</th><th>発動</th><th>ダメージ</th><th>回復</th></tr></thead><tbody>${rows
          .map((r) => `<tr><td>${escapeHtml(r.name)}</td><td>${intText(r.n)}</td><td class="${r.dmg ? "tk-dmg" : ""}">${r.dmg ? intText(r.dmg) : "—"}</td><td class="${r.heal ? "tk-heal" : ""}">${r.heal ? intText(r.heal) : "—"}</td></tr>`)
          .join("")}</tbody></table>
      </section>`;
    };

    // ターンごとにまとめる（「ターンN」の区切りの行は見出しにするので除く）
    const byTurn = new Map();
    for (const l of result.logs ?? []) {
      if (l.side === "system" && /^ターン\d+$/.test(l.message ?? "")) continue;
      const turn = l.turn ?? 0;
      if (!byTurn.has(turn)) byTurn.set(turn, []);
      byTurn.get(turn).push(l);
    }
    const sums = (lines) => {
      const r = { ally: { dmg: 0, heal: 0 }, enemy: { dmg: 0, heal: 0 } };
      for (const l of lines) {
        if (!r[l.side]) continue;
        if (l.valueType === "damage") r[l.side].dmg += l.amount ?? 0;
        if (l.valueType === "healing") r[l.side].heal += l.amount ?? 0;
      }
      return r;
    };
    const sumHtml = (r) => ["ally", "enemy"]
      .map((side) => `<span class="side-${side}">${escapeHtml(sideName(side))} 与ダメージ <b>${intText(r[side].dmg)}</b>${r[side].heal ? `・回復 <b>${intText(r[side].heal)}</b>` : ""}</span>`)
      .join("");

    // 「戦法名: 」で始まる文は、戦法名を左の列に出して本文から外す（効果の種類が「兵学」「特性」のときは小さく添える）
    const splitEffect = (l) => {
      const actor = name(l.actor);
      let eff = name(l.effect ?? "");
      let msg = name(l.message ?? "");
      let kind = "";
      const m = msg.match(/^([^:：\s]{1,24})[:：]\s*/);
      if (m) {
        if (!eff || m[1] === eff || m[1] === `${actor}の${eff}`) {
          eff = eff && m[1] === `${actor}の${eff}` ? eff : m[1];
          msg = msg.slice(m[0].length);
        } else if (["兵学", "特性", "施設"].includes(eff)) {
          kind = eff;
          eff = m[1];
          msg = msg.slice(m[0].length);
        }
      }
      // 「瞬息万変で○○に483ダメージ」の「瞬息万変で」も左の列と同じなので外す
      if (eff && msg.startsWith(`${eff}で`)) msg = msg.slice(eff.length + 1);
      return { actor, eff, msg, kind };
    };

    // 合戦開始（準備ターン）：種類ごと（「準備ターン: 指揮・受動・兵種戦法を処理」は見出しと同じなので出さない）
    // 2.10.58 から：種類の札を左に、自軍・敵軍の行を色の帯でまとめて右に出す
    const TROOP_LINE = /^(自軍|敵軍)兵種[:：]\s*/;
    const msgOf = (l) => l.message ?? "";
    const prepGroups = (lines) =>
      [
        ["準備", (l) => l.side === "system" && !TROOP_LINE.test(msgOf(l)) && !/^準備ターン/.test(msgOf(l))],
        ["兵種", (l) => l.side === "system" && TROOP_LINE.test(msgOf(l))],
        ["勢力・家門", (l) => l.effect === "施設"],
        ["特性", (l) => l.effect === "特性"],
        ["兵学", (l) => l.effect === "兵学"],
        ["戦法", (l) => l.side !== "system" && !["施設", "特性", "兵学"].includes(l.effect)],
      ]
        .map(([title, test]) => ({ title, rows: lines.filter(test) }))
        .filter((g) => g.rows.length);
    // 兵種の行（「自軍兵種: 弓兵 Lv10 …」）は、自軍・敵軍の帯に分ける
    const prepSide = (l) => {
      if (l.side !== "system") return l.side;
      const m = msgOf(l).match(TROOP_LINE);
      return m ? (m[1] === "自軍" ? "ally" : "enemy") : "system";
    };
    const prepRowHtml = (l) => {
      if (l.side === "system") return `<li>${tokens(name(msgOf(l).replace(TROOP_LINE, "")), l)}</li>`;
      const e = splitEffect(l);
      return `<li>${e.eff ? `<b class="rep-inline-eff">${escapeHtml(e.eff)}</b>` : ""}${tokens(e.msg, l)}</li>`;
    };
    const prepHtml = (groups, page) =>
      groups
        .map((g, k) => {
          // 自軍・敵軍が続く行を1つの帯にまとめる
          const bands = [];
          for (const l of g.rows) {
            const side = prepSide(l);
            const last = bands[bands.length - 1];
            if (last && last.side === side) last.rows.push(l);
            else bands.push({ side, rows: [l] });
          }
          return `<section class="rep-phase" data-rep-block="${page}-${k}"><span class="rep-chip">${escapeHtml(g.title)}</span><div class="rep-bands">${bands
            .map((b) => `<ol class="rep-band side-${b.side}">${b.rows.map(prepRowHtml).join("")}</ol>`)
            .join("")}</div></section>`;
        })
        .join("");

    // 1ターン目から：行動ごと（ターン開始時の効果はまとめて1つ）
    // 先攻で速度の順より先に動いた武将は「先攻」、ダメージで兵力が0になった行には「撤退」を付ける。
    // 撤退した武将の負傷兵もターン開始時に戦死するので、その行は「撤退済み」と出す。
    // 戦闘の終わり（勝敗の行）は「戦闘終了」の欄にして、大将の撤退で終わったときは、そのターンにまだ行動していない武将も出す。
    // 戦闘終了時に負傷兵がまとめて戦死した行（「戦闘終了：…」）も、この欄の最後に出す。
    // 2.10.58 から：同じ戦法の行を1つの札にまとめ、見出しに兵力・撃破数（その行動までに与えたダメージの合計）・救援（回復の合計）を出す
    const isSettleLine = (l) => l.side === "system" && /^戦闘終了[:：]/.test(l.message ?? "");
    const isEndLine = (l) => (l.side === "system" && /の勝利$|^引き分け$/.test(l.message ?? "")) || isSettleLine(l);
    const unitOf = new Map(units.map((u) => [`${u.side}:${u.name}`, u]));
    const running = new Map(); // 「陣営:武将」→ これまでの与ダメージ・回復（ログの順に足していく）
    const addRunning = (l) => {
      if (!l.actor || !SIDE_LABEL[l.side] || (l.valueType !== "damage" && l.valueType !== "healing")) return;
      const key = `${l.side}:${l.actor}`;
      const r = running.get(key) ?? { dmg: 0, heal: 0 };
      if (l.valueType === "damage") r.dmg += l.amount ?? 0;
      else r.heal += l.amount ?? 0;
      running.set(key, r);
    };
    const blocksOf = (lines) => {
      const blocks = [];
      for (const l of lines) {
        const isAction = Boolean(l.actionActor);
        const actor = isAction ? l.actionActor : "";
        const side = isAction ? l.actionSide ?? l.side : isEndLine(l) ? "end" : "system";
        const last = blocks[blocks.length - 1];
        if (last && last.actor === actor && last.side === side) last.entries.push(l);
        else blocks.push({ actor, side, speed: l.actionActorSpeed, hp: l.actionActorHp, first: Boolean(l.actionActorFirst), entries: [l] });
      }
      return blocks;
    };
    const groupsHtml = (b) => {
      const groups = [];
      for (const l of b.entries) {
        const e = splitEffect(l);
        const other = l.actor && (l.actor !== b.actor || l.side !== b.side);
        const gone = !b.actor && l.actor && l.actorHp === 0;
        const who = other ? `<span class="tk-${l.side}">${escapeHtml(e.actor)}</span>${gone ? "（撤退済み）" : ""}` : "";
        // ターン開始の欄は、武将名を行の頭に出して、同じ効果（負傷兵の戦死など）を1つの札にまとめる
        const inline = !b.actor && who;
        const sub = [inline ? "" : who, e.kind ? escapeHtml(e.kind) : ""].filter(Boolean).join("・");
        const eff = e.eff || "—";
        const key = `${sub}|${eff}|${other && !inline ? l.side : ""}`;
        const retreat = l.valueType === "damage" && l.afterHp === 0 ? ` <b class="tk-dmg">撤退</b>` : "";
        const row = `<li>${inline ? `${who} ` : ""}${tokens(e.msg, l)}${retreat}</li>`;
        const last = groups[groups.length - 1];
        if (last && last.key === key) last.rows.push(row);
        else groups.push({ key, sub, eff, side: other && !inline && l.side !== b.side ? l.side : "", rows: [row] });
      }
      return groups
        .map((g) => {
          const kind = g.eff === "—" ? "plain" : g.eff === "通常攻撃" ? "attack" : "skill";
          return `<div class="rep-grp${g.side ? ` from-${g.side}` : ""}"><span class="rep-chip is-${kind}">${g.sub ? `<small>${g.sub}</small>` : ""}${escapeHtml(g.eff)}</span><ol>${g.rows.join("")}</ol></div>`;
        })
        .join("");
    };
    const turnHtml = (blocks, page, acted) => {
      const endHtml = (b, id) => {
        const fallen = units.filter((u) => u.role === "main" && u.hp <= 0);
        const waiting = units.filter((u) => u.hp > 0 && !acted.has(`${u.side}:${u.name}`));
        const line = (l) => `<li>${tokens(name((l.message ?? "").replace(/^戦闘終了[:：]\s*/, "")), l)}</li>`;
        const rows = [
          ...b.entries.filter((l) => !isSettleLine(l)).map(line),
          fallen.length ? `<li>${tokens(`大将の${fallen.map((u) => name(u.name)).join("・")}が撤退したため、戦闘が終わりました。`, {})}</li>` : "",
          fallen.length && waiting.length ? `<li>${tokens(`このターンにまだ行動していなかった武将：${waiting.map((u) => name(u.name)).join("・")}`, {})}</li>` : "",
          ...b.entries.filter(isSettleLine).map(line),
        ];
        return `<section class="rep-act side-end" data-rep-block="${id}"><header><strong>戦闘終了</strong></header><div class="rep-grp"><span class="rep-chip is-plain">結果</span><ol>${rows.join("")}</ol></div></section>`;
      };
      return blocks
        .map((b, k) => {
          const id = `${page}-${k}`;
          if (b.side === "end") {
            b.entries.forEach(addRunning);
            return endHtml(b, id);
          }
          b.entries.forEach(addRunning);
          if (!b.actor) {
            return `<section class="rep-act side-system" data-rep-block="${id}"><header><strong>ターン開始</strong></header>${groupsHtml(b)}</section>`;
          }
          const u = unitOf.get(`${b.side}:${b.actor}`);
          const r = running.get(`${b.side}:${b.actor}`) ?? { dmg: 0, heal: 0 };
          const role = u ? ROLE_LABEL[u.role] ?? "" : "";
          return `<section class="rep-act side-${b.side}" data-rep-block="${id}">
            <header>
              <span class="rep-crest side-${b.side}">${escapeHtml(role ? role.slice(0, 1) : SIDE_LABEL[b.side]?.slice(0, 1) ?? "")}</span>
              <span class="rep-who"><strong class="tk-${b.side}">${escapeHtml(name(b.actor))}</strong><small>${escapeHtml(SIDE_LABEL[b.side] ?? "")}${role ? `・${escapeHtml(role)}` : ""}${b.first ? `・<span class="tk-status">先攻</span>` : ""}</small></span>
              <dl class="rep-act-stats"><div><dt>兵力</dt><dd>${intText(b.hp)}</dd></div><div><dt>撃破数</dt><dd class="tk-dmg">${intText(r.dmg)}</dd></div><div><dt>救援</dt><dd class="tk-heal">${intText(r.heal)}</dd></div></dl>
            </header>
            <div class="rep-speed"><span class="tk-${b.side}">${escapeHtml(name(b.actor))}</span> 速度 ${Number(b.speed ?? 0).toFixed(2)}</div>
            ${groupsHtml(b)}
          </section>`;
        })
        .join("");
    };
    // 左の欄：合戦開始は種類の一覧、ターンは行動の順（押すとその欄へ移る）
    const indexHtml = (title, items) => `<nav class="rep-index" aria-label="${escapeAttr(title)}"><h4>${escapeHtml(title)}</h4><ol>${items
      .map((it) => `<li><button type="button" class="rep-index-item${it.side ? ` side-${it.side}` : ""}" data-action="sim-rep-jump" data-block="${it.id}">${it.no ? `<span class="rep-index-no">${it.no}</span>` : ""}<span>${escapeHtml(it.label)}</span>${it.sub ? `<small>${escapeHtml(it.sub)}</small>` : ""}</button></li>`)
      .join("")}</ol></nav>`;

    const turnList = [...byTurn.entries()].sort((a, b) => a[0] - b[0]);
    const firstTurn = turnList.find(([t]) => t > 0)?.[0] ?? 0;
    const current = turnList.some(([t]) => t === result.tab) ? result.tab : firstTurn;
    const pages = turnList.map(([turn, lines], i) => {
      const title = turn === 0 ? "合戦開始" : `${turn}ターン目`;
      const next = turnList[i + 1];
      const nextBtn = next ? `<button type="button" class="secondary-button rep-next" data-action="sim-rep-tab" data-turn="${next[0]}">${next[0] === 0 ? "合戦開始" : `${next[0]}ターン目`}へ ▸</button>` : "";
      let index = "";
      let body = "";
      let sum = "";
      if (turn === 0) {
        lines.forEach(addRunning);
        const groups = prepGroups(lines);
        index = indexHtml("合戦開始", groups.map((g, k) => ({ id: `${turn}-${k}`, label: g.title })));
        body = prepHtml(groups, turn);
        sum = `<span>${lines.filter((l) => l.side !== "system").length}件の効果</span>`;
      } else {
        const blocks = blocksOf(lines);
        const acted = new Set(blocks.filter((b) => b.actor).map((b) => `${b.side}:${b.actor}`));
        let no = 0;
        index = indexHtml(
          "行動順",
          blocks
            .map((b, k) => {
              if (b.side === "end") return { id: `${turn}-${k}`, label: "戦闘終了" };
              if (!b.actor) return { id: `${turn}-${k}`, label: "ターン開始" };
              const u = unitOf.get(`${b.side}:${b.actor}`);
              return { id: `${turn}-${k}`, no: ++no, side: b.side, label: name(b.actor), sub: u ? ROLE_LABEL[u.role] ?? "" : "" };
            }),
        );
        body = turnHtml(blocks, turn, acted);
        sum = sumHtml(sums(lines));
      }
      return `<section class="rep-page" data-rep-page="${turn}" ${turn === current ? "" : "hidden"}>
        ${index}
        <div class="rep-page-body">
          <div class="rep-banner"><b>${escapeHtml(title)}</b></div>
          <div class="rep-page-sum">${sum}</div>
          ${body}
          ${nextBtn}
        </div>
      </section>`;
    });
    const tabsBar = `<div class="rep-tabs" role="tablist" aria-label="ターン">${turnList
      .map(([turn]) => `<button type="button" role="tab" class="rep-tab${turn === current ? " active" : ""}" aria-selected="${turn === current}" data-action="sim-rep-tab" data-turn="${turn}">${turn === 0 ? "合戦開始" : `${turn}ターン目`}</button>`)
      .join("")}</div>`;

    // 閉じられるカード（2.10.57 から）。閉じたかどうかは結果ごとに持つので、新しく1戦すると開いて出る
    return `<details class="card sim-result sim-report" data-sim-report ${result.closed ? "" : "open"}>
      <summary class="card-header rep-head"><div><h2>1戦の結果</h2><small>${escapeHtml(labels[0])} 対 ${escapeHtml(labels[1])}<span class="rep-head-outcome">・${outcome}（${s.turns}ターン）</span></small></div></summary>
      <div class="rep-score">
        ${sideBox("ally")}
        <div class="rep-outcome outcome-${escapeAttr(s.outcome)}"><b>${outcome}</b><small>${s.turns}ターン</small></div>
        ${sideBox("enemy")}
      </div>
      <details class="rep-members-box" open><summary>武将ごとの成績</summary><div class="rep-members">${units.map(memberHtml).join("")}</div></details>
      <h3 class="rep-title">対戦の詳細</h3>
      <div class="rep-log" data-rep-log>
        ${tabsBar}
        ${pages.join("")}
      </div>
    </details>`;
  }

  // PC（幅1360px以上）では左に入力、右に操作と結果を並べる。スマホは今までどおり縦に並ぶ
  // 2.10.58 から：1戦の結果（report）は横幅が要るので、PCでは編成の下に出す。スマホでは今までどおり 500戦の結果の下・最適化（rest）の上
  function workspaceHtml(main, side, hasResult, { report = "", rest = "", empty = "結果はここに出ます。" } = {}) {
    return `<div class="sim-workspace">
      <div class="sim-main">${main}</div>
      <div class="sim-side"><div class="sim-side-top">${side}${hasResult ? "" : `<p class="sim-side-empty muted">${escapeHtml(empty)}</p>`}</div><div class="sim-side-rest">${rest.trim()}</div></div>
      <div class="sim-report-slot">${report.trim()}</div>
    </div>`;
  }

  // 結果を見えるところへ動かす。PCの2列表示では右の欄にすでに見えているので、ページは動かさない
  function revealResult(selector = ".sim-result") {
    const result = document.querySelector(selector);
    if (!result) return;
    const side = result.closest(".sim-side");
    if (side && getComputedStyle(side).position === "sticky") {
      // PCの右の欄：最適化の結果は欄の下のほうに出るので、欄の中だけ動かす
      if (selector !== ".sim-result") side.scrollTo({ top: result.offsetTop - side.offsetTop, behavior: "smooth" });
      return;
    }
    result.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  // 入力欄は模擬開拓と同じく、敵軍が先・自軍が後。敵軍に土地守備軍は出さない（模擬開拓で使う）
  function mockHtml() {
    return workspaceHtml(
      `${teamEditorHtml("B", "敵軍", sourceSelectsHtml("B"))}
      ${teamEditorHtml("A", "自軍", sourceSelectsHtml("A"))}`,
      `<div class="button-row sim-actions">
        <button type="button" class="secondary-button" data-action="sim-swap">入れ替え</button>
        <button type="button" class="secondary-button" data-action="sim-run-many" ${sim.busy ? "disabled" : ""}>${sim.busy ? escapeHtml(sim.progress || "計算中...") : "500戦の勝率"}</button>
        <button type="button" class="primary-button" data-action="sim-run-one">1戦する</button>
      </div>
      <p class="muted">敵一覧の部隊からも「模擬対戦」で読み込めます。</p>
      ${sim.many ? manyHtml(sim.many, ["自軍", "敵軍"]) : ""}`,
      Boolean(sim.optResults.mock || sim.many),
      {
        report: battleHtml(sim.result, ["自軍", "敵軍"]),
        rest: `${optHtml("mock")}${optResultHtml("mock")}`,
        empty: "500戦の勝率はここに出ます。1戦の結果は編成の下に出ます。",
      },
    );
  }

  // 兵種相性（計算部分の Gy：足軽→騎兵→弓兵→鉄砲→足軽の順に有利。兵器はどの兵種にも不利）
  function affinityText(allyType, enemyType, names) {
    if (!allyType || !enemyType) return "";
    const { allyTroopAffinity: a } = RI.Gy(allyType, enemyType);
    const [me, you] = names;
    const head = `兵種の相性：${me}の${troopLabel(allyType)}と${you}の${troopLabel(enemyType)}`;
    if (a === "advantage") return `${head}は、${me}が有利です。`;
    if (a === "disadvantage") return `${head}は、${me}が不利です。`;
    return `${head}は、相性なしです。`;
  }

  // 守備軍の兵種と兵種Lv（「騎兵 兵種Lv4（特性の分だけ）」）
  function landTroopText(land) {
    try {
      const { lineup, settings } = landOpponent(land);
      if (!lineup.troopType) return { type: "", text: "兵種未設定" };
      const lv = landTroopLevel(lineup, settings);
      return { type: troopLabel(lineup.troopType), text: `兵種Lv${lv}` };
    } catch {
      return { type: "", text: "" };
    }
  }

  function landHtml() {
    const land = sim.lands.find((l) => String(l.id) === String(sim.landId)) ?? null;
    const sorted = [...sim.lands].sort((a, b) => a.land_level - b.land_level || a.name.localeCompare(b.name, "ja"));
    let preview = "";
    if (land) {
      const { lineup, settings } = landOpponent(land);
      const troop = landTroopText(land);
      preview = `<div class="sim-land-troop">${troop.type
        ? `<span class="field-label">兵種</span><span class="badge info">${escapeHtml(troop.type)}</span><span>${escapeHtml(troop.text)}</span>`
        : `<span class="badge warning">${escapeHtml(troop.text || "兵種未設定")}</span>`}</div>
      ${lineup.troopType && sim.teams.A.troopType ? `<p class="muted">${escapeHtml(affinityText(sim.teams.A.troopType, lineup.troopType, ["自軍", "守備軍"]))}</p>` : ""}
      <div class="sim-land-team">${ROLES.map((role) => {
        const m = lineup[role];
        if (!m?.hero) return "";
        const r = settings.roles[role];
        const skills = [skillOf(m.hero.unique_skill), m.skill1, m.skill2]
          .map((s, k) => (s ? `${label(s)} Lv${r.skillLevels[k]}` : ""))
          .filter(Boolean);
        return `<div><strong>${ROLE_LABEL[role]}：${escapeHtml(label(m.hero))}${m.hero.npc_only ? "（NPC専用）" : ""}</strong><small>Lv${r.level}・${m.breakthrough ?? 0}凸・兵力${r.troops.toLocaleString()}</small><small>${escapeHtml(skills.join("／") || "戦法なし")}</small></div>`;
      }).join("")}${land.note ? `<small>${escapeHtml(land.note)}</small>` : ""}</div>
      ${isAdmin() ? `<div class="button-row sim-actions"><button type="button" class="secondary-button" data-action="sim-land-edit">この守備軍を編集</button><button type="button" class="secondary-button" data-action="sim-land-delete" data-id="${escapeAttr(land.id)}">削除</button></div>` : ""}`;
    }
    return workspaceHtml(`
      <div class="card">
        <div class="card-header"><div><h2>土地守備軍</h2></div></div>
        ${sorted.length
          ? `<label class="field"><span class="field-label">守備軍</span><select data-action-change="sim-land-select"><option value="">選んでください</option>${sorted
              .map((l) => {
                const troop = landTroopText(l).type;
                return `<option value="${escapeAttr(l.id)}" ${String(l.id) === String(sim.landId) ? "selected" : ""}>土地Lv${l.land_level}：${escapeHtml(l.name)}${troop ? `（${escapeHtml(troop)}）` : ""}</option>`;
              })
              .join("")}</select></label>`
          : `<div class="empty-state"><span>まだ登録された土地守備軍がありません。${isAdmin() ? "下の「土地守備軍を登録」から登録できます。" : "管理者に登録を依頼してください。"}</span></div>`}
        ${preview}
      </div>
      ${isAdmin() ? landEditorHtml(sim.landEditorOpen ?? (!sim.lands.length || Boolean(sim.landDraft.id))) : ""}
      ${teamEditorHtml("A", "自軍", landAllySourceHtml(), { mode: "land" })}`,
      `<div class="button-row sim-actions">
        <button type="button" class="secondary-button" data-action="sim-land-many" ${land && !sim.busy ? "" : "disabled"}>${sim.busy ? escapeHtml(sim.progress || "計算中...") : "500戦の勝率"}</button>
        <button type="button" class="primary-button" data-action="sim-land-one" ${land ? "" : "disabled"}>1戦する</button>
      </div>
      ${sim.landMany ? manyHtml(sim.landMany, ["自軍", "守備軍"], landRecordButtonHtml()) : ""}`,
      Boolean(sim.optResults.land || sim.landMany || landRecordsOf(land).length),
      {
        report: battleHtml(sim.landResult, ["自軍", "守備軍"]),
        rest: `${optHtml("land")}${optResultHtml("land")}${landRecordsHtml(land)}`,
        empty: "500戦の勝率はここに出ます。1戦の結果は編成の下に出ます。",
      },
    );
  }

  // ------------------------------------------------------------ 模擬開拓の記録
  // 500戦の結果を、そのときの自軍と一緒に守備軍ごとに残す（端末に残し、Discord連携していればアカウントにも保存する）
  const recordKey = (land) => String(land?.id ?? "");
  const landRecordsOf = (land) => (land ? sim.landRecords[recordKey(land)] ?? [] : []);
  // 点の高いほう（同じ点なら勝利の多いほう）が上
  const compareRecord = (a, b) => a.result.score - b.result.score || a.result.win - b.result.win;
  const bestRecord = (list) => list.reduce((best, r) => (!best || compareRecord(r, best) > 0 ? r : best), null);
  const findRecord = (id) => Object.values(sim.landRecords).flat().find((r) => r.id === id) ?? null;
  let recordFlush = Promise.resolve();
  // 記録を端末で変えた回数。読み直している間に変えたときは、読み直した結果で上書きしない（変えた分は flushLandRecords で送る）
  let recordEdits = 0;
  const recordLandId = (id) => Object.keys(sim.landRecords).find((key) => sim.landRecords[key].some((r) => r.id === id)) ?? null;

  // ---- アカウントへの保存
  // 足した・書き換えた記録（dirty）と消した記録（deleted）を覚える。端末の記録がアカウントの写しでなければ覚えない
  // （まだ連携していない端末の記録は、連携したときにまとめて送る）
  function markRecordDirty(id) {
    recordEdits += 1;
    if (!sim.recordSyncedAccount) return;
    sim.recordDeleted.delete(id);
    sim.recordDirty.add(id);
  }
  function markRecordDeleted(id) {
    recordEdits += 1;
    sim.recordDirty.delete(id);
    if (sim.recordSyncedAccount) sim.recordDeleted.add(id);
  }
  const recordWire = (id) => {
    const landId = recordLandId(id);
    const record = landId ? findRecord(id) : null;
    return record ? { landId, record } : null;
  };

  // 送る数が多いときは分けて送る。list：最後にアカウントの記録をすべて返してもらう
  async function sendLandRecords(account, upsert, deleteIds, list) {
    const step = 200;
    let response = null;
    let i = 0;
    let j = 0;
    do {
      const up = upsert.slice(i, i + step);
      const del = deleteIds.slice(j, j + step);
      i += up.length;
      j += del.length;
      const last = i >= upsert.length && j >= deleteIds.length;
      response = await apiRequest("sim_land_records_sync", { accountId: account, upsert: up, deleteIds: del, list: list && last });
      if (!response?.linked) return response;
    } while (i < upsert.length || j < deleteIds.length);
    return response;
  }

  // アカウントの記録を守備軍ごとに分ける。守備軍ごとに LAND_RECORDS_MAX 件を超えた分（別の端末で同時に足したときなど）は消す
  function groupLandRecords(rows) {
    const byLand = {};
    for (const row of Array.isArray(rows) ? rows : []) {
      const rec = cleanLandRecord(row?.record);
      const key = String(row?.landId ?? "");
      if (!rec || !key) continue;
      (byLand[key] ??= []).push(rec);
    }
    const extra = [];
    for (const key of Object.keys(byLand)) {
      let list = byLand[key].sort((a, b) => a.at - b.at);
      while (list.length > LAND_RECORDS_MAX) {
        const top = bestRecord(list);
        const worst = list.filter((r) => r !== top).reduce((w, r) => (!w || compareRecord(r, w) < 0 || (compareRecord(r, w) === 0 && r.at < w.at) ? r : w), null);
        extra.push(worst.id);
        list = list.filter((r) => r !== worst);
      }
      byLand[key] = list;
    }
    return { byLand, extra };
  }

  // 模擬戦を開くたびに：アカウントの記録を読む（別の端末で足した記録も出る）。連携していなければ端末の記録だけで動く
  async function loadLandRecords() {
    await recordFlush; // 送っている途中の変更を先に済ませる
    const edits = recordEdits;
    let response;
    try {
      response = await apiRequest("sim_land_records");
      if (recordEdits !== edits) return;
    } catch {
      sim.recordSync = "error";
      sim.recordAccount = null;
      return;
    }
    if (!response?.linked || !response.accountId) {
      sim.recordSync = "local";
      sim.recordAccount = null;
      return;
    }
    const account = String(response.accountId);
    let rows = response.records ?? [];
    let upsert = [];
    let deleteIds = [];
    if (!sim.recordSyncedAccount) {
      // この端末で初めて連携した：端末の記録をアカウントへ送る（同じ記録はアカウントのほうを上書き）
      upsert = Object.entries(sim.landRecords).flatMap(([landId, list]) => list.map((record) => ({ landId, record })));
    } else if (sim.recordSyncedAccount === account) {
      upsert = [...sim.recordDirty].map(recordWire).filter(Boolean);
      deleteIds = [...sim.recordDeleted];
    }
    // 別のアカウントの写しだったときは、端末の記録をこのアカウントの記録に入れ替える（前のアカウントの記録はそちらに残っている）
    try {
      if (upsert.length || deleteIds.length) {
        const synced = await sendLandRecords(account, upsert, deleteIds, true);
        if (!synced?.linked) {
          sim.recordSync = "local";
          sim.recordAccount = null;
          return;
        }
        rows = synced.records ?? [];
      }
      if (recordEdits !== edits) return;
    } catch {
      sim.recordSync = "error";
      sim.recordAccount = null;
      return;
    }
    const { byLand, extra } = groupLandRecords(rows);
    sim.landRecords = byLand;
    sim.recordSyncedAccount = account;
    sim.recordAccount = account;
    sim.recordSync = "linked";
    sim.recordDirty.clear();
    sim.recordDeleted.clear();
    for (const id of extra) sim.recordDeleted.add(id);
    persistLandRecords();
    if (extra.length) flushLandRecords();
  }

  // 変更をアカウントへ送る（順番に1つずつ）。送れなければ端末に残し、次に開いたときに送る
  function flushLandRecords() {
    recordFlush = recordFlush.then(async () => {
      const account = sim.recordAccount;
      if (!account || (!sim.recordDirty.size && !sim.recordDeleted.size)) return;
      const ids = [...sim.recordDirty];
      const deleteIds = [...sim.recordDeleted];
      sim.recordDirty.clear();
      sim.recordDeleted.clear();
      let failed = false;
      try {
        const response = await sendLandRecords(account, ids.map(recordWire).filter(Boolean), deleteIds, false);
        if (!response?.linked) {
          failed = true;
          sim.recordAccount = null;
          sim.recordSync = "local";
        }
      } catch {
        failed = true;
        sim.recordAccount = null;
        sim.recordSync = "error";
      }
      if (failed) {
        // 送る途中で変わった分はそのまま、送れなかった分を戻す
        for (const id of ids) if (!sim.recordDeleted.has(id) && findRecord(id)) sim.recordDirty.add(id);
        for (const id of deleteIds) if (!sim.recordDirty.has(id)) sim.recordDeleted.add(id);
        if (!sim.recordSyncWarned) {
          sim.recordSyncWarned = true;
          showToast("アカウントに記録を保存できませんでした。この端末には残っているので、次に開いたときにもう一度保存します。", "error");
        }
      }
      persistLandRecords();
      if (!failed && (sim.recordDirty.size || sim.recordDeleted.size)) flushLandRecords();
    });
    return recordFlush;
  }

  // 記録のカードの説明：どこに残っているか
  function recordPlaceText() {
    if (sim.recordSync === "linked") return "Discord連携しているアカウントに保存しています。別の端末でも同じ記録を見られます";
    if (sim.recordSync === "error" && sim.recordSyncedAccount) return "アカウントにつながらないため、今はこの端末に残しています。次に開いたときにアカウントへ保存します";
    return "この端末だけに残ります。設定でDiscordと連携すると、アカウントに保存して別の端末でも見られます";
  }
  const scoreText = (v) => String(Math.round(Number(v) * 10) / 10);

  function recordFromMany(many) {
    return cleanLandRecord({
      at: Date.now(),
      team: many.snapshot.team,
      ally: many.snapshot.ally,
      result: {
        runs: many.runs,
        score: many.scoreValue,
        win: many.allyWinRate,
        draw: many.drawRate,
        lose: many.enemyWinRate,
        counts: many.outcomeCounts,
        exchange: many.exchangeRatio,
        allyHp: many.averageAllyHp,
        allyMaxHp: many.allyMaxHp,
        enemyHp: many.averageEnemyHp,
        enemyMaxHp: many.enemyMaxHp,
      },
    });
  }

  // 500戦の結果を記録に足す。auto：その守備軍の最高点を超えたとき（記録がなければ最初の1件）だけ残す。
  // 戻り値は残した記録（残さなかったときは null）
  function addLandRecord(many, { auto = false } = {}) {
    if (!many?.snapshot || many.recordedId) return null;
    const key = many.snapshot.landId;
    const list = sim.landRecords[key] ?? [];
    const rec = recordFromMany(many);
    const best = bestRecord(list);
    if (auto && best && compareRecord(rec, best) <= 0) return null;
    rec.auto = auto;
    let next = [...list, rec];
    while (next.length > LAND_RECORDS_MAX) {
      const top = bestRecord(next);
      const worst = next.filter((r) => r !== top).reduce((w, r) => (!w || compareRecord(r, w) < 0 || (compareRecord(r, w) === 0 && r.at < w.at) ? r : w), null);
      next = next.filter((r) => r !== worst);
      markRecordDeleted(worst.id);
    }
    sim.landRecords[key] = next;
    many.recordedId = rec.id;
    markRecordDirty(rec.id);
    if (!persistLandRecords()) showToast("この端末に記録を残せませんでした（ブラウザの保存領域がいっぱいか、保存できない設定です）。", "error");
    flushLandRecords();
    return rec;
  }

  // 勝敗（引き分けは優勢・劣勢に分ける。分けられない古い形は引き分けをまとめる）
  function recordOutcomeText(r) {
    const c = r.counts;
    const total = c ? c.win + c.advantage + c.draw + c.disadvantage + c.loss : 0;
    if (!total) return `勝利${pct(r.win)}・引き分け${pct(r.draw)}・敗北${pct(r.lose)}`;
    const share = (n) => pct(n / total);
    return `勝利${share(c.win)}・優勢${share(c.advantage)}・劣勢${share(c.disadvantage)}・敗北${share(c.loss)}`;
  }

  // 500戦の結果のカードの下：記録するボタン（記録済みならその旨）
  function landRecordButtonHtml() {
    const many = sim.landMany;
    if (!many?.snapshot) return "";
    if (many.recordedId && findRecord(many.recordedId)) return `<p class="muted sim-record-note">この結果は下の「記録」に残してあります。</p>`;
    return `<div class="button-row"><button type="button" class="secondary-button compact-button" data-action="sim-land-record">この結果を記録</button></div>`;
  }

  function landRecordsHtml(land) {
    const list = landRecordsOf(land);
    if (!list.length) return "";
    const best = bestRecord(list);
    const shown = sim.landRecordSort === "new" ? [...list].sort((a, b) => b.at - a.at) : [...list].sort((a, b) => compareRecord(b, a) || b.at - a.at);
    const sortSwitch = `<div class="segmented sim-record-sort" role="group" aria-label="記録の並び">${[["score", "点数順"], ["new", "新しい順"]].map(([k, v]) =>
      `<button type="button" class="${sim.landRecordSort === k ? "active" : ""}" aria-pressed="${sim.landRecordSort === k}" data-action="sim-land-record-sort" data-sort="${k}">${v}</button>`).join("")}</div>`;
    const row = (r) => {
      const heroes = r.team.members.map((m) => m.hero).filter(Boolean).join("・") || "武将なし";
      const members = ROLES.map((role, i) => {
        const m = r.team.members[i];
        if (!m.hero) return "";
        const bx = bingxueText(m.bingxue);
        return `<div><strong>${ROLE_LABEL[role]}</strong> ${escapeHtml(m.hero)}（Lv${escapeHtml(m.level)}・${escapeHtml(m.bt)}凸）${escapeHtml(m.skills.filter(Boolean).join("・") || "戦法なし")}${bx ? `<br /><span class="muted">兵学 ${escapeHtml(bx)}</span>` : ""}</div>`;
      }).join("");
      return `<details class="sim-record${r === best ? " is-best" : ""}" data-sim-record-id="${escapeAttr(r.id)}" ${sim.landRecordOpen.has(r.id) ? "open" : ""}>
        <summary class="sim-record-head"><strong>${scoreText(r.result.score)}点</strong>${r === best ? ` <span class="badge success">最高</span>` : ""}<span>${escapeHtml(recordOutcomeText(r.result))}</span><small class="muted">${escapeHtml(troopLabel(r.team.troopType))}・${escapeHtml(heroes)}${r.memo ? `・${escapeHtml(r.memo)}` : ""}</small></summary>
        <div class="sim-record-body">
          <div class="sim-team-line">${members}</div>
          <label class="field sim-record-memo"><span class="field-label">メモ</span><input data-sim-land-record-memo="${escapeAttr(r.id)}" value="${escapeAttr(r.memo)}" maxlength="200" placeholder="気づいたことなど" /></label>
          <div class="button-row"><button type="button" class="secondary-button compact-button" data-action="sim-land-record-load" data-id="${escapeAttr(r.id)}">自軍に読み込む</button><button type="button" class="secondary-button compact-button" data-action="sim-land-record-delete" data-id="${escapeAttr(r.id)}">削除</button></div>
        </div>
      </details>`;
    };
    const head = shown.slice(0, LAND_RECORDS_SHOW).map(row).join("");
    const rest = shown.slice(LAND_RECORDS_SHOW);
    return `<details class="card sim-records" data-sim-records-card ${sim.landRecordsOpen ? "open" : ""}>
      <summary><strong>記録</strong><small class="muted">${list.length}件・最高${scoreText(best.result.score)}点</small></summary>
      <p class="muted sim-records-about">この守備軍の500戦の結果と、そのときの自軍です。最高点を超えたときは自動で残ります。${escapeHtml(recordPlaceText())}</p>
      ${sortSwitch}
      ${head}
      ${rest.length ? `<details class="sim-records-more"><summary>ほか${rest.length}件</summary>${rest.map(row).join("")}</details>` : ""}
    </details>`;
  }

  function tierHtml() {
    const templates = tierTemplates();
    const tier = sim.tier;
    const three = sim.tierBt === 3;
    const size = leagueSize();
    const btSwitch = `<div class="segmented sim-tier-bt" role="group" aria-label="凸">${TIER_BTS.map((bt) =>
      `<button type="button" class="${sim.tierBt === bt ? "active" : ""}" aria-pressed="${sim.tierBt === bt}" data-action="sim-tier-bt" data-bt="${bt}" ${sim.busy ? "disabled" : ""}>${bt}凸同士</button>`).join("")}</div>`;
    const about = three
      ? `相手は3凸環境テンプレです。3凸環境テンプレの Tier は、テンプレ記事の${size}編成の武将を全員3凸にして、総当たりで戦わせた順位で決めています（上位5%が Tier0、20%までが Tier0.5）。測る編成も全員3凸にします。`
      : `相手は環境テンプレです。環境テンプレの Tier は、テンプレ記事の${size}編成を総当たりで戦わせた順位で決めています（上位5%が Tier0、20%までが Tier0.5）。測る編成も全員5凸にします。`;
    return workspaceHtml(
      teamEditorHtml("A", "測定する編成", sourceSelectsHtml("A"), { mode: "tier" }),
      `<div class="card">
        <div class="card-header"><div><h2>Tier測定</h2><small>Tier0・Tier0.5の${three ? "3凸" : "完凸"}テンプレ${templates.length}編成と、それぞれ${TIER_RUNS}戦。勝敗・戦功（撃破した兵力）・連戦（残った兵力）で採点</small></div></div>
        ${btSwitch}
        ${size ? `<p class="muted" style="margin:0 0 8px">${about}</p>` : ""}
        ${templates.length ? `<details class="sim-tier-templates"><summary>相手のテンプレ${templates.length}編成の中身（凸・振り先・戦法・兵学・苦手）</summary>${templates.map(tierTemplateHtml).join("")}</details>` : ""}
        ${three ? "" : `<label class="field sim-check"><input type="checkbox" data-sim-field="tierSubmit" ${sim.tierSubmit ? "checked" : ""} /> <span>T0・T0.5、または勝率70%以上なら「テンプレ候補」として管理者に送る</span></label>`}
        <button type="button" class="primary-button" style="width:100%" data-action="sim-tier-run" ${sim.busy || !templates.length ? "disabled" : ""}>${sim.busy ? escapeHtml(sim.progress || "測定中...") : "測定する"}</button>
      </div>
      ${tier ? `<div class="card sim-result">
        <div class="card-header"><div><h2>結果 <span class="badge ${["T0", "T0.5"].includes(tier.scoreTier) ? "success" : tier.scoreTier === "T1" ? "info" : "warning"}">${escapeHtml(tier.scoreTier)}</span> ${tier.scoreValue}点</h2><small>${escapeHtml(tier.label)}・${tier.bt ?? 5}凸同士・${tier.runs.toLocaleString()}戦</small></div></div>
        ${tier.submitted ? `<div class="notice success">${escapeHtml(tier.submitted)}</div>` : ""}
        ${outcomeStatsHtml(tier)}
        ${tier.skipped?.length ? `<p class="muted" style="margin:0 0 8px">同じ武将・戦法のテンプレ（${escapeHtml(tier.skipped.join("、"))}）とは戦わせていません。</p>` : ""}
        <div class="table-scroll"><table class="sim-table"><thead><tr><th>相手</th><th>勝利</th><th>敗北</th><th>損害比</th></tr></thead><tbody>${tier.rows
          .map((r) => `<tr><td>${r.lossRate >= COUNTER_LOSS ? `<span class="badge danger">苦手</span> ` : ""}${escapeHtml(r.name)}<small class="muted">${escapeHtml(r.source)}</small></td><td>${pct(r.winRate)}</td><td>${pct(r.lossRate)}</td><td>${Number(r.exchange).toFixed(2)}</td></tr>`)
          .join("")}</tbody></table></div>
      </div>` : ""}`,
      true,
    );
  }

  // リーグ戦の編成数（環境テンプレの league.of。3凸同士は3凸環境テンプレ）
  const leagueSize = () => (sim.tierBt === 3 ? sim.envTemplates3 : sim.envTemplates).find((t) => t.league)?.league.of ?? 0;

  // 環境テンプレの武将の並びとリーグ戦の順位（苦手の相手の名前。同じ3人で戦法違いの編成があるので順位を付ける）。
  // pool：その相手のリーグ戦の環境テンプレ（5凸か3凸）
  function builtinHeroes(id, pool = sim.envTemplates) {
    const t = pool.find((x) => x.id === id);
    if (!t) return id;
    const heroes = (t.members ?? []).map((m) => label(heroOf(m.commander_id)) || "?").join("・");
    return t.league ? `${heroes}（${t.league.rank}位）` : heroes;
  }

  const COUNTER_SHOW = 5; // 相手のテンプレの中身に出す苦手の数（負けの多い順。残りは「ほか○編成」）

  function counterList(ids, pool) {
    if (!ids.length) return "なし";
    const more = ids.length > COUNTER_SHOW ? `、ほか${ids.length - COUNTER_SHOW}編成` : "";
    return escapeHtml(ids.slice(0, COUNTER_SHOW).map((id) => builtinHeroes(id, pool)).join("、") + more);
  }

  // Tier測定の相手1編成ぶん：武将・凸・振り先・戦法・兵学、リーグ戦の順位と苦手
  function tierTemplateHtml(t) {
    let lineup;
    try {
      lineup = t.lineup();
    } catch {
      return "";
    }
    const members = ROLES.map((role, i) => {
      const m = lineup[role];
      if (!m?.hero) return "";
      const skills = [m.skill1, m.skill2].filter(Boolean).map(label).join("・") || "戦法なし";
      const focus = t.foci?.[i] ? `・${t.foci[i]}` : "";
      return `<div class="sim-team-line"><strong>${ROLE_LABEL[role]}</strong> ${escapeHtml(label(m.hero))}（${m.breakthrough ?? 0}凸${escapeHtml(focus)}）${escapeHtml(skills)}<br /><span class="muted">兵学 ${escapeHtml(bingxueText(m.bingxue) || "なし")}</span></div>`;
    }).join("");
    const tier = TIER_LABEL[t.tier] ?? t.tier ?? "";
    const name = tier && !String(t.name).startsWith(tier) ? `${tier} ${t.name}` : t.name;
    const league = t.league
      ? `<div class="muted">${t.pool === sim.envTemplates3 ? "3凸の" : ""}リーグ戦 ${t.league.rank}位（${t.league.of}編成中）・苦手（5割以上負ける相手）：${counterList(t.league.counters ?? [], t.pool)}</div>`
      : "";
    return `<div class="sim-candidate"><div><strong>${escapeHtml(name)}</strong> <small class="muted">${escapeHtml(t.source)}・${escapeHtml(troopLabel(lineup.troopType))}</small></div>${members}${league}</div>`;
  }

  function adminHtml() {
    const candidates = sim.candidates ?? [];
    const line = (blob) => {
      const t = fromBlob(blob);
      return `${escapeHtml(troopLabel(t.troopType))}：${escapeHtml(t.members.map((m) => `${m.hero || "?"}（${m.skills.filter(Boolean).join("・") || "-"}）`).join(" ／ "))}`;
    };
    const tierSelect = (attr, value) => `<select ${attr}>${TIER_OPTIONS.map((t) => `<option value="${t}" ${t === value ? "selected" : ""}>${TIER_LABEL[t]}</option>`).join("")}</select>`;
    return `
      <div class="card">
        <div class="card-header"><div><h2>テンプレ候補</h2><small>Tier測定で T0・T0.5 または勝率70%以上になった編成（${candidates.length}件）</small></div>
          <button type="button" class="secondary-button compact-button" data-action="sim-admin-refresh">更新</button></div>
        ${candidates.length ? candidates.map((c) => `<div class="sim-candidate">
            <div><strong>${escapeHtml(c.tier)} ${Math.round(Number(c.score))}点</strong> <small class="muted">勝率${pct(Number(c.win_rate))}・損害比${Number(c.exchange_ratio).toFixed(2)}${c.author_name ? `・${escapeHtml(c.author_name)}` : ""}</small></div>
            <div class="sim-team-line">${line(c.team)}</div>
            <div class="sim-row3">
              <input data-candidate-name="${escapeAttr(c.id)}" value="${escapeAttr(fromBlob(c.team).members.map((m) => m.hero).join("・"))}" placeholder="テンプレ名" />
              ${tierSelect(`data-candidate-tier="${escapeAttr(c.id)}"`, c.tier === "T0" ? "tier0" : c.tier === "T0.5" ? "tier05" : "tier1")}
              <div class="button-row"><button type="button" class="primary-button compact-button" data-action="sim-candidate-approve" data-id="${escapeAttr(c.id)}">テンプレに登録</button>
              <button type="button" class="secondary-button compact-button" data-action="sim-candidate-delete" data-id="${escapeAttr(c.id)}">削除</button></div>
            </div>
          </div>`).join("") : `<div class="empty-state"><span>候補はありません。</span></div>`}
      </div>

      <div class="card">
        <div class="card-header"><div><h2>テンプレを手動で登録</h2><small>「模擬対戦」の自軍を登録します。Tier測定には Tier0・Tier0.5 だけを使います</small></div></div>
        <div class="sim-team-line">${line(toBlob(sim.teams.A))}</div>
        <div class="sim-row3">
          <input id="sim-template-name" placeholder="テンプレ名" value="${escapeAttr(sim.teams.A.members.map((m) => m.hero).filter(Boolean).join("・"))}" />
          ${tierSelect('id="sim-template-tier"', "tier05")}
          <button type="button" class="primary-button compact-button" data-action="sim-template-save">登録</button>
        </div>
      </div>

      <div class="card">
        <div class="card-header"><div><h2>追加テンプレ</h2><small>${sim.templates.length}件（このほかに標準テンプレ${sim.standardTemplates.length}件・環境テンプレ${sim.envTemplates.length}件）</small></div></div>
        ${sim.templates.length ? sim.templates.map((t) => `<div class="sim-candidate"><div><strong>${escapeHtml(TIER_LABEL[t.tier] ?? t.tier ?? "-")}</strong> ${escapeHtml(t.name)}</div>
            <div class="sim-team-line">${line(t.team)}</div>
            <button type="button" class="secondary-button compact-button" data-action="sim-template-delete" data-id="${escapeAttr(t.id)}">削除</button></div>`).join("") : `<div class="empty-state"><span>まだありません。</span></div>`}
      </div>

      <p class="muted">土地守備軍の登録・編集は「模擬開拓」タブに移しました。</p>`;
  }

  // ------------------------------------------------------------ 計算
  function checkTeam(team, text) {
    if (!team.members[0]?.hero) throw new Error(`${text}の大将を選んでください。`);
    const unknown = team.members.filter((m) => m.hero && !heroOf(m.hero)).map((m) => m.hero);
    if (unknown.length) throw new Error(`${text}：データにない武将です（${unknown.join("・")}）。`);
    const unreleased = team.members.flatMap((m) => (m.hero ? unreleasedOf(m.skills) : []));
    if (unreleased.length) throw new Error(`${text}：ゲームに未実装の戦法が入っています（${unreleased.join("・")}）。別の戦法にしてください。`);
    const cost = RI.Di(toLineup(team));
    if (cost > 20) throw new Error(`${text}：コストが${cost}です（上限20）。`);
  }

  const seed = (p) => `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

  // 編成の見分け（兵種と、3人の武将・戦法）
  const lineupKey = (l) => JSON.stringify([l.troopType ?? "", ...ROLES.map((role) => [label(l[role]?.hero), label(l[role]?.skill1), label(l[role]?.skill2)])]);

  async function runTier() {
    const team = sim.teams.A;
    checkTeam(team, "測定する編成");
    const lineup = toLineup(team, teamStats(team, "tier"));
    // 武将・戦法・兵種が測る編成と同じテンプレとは戦わせない（リーグ戦でも自分とは戦わない。同じ編成どうしは五分で、点と苦手がぶれる）
    const mine = lineupKey(playable(lineup));
    const all = tierTemplates().map((t) => ({ ...t, enemy: t.lineup() }));
    const templates = all.filter((t) => lineupKey(playable(t.enemy)) !== mine);
    const skipped = all.filter((t) => !templates.includes(t)).map((t) => t.name);
    const parts = [];
    const rows = [];
    const base = seed("tier");
    // 全テンプレの塊をまとめて計算係へ配る（まとめる順はテンプレの順のまま）
    const counter = progressCounter(templates.length * TIER_RUNS, (done, total) => {
      sim.progress = `測定中 ${done}/${total}戦`;
      const button = document.querySelector('[data-action="sim-tier-run"]');
      if (button) button.textContent = sim.progress;
    });
    const merged = await Promise.all(templates.map((t) => {
      const enemy = t.enemy;
      const affinity = RI.Gy(lineup.troopType, enemy.troopType);
      return runMany(lineup, enemy, { seed: `${base}-${t.id}`, ...affinity }, TIER_RUNS, counter());
    }));
    templates.forEach((t, index) => {
      const m = merged[index];
      if (!m) return;
      parts.push(m);
      rows.push({ name: t.name, source: t.source, winRate: m.allyWinRate, lossRate: m.enemyWinRate, exchange: m.exchangeRatio });
    });
    const total = mergeResults(parts, sim.tierBt === 3 ? RI.ZS3 : RI.ZS);
    if (!total) throw new Error("測定できるテンプレがありません。");
    sim.tier = { ...total, bt: sim.tierBt, label: team.members.map((m) => m.hero).join("・"), rows: rows.sort((a, b) => b.lossRate - a.lossRate || a.winRate - b.winRate || a.exchange - b.exchange), skipped, submitted: "" };
    if (sim.tierBt === 5 && sim.tierSubmit && (["T0", "T0.5"].includes(total.scoreTier) || total.allyWinRate >= 0.7)) {
      try {
        await apiRequest("sim_candidate_submit", {
          team: toBlob(team),
          scoreTier: total.scoreTier,
          scoreValue: total.scoreValue,
          winRate: Number(total.allyWinRate.toFixed(4)),
          exchangeRatio: Number.isFinite(total.exchangeRatio) ? Number(total.exchangeRatio.toFixed(4)) : 9999,
          runs: total.runs,
        });
        sim.tier.submitted = "テンプレ登録候補として管理者へ送信しました。";
      } catch (error) {
        sim.tier.submitted = `候補の送信に失敗しました（${error.message}）`;
      }
    }
  }

  // ------------------------------------------------------------ 入力・操作
  function handleField(target) {
    const path = target.dataset.simField;
    if (!path) return false;
    if (path === "tierSubmit") {
      sim.tierSubmit = Boolean(target.checked);
      return true;
    }
    if (path === "land.factionLv" || path === "land.clan") {
      sim.landAlly = cleanLandAlly({ ...sim.landAlly, [path.slice(5)]: Number(target.value) || 0 });
      persistLandAlly();
      return true;
    }
    const [side, index, key] = path.split(".");
    const team = sim.teams[side];
    if (!team) return false;
    // 以前の保存の部隊の兵種Lvは、武将・兵種を変える前に施設の兵種Lvに直す
    settleTroop(team);
    if (index === "team") {
      if (key === "troopType") team.troopType = target.value;
      else if (["barracks", "factionLv", "clan"].includes(key)) team[key] = Number(target.value) || 0;
      Object.assign(team, cloneTeam(team));
    } else {
      const m = team.members[Number(index)];
      if (!m) return false;
      if (key === "hero") {
        const hero = target.value.trim();
        if (hero !== m.hero) {
          m.hero = hero;
          m.stats = null;
          m.statsFocus = "";
          m.bingxue = null;
          m.skillLevels = [defaultSkillLv(skillOf(heroOf(hero)?.unique_skill)), 10, 10];
          if (m.focus === "keep") m.focus = "auto";
        }
      } else if (key === "level") {
        if (m.stats && m.statsLv == null) m.statsLv = m.level;
        m.level = Math.max(1, Math.min(50, Number(target.value) || 50));
        if (sim.tab === "land") m.troops = landTroopsMin(m);
      }
      else if (key === "bt") m.bt = Number(target.value) || 0;
      else if (key === "troops") m.troops = Math.max(sim.tab === "land" ? landTroopsMin(m) : 1, Math.min(10000, Number(target.value) || 10000));
      else if (key === "focus") m.focus = target.value;
      else if (key === "speedOrder") m.speedOrder = target.value in SPEED_ORDER ? target.value : "";
      else if (key === "skill0" || key === "skill1") {
        const k = Number(key.slice(-1));
        const value = target.value.trim();
        if (value !== m.skills[k]) m.skillLevels[k + 1] = defaultSkillLv(skillOf(value));
        m.skills[k] = value;
      }
    }
    persist();
    return true;
  }

  async function handleChange(target) {
    if (target.dataset.actionChange === "sim-load") {
      loadSource(target.dataset.side, target.value);
      return true;
    }
    if (target.dataset.simOpt === "target") {
      sim.opt.target = target.value;
      persistOpt();
      // PCの右の欄は描き直すと一番上に戻るので、位置を残し、選んだ欄にフォーカスを戻す（2.10.57 から）
      renderInPlace();
      document.querySelector('[data-sim-opt="target"]')?.focus({ preventScroll: true });
      return true;
    }
    if (target.dataset.simOptSkill) {
      const name = target.dataset.simOptSkill;
      const set = new Set(optChecked());
      if (target.checked) set.add(name);
      else set.delete(name);
      setOptChecked([...set]);
      const names = new Set(optVisiblePool().map(label));
      const count = optChecked().filter((n) => names.has(n)).length;
      const el = document.querySelector("[data-sim-opt-count]");
      if (el) el.textContent = String(count);
      const run = document.querySelector('[data-action="sim-opt-run"]');
      if (run) run.disabled = !(count && optReady(run.dataset.kind) && optTargets(run.dataset.kind).length && !sim.busy);
      return true;
    }
    if (target.matches("[data-sim-opt-unowned]")) {
      sim.opt.showUnowned = target.checked;
      sim.opt.listOpen = true;
      persistOpt();
      renderInPlace();
      return true;
    }
    if (target.dataset.simLandRecordMemo) {
      const rec = findRecord(target.dataset.simLandRecordMemo);
      if (rec) {
        rec.memo = target.value.trim().slice(0, 200);
        markRecordDirty(rec.id);
        if (!persistLandRecords()) showToast("この端末にメモを残せませんでした。", "error");
        flushLandRecords();
      }
      return true;
    }
    if (target.dataset.actionChange === "sim-land-select") {
      sim.landId = target.value;
      applyLandAllyDefaults();
      persist();
      sim.landResult = null;
      sim.landMany = null;
      sim.optResults.land = null;
      renderBody();
      return true;
    }
    if (target.dataset.simLand) {
      const d = sim.landDraft;
      const key = target.dataset.simLand;
      const value = target.value;
      if (key === "name") d.name = value.trim().slice(0, 60);
      else if (key === "note") d.note = value.trim().slice(0, 300);
      else if (key === "landLevel") d.landLevel = clampInt(value, 1, 10, 5);
      else if (key === "troopType") d.troopType = TROOPS.includes(value) ? value : d.troopType;
      else if (key === "troopLv") d.troopLv = clampInt(value, 1, 11, null);
      else {
        const [index, field] = key.split(".");
        const m = d.members[Number(index)];
        if (!m) return true;
        if (field === "hero") {
          if (value.trim() !== m.hero) m.skillLevels[0] = defaultSkillLv(skillOf(heroOf(value.trim())?.unique_skill));
          m.hero = value.trim();
        } else if (field === "level") m.level = clampInt(value, 1, 50, 50);
        else if (field === "bt") m.bt = clampInt(value, 0, 5, 0);
        else if (field === "troops") m.troops = clampInt(value, 1, 10000, 10000);
        else if (field === "skill0" || field === "skill1") {
          const k = Number(field.slice(-1));
          if (value.trim() !== m.skills[k]) m.skillLevels[k + 1] = defaultSkillLv(skillOf(value.trim()));
          m.skills[k] = value.trim();
        } else if (/^sl[012]$/.test(field)) m.skillLevels[Number(field.slice(2))] = clampInt(value, 1, 10, 10);
      }
      persistLand();
      // 武将・戦法を変えたら固有戦法・戦法Lv・警告を、数値は範囲内に直した値を、兵種・凸を変えたら兵種Lvの欄を出し直す
      if (/\.(hero|skill0|skill1|level|troops|bt)$/.test(key) || key === "troopType" || key === "troopLv") renderWhenReleased(target, rerenderLandEditor);
      return true;
    }
    if (target.dataset.simBingxue) {
      const [side, index] = target.dataset.simBingxue.split(".");
      const m = sim.teams[side]?.members[Number(index)];
      const hero = m ? heroOf(m.hero) : null;
      if (!hero) return true;
      m.bingxue = updateBingxue(m.bingxue, target.dataset.bingxueField, target.value, hero.bingxue);
      persist();
      // 入力欄を開いたまま、この武将の兵学の欄だけ描き直す
      const box = document.querySelector(`[data-sim-bingxue-box="${CSS.escape(target.dataset.simBingxue)}"]`);
      if (box) box.outerHTML = bingxueBoxHtml(side, Number(index), true);
      return true;
    }
    if (target.dataset.simField) {
      handleField(target);
      // 兵力の欄は描き直さないので、入力を終えたときに直した値（模擬開拓の下限など）を欄にも出す
      const troopsOf = /^([AB])\.(\d)\.troops$/.exec(target.dataset.simField);
      const fixed = troopsOf ? sim.teams[troopsOf[1]]?.members[Number(troopsOf[2])]?.troops : null;
      if (fixed != null && target.value !== String(fixed)) target.value = String(fixed);
      if (/\.(hero|skill0|skill1|level|bt|focus|speedOrder|troopType|barracks|factionLv|clan)$/.test(target.dataset.simField)) {
        renderWhenReleased(target, () => {
          renderInPlace();
        });
      }
      return true;
    }
    return false;
  }

  // 模擬対戦の戦闘の準備（自軍 team と敵軍 enemy）。1戦・500戦・戦法の最適化で使う
  function mockBattle(team, enemy) {
    checkTeam(team, "自軍");
    checkTeam(enemy, "敵軍");
    const a = toLineup(team);
    const b = toLineup(enemy);
    return { a, b, options: { ...RI.Gy(a.troopType, b.troopType), allySettings: toSettings(team), enemySettings: toSettings(enemy) } };
  }

  // 模擬開拓の戦闘の準備（自軍 team と守備軍 land）。1戦・500戦・戦法の最適化で使う
  function landBattle(team, land) {
    checkTeam(team, "自軍");
    const a = toLineup(team, teamStats(team, "land"));
    // 第2戦法はLv20から、兵学はLv30から（入れてあっても戦闘に入れない）
    team.members.forEach((m, i) => {
      if (!a[ROLES[i]]?.hero) return;
      if (landSkill2Locked(m)) a[ROLES[i]].skill2 = null;
      if (landBingxueLocked(m)) a[ROLES[i]].bingxue = emptyBingxue();
    });
    const { lineup: b, settings } = landOpponent(land);
    if (!b.troopType) throw new Error("この土地守備軍は兵種が未設定です。");
    const allySettings = toSettings(team, { mode: "land" });
    for (const role of ROLES) {
      settings.roles[role].troopDamageLevel = LAND_TROOP_DAMAGE;
      if (allySettings.roles?.[role]) allySettings.roles[role].troopDamageLevel = LAND_TROOP_DAMAGE;
    }
    return { a, b, options: { ...RI.Gy(a.troopType, b.troopType), disableBreakthroughBattleBonuses: true, applyEquipmentBonuses: true, allySettings, enemySettings: settings } };
  }

  // ------------------------------------------------------------ 戦法の最適化（模擬対戦・模擬開拓）
  // kind：mock＝模擬対戦（相手は敵軍）、land＝模擬開拓（相手は選んだ守備軍）
  const OPT_FOE = { mock: "敵軍", land: "守備軍" };
  const selectedLand = () => sim.lands.find((l) => String(l.id) === String(sim.landId)) ?? null;
  // 相手が決まっているか（模擬対戦は敵軍に武将が1人以上、模擬開拓は守備軍を選んである）
  const optReady = (kind) => (kind === "land" ? Boolean(selectedLand()) : sim.teams.B.members.some((m) => m.hero));

  // 候補：S戦法（NPC専用・未実装・伝授できない固有戦法を除く）
  function optSkillPool() {
    return sim.skills.filter((s) => s.rarity === "S" && !s.npc_only && !s.unreleased && !(s.is_unique && !s.is_teachable));
  }

  // 所持戦法の名前（同期した所持情報。模擬戦の戦法名にそろえる）。所持情報がなければ null
  function optOwned() {
    const tactics = state.myInventory?.tactics ?? [];
    if (!tactics.length) return null;
    return new Set(tactics.map((t) => String(t?.name ?? "").trim()).filter(Boolean).map((name) => label(skillOf(name)) || name));
  }

  // 候補の一覧に出す戦法（所持情報があり「未所持の戦法も出す」でなければ、所持戦法だけ）
  function optVisiblePool() {
    const owned = optOwned();
    const pool = optSkillPool();
    return owned && !sim.opt.showUnowned ? pool.filter((s) => owned.has(label(s))) : pool;
  }

  // 模擬開拓では、Lv20未満の武将の第2戦法は出さない
  function optTargets(kind = sim.tab) {
    const team = sim.teams.A;
    return team.members.flatMap((m, i) => (m.hero
      ? [0, 1].filter((k) => !(k === 1 && kind === "land" && landSkill2Locked(m))).map((k) => ({ value: `${i}.${k}`, text: `${ROLE_LABEL[ROLES[i]]} ${m.hero} の第${k + 1}戦法（今：${m.skills[k] || "なし"}）` }))
      : []));
  }

  // 自軍のほかの欄・固有戦法と同じ戦法は入れられないので外す
  function optUsedSkills(team, i, k) {
    const used = new Set();
    team.members.forEach((m, j) => {
      const hero = heroOf(m.hero);
      if (hero) used.add(label(skillOf(hero.unique_skill)) || hero.unique_skill);
      m.skills.forEach((name, kk) => {
        if (name && !(j === i && kk === k)) used.add(label(skillOf(name)) || name);
      });
    });
    return used;
  }

  function optHtml(kind) {
    const ready = optReady(kind);
    const foe = OPT_FOE[kind];
    const owned = optOwned();
    const pool = optVisiblePool();
    const targets = optTargets(kind);
    // 選んでいた欄が出せない（武将を外した・Lv20未満の第2戦法）ときは、先頭の欄にする
    if (targets.length && !targets.some((t) => t.value === sim.opt.target)) sim.opt.target = targets[0].value;
    const [ti, tk] = sim.opt.target.split(".").map(Number);
    const problem = (s) => (sim.teams.A.members[ti]?.hero ? skillProblem(sim.teams.A, ti, tk, label(s)) : "");
    const checked = new Set(optChecked());
    const count = pool.filter((s) => checked.has(label(s))).length;
    const hero = optHero();
    const groups = new Map();
    for (const s of pool) {
      const k = kindLabel(s) || "その他";
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(s);
    }
    const order = ["能動", "突撃", "受動", "指揮", "兵種"];
    const kinds = [...groups.keys()].sort((x, y) => (order.indexOf(x) + 1 || 99) - (order.indexOf(y) + 1 || 99));
    const list = kinds.map((k) => `<div class="sim-opt-group"><strong>${escapeHtml(k)}</strong><div class="sim-opt-list">${groups.get(k)
      .sort((x, y) => label(x).localeCompare(label(y), "ja"))
      .map((s) => `<label class="sim-check"><input type="checkbox" data-sim-opt-skill="${escapeAttr(label(s))}" ${checked.has(label(s)) ? "checked" : ""} /> <span>${escapeHtml(label(s))}${owned && !owned.has(label(s)) ? ` <small class="muted">（未所持）</small>` : ""}${problem(s) ? ` <small class="muted">（効きません）</small>` : ""}</span></label>`)
      .join("")}</div></div>`).join("");
    const running = sim.busy && sim.optRunning === kind;
    return `<details class="card sim-opt" data-sim-opt-card ${sim.opt.open || running ? "open" : ""}>
      <summary><strong>戦法の最適化</strong>${running ? `<small class="muted" data-sim-opt-progress>${escapeHtml(sim.progress)}</small>` : `<small class="muted">自軍の戦法を1つ選び、この${foe}に強い戦法を探します</small>`}</summary>
      <p class="muted sim-troop-note">チェックしたS戦法を1つずつ入れて、この${foe}と戦わせます。ほかの武将・戦法は今のままです。</p>
      ${targets.length
        ? `<label class="field"><span class="field-label">入れ替える戦法</span><select data-sim-opt="target">${targets.map((t) => `<option value="${escapeAttr(t.value)}" ${t.value === sim.opt.target ? "selected" : ""}>${escapeHtml(t.text)}</option>`).join("")}</select></label>`
        : `<p class="muted">自軍の武将を選ぶと使えます。</p>`}
      ${kind === "mock" && !ready ? `<p class="muted">敵軍の武将を選ぶと使えます。</p>` : ""}
      <details class="sim-opt-pick" data-sim-opt-list ${sim.opt.listOpen ? "open" : ""}>
        <summary>${hero ? `${escapeHtml(hero)}の` : ""}候補のS戦法（<span data-sim-opt-count>${count}</span>個を選択中）</summary>
        ${owned ? `<label class="sim-check sim-opt-unowned"><input type="checkbox" data-sim-opt-unowned ${sim.opt.showUnowned ? "checked" : ""} /> <span>未所持の戦法も出す</span></label>` : ""}
        <div class="button-row sim-opt-bulk"><button type="button" class="secondary-button" data-action="sim-opt-all">すべて選ぶ</button><button type="button" class="secondary-button" data-action="sim-opt-none">すべて外す</button></div>
        ${list || `<p class="muted">所持しているS戦法がありません。</p>`}
      </details>
      <p class="muted sim-troop-note">得点の高い候補ほど多く戦わせて絞り込み（最後は500戦×${OPT_ROUNDS}回）、平均点の高い上位${OPT_SHOW}つを出します。候補が多いと時間がかかります。</p>
      <div class="button-row sim-actions">
        ${running
          ? `<button type="button" class="secondary-button" data-action="sim-opt-stop">止める</button><span class="muted" data-sim-opt-progress>${escapeHtml(sim.progress)}</span>`
          : `<button type="button" class="primary-button" data-action="sim-opt-run" data-kind="${kind}" ${ready && targets.length && count && !sim.busy ? "" : "disabled"}>最適化する</button>`}
      </div>
    </details>`;
  }

  // 結果の下に出す、比べ方（何個を何戦ずつ比べたか）
  function optStepsText(r) {
    const steps = [];
    if (r.screened) steps.push(`${r.compared}個を${OPT_SCREEN_RUNS}戦ずつ比べ`);
    if (r.finalists > r.kept) steps.push(`${r.screened ? "上位" : ""}${r.finalists}個を${OPT_RUNS}戦×${OPT_EARLY_ROUNDS}回`);
    steps.push(`${steps.length ? "上位" : ""}${r.kept}個を${OPT_RUNS}戦×${r.rounds}回で比べました。`);
    return steps.join("、");
  }

  function optResultHtml(kind) {
    const r = sim.optResults[kind];
    if (!r) return "";
    const row = (x, rank) => `<tr><td>${rank}</td><td><strong>${escapeHtml(x.name)}</strong></td><td>${x.avg.toFixed(1)}点<small>${x.min === x.max ? `${x.min}点` : `${x.min}〜${x.max}点`}${x.battles < OPT_RUNS * r.rounds ? `（${x.battles.toLocaleString()}戦）` : ""}</small></td><td>${pct(x.win)}</td><td>${pct(x.draw)}</td><td>${pct(x.lose)}</td><td>${rank ? `<button type="button" class="secondary-button" data-action="sim-opt-apply" data-kind="${kind}" data-skill="${escapeAttr(x.name)}">この戦法にする</button>` : ""}</td></tr>`;
    return `<div class="card sim-result sim-opt-result">
      <div class="card-header"><div><h2>戦法の最適化の結果</h2><small>${escapeHtml(r.title)}</small></div></div>
      ${r.cancelled ? `<div class="notice warning">途中で止めました。止めるまでに比べた分の結果です。</div>` : ""}
      ${r.rows.length
        ? `<div class="table-scroll"><table class="sim-table"><thead><tr><th></th><th>戦法</th><th>平均点</th><th>勝利</th><th>引分</th><th>敗北</th><th></th></tr></thead><tbody>${r.rows.map((x, n) => row(x, n + 1)).join("")}</tbody></table></div>`
        : `<p class="muted">比べられた戦法がありません。</p>`}
      ${r.current ? `<p class="muted" style="margin:8px 0 0">今の戦法（${escapeHtml(r.current.name)}${r.current.why ? "・この編成では効きません" : ""}）：${r.current.avg.toFixed(1)}点（${r.current.min === r.current.max ? `${r.current.min}点` : `${r.current.min}〜${r.current.max}点`}）・勝利${pct(r.current.win)}・引き分け${pct(r.current.draw)}・敗北${pct(r.current.lose)}</p>` : ""}
      <p class="muted" style="margin:8px 0 0">${r.cancelled ? `${r.compared}個を比べたところで止めました。` : optStepsText(r)}${r.skipped.length ? `自軍のほかの戦法と同じため外した戦法：${escapeHtml(r.skipped.join("・"))}。` : ""}${r.inactive?.length ? `この編成では効かないため外した戦法：${escapeHtml(r.inactive.map((x) => `${x.name}（${x.why}）`).join("・"))}。` : ""}</p>
    </div>`;
  }

  // 結果の見出しに出す敵軍の名前（名前がない・「敵軍」「敵部隊」のままなら、大将の名前）
  const enemyName = (team) => (team.name && !["敵軍", "敵部隊"].includes(team.name) ? team.name : `${team.members.find((x) => x.hero)?.hero ?? "名前なし"}の部隊`);

  async function runOptimizer(kind) {
    const land = kind === "land" ? selectedLand() : null;
    if (kind === "land" && !land) return;
    // 模擬対戦の敵軍は、押した時の内容で比べる（計算中に入力を変えても混ざらない）
    const enemy = kind === "mock" ? cloneTeam(sim.teams.B) : null;
    const battle = (team) => (kind === "land" ? landBattle(team, land) : mockBattle(team, enemy));
    const [i, k] = sim.opt.target.split(".").map(Number);
    const base = cloneTeam(sim.teams.A);
    const m = base.members[i];
    if (!m?.hero) throw new Error("入れ替える戦法の武将を選んでください。");
    if (kind === "land" && k === 1 && landSkill2Locked(m)) throw new Error(`第2戦法はLv${LAND_SKILL2_LEVEL}から使えます。入れ替える戦法を選び直してください。`);
    battle(base);
    const used = optUsedSkills(base, i, k);
    const checked = new Set(optChecked());
    const pool = optVisiblePool().map(label).filter((n) => checked.has(n));
    const skipped = pool.filter((n) => used.has(n));
    const inactive = pool.filter((n) => !used.has(n)).map((n) => ({ name: n, why: skillProblem(base, i, k, n) })).filter((x) => x.why);
    const off = new Set(inactive.map((x) => x.name));
    const names = pool.filter((n) => !used.has(n) && !off.has(n));
    if (!names.length) throw new Error("比べられる戦法がありません（自軍のほかの戦法と同じもの・この編成では効かないものは外しています）。");
    const seedBase = seed("opt");
    const setup = (name) => {
      const team = cloneTeam(base);
      team.members[i].skills[k] = name;
      team.members[i].skillLevels[k + 1] = defaultSkillLv(skillOf(name));
      return battle(team);
    };
    const show = (text) => {
      sim.progress = `最適化 ${text}`;
      document.querySelectorAll("[data-sim-opt-progress]").forEach((el) => { el.textContent = sim.progress; });
    };
    // 戦闘の結果は100戦ずつの塊で持つ：store.get(候補名)（null は今の戦法のまま）.get(回).get(何戦目から)
    // 塊の種は「種-回-何戦目から」（runMany で total 戦を配るときと同じ）なので、回の途中まで戦わせた候補も続きから足せる
    const store = new Map();
    const chunksOf = (key, round) => store.get(key)?.get(round) ?? new Map();
    const put = (key, round, from, result) => {
      if (!store.has(key)) store.set(key, new Map());
      const rounds = store.get(key);
      if (!rounds.has(round)) rounds.set(round, new Map());
      rounds.get(round).set(from, result);
    };
    // key の round 回目の最初の upTo 戦のうち、まだ戦わせていない塊
    const missing = (key, round, upTo = OPT_RUNS) => {
      const have = chunksOf(key, round);
      const list = [];
      for (let from = 0; from < upTo; from += TIER_CHUNK) if (!have.has(from)) list.push({ key, round, from, runs: Math.min(TIER_CHUNK, upTo - from) });
      return list;
    };
    const roundsUpTo = (key, count) => Array.from({ length: count }, (_, r) => missing(key, r)).flat();
    // round 回目の最初の upTo 戦の結果（塊がそろっていなければ null）
    const merged = (key, round, upTo = OPT_RUNS) => {
      const have = chunksOf(key, round);
      const list = [];
      for (let from = 0; from < upTo; from += TIER_CHUNK) {
        if (!have.has(from)) return null;
        list.push(have.get(from));
      }
      return mergeResults(list);
    };
    // 終わった回の結果の一覧。1回も終わっていなければ（途中で止めたとき）、1回目の終わった塊だけをまとめたもの
    const evaluate = (key) => {
      const list = Array.from({ length: OPT_ROUNDS }, (_, r) => merged(key, r)).filter(Boolean);
      if (list.length) return list;
      const part = [...chunksOf(key, 0).entries()].sort((x, y) => x[0] - y[0]).map(([, result]) => result);
      return part.length ? [mergeResults(part)] : [];
    };
    const average = (key) => {
      const list = evaluate(key);
      return list.length ? list.reduce((x, r) => x + r.scoreValue, 0) / list.length : -Infinity;
    };
    // 計算係へ渡す編成は、候補ごとに1回だけ作る
    const prepared = new Map();
    const prepare = (key) => {
      if (!prepared.has(key)) {
        const { a, b, options } = key === null ? battle(base) : setup(key);
        prepared.set(key, { a: playable(a), b: playable(b), options });
      }
      return prepared.get(key);
    };
    const now = m.skills[k] ? label(skillOf(m.skills[k])) || m.skills[k] : "";
    let cancelled = false;
    // jobs（塊）を全部まとめて計算係へ配る。止めたときは、それまでに終わった塊の結果だけが残る
    const runPhase = async (text, jobs) => {
      if (sim.optCancel) cancelled = true;
      if (!jobs.length || cancelled) return;
      const total = jobs.reduce((x, job) => x + job.runs, 0);
      let done = 0;
      show(`${text} 0/${total}戦`);
      try {
        await Promise.all(jobs.map(async ({ key, round, from, runs }) => {
          const p = prepare(key);
          const result = await runBattles({ a: p.a, b: p.b, options: { ...p.options, runs, seed: `${seedBase}-${round}-${from}` } });
          put(key, round, from, result);
          done += runs;
          show(`${text} ${done}/${total}戦`);
        }));
      } catch (error) {
        if (!(error instanceof BattlesCancelled)) throw error;
      }
      if (sim.optCancel) cancelled = true;
    };
    const byAverage = (list) => [...list].sort((x, y) => average(y) - average(x));
    // 今の戦法が候補に入っていなければ、今の戦法のままの分は初めから一緒に戦わせる（計算係のすき間を埋める）
    const currentAlone = now && !names.includes(now);
    const currentJobs = () => (currentAlone ? roundsUpTo(null, OPT_ROUNDS) : []);
    sim.optCancel = false;
    sim.optResults[kind] = null;
    renderBody();
    // 1. ふるい分け（候補が OPT_FINALISTS 個より多いとき）：全候補を1回目の最初の OPT_SCREEN_RUNS 戦
    const screened = names.length > OPT_FINALISTS;
    let stage = names;
    let finalists = names;
    if (screened) {
      await runPhase("ふるい分け", [...names.flatMap((name) => missing(name, 0, OPT_SCREEN_RUNS)), ...currentJobs()]);
      const first = (name) => merged(name, 0, OPT_SCREEN_RUNS)?.scoreValue ?? -Infinity;
      if (!cancelled) {
        finalists = names.filter((name) => merged(name, 0, OPT_SCREEN_RUNS)).sort((x, y) => first(y) - first(x)).slice(0, OPT_FINALISTS);
        stage = finalists;
      }
    }
    // 2. 残った候補を OPT_EARLY_ROUNDS 回まで。平均点の高い OPT_KEEP 個を残す（OPT_KEEP 個以下なら全部が残る）
    let kept = finalists;
    if (finalists.length > OPT_KEEP) {
      await runPhase(`${screened ? "上位" : ""}${finalists.length}個を${OPT_RUNS}戦×${OPT_EARLY_ROUNDS}回`, [...finalists.flatMap((name) => roundsUpTo(name, OPT_EARLY_ROUNDS)), ...(screened ? [] : currentJobs())]);
      if (!cancelled) {
        kept = byAverage(finalists.filter((name) => merged(name, OPT_EARLY_ROUNDS - 1))).slice(0, OPT_KEEP);
        stage = kept;
      }
    }
    // 3. 残った候補を OPT_ROUNDS 回まで。今の戦法が残っていなければ、今の戦法のままでも同じ回数だけ戦わせる
    const currentKey = now && kept.includes(now) ? now : null;
    await runPhase(`${kept.length < names.length ? "上位" : ""}${kept.length}個を${OPT_RUNS}戦×${OPT_ROUNDS}回`, [
      ...kept.flatMap((name) => roundsUpTo(name, OPT_ROUNDS)),
      ...(now && currentKey === null ? roundsUpTo(null, OPT_ROUNDS) : []),
    ]);
    const summary = (name, list) => {
      const scores = list.map((r) => r.scoreValue);
      return {
        name,
        avg: scores.reduce((x, y) => x + y, 0) / scores.length,
        min: Math.min(...scores),
        max: Math.max(...scores),
        win: list.reduce((x, r) => x + r.allyWinRate, 0) / list.length,
        draw: list.reduce((x, r) => x + r.drawRate, 0) / list.length,
        lose: list.reduce((x, r) => x + r.enemyWinRate, 0) / list.length,
        rounds: list.length,
        battles: list.reduce((x, r) => x + r.runs, 0),
      };
    };
    // 結果は、いちばん先まで進んだ段階の候補から（止めたときは、その段階で終わった分だけ）
    const rows = stage.map((name) => [name, evaluate(name)]).filter(([, list]) => list.length).map(([name, list]) => summary(name, list)).sort((x, y) => y.avg - x.avg).slice(0, OPT_SHOW);
    // 今の戦法も同じ条件で（最後まで残っていれば、その値を使う。残っていなければ最後の段階で一緒に計算済み）
    let current = null;
    if (now && !cancelled) {
      const list = evaluate(currentKey);
      if (list.length) current = { ...summary(now, list), why: skillProblem(base, i, k, now) };
    }
    sim.optResults[kind] = {
      target: sim.opt.target,
      title: `${kind === "land" ? land.name : `敵軍（${enemyName(enemy)}）`}・${ROLE_LABEL[ROLES[i]]} ${m.hero} の第${k + 1}戦法`,
      rows,
      current,
      compared: names.filter((name) => store.has(name)).length,
      finalists: finalists.length,
      kept: kept.length,
      screened,
      rounds: OPT_ROUNDS,
      skipped,
      inactive,
      cancelled: cancelled || sim.optCancel,
    };
  }

  // 500戦の勝率・Tier測定：押した直後に描き直して、ボタンを「計算中...」「測定中...」にして押せなくする。
  // 2.10.25 までは、最初の100戦が終わる（PCで1秒あまり）までボタンの見た目が変わらなかった。
  // その間にもう一度押すと、その押下で描き直されて初めて「測定中...」になるので、1回目が効いていないように見えていた。
  // 計算の途中で止まった（編成が足りないなど）ときも、ボタンを元に戻すために描き直す。
  async function runWithProgress(fn) {
    if (sim.busy) return;
    sim.busy = true;
    renderInPlace();
    try {
      await fn();
    } catch (error) {
      sim.busy = false;
      sim.progress = "";
      renderInPlace();
      throw error;
    } finally {
      sim.busy = false;
      sim.progress = "";
    }
  }

  // 画面の位置（ページと、PCの右の欄の中）を変えずに描き直す
  function renderInPlace() {
    const y = window.scrollY;
    const sideTop = document.querySelector(".sim-side")?.scrollTop ?? 0;
    renderBody();
    window.scrollTo({ top: y });
    const side = document.querySelector(".sim-side");
    if (side) side.scrollTop = sideTop;
  }

  // 部隊を、マイ編成の新しい編成の画面へ渡す（武将名・戦法名・兵学・兵種・部隊の兵種Lv）
  async function saveTeamToMyFormation(side) {
    const team = sim.teams[side];
    if (!team || !deps.openFormationDraft) return;
    const lineup = toLineup(team, teamStats(team, sim.tab === "land" ? "land" : sim.tab === "tier" ? "tier" : "mock"));
    const level = troopInfo(team, lineup).level;
    const appTroop = Object.keys(TROOP_FROM_APP).find((k) => TROOP_FROM_APP[k] === team.troopType) || "";
    const members = team.members.map((m) => ({ hero: String(m.hero || "").trim(), skills: [m.skills[0] || "", m.skills[1] || ""], bingxue: cleanBingxue(m.bingxue) }));
    await deps.openFormationDraft({
      name: members.map((m) => m.hero).filter(Boolean).join("・"),
      troopType: appTroop,
      troopLevel: level >= 1 ? level : "",
      members,
    });
  }

  // 1戦の結果：ターンの切り替え（描き直さずに出すページだけ変える。今の結果に覚えておくので、描き直しても同じターン）
  function showReportTurn(button) {
    const log = button.closest("[data-rep-log]");
    if (!log) return;
    const turn = Number(button.dataset.turn);
    const result = sim.tab === "land" ? sim.landResult : sim.result;
    if (result) result.tab = turn;
    log.querySelectorAll("[data-rep-page]").forEach((page) => {
      page.hidden = Number(page.dataset.repPage) !== turn;
    });
    log.querySelectorAll(".rep-tab").forEach((tab) => {
      const on = Number(tab.dataset.turn) === turn;
      tab.classList.toggle("active", on);
      tab.setAttribute("aria-selected", String(on));
      if (on) tab.scrollIntoView({ block: "nearest", inline: "nearest" });
    });
    // 下のほうから切り替えたとき（「次のターンへ」など）は、ページの頭へ戻す
    const page = log.querySelector(`[data-rep-page="${turn}"]`);
    if (page && page.getBoundingClientRect().top < 0) page.scrollIntoView({ block: "start" });
  }

  // 1戦の結果：左の欄（行動順など）を押したら、その欄へ移る
  function jumpReportBlock(button) {
    const page = button.closest("[data-rep-page]");
    const block = page?.querySelector(`[data-rep-block="${button.dataset.block}"]`);
    if (!block) return;
    page.querySelectorAll(".rep-index-item").forEach((item) => item.classList.toggle("active", item === button));
    block.scrollIntoView({ behavior: "smooth", block: "start" });
    block.classList.remove("rep-flash");
    void block.offsetWidth;
    block.classList.add("rep-flash");
  }

  async function handleAction(action, button) {
    try {
      if (action === "sim-rep-tab") {
        showReportTurn(button);
        return true;
      }
      if (action === "sim-rep-jump") {
        jumpReportBlock(button);
        return true;
      }
      if (action === "sim-save-formation") {
        await saveTeamToMyFormation(button.dataset.side);
        return true;
      }
      if (action === "sim-tab") {
        deps.beforePageChange?.();
        sim.tab = button.dataset.tab;
        if (sim.tab === "admin") await loadServer({ force: true });
        renderBody();
        deps.onPageChange?.();
      } else if (action === "sim-retry") {
        await render();
      } else if (action === "sim-swap") {
        [sim.teams.A, sim.teams.B] = [sim.teams.B, sim.teams.A];
        sim.result = null;
        sim.many = null;
        sim.optResults.mock = null;
        persist();
        renderBody();
      } else if (action === "sim-run-one" || action === "sim-run-many") {
        const { a, b, options } = mockBattle(sim.teams.A, sim.teams.B);
        if (action === "sim-run-one") sim.result = RI.qS(playable(a), playable(b), { ...options, seed: seed("mock"), collectLogs: true });
        else {
          await runWithProgress(async () => {
            sim.many = await runMany(a, b, { ...options, seed: seed("mock") }, 500, (done, total) => {
              sim.progress = `計算中 ${done}/${total}`;
              const el = document.querySelector('[data-action="sim-run-many"]');
              if (el) el.textContent = sim.progress;
            });
          });
        }
        renderBody();
        revealResult(action === "sim-run-one" ? ".sim-report" : ".sim-result");
      } else if (action === "sim-opt-all" || action === "sim-opt-none") {
        // 見えている戦法だけを選ぶ・外す（隠れている未所持の戦法のチェックはそのまま）
        const shown = new Set(optVisiblePool().map(label));
        const kept = optChecked().filter((n) => !shown.has(n));
        setOptChecked(action === "sim-opt-all" ? [...kept, ...shown] : kept);
        sim.opt.listOpen = true;
        renderInPlace();
      } else if (action === "sim-opt-run") {
        if (sim.busy) return true;
        const kind = button.dataset.kind === "mock" ? "mock" : "land";
        sim.busy = true;
        sim.optRunning = kind;
        sim.progress = "最適化 準備中";
        try {
          await runOptimizer(kind);
        } finally {
          sim.busy = false;
          sim.optRunning = "";
          sim.progress = "";
          sim.optCancel = false;
        }
        renderBody();
        revealResult(".sim-opt-result");
      } else if (action === "sim-opt-stop") {
        sim.optCancel = true;
        cancelBattles();
        button.disabled = true;
        button.textContent = "止めています...";
      } else if (action === "sim-opt-apply") {
        const r = sim.optResults[button.dataset.kind];
        if (!r) return true;
        const [i, k] = r.target.split(".").map(Number);
        const m = sim.teams.A.members[i];
        if (!m) return true;
        m.skills[k] = button.dataset.skill;
        m.skillLevels[k + 1] = defaultSkillLv(skillOf(button.dataset.skill));
        persist();
        renderInPlace();
        showToast(`${m.hero}の第${k + 1}戦法を「${button.dataset.skill}」にしました。`, "success");
      } else if (action === "sim-land-one" || action === "sim-land-many") {
        const land = sim.lands.find((l) => String(l.id) === String(sim.landId));
        if (!land) return true;
        const { a, b, options } = landBattle(sim.teams.A, land);
        if (action === "sim-land-one") sim.landResult = RI.qS(playable(a), playable(b), { ...options, seed: seed("land"), collectLogs: true });
        else {
          // 記録には、押したときの自軍を残す（計算中に入力を変えても、結果と自軍がずれない）
          const snapshot = { landId: recordKey(land), team: cloneTeam(sim.teams.A), ally: { ...sim.landAlly } };
          let many = null;
          await runWithProgress(async () => {
            many = await runMany(a, b, { ...options, seed: seed("land") }, 500, (done, total) => {
              sim.progress = `計算中 ${done}/${total}`;
              const el = document.querySelector('[data-action="sim-land-many"]');
              if (el) el.textContent = sim.progress;
            });
          });
          if (many) {
            many.snapshot = snapshot;
            sim.landMany = many;
            const had = (sim.landRecords[snapshot.landId] ?? []).length;
            const rec = addLandRecord(many, { auto: true });
            if (rec) showToast(had ? `この守備軍の最高点を更新しました（${scoreText(rec.result.score)}点）。記録に残しました。` : "この守備軍の最初の結果を記録に残しました。", "success");
          }
        }
        renderBody();
        revealResult(action === "sim-land-one" ? ".sim-report" : ".sim-result");
      } else if (action === "sim-land-record") {
        if (addLandRecord(sim.landMany)) showToast("記録に残しました。", "success");
        renderInPlace();
      } else if (action === "sim-land-record-load") {
        const rec = findRecord(button.dataset.id);
        if (!rec) return true;
        sim.teams.A = cloneTeam(rec.team);
        sim.landAlly = cleanLandAlly(rec.ally);
        persist();
        persistLandAlly();
        sim.landResult = null;
        sim.landMany = null;
        sim.optResults.land = null;
        renderInPlace();
        showToast(`記録（${scoreText(rec.result.score)}点）の自軍を読み込みました。`, "success");
      } else if (action === "sim-land-record-delete") {
        const id = button.dataset.id;
        if (!window.confirm("この記録を削除しますか？元に戻せません。")) return true;
        for (const key of Object.keys(sim.landRecords)) {
          sim.landRecords[key] = sim.landRecords[key].filter((r) => r.id !== id);
          if (!sim.landRecords[key].length) delete sim.landRecords[key];
        }
        if (sim.landMany?.recordedId === id) sim.landMany.recordedId = null;
        markRecordDeleted(id);
        persistLandRecords();
        flushLandRecords();
        renderInPlace();
      } else if (action === "sim-land-record-sort") {
        sim.landRecordSort = button.dataset.sort === "new" ? "new" : "score";
        persistLandRecords();
        renderInPlace();
      } else if (action === "sim-tier-bt") {
        const bt = Number(button.dataset.bt) === 3 ? 3 : 5;
        if (sim.busy || bt === sim.tierBt) return true;
        setTierBt(bt);
        applyTierBt();
        persist();
        renderBody();
      } else if (action === "sim-tier-run") {
        await runWithProgress(runTier);
        renderBody();
        revealResult();
      } else if (action === "sim-admin-refresh") {
        await loadServer({ force: true });
        renderBody();
      } else if (action === "sim-candidate-approve") {
        const id = button.dataset.id;
        await apiRequest("admin_sim_candidate_approve", {
          id,
          name: document.querySelector(`[data-candidate-name="${CSS.escape(id)}"]`)?.value.trim() ?? "",
          tier: document.querySelector(`[data-candidate-tier="${CSS.escape(id)}"]`)?.value ?? "tier1",
        });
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
          tier: document.getElementById("sim-template-tier")?.value ?? "tier05",
          team: toBlob(sim.teams.A),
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
        const d = sim.landDraft;
        const errors = landDraftErrors(d);
        if (errors.length) throw new Error(errors.join(" "));
        const team = landDraftToTeam(d);
        const settings = toSettings(team, { land: true });
        const update = Boolean(d.id) && button.dataset.asNew !== "1";
        const response = await apiRequest("admin_sim_land_save", {
          ...(update ? { id: d.id } : {}),
          name: d.name || `${d.members[0].hero}軍`,
          landLevel: d.landLevel,
          note: d.note,
          team: {
            format: "ri-land",
            lineup: toBlob(team),
            conditions: { version: LAND_CONDITIONS_VERSION, roles: settings.roles, ...(d.troopLv != null ? { troopLevel: d.troopLv } : {}) },
            statsAtConfiguredLevel: true,
          },
        });
        sim.landDraft = blankLandDraft();
        sim.landEditorOpen = false;
        persistLand();
        await loadServer({ force: true });
        if (response?.id) sim.landId = String(response.id);
        // API 2.7.0 より前は上書きできず、新しく登録される（id が返らない）。
        // API 2.8.1 より前は兵種Lv・条件の形式を保存しない（NPC専用の戦法の戦法Lv10も戦法データの固定Lvとして読まれる）
        const saved = response?.id ? sim.lands.find((l) => String(l.id) === String(response.id)) : null;
        const npcLv10 = d.members.some((m) =>
          [skillOf(heroOf(m.hero)?.unique_skill), ...m.skills.map(skillOf)].some((skill, k) => skill?.fixed_skill_level && skill.fixed_skill_level !== 10 && m.skillLevels[k] === 10));
        const lost = [d.troopLv != null ? "兵種Lv" : "", npcLv10 ? "NPC専用の戦法のLv10" : ""].filter(Boolean);
        const oldApi = saved && saved.team?.conditions?.version !== LAND_CONDITIONS_VERSION && lost.length;
        if (update && !response?.id) showToast("API が古いため、上書きではなく新しく登録されました。API を 2.8.1 にしてから、古いほうを削除してください。", "error");
        else if (oldApi) showToast(`API が古いため、${lost.join("と")}を保存できませんでした。API を 2.8.1 にしてから、もう一度保存してください。`, "error");
        else showToast(update ? "土地守備軍を上書き保存しました。" : "土地守備軍を登録しました。", "success");
        sim.landResult = null;
        sim.landMany = null;
        renderBody();
      } else if (action === "sim-land-edit") {
        const land = sim.lands.find((l) => String(l.id) === String(sim.landId));
        if (!land) return true;
        sim.landDraft = landDraftFromLand(land);
        sim.landEditorOpen = true;
        persistLand();
        renderBody();
        document.querySelector("[data-sim-land-editor]")?.scrollIntoView({ behavior: "smooth", block: "start" });
      } else if (action === "sim-land-copy-enemy") {
        const b = sim.teams.B;
        const d = sim.landDraft;
        sim.landDraft = cleanLandDraft({
          ...d,
          name: d.name || (b.members[0]?.hero ? `${b.members[0].hero}軍` : ""),
          troopType: b.troopType,
          troopLv: troopInfo(b, toLineup(b)).level,
          members: b.members.map((m) => ({ hero: m.hero, level: m.level, bt: m.bt, troops: m.troops, skills: m.skills, skillLevels: m.skillLevels })),
        });
        persistLand();
        rerenderLandEditor();
      } else if (action === "sim-land-clear") {
        sim.landDraft = blankLandDraft();
        persistLand();
        rerenderLandEditor();
      } else if (action === "sim-land-delete") {
        if (!window.confirm("この土地守備軍を削除しますか？")) return true;
        await apiRequest("admin_sim_land_delete", { id: button.dataset.id });
        if (sim.landDraft.id === String(button.dataset.id)) {
          sim.landDraft.id = "";
          persistLand();
        }
        if (String(sim.landId) === String(button.dataset.id)) sim.landId = "";
        sim.landResult = null;
        sim.landMany = null;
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
    const team = blankTeam("敵部隊");
    team.troopType = TROOP_FROM_APP[summary.troopType] || "騎兵";
    if (Number(summary.troopLevel) >= 1) team.troopLv = Number(summary.troopLevel);
    [1, 2, 3].forEach((slot, i) => {
      const row = rows.find((r) => Number(r.slot) === slot) ?? {};
      team.members[i] = {
        ...blankMember(),
        hero: row.general_name ?? "",
        level: Number(row.general_level) || 50,
        bt: Number(row.red_level) || 0,
        skills: [row.tactic_1 ?? "", row.tactic_2 ?? ""],
      };
    });
    sim.teams.B = settleTroop(cloneTeam(team));
    sim.tab = "mock";
    sim.result = null;
    sim.many = null;
    sim.optResults.mock = null;
    persist();
  }

  // 戻るボタン用：今のタブ（模擬対戦・模擬開拓・Tier測定）
  const getTab = () => sim.tab;
  const setTab = (tab) => {
    if (["mock", "land", "tier", "admin"].includes(tab)) sim.tab = tab;
  };
  return { render, renderBody, handleAction, handleChange, handleField, loadObservation, getTab, setTab, swapDnd };
}
