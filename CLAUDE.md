# プロジェクトルール（Claude Code 用）

このファイルは毎回読み込まれるため、要点だけを書いています。
詳しい手順は各コマンドのファイル（`.claude/commands/`）にあり、コマンドを使うときだけ読みます。

---

## 0. 初回セットアップ
`dot_claude/` がある場合は、作業の前に次を行う。
1. `dot_claude/` の中身（commands と settings.json）を `.claude/` に移す。
2. `dot_claude/` と `setup.bat` を削除してよいか人に確認し、了承を得たら削除する。
3. 「セットアップ完了。次回の起動から /run などが使えます」と伝える。

---

## 1. フォルダ構成
```
CLAUDE.md             このルール（毎回読む）
.claude/commands/     コマンドの手順（使うときだけ読む）
.claude/settings.json 読まないフォルダの設定
docs/spec.md          仕様まとめ（必要なときだけ読む）
docs/class/           クラス図 .puml
docs/sequence/        シーケンス図 .puml
tickets/              チケット（区分_番号_目的.md）
reports/              最新の report 1件だけ
reports/archive/      過去の report（読まない）
questions.md          急ぎでない質問
```

このプロジェクト（BGM作成ツール）で加えるもの：
```
BGM作成ツール/BGM作成ツール/  ツール本体（HTML・JS）。以下「本体フォルダー」
docs/spec_detail.md           詳しい仕様（チケットの「参考」にある節だけ読む）
試聴/                         確認用に書き出した WAV（人が聞く）
旧版_バックアップ/            作り替える前のツール（変更しない・読まない）
ClaudeRules/                  ルールの元ファイル（読まない）
_削除予定/                    消してよいか人の確認を待つファイル
```

---

## 2. コマンド
`run` と `/run` は同じ。`report` `review` `status` も同じ。
スラッシュなしのときは `.claude/commands/<名前>.md`（無ければ `dot_claude/commands/<名前>.md`）を読んで実行する。
評価：`evaluate ticket <チケット名>`（ticket-reviewer）、`evaluate bgm <スタイルID> <シード>`（bgm-reviewer）。別のサブエージェントに対象の名前だけを渡して評価させる。

---

## 3. チケット
- ファイル名：`区分_番号_目的.md`。名前順に実行。区分 01 は環境構築。
- 必須項目：対象クラス・完了条件。状態（未着手/進行中/完了/保留）は Claude が更新する。
- 対象ファイル以外は触らない。範囲外のファイルが必要なら止まって確認する。

---

## 4. 確認の分担
- Claude：コンパイルが通るかを確認（コマンドは 9章）。
- このプロジェクトの「エディタ確認」は、本体の HTML をブラウザで開いての確認と、`試聴/` の WAV を聞くこと。音の良し悪しは Claude が判断しない。
- 人：エディタで動作確認。区分の終わり（または `エディタ確認：要` のチケットの後）で止まり、「確認OK」を待つ。

---

## 5. 停止条件
次のどれかで止まり、report を書く。
1. 今どうしても必要な質問がある
2. エラーで人の確認が必要
3. チケットを3枚完了した（コンテキストの目安）
4. 区分が終わった（エディタ確認待ち）
5. git のコンフリクト（自分で解決せず、人が直すか Claude が直すかを聞く）
6. チケットの範囲外のファイルが必要
7. 実行するチケットの順番が前後する
8. pull 停止条件に当たった（run.md に記載）

---

## 6. トークン節約（常に守る）

### 読む量を減らす
- 読むのは **今のチケット・その対象ファイル・最新 report** だけ。`reports/archive/` は読まない。
- 大きいファイルは全部読まない。`grep` で場所を探してから、必要な行の範囲だけ読む。
- クラス図・シーケンス図は対象クラス名で `grep` し、関係する部分だけ読む。
- 一度読んだファイルは、変更していなければ読み直さない。
- チケットの一覧や状態は、全ファイルを開かずに `grep "状態："` で調べる。
- `docs/spec.md` は、チケットだけで分からないときにだけ読む。
- `docs/spec_detail.md` は大きいので全部読まない。チケットの「参考」にある `§番号` を `grep -n "^## §番号 "`（番号の後に空白）で探し、その節だけ読む。

### コマンドの出力を減らす
- ビルド・コンパイルのログはファイルに出し、エラーと警告の行だけ見る。
  例：`<ビルドコマンド> > build.log 2>&1` → `grep -iE "error|warning" build.log | head -50`
- `git diff` はまず `--stat` で見て、必要なファイルだけ詳しく見る。
- 長くなりそうな出力は `head` `tail` `grep` で絞る。

### 返答を短くする
- 人への返答は短く、要点だけ。作業中の実況はしない。
- コードやファイルの中身を返答に貼り直さない（詳しい説明は `review` のときだけ）。
- report は短く書く（report.md の行数の上限を守る）。

### 引き継ぎ
- run が終わったら、人に `/clear` を勧める。続きは report から再開できるので、会話を残す必要はない。

---

## 7. 質問
質問は **ボタンで答えられる形**（AskUserQuestion ツール）で聞く。文章だけで聞かない。

- 今は必要ない質問 → `questions.md` に **選択肢つき** で追記し、仮の判断で進む。
  **次の run の初めに、まとめてボタンで聞く**（run.md の手順）。
- 今どうしても必要な質問 → その場で止まり、ボタンで聞く。
- 選択肢は2〜4個。おすすめ（仮の判断）を1番目に置き、ラベルに「（おすすめ）」を付ける。
  人は「その他」で自由に書くこともできる。
- 回答は `questions.md` の「回答」に書き写してから作業に戻る。

---

## 8. 禁止事項
- ES モジュール（`import` / `export`）を使うこと（HTML を `file://` で開くため）。
- `旧版_バックアップ/` を変更すること。
- `git push --force` / `git reset --hard` / 履歴の書き換え。
- チケット範囲外のファイルの変更（確認なしで）。ファイルの削除（確認なしで）。
- プロジェクト設定（`.uproject`、`*.Build.cs`、`ProjectSettings/`、`Packages/manifest.json` など）を確認なしで変更すること。
- エンジンが作るフォルダ（Unity：`Library/` `Temp/` など、UE：`Binaries/` `Intermediate/` `Saved/` など）を触る・コミットすること。

---

## 9. コンパイル確認の方法（環境構築で記入）
<!-- 例 Unity：Unity.exe -batchmode -quit -projectPath . -logFile build.log
     例 UE  ：Engine\Build\BatchFiles\Build.bat <Project>Editor Win64 Development <Path>\<Project>.uproject -->
エンジン：なし（HTML/JavaScript）
バージョン：Node.js v26.15.0
コマンド：本体フォルダーの全 JS に `node --check`（01_02 以降は `node tools/check.js all` も）
```
Get-ChildItem "BGM作成ツール\BGM作成ツール" -Recurse -Filter *.js | ForEach-Object { node --check $_.FullName; if ($LASTEXITCODE) { "NG: $($_.Name)" } }
Push-Location "BGM作成ツール\BGM作成ツール"; node tools/check.js all; Pop-Location
```
`tools/check.js all` は基準を外れると終了コード 1。他の使い方は check.js 先頭のコメント（song / style / wav / levels）。
※ インストール直後のシェルでは PATH が古いことがある。`node` が見つからなければ先に
`$env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')`
