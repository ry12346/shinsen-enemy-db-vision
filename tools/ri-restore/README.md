# 研究所（真戦シミュレーター）の計算部分の復元

研究所の元のソースは残っていないため、ビルド済みファイル（`Shinsen_Research_Institute` リポジトリの `index.html`）から計算部分だけを取り出して、作戦室の模擬戦（`docs/sim.js`）で使っています。

## ファイル

| ファイル | 内容 |
|---|---|
| `extract.html` | ビルド済み `index.html` を構文解析し、指定した関数が使う宣言だけを取り出す（ブラウザで開いて使う） |
| `extract_data.py` | ビルド済み `index.html` から武将・戦法・組み込みテンプレの JSON を取り出す |
| `build_ri_data.py` | 取り出した計算部分に真戦データ帳のデータを合わせて `docs/ri/` を作る |
| `source/ri-core.base.js` | 取り出した計算部分（画面の部品は含まない。名前は圧縮されたまま） |
| `source/ri-heroes.json` `source/ri-growth.json` `source/ri-templates.json` | 研究所の武将・Lv1と成長値・組み込みテンプレ |

## 真戦データ帳が更新されたとき（新しい武将・戦法）

```bash
cd tools/ri-restore
py -3 -X utf8 build_ri_data.py source <真戦データ帳の data フォルダ> ../../docs/ri
```

- 能力値（Lv1・成長値、Lv50）は真戦データ帳を正とします。
- 研究所の武将・戦法の名前は計算の中で個別処理に使われているので変えず、データ帳の名前を別名（`aliases`、画面表示用の `dname`）に入れます。
- 研究所にない武将・戦法は、データ帳から研究所の形式で作ります。戦法は研究所の汎用処理（ダメージ率・回復率・持続ダメージ・制御）で動きます。
- データ帳と研究所で表記が違う同じ戦法は `build_ri_data.py` の `SKILL_ALIASES` に足します。
- 結果は `docs/ri/ri-build-report.json`（追加した武将・戦法の一覧）で確認できます。

`docs/sim.js` と `docs/sw.js` の `?v=` を上げてから公開してください。
