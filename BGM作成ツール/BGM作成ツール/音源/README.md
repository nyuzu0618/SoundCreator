# BGM作成ツール用サンプル集 v4

音程のある楽器51種類と打楽器セット3種類(計48音)、合計1265ファイル。44.1kHz。OGG は約30MB、同じ名前の WAV(16bit)は別の ZIP。

**音源の追加、差し替え、公開の前に リポジトリの `docs/LICENSE_POLICY.md`(必須ルール)を必ず確認する。**

**すべての音は `docs/音源確認/` の `LIC-001` と `LIC-002` の承認待ち。承認されるまで公開用のビルドに入れない。**

- `cc0/`、`original/` … CC0 の音と自作の音(`ccby/` は現在0件)
- `manifest.json` … 楽器、音域、強弱、別テイク、ループ位置(秒とサンプル数)、奏法、ドラム番号
- `CREDITS.csv` / `APPROVALS.csv` / `LICENSES/` … 入手元、承認の記録、ライセンス原文
- `tools/check_licenses.js` … ライセンスの自動検査(Node.js 20以上)

## 音程のある楽器

| id | 楽器 | 音域(MIDI) | 強弱 | 別テイク | ループ | v4 で追加 |
|---|---|---|---|---|---|---|
| piano | ピアノ [CC0] | 22–102 | 2 | 1 |  |  |
| harp | ハープ [CC0] | 26–103 | 2 | 1 |  |  |
| glockenspiel | グロッケン [CC0] | 77–110 | 2 | 1 |  |  |
| marimba | マリンバ [CC0] | 39–98 | 2 | 1 |  |  |
| vibraphone | ビブラフォン [CC0] | 51–90 | 2 | 1 |  |  |
| violins | バイオリン(合奏) [CC0] | 53–88 | 2 | 1 | あり |  |
| cellos | チェロ(合奏) [CC0] | 34–79 | 2 | 1 | あり |  |
| contrabass_pizz | コントラバス(ピチカート) [CC0] | 26–61 | 1 | 2 |  |  |
| bass | エレキベース [CC0] | 21–61 | 2 | 1 |  |  |
| flute | フルート [CC0] | 58–98 | 1 | 1 | あり |  |
| clarinet | クラリネット [CC0] | 48–91 | 2 | 1 | あり |  |
| oboe | オーボエ [CC0] | 56–91 | 2 | 1 | あり |  |
| horn | ホルン [CC0] | 31–79 | 2 | 1 | あり |  |
| trumpet | トランペット [CC0] | 51–86 | 2 | 1 | あり |  |
| guitar_nylon | ナイロンギター [CC0] | 38–84 | 1 | 1 |  |  |
| guitar_steel | アコースティックギター [CC0] | 38–85 | 1 | 1 |  |  |
| guitar_clean | エレキギター(クリーン) [CC0] | 35–88 | 2 | 1 |  |  |
| guitar_distortion | エレキギター(歪み) [CC0] | 35–88 | 1 | 1 |  |  |
| violins_spiccato | バイオリン(短く刻む) [CC0] | 53–88 | 2 | 2 |  |  |
| cellos_spiccato | チェロ(短く刻む) [CC0] | 34–79 | 2 | 2 |  |  |
| violins_pizz | バイオリン(ピチカート) [CC0] | 53–88 | 2 | 2 |  |  |
| violins_tremolo | バイオリン(トレモロ) [CC0] | 53–88 | 2 | 1 | あり |  |
| trombone | トロンボーン [CC0] | 32–67 | 2 | 1 | あり |  |
| tuba | チューバ [CC0] | 27–64 | 2 | 1 | あり |  |
| bassoon | ファゴット [CC0] | 41–74 | 2 | 1 | あり |  |
| piccolo | ピッコロ [CC0] | 77–105 | 1 | 1 | あり |  |
| pipe_organ | パイプオルガン [CC0] | 34–98 | 1 | 1 | あり |  |
| harpsichord | チェンバロ [CC0] | 30–86 | 1 | 1 |  |  |
| tubular_bells | チューブラーベル [CC0] | 58–78 | 2 | 1 |  |  |
| tenor_sax | テナーサックス [CC0] | 44–88 | 1 | 1 | あり |  |
| ocarina | オカリナ [CC0] | 67–86 | 1 | 1 | あり |  |
| recorder | リコーダー [CC0] | 70–98 | 1 | 1 | あり |  |
| harmonica | ハーモニカ [CC0] | 46–98 | 1 | 1 | あり |  |
| kalimba | カリンバ [CC0] | 57–80 | 1 | 1 |  |  |
| dan_tranh | ダン・チャイン(ベトナムの箏) [CC0] | 45–85 | 2 | 1 |  |  |
| timpani | ティンパニ [CC0] | 38–59 | 2 | 2 |  |  |
| violas | ビオラ(合奏) [CC0] | 46–88 | 2 | 1 | あり | 新規 |
| cellos_pizz | チェロ(ピチカート) [CC0] | 34–79 | 2 | 2 |  | 新規 |
| cellos_tremolo | チェロ(トレモロ) [CC0] | 34–79 | 2 | 1 | あり | 新規 |
| trumpet_short | トランペット(短い音) [CC0] | 51–86 | 2 | 2 |  | 新規 |
| horn_short | ホルン(短い音) [CC0] | 31–79 | 2 | 2 |  | 新規 |
| chip_square | チップ音源(矩形波) [自作] | 34–98 | 1 | 1 | あり |  |
| chip_pulse | チップ音源(細いパルス波) [自作] | 34–98 | 1 | 1 | あり |  |
| chip_triangle | チップ音源(三角波) [自作] | 22–86 | 1 | 1 | あり |  |
| synth_lead | シンセリード [自作] | 46–98 | 1 | 1 | あり |  |
| synth_pad | シンセパッド(柔らかい) [自作] | 34–90 | 1 | 1 | あり |  |
| synth_choir | シンセ合唱(アー) [自作] | 38–86 | 1 | 1 | あり |  |
| synth_bass | シンセベース [自作] | 22–58 | 1 | 1 |  |  |
| music_box | オルゴール [自作] | 58–102 | 1 | 1 |  |  |
| epiano_fm | FMエレピ [自作] | 26–98 | 1 | 1 |  |  |
| tubular_bells_high | チューブラーベル(高音) [自作] | 77–87 | 1 | 1 |  | 新規 |

MIDIノート番号は C4 = 60 で統一。一部の弱い音やテイクは素材にないため、近い音の録音で補っている。

補足
- ホルン(`horn`、`horn_short`)は素材に C4〜D5 の間の音がなく、その間は最大7半音ずらして鳴らす。
- チューブラーベルの高音は `tubular_bells_high` を使う。
- 歪みギターは、クリーンギターの音を加工して作った。
- 音程は多くの音で±5セント以内に合わせた。ピアノの両端、チューブラーベル、短い弱音の一部は、計り方で結果が変わるため、耳での確認が必要。

## 打楽器セット

| セット | 番号 | 音(id) | 録音数 |
|---|---|---|---|
| drums | 0 | キック `kick` | 8 |
| drums | 1 | スネア `snare` | 8 |
| drums | 13 | スネア(ブラシ) `snare_brush` | 8 |
| drums | 10 | クロススティック `cross_stick` | 8 |
| drums | 2 | ハイハット(閉) `hihat_closed` | 8 |
| drums |  | ハイハット(ペダル) `hihat_pedal` | 2 |
| drums | 3 | ハイハット(開) `hihat_open` | 4 |
| drums | 4 | ロータム `tom_low` | 4 |
| drums | 5 | ミッドタム `tom_mid` | 4 |
| drums | 6 | ハイタム `tom_high` | 4 |
| drums | 7 | クラッシュ `crash` | 4 |
| drums | 8 | ライド `ride` | 8 |
| drums |  | ライド(ベル) `ride_bell` | 2 |
| drums |  | タンバリン `tambourine` | 4 |
| drums | 12 | シェイカー `shaker` | 4 |
| drums |  | トライアングル(ミュート) `triangle_mute` | 1 |
| drums |  | トライアングル `triangle` | 1 |
| percussion | 0 | 大太鼓(オーケストラ) `bass_drum` | 4 |
| percussion |  | 大太鼓(ロール) `bass_drum_roll` | 1 |
| percussion |  | 大型の民族太鼓(ばち) `big_drum` | 2 |
| percussion |  | 大型の民族太鼓(スティック) `big_drum_stick` | 2 |
| percussion | 7 | 合わせシンバル `clash_cymbals` | 4 |
| percussion | 8 | サスペンドシンバル `suspended_cymbal` | 2 |
| percussion |  | 銅鑼(ゴング) `gong` | 2 |
| percussion |  | シンバルの盛り上げ(短) `cymbal_swell_short` | 1 |
| percussion |  | シンバルの盛り上げ(長) `cymbal_swell_long` | 1 |
| percussion | 9 | 手拍子 `clap` | 4 |
| percussion |  | カウベル `cowbell` | 1 |
| percussion |  | ボンゴ(高) `bongo_high` | 2 |
| percussion |  | ボンゴ(低) `bongo_low` | 2 |
| percussion |  | コンガ `conga` | 2 |
| percussion |  | トゥンバ `tumba` | 2 |
| percussion |  | ウッドブロック `woodblock` | 2 |
| percussion |  | 鈴(スレイベル) `sleigh_bells` | 2 |
| percussion |  | ウィンドチャイム(上昇) `wind_chimes_up` | 1 |
| percussion |  | ウィンドチャイム(下降) `wind_chimes_down` | 1 |
| drums_electronic |  | 電子キック(深い) `kick_deep` | 1 |
| drums_electronic |  | 電子キック(短い) `kick_punch` | 1 |
| drums_electronic |  | 電子スネア `snare` | 1 |
| drums_electronic |  | 電子クラップ `clap` | 1 |
| drums_electronic |  | 電子ハイハット(閉) `hihat_closed` | 1 |
| drums_electronic |  | 電子ハイハット(開) `hihat_open` | 1 |
| drums_electronic |  | 電子タム(低) `tom_low` | 1 |
| drums_electronic |  | 電子タム(高) `tom_high` | 1 |
| drums_electronic |  | 電子カウベル `cowbell` | 1 |
| drums_electronic |  | チップ音源キック `chip_kick` | 1 |
| drums_electronic |  | チップ音源スネア `chip_snare` | 1 |
| drums_electronic |  | チップ音源ハイハット `chip_hat` | 1 |

## 鳴らし方

1. `minNote`〜`maxNote` と `minVelocity`〜`maxVelocity` に当てはまるサンプルを選ぶ。
2. 再生速度を `2 ^ ((鳴らす音 - rootNote) / 12)` にする。
3. 音量を `10 ^ (楽器の gainDb / 20) × (velocity / 127) ^ 1.6` にする。サンプルは音量をそろえてあり、`gainDb` を掛けると楽器同士のバランスが整う。
4. `loop` がある音は、`loop.start`〜`loop.end`(秒)を繰り返す。つなぎ目は処理済み。
5. 音を止めるときは `release` 秒かけて音量を下げる。
6. 打楽器セットは速度を変えずに鳴らす。同じ強さに `take` が複数あるときは、曲のシードで選ぶ(同じ曲が毎回同じ音になるように)。
7. 同じ `chokeGroup` の音は、新しい音が鳴ったら前の音を止める。
8. 全楽器を一度に読み込まず、曲で使う楽器だけを読み込む。

## 入っていない音

三味線、箏、尺八、和太鼓、本物の合唱は、必須ルールを満たす素材が見つかっていない。ダン・チャイン(ベトナムの箏)、大型の民族太鼓、シンセ合唱で代用する。
