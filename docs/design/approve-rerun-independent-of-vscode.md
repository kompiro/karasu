# release:approve の再実行を VS Code 拡張の公開から切り離す

- **日付**: 2026-11-30
- **ステータス**: 検討中
- **関連**:
  - 引き金 Issue: [#3944](https://github.com/kompiro/karasu/issues/3944)
  - 関連 ADR: [ADR-2922](../adr/2922-monthly-release-train.md)（拡張を同じトレインで出す。Marketplace の状態のガード）、[ADR-2939](../adr/2939-release-record-tags-and-github-release.md)（タグは公開の成功の記録）、[ADR-3240](../adr/3240-staged-npm-publishing.md)（グループごとの承認と `release.yml` の再実行）
  - 関連 TPL: [TPL-2786](../test-perspectives/TPL-2786-guard-failure-must-fail-the-run.md)、[TPL-3240](../test-perspectives/TPL-3240-exact-pinned-dependency-installable-after-its-target.md)
  - コード: `scripts/release/approve.mts`（`rerunRelease`）、`.github/workflows/vscode-release.yml`（`Check the Marketplace`）

## 背景・課題

`pnpm release:approve` は、承認したグループの次のグループを stage させるために、リリースコミットの `release.yml` の run を `gh run rerun <id>` で再実行し、`gh run watch --exit-status` で待つ（ADR-3240）。`gh run rerun` は全ジョブを再実行するので、`vscode` ジョブ（`vscode-release.yml` の `workflow_call`）も走る。

2026-11-29 のトレイン（#3941。run 46426406240 は 2026-11-30 に走った。時刻は UTC）で次のことが起きた。

1. attempt 1（13:14 開始）が 1 つ目のグループ（`karasu-skills@0.3.0` / `@karasu-tools/core@0.5.0`）を stage し、拡張 0.6.0 を Marketplace に公開して（13:16:57）、タグ `karasu-vscode@0.6.0` を打った。
2. 1 つ目のグループの承認の後、`release:approve` が run を再実行した（attempt 2、13:23 開始）。`stage` ジョブは `karasu@0.11.0` を stage した。`vscode` ジョブの `Check the Marketplace`（`vsce show`、13:25:33）は、公開から約 8 分たってもまだ 0.6.0 を返さず `absent` と判定した。続く `vsce publish` は `karasu-tools.karasu-vscode v0.6.0 already exists` で失敗し、`close-train` も失敗して #3941 にコメントした。
3. run が失敗したので `gh run watch --exit-status` が失敗し、`release:approve` は 2 つ目のグループの手前で止まった。`karasu-skills@0.3.0` が npm にあるのに `karasu@0.11.0` は承認待ちのまま残った。`docs/release.md` の手順 6 が短くするよう求めている状態である（新しい skill は古い CLI では Step 0 で止まる）。

人が「Re-run failed jobs」（attempt 3）を実行すると、Marketplace が 0.6.0 を返すようになっていたので公開を飛ばして通り、`release:approve` を実行し直して 2 つ目のグループを承認できた。

課題は 2 つに分かれる。

- **A. 承認が拡張に引きずられる。** 次のグループの stage に要るのは `pack` と `stage` だけなのに、`release:approve` は run 全体の成否で続けるかを決める。拡張の公開が別の理由（Marketplace の障害、Entra の認証）で落ちても同じく止まる。
- **B. 再実行が公開済みの拡張をもう一度出そうとする。** 「公開済みか」を、反映の遅れる `vsce show` だけで判定している。`release:approve` の再実行に限らず、人が `release.yml` を「Re-run all jobs」で再実行したとき（`docs/release.md`「reject したとき」）も同じことが起きる。

拡張の版が上がり、npm のグループが 2 つ以上あるトレインで、承認が Marketplace の反映より速いと毎回起きる。`karasu` は `karasu-skills` を待つので（TPL-3240）、npm のグループはほぼ毎回 2 つになる。

## 現状（インベントリ）

| 箇所 | 現状 |
| --- | --- |
| `release.yml` のジョブ | `pack` → `stage`（`needs: pack`）→ `vscode`（`needs: stage`、`if: !cancelled()`）→ `close-train`（`needs: [pack, stage, vscode]`） |
| `approve.mts` `rerunRelease` | `gh run list --commit <sha> --limit 1` の run を `gh run rerun` し、attempt が増えるのを待って `gh run watch --exit-status` |
| `vscode-release.yml` の公開の判定 | `vsce show` の結果を `train.mts marketplace-status` で `absent` / `stable` / それ以外に分け、`absent` だけ公開する。`vsce show` の失敗は失敗（TPL-2786） |
| タグ `karasu-vscode@X.Y.Z` | `record` ジョブが、公開が成功したときだけ、ビルド元のコミットに打つ（ADR-2939）。タグが既に同じコミットを指していればタグは打ち直さない（GitHub Release は作り直す）。別のコミットを指していれば失敗する。タグを守る ruleset は無く（ruleset は既定ブランチの 1 本だけ）、`karasu-vscode@0.1.0`〜`0.2.0` は手で push された（ADR-2939 の決定 6）。`karasu-vscode@0.1.2` は版を設定したコミットとは別のコミットを指している |
| checkout | `vscode-release.yml` の最初の checkout は `fetch-depth: 0` でタグも取る |

## 制約・前提

- **ADR-2939 の決定を使う。** 「タグの存在を『公開できた』ことの記録にする。タグは公開の成功の後にしか打たないので、タグがあれば公開されている」。タグはこのパイプライン自身が、公開の成功の後で書く記録で、Marketplace の反映を待たない。
- **タグは公開の後でこのパイプラインが打つ、という約束に頼る。** タグを守る ruleset は無いので、人が手でタグを打てば、案 2 はそれを公開済みとして扱い、Marketplace に無い版でもトレインが閉じうる。本設計はこの前提を受け入れ、タグを打てる主体を絞る ruleset は別の Issue の候補とする（本設計の範囲外）。
- **ADR-2922 の D1 は 1 か所だけ変え、ほかは保つ。** 拡張は npm に依存しない（`if: !cancelled()`）。Marketplace に stable として既にあれば公開しない。pre-release にしか無ければ失敗させる。`vsce show` が失敗したら飛ばさずに失敗させる（TPL-2786）。案 2 はこの判定の前にタグによる判定を足すので、**タグがビルド元のコミットを指しているときは `vsce show` を呼ばず、D1 の「`vsce show` の失敗で失敗させる」はその経路に当たらない**。D1 をこの経路だけ改めることを、昇格する ADR に書き、ADR-2922 を `related_to` で指す（D1 のほかの判定はそのまま有効なので supersede はしない）。
- **ADR-3240 の承認の流れを保つ。** 次のグループは `release.yml` の run の再実行で stage する（stage は main だけを条件にした environment `npm` のジョブでしか行えない）。手元の照合、承認の順序、`release-confirm.yml` の起動は変えない。
- **判定できないものを通過扱いにしない（TPL-2786）。** タグが別のコミットを指している、タグを読めない、`stage` ジョブの結果が読めない、のいずれも「問題なし」として先へ進めない。
- **pre-release の経路は対象外。** pre-release は版を毎回変え、`.vsix` の中身で公開を決める（ADR-2940）ので、今回の判定は stable だけに入れる。
- 対象外: Marketplace の反映の遅れそのもの。`release-confirm.yml` が拡張の結果をどう読むか（`release.yml` の最新の attempt の `vscode` ジョブが成功していればよい、は変えない）。

## 検討した選択肢

### 案 1: `release:approve` は再実行した attempt の `stage` ジョブの結果で続けるかを決める（課題 A）

再実行で始まった attempt（再実行の前の attempt の番号 + 1）を番号で指定してジョブ一覧を読み（`gh run view <id> --attempt <n> --json jobs`）、`Pack` と `Stage on npm` が終わるまで待つ。run 全体の終わりは待たない（`vscode` は concurrency の列で待ちうるので、`karasu-skills` と `karasu` の間を短くする手順 6 の要請に合わない）。両方の結論が `success` なら次のグループの照合へ進む。どちらかが `success` でない（skipped・cancelled を含む）、読めない、または待ち時間の上限を超えたら止まる。`vscode` と `close-train` の結果は見ない。それらの失敗は今までどおり `close-train` のコメントと run が知らせる。

- 良い点: 承認が拡張の公開から独立する。拡張がどんな理由で落ちても npm の承認は続く。変更は `approve.mts` に閉じる。
- 悪い点: これだけでは run は赤いまま残り、`close-train` が失敗のコメントを付け、`release-confirm.yml` は Issue を閉じない（拡張の成功を待つ）。人が「Re-run failed jobs」をする手間は残る。

### 案 2: 拡張の公開の判定で、リリースコミットに付いたタグ `karasu-vscode@<版>` を「公開済み」とする（課題 B）

`Check the Marketplace` の前（stable のときだけ）に、タグ `karasu-vscode@<版>` を見る。

- タグがビルド元のコミット（`steps.source.outputs.commit`）を指していれば、公開済みとして `publish=false` にし、notice を出す。`vsce show` は呼ばない。このときも `record` ジョブは走らせる（タグはそのまま、GitHub Release をタグから作り直す。Marketplace へは出さない）。今の `record` は公開したときだけ走るので、前の attempt でタグの push の後に Release の作成だけが失敗し、そこで「Re-run all jobs」をすると、Release の無いまま run が緑で終わる（この穴は案 2 の前からある。Marketplace が stable を返すと `publish=false` になる）。作り直しは ADR-2939 の決定 3 のとおり何度走っても結果が変わらないので、タグが合っていれば毎回走らせてよい。版が動かないトレインでも、前の版のリリースコミットの Release を同じ中身で作り直すだけになる。
- タグが無い、または別のコミットを指していれば、タグでは決めず、今までどおり `vsce show` で判定する。別のコミットを指すタグは過去にある（`karasu-vscode@0.1.2`）。ここで失敗させると、版が動かないトレインまで新たに赤くなる。公開に進めば、今までどおり `record` ジョブがタグの食い違いで失敗する。

- 良い点: 再実行がどの経路（`release:approve`、人の「Re-run all jobs」）でも公開をやり直さず、run が緑で終わる。判定の根拠がこのパイプライン自身の記録になり、Marketplace の反映の遅れに依存しない。ADR-2939 の「タグ = 公開の記録」をそのまま使う。
- 悪い点: 公開には成功したがタグの push だけ失敗した attempt の直後に「Re-run all jobs」をすると、タグが無いので `vsce show` に戻り、遅れていれば同じ失敗になる。「Re-run failed jobs」なら、成功した公開のジョブは走らず `record` と後続だけが走るので、公開はやり直さない（`docs/release.md` の一般の手順「Re-run failed jobs で再実行する」）。手で打たれたタグを信じてしまう点は「制約・前提」に書いた。

### 案 3: `vsce publish` の「already exists」を飛ばす

公開の失敗のうち、メッセージが `already exists` のものだけを成功として扱う（ADR-3240 が npm の `E409` を飛ばすのと同じ形）。

- 良い点: 判定の根拠が Marketplace そのものの拒否なので、タグが無い場合も拾える。
- 悪い点: `vsce` はコードを返さず、メッセージの文言は約束されていない。文言が変わると黙って失敗に戻る。既にある版が stable か pre-release かを区別できない（pre-release にしか無い版は失敗させる、という ADR-2922 D1 の判定を迂回しうる）。拒否されるまでにビルドと package を済ませる。

### 案 4: `release:approve` が `pack` ジョブだけを再実行する

`gh run rerun --job <pack のジョブ id>` で再実行する。GitHub は再実行したジョブに依存するジョブも走らせるので、`vscode` を走らせないには `vscode` の `needs: stage` を外す必要がある。

- 良い点: 再実行で拡張のジョブがそもそも走らない。
- 悪い点: ADR-2922 が決めたジョブの並び（npm の後で拡張）を変える。部分的な再実行では、`close-train` が前の attempt の `vscode` の結果を引き継いで読むので、何を見て Issue を閉じるかが分かりにくくなる。人の「Re-run all jobs」には効かないので、課題 B は残る。

## 比較

| 観点 | 案 1 | 案 2 | 案 3 | 案 4 |
| --- | --- | --- | --- | --- |
| 承認が拡張の失敗で止まらない（A） | ○ | △（今回の原因だけ） | △（今回の原因だけ） | ○ |
| 再実行が公開をやり直さない（B） | × | ○ | △（やり直して拒否を飛ばす） | △（approve の経路だけ） |
| run が緑で終わり、手で Re-run しなくてよい | × | ○ | ○ | △ |
| 判定の根拠 | GitHub のジョブの結論 | 自分の記録（タグ） | 文言が約束されないメッセージ | ジョブの依存関係 |
| 既存の決定との関係 | ADR-3240 の範囲内 | ADR-2939 を使い、ADR-2922 D1 をタグが合う経路だけ改める | ADR-2922 D1 の stable / pre-release の判定を迂回しうる | ADR-2922 のジョブの並びを変える |
| 変更の範囲 | `approve.mts` | `vscode-release.yml`（判定を `train.mts` に） | `vscode-release.yml` | `release.yml`・`approve.mts` |

## Related TPLs

- [TPL-2786](../test-perspectives/TPL-2786-guard-failure-must-fail-the-run.md): タグで決められないとき（無い・別のコミット）は、より厳しい `vsce show` の判定に戻し、通過扱いにしない。`Pack` / `Stage on npm` の結論が読めない・終わらないときは止まる
- [TPL-3240](../test-perspectives/TPL-3240-exact-pinned-dependency-installable-after-its-target.md): 承認が依存元の手前で止まると、依存先だけが npm に載った状態が続く。案 1 はその時間を拡張の失敗から切り離す
- 未 TPL 化: 「再実行で外部への副作用をやり直すかを、反映の遅れる外部の一覧で決めない。自分が成功の後で書いた記録で決める」。3-Yes（npm 以外の公開先を足すたびに起きうる / 構造的に再発する / 既存 TPL に無い）を満たすので、bug 由来の retrospective TPL として実装 PR で起こす

## 現時点の方針

**案 1 と案 2 を両方入れる。** Issue の期待（「次のグループの stage が拡張のジョブに依存しない」と「前の attempt が公開した stable を出し直さない」）はそれぞれ別の案でしか満たせない。

- 案 2 で、今回の原因（反映の遅れ）による失敗そのものを無くし、run を緑で終わらせる。判定はテストできるように `train.mts` の関数（タグの指すコミットとビルド元のコミットから「公開済み」か「`vsce show` で判定する」かを返す）にし、workflow はその結果で分岐する。
- 案 1 で、拡張がほかの理由で落ちても npm の承認を止めない。止まらなかった拡張の失敗は、`close-train` のコメントと `release.yml` の run が知らせ、直し方は今までどおり「Re-run failed jobs」になる。
- 案 3 は採らない（文言に依存し、stable / pre-release の判定を迂回しうる）。案 4 は採らない（ADR-2922 のジョブの並びを変え、課題 B は残る）。

実装 PR で変えるもの:

1. `scripts/release/train.mts`: タグによる判定の関数とテスト。
2. `.github/workflows/vscode-release.yml`: stable の `Check the Marketplace` の前にタグを見る（コメントに ADR-2939 と #3944）。タグが合っていれば `record` を走らせる出力を足す（`published` とは別の出力にし、公開の有無と記録の有無を分ける）。`scripts/release/vscode-release-workflow.test.ts` で、stable のときにタグの判定が `vsce show` より先にあること、タグが合うときに `record` の条件が満たされることを確かめる。
3. `scripts/release/approve.mts`: `rerunRelease` が、番号で指定した新しい attempt の `Pack` と `Stage on npm` が終わるのを待ち、その結論で続けるかを決める。結論の判定は純粋な関数にして `approve.test.ts` で確かめる。
4. `docs/release.md`: 手順 6（承認）と「VS Code 拡張のリリース」の手順 2 に、上の 2 つの振る舞いを書く。
5. retrospective TPL（上の「未 TPL 化」）。
