/*
 * 確認用スクリプト（開発用。配布には入れない）  spec_detail §16
 *   node tools/check.js song <曲データ.json> [--out 出力.wav]     … 曲データを書き出して調べる（kind ごとの基準。introLoop の --out は _intro / _loop の2つ）
 *   node tools/check.js hurry <曲データ.json> [倍率] [--out 出力.wav] … 急げ版（テンポ×倍率、既定 1.25）を書き出して調べる
 *   node tools/check.js style <スタイルID> <シード> [--out 出力.wav] … スタイル＋シードで作って調べる（16小節・調はシードで決まる）
 *   node tools/check.js hurry-style <スタイルID> <シード> [倍率] [--meter 3/4] [--out 出力.wav]
 *                                                              … 元の曲と急げ版の両方を調べる（--out で <出力>.wav と <出力>_hurry.wav）
 *   （急げ版は、長さが「元の長さ÷倍率」か〔ループ・イントロ付き ±1 サンプル、ジングルは＋余韻〕も見る）
 *   node tools/check.js wav <ファイル.wav> [--kind loop|jingle]   … WAV を直接調べる（既定は loop）
 *   node tools/check.js levels <a.wav> <b.wav> ...               … 強さレベル別：合計の最大音量
 *   node tools/check.js sfx <効果音データ.json> [--out 出力.wav]   … 効果音を書き出して調べる（NaN なし・最後が無音へ・最大音量が peak どおり・直前の間が無音）
 *   node tools/check.js importance <小.json> <中.json> ... [--out フォルダ] … 重要度の順に並べた効果音：上ほど長さ・RMS・最大音量が大きいか（--out で <name>.wav を書き出す）
 *   node tools/check.js set <セット> <シード> [--out フォルダ]       … セット生成（hit damage spell defeat）：重要度の順・作り分け（--out で WAV を書き出す）
 *   node tools/check.js slow <効果音データ.json> [倍率]            … スロー版（renderSlow。0.5〜0.8、既定 0.6）を調べる
 *   node tools/check.js preset <グループ|all> [--out フォルダ]      … ジャンル別のプリセット（rpg_battle など）を調べる（--out でグループごとのフォルダに WAV を書き出す）
 *   node tools/check.js ref                                    … basic_* 9曲が 04_01 の前の WAV とサンプル単位で同じか（tools/samples/basic_ref.json）
 *   node tools/check.js dyn                                    … 強弱カーブ（tools/dyn_check.js）：全楽器・ドラムが弱→強で単調か・expression 0 で前と同じか
 *   node tools/check.js expr                                   … 作曲の強弱（tools/expr_check.js）：expression 0 で前と同じ・同じシードで一致・regeneratePart で他のパートが変わらない
 *   node tools/check.js change                                 … 強さの変化（tools/change_check.js）：のばす音の途中変化・accent・swell・曲の cresc・最大音量
 *   node tools/check.js move                                   … 音程の動き（tools/move_check.js）：ビブラートの深さ・しゃくり・ポルタメント・ベンド・漂い
 *   node tools/check.js pitch <楽器ID|all>                      … A4（440Hz）を鳴らして音の高さが ±5セント以内か
 *   node tools/check.js inst <楽器ID|acoustic|all>             … 楽器の試聴（tools/instrument_demo.js）：NaN なし・割れない・最後が無音へ＋音の高さ
 *   node tools/check.js balance [i/n]                          … サンプルと合成の音量の差（同じ高さ・強さ。±2dB。補正値は samples.js の TRIM_DB）
 *   node tools/check.js sample <スタイルID|all> [シード] [--out 出力.wav] … スタイルをサンプル音源（sound: 'sample'）で作って調べる。合成に替わった音符も数える
 *   node tools/check.js all                                    … 下の TARGETS をまとめて調べる（all 2/8 のように書くと、8つに分けた2番目だけ。分けて同時に実行すると速い）
 *   node tools/check.js noise                                  … ノイズの層（tools/noise_check.js）：強いほど増える・最大音量を押し上げすぎない・expression 0 で前と同じ
 *   node tools/check.js license [--allow-pending]              … 音源のライセンス（tools/check_licenses.js）：記録・区分・承認。承認待ちは失敗。--allow-pending なら警告だけ
 *   （--allow-pending は開発中の確認専用で、all の中だけで使う。配布するとき〔spec_detail §17、区分11〕は絶対に付けず、license だけで合格させる）
 * 基準を外れたものがあれば終了コード 1。
 */
'use strict';
const fs = require('fs');
const crypto = require('crypto');
const path = require('path');
const E = require('../engine.js');
const Sfx = require('../sfx.js');
const InstDemo = require('./instrument_demo.js');

const LIMIT_PEAK = 0.76;       // 最大音量の上限
const LIMIT_LEVELS_SUM = 1.0;  // 強さレベル別の合計の上限（未満）
const JINGLE_TAIL_MS = 10;     // ジングルの最後の何 ms を見るか
const JINGLE_END_MAX = 0.01;   // ジングルの最後のサンプルの上限
const SLOW_RENDER_MS = 30000;  // 書き出し時間の目安
const SFX_PEAK_LIMIT = 0.9;    // 効果音の最大音量の上限（重要度「特大」の目安）
const SFX_PEAK_TOL = 0.002;    // 効果音の最大音量と peak のずれの許容
const SFX_LOOP_MIN_MS = 1000;
const PITCH_CENTS = 5;        // 音の高さのずれの許容（セント）
const INST_PEAK_LIMIT = 1.0;
// 音の高さを調べない楽器と理由（もとの音を変えないため）
const PITCH_SKIP = { pad: 'のこぎり波2本（1倍と 1.006倍）の重ね。強い方が +10セントに出る（04_01 の前と同じ音）' };   // 楽器の試聴の最大音量の上限（割れない）  // ループする効果音（ドローンなど）の長さの最小

// all で調べる対象
const TARGETS = [
	// 02_08：基本スタイル3つ × シード 101～103（前の雰囲気 calm / bright / intense を移したもの）
	...['basic_calm', 'basic_bright', 'basic_intense'].flatMap((id) => [101, 102, 103].map((seed) => ({ type: 'style', id, seed }))),
	{ type: 'dyn', part: 'curve' }, { type: 'dyn', part: 'ref' },  // 04c_01：強弱カーブ（弱→強で単調・弱い音が小さすぎない・expression 0 で前と同じ）
	{ type: 'expr' },  // 04c_02：作曲の強弱（expression 0 で前と同じ・同じシードで一致・パート作り直しで他が変わらない）
	{ type: 'change' },  // 04c_03：強さの変化（クレッシェンド・アクセント・スウェル・cresc）
	{ type: 'noise' },  // 04c_04：ノイズの層（息・弓・ハンマー・クリック）
	{ type: 'move' },  // 04c_05：ビブラートと音程の動き
	{ type: 'ref' },  // 04_01：楽器の仕組みを変えても basic_* の音が変わらない
	...InstDemo.idsOf('acoustic').map((ids) => ({ type: 'inst', ids })),  // 04_02～：生楽器風の試聴と音の高さ
	{ type: 'pitch', ids: 'chip' },     // 04_02：チップ系の音の高さ
	{ type: 'license' }, { type: 'test', file: './test_licenses.js' },  // 04d_02：音源のライセンス（承認待ちは警告だけ。違反は失敗）と、その検査のテスト
	{ type: 'test', file: './test_samples.js' },  // 04d_03：サンプル音源の再生部（選び方・高さ・ループ・ステレオ）
	// 04d_08：音量の釣り合いと、生楽器風のある全スタイルをサンプルで（音源/wav/ が無ければ省略）
	...[1, 2, 3, 4].map((i) => ({ type: 'balance', part: i + '/4' })),
	...sampleStyles().map((id) => ({ type: 'sample', id, seed: 1 })),
	{ type: 'test', file: './test_chords.js' },  // 02_03：音階と和音進行
	// 02_04：拍子とスウィング（sec＝ループの長さの秒数。BPM120・8小節）
	{ type: 'song', file: path.join(__dirname, 'samples', 'meter_3_4.json'), sec: 12 },
	{ type: 'song', file: path.join(__dirname, 'samples', 'meter_6_8.json'), sec: 12 },
	{ type: 'song', file: path.join(__dirname, 'samples', 'swing_4_4.json'), sec: 16 },
	// 02_05：共通の作曲部（仮スタイル test_all で 4・16・64 小節）と、そのテスト
	...[4, 16, 64].map((bars) => ({ type: 'def', style: 'test_all', seed: 101, bars })),
	{ type: 'test', file: './test_generate.js' },
	// 02_06：リバーブ（役割ごとの既定の送り量）。64小節・8パートは書き出し時間も見る。wet 0 なら送り量があっても前と同じ音
	...[4, 64].map((bars) => ({ type: 'reverb', style: 'test_all', seed: 101, bars })),
	{ type: 'reverb', file: path.join(__dirname, 'samples', 'meter_3_4.json') },
	{ type: 'reverb0', style: 'test_all', seed: 101, bars: 16 },
	// 02_07：曲の種類（ジングル・イントロ付きループ）と急げ版（ジングルは beats 6 拍＋余韻、イントロ付きループはイントロ2小節）
	{ type: 'song', file: path.join(__dirname, 'samples', 'jingle.json') },
	{ type: 'song', file: path.join(__dirname, 'samples', 'intro_loop.json') },
	{ type: 'hurry', file: path.join(__dirname, 'samples', 'intro_loop.json'), rate: 1.25 },
	{ type: 'hurry', file: path.join(__dirname, 'samples', 'swing_4_4.json'), rate: 1.5 },
	// 08_03：急げ版。長さ（元の長さ÷倍率）とつなぎ目は checkSong で見る。全スタイル×拍子（既定の倍率）、
	// 3/4・6/8・スウィング・イントロ付きループ・ジングルは倍率 1.1 と 1.5 も。音の高さが変わらないこと
	{ type: 'hurryStyles' },
	...[['rpg_town', '3/4'], ['rpg_sad', '6/8'], ['rpg_boss', '4/4'], ['act_boss', '4/4'], ['jg_victory', '6/8']].flatMap(([id, meter]) =>
		[1.1, 1.5].map((rate) => ({ type: 'hurry', style: id, meter, seed: 1, rate }))),
	...['meter_3_4', 'meter_6_8', 'swing_4_4'].map((n) => ({ type: 'hurry', file: path.join(__dirname, 'samples', n + '.json'), rate: 1.1 })),
	{ type: 'hurryPitch' },
	// 03_01：効果音エンジン（確認用の手作りデータ）と、今の画面の古い効果音9つ
	...['jump', 'coin', 'explosion', 'metal_hit', 'seq_fanfare', 'legacy_word'].map((n) => ({ type: 'sfx', file: path.join(__dirname, 'samples', `sfx_${n}.json`) })),
	{ type: 'sfxLegacy' },
	// 03_02：重要度（手作りの4つ。小 < 中 < 大 < 特大 で長さ・RMS・最大音量が大きくなる。直前の間・最大音量は重要度の既定値）
	// 03_03：おまかせ生成（全種類 × シード 101〜103 は種類ごとの既定の重要度。シード 101 は4つの重要度すべても）と、少し変える・変化版
	...Object.keys(Sfx.KINDS).flatMap((kind) => [101, 102, 103].map((seed) => ({ type: 'gen', kind, seed }))),
	...Object.keys(Sfx.KINDS).flatMap((kind) => Sfx.IMPORTANCES.map((importance) => ({ type: 'gen', kind, seed: 101, importance }))),
	...['jump', 'explosion', 'decide'].map((kind) => ({ type: 'var', kind, seed: 101 })),
	// 03_04：セット生成（4セット × シード 101〜103）
	...['hit', 'damage', 'spell', 'defeat'].flatMap((id) => [101, 102, 103].map((seed) => ({ type: 'set', id, seed }))),
	// 03_05：スロー版（撃破セットのボス撃破 × シード 101〜103 は既定の倍率、シード 101 は 0.5・0.8 も。おまかせ生成の特大も）
	...[101, 102, 103].map((seed) => ({ type: 'slow', set: 'defeat', seed })),
	...[0.5, 0.8].map((rate) => ({ type: 'slow', set: 'defeat', seed: 101, rate })),
	...['explosion', 'powerup'].map((kind) => ({ type: 'slow', kind, seed: 101, importance: 'huge' })),
	{ type: 'slow', kind: 'jump', seed: 101 },
	// 03_06〜：ジャンル別のプリセット（全グループ）
	...Sfx.PRESET_GROUPS.map((g) => ({ type: 'preset', id: g.id })),
	{ type: 'importance', name: '手作り', files: ['small', 'medium', 'large', 'huge'].map((n) => path.join(__dirname, 'samples', `sfx_importance_${n}.json`)) },
];

// ------------------------------------------------------------ 曲を作る
function songFromStyle(id, seed) {
	if (!E.getStyle(id)) throw new Error('スタイルIDが違います: ' + id + '（' + E.STYLES.map((x) => x.id).join(', ') + '）');
	return E.generate({ style: id, seed: Number(seed), bars: 16 });
}

// 送り量を消して、役割ごとの既定の送り量（Engine.REVERB_SENDS）でリバーブをかける
function withRoleSends(song, wet) {
	const s = JSON.parse(JSON.stringify(song));
	for (const p of s.parts) delete p.reverbSend;
	if (wet !== undefined) s.reverb = Object.assign({}, s.reverb, { wet });
	return s;
}

// wet 0 なら、送り量があっても送り量 0 の曲と1サンプルも違わないか
function checkReverbZero(name, song) {
	const dry = JSON.parse(JSON.stringify(song));
	for (const p of dry.parts) p.reverbSend = 0;
	const a = E.render(dry), b = E.render(withRoleSends(song, 0));
	const ok = Buffer.from(E.toWav(a.left, a.right)).equals(Buffer.from(E.toWav(b.left, b.right)));
	console.log(`${ok ? 'OK' : 'NG'} ${name}: リバーブ 0 なら送り量 0 と同じ音`);
	return ok;
}

// basic_* 9曲を書き出し、変更前の WAV（SHA-256）と同じか。ハッシュが同じ＝全サンプルが同じ
function checkRef() {
	const ref = JSON.parse(fs.readFileSync(path.join(__dirname, 'samples', 'basic_ref.json'), 'utf8')).sha256;
	let ok = true;
	for (const key of Object.keys(ref)) {
		const m = /^(.*)_(\d+)$/.exec(key);
		const r = E.render(E.generate({ style: m[1], seed: Number(m[2]), bars: 16, expression: 0 }));  // 表情の強さ 0（04c_02）＝前と同じ
		const h = crypto.createHash('sha256').update(Buffer.from(E.toWav(r.left, r.right))).digest('hex');
		const same = h === ref[key];
		console.log(`${same ? 'OK' : 'NG'} ${m[1]} シード${m[2]}: 変更前の WAV と${same ? '一致' : '違う（音が変わった）'}`);
		ok = same && ok;
	}
	return ok;
}

// ------------------------------------------------------------ 楽器
// 音 midi（既定 A4）を 1.2 秒鳴らし、0.1～1.1 秒をハン窓で見て、その高さの ±60セントで一番強い周波数を探す。戻り値はずれ（セント）
function measurePitch(id, midi) {
	if (midi === undefined) midi = 69;
	const f0 = 440 * Math.pow(2, (midi - 69) / 12);
	const I = E.Instruments;
	const N = Math.round(I.SR * 1.5);
	const L = new Float32Array(N), R = new Float32Array(N);
	I.renderNote({ L, R, gain: 0.5, pan: 0 }, 0, Math.round(I.SR * 1.2), midi, 0.8, id, null);
	const a = Math.round(I.SR * 0.1), n = Math.round(I.SR * 1.0);
	const x = new Float64Array(n);
	for (let i = 0; i < n; i++) x[i] = (L[a + i] + R[a + i]) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (n - 1)));
	let best = 0, bestC = 0;
	for (let c = -60; c <= 60; c += 0.25) {
		const w = 2 * Math.PI * f0 * Math.pow(2, c / 1200) / I.SR;
		let re = 0, im = 0;
		for (let i = 0; i < n; i++) { re += x[i] * Math.cos(w * i); im += x[i] * Math.sin(w * i); }
		const m = re * re + im * im;
		if (m > best) { best = m; bestC = c; }
	}
	return bestC;
}

// 弦（Karplus-Strong）は C2～C6、ほかは A4 で調べる
const PITCH_NOTES = { ks: [36, 48, 60, 72, 84] };
function checkPitch(id) {
	if (PITCH_SKIP[id]) { console.log(`-- 音の高さ ${id}: 調べない（${PITCH_SKIP[id]}）`); return true; }
	const midis = PITCH_NOTES[E.Instruments.getInstrument(id).method] || [69];
	const cs = midis.map((m) => measurePitch(id, m));
	const ok = cs.every((c) => Math.abs(c) <= PITCH_CENTS);
	const txt = midis.map((m, k) => `${E.noteName(m)} ${cs[k] >= 0 ? '+' : ''}${cs[k].toFixed(2)}`).join('  ');
	console.log(`${ok ? 'OK' : 'NG'} 音の高さ ${id}: ${txt}（セント。±${PITCH_CENTS} 以内）`);
	return ok;
}

// 楽器の試聴を作って調べる：NaN なし・割れない・最後が無音へ・最後の 0.1 秒がほぼ無音（余韻が切れていない）
function checkInstrument(id) {
	const t0 = Date.now();
	const a = InstDemo.demo(id);
	let peak = 0, nan = 0, tail = 0;
	const n = a.left.length, tailFrom = n - Math.round(E.SR * 0.1);
	for (let i = 0; i < n; i++) {
		const l = a.left[i], r = a.right[i];
		if (!Number.isFinite(l) || !Number.isFinite(r)) { nan++; continue; }
		peak = Math.max(peak, Math.abs(l), Math.abs(r));
		if (i >= tailFrom) tail = Math.max(tail, Math.abs(l), Math.abs(r));
	}
	const errs = [];
	if (nan) errs.push('NaN ' + nan);
	if (peak > INST_PEAK_LIMIT) errs.push('割れる');
	if (peak < 0.05) errs.push('小さすぎる');
	if (tail > JINGLE_END_MAX) errs.push('最後が無音にならない');
	const ok = !errs.length;
	console.log(`${ok ? 'OK' : 'NG'} 楽器 ${id}（${E.Instruments.getInstrument(id).label}）: 最大音量 ${peak.toFixed(3)}  最後 ${tail.toFixed(4)}  書き出し ${Date.now() - t0}ms${errs.length ? '  ← ' + errs.join('・') : ''}`);
	return checkPitch(id) && ok;
}

function renderSong(song, rate) {
	const t0 = Date.now();
	const r = rate === undefined ? E.render(song) : E.renderHurry(song, rate);
	return { audio: { left: r.left, right: r.right, intro: r.intro, loop: r.loop, fallback: r.fallback }, ms: Date.now() - t0 };
}

// ------------------------------------------------------------ WAV を読む（16bit PCM）
function readWav(file) {
	const b = fs.readFileSync(file);
	if (b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WAVE') throw new Error(file + ': WAV ではありません');
	let o = 12, ch = 2, bits = 16, sr = E.SR, data = null;
	while (o + 8 <= b.length) {
		const id = b.toString('ascii', o, o + 4), size = b.readUInt32LE(o + 4);
		if (id === 'fmt ') { ch = b.readUInt16LE(o + 10); sr = b.readUInt32LE(o + 12); bits = b.readUInt16LE(o + 22); }
		else if (id === 'data') data = b.subarray(o + 8, o + 8 + size);
		o += 8 + size + (size & 1);
	}
	if (!data) throw new Error(file + ': data がありません');
	if (bits !== 16) throw new Error(file + ': 16bit 以外は未対応');
	const n = Math.floor(data.length / (2 * ch));
	const left = new Float32Array(n), right = new Float32Array(n);
	for (let i = 0; i < n; i++) {
		left[i] = data.readInt16LE(i * 2 * ch) / 32767;
		right[i] = ch > 1 ? data.readInt16LE(i * 2 * ch + 2) / 32767 : left[i];
	}
	return { left, right, sampleRate: sr };
}

// ------------------------------------------------------------ 調べる
function measure(a) {
	const L = a.left.length;
	let peak = 0, sum = 0, maxStep = 0, bad = 0;
	for (let i = 0; i < L; i++) {
		const l = a.left[i], r = a.right[i];
		if (!Number.isFinite(l) || !Number.isFinite(r)) { bad++; continue; }
		peak = Math.max(peak, Math.abs(l), Math.abs(r));
		sum += (l * l + r * r) / 2;
		if (i > 0) maxStep = Math.max(maxStep, Math.abs(l - a.left[i - 1]), Math.abs(r - a.right[i - 1]));
	}
	const seam = L ? Math.max(Math.abs(a.left[0] - a.left[L - 1]), Math.abs(a.right[0] - a.right[L - 1])) : 0;
	return { length: L, peak, rms: L ? Math.sqrt(sum / L) : 0, seam, maxStep, bad };
}

// kind: 'loop' | 'jingle' | 'introLoop'。戻り値は { m, errors }
function check(a, kind, opts) {
	opts = opts || {};
	const sr = a.sampleRate || E.SR;
	const m = measure(a);
	const errors = [];
	if (m.length === 0) errors.push('長さが 0');
	if (m.bad) errors.push(`数値でない値が ${m.bad} 個`);
	if (m.peak > LIMIT_PEAK) errors.push(`最大音量 ${m.peak.toFixed(3)} > ${LIMIT_PEAK}`);
	if (kind === 'loop' || kind === 'introLoop') {
		const loop = opts.loop ? measure(opts.loop) : m;
		if (loop.seam > loop.maxStep) errors.push(`つなぎ目の段差 ${loop.seam.toFixed(4)} > 曲中の最大 ${loop.maxStep.toFixed(4)}`);
	}
	if (kind === 'introLoop' && opts.introSamples !== undefined && opts.intro && opts.intro.left.length !== opts.introSamples) {
		errors.push(`イントロの長さ ${opts.intro.left.length} ≠ ${opts.introSamples} サンプル`);
	}
	if (kind === 'jingle') errors.push(...tailErrors(a, m.length, sr));
	if (opts.ms !== undefined && opts.ms > SLOW_RENDER_MS) console.log(`  ※書き出しに ${(opts.ms / 1000).toFixed(1)}秒（目安 ${SLOW_RENDER_MS / 1000}秒）`);
	return { m, errors };
}

// 最後の JINGLE_TAIL_MS が無音へ向かって小さくなっているか（ジングル・効果音）
function tailErrors(a, len, sr) {
	const errors = [];
	const n = Math.min(len, Math.round(sr * JINGLE_TAIL_MS / 1000));
	const seg = Math.max(1, Math.floor(n / 4)), start = len - n;
	let prev = Infinity;
	for (let k = 0; k < 4 && n > 0; k++) {
		let mx = 0;
		for (let i = start + k * seg; i < Math.min(len, start + (k + 1) * seg); i++) mx = Math.max(mx, Math.abs(a.left[i]), Math.abs(a.right[i]));
		if (mx > prev + 1e-4) { errors.push(`最後の ${JINGLE_TAIL_MS}ms が小さくなっていない`); break; }
		prev = mx;
	}
	const end = Math.max(Math.abs(a.left[len - 1] || 0), Math.abs(a.right[len - 1] || 0));
	if (end > JINGLE_END_MAX) errors.push(`最後のサンプル ${end.toFixed(4)} > ${JINGLE_END_MAX}`);
	return errors;
}

// ------------------------------------------------------------ 効果音  spec_detail §13
// 基準：NaN なし・最後が無音へ向かう・最大音量が peak どおり（上限 0.9）・頭の直前の間がぴったり無音・同じデータなら同じ音
function checkSfx(name, data, out, renderFn) {
	const renderOf = renderFn || Sfx.render;
	const errs = Sfx.validate(data);
	if (errs.length) { console.log(`NG 効果音 ${name}: 効果音データのまちがい：${errs.join(' / ')}`); return false; }
	const d = Sfx.normalize(data);
	const t0 = Date.now();
	const a = renderOf(data);
	const ms = Date.now() - t0;
	const m = measure(a);
	const errors = [];
	if (m.length === 0) errors.push('長さが 0');
	if (m.bad) errors.push(`数値でない値が ${m.bad} 個`);
	if (Math.abs(m.peak - d.peak) > SFX_PEAK_TOL) errors.push(`最大音量 ${m.peak.toFixed(3)} ≠ 指定 ${d.peak}`);
	if (m.peak > SFX_PEAK_LIMIT + 1e-6) errors.push(`最大音量 ${m.peak.toFixed(3)} > ${SFX_PEAK_LIMIT}`);
	// ループする効果音（loop: true）は、最後が無音へ向かう代わりに、曲のループと同じ基準（つなぎ目の段差 ≦ 音の中の最大の段差）
	if (d.loop) { if (m.seam > m.maxStep) errors.push(`つなぎ目の段差 ${m.seam.toFixed(4)} > 音の中の最大 ${m.maxStep.toFixed(4)}`); }
	else errors.push(...tailErrors(a, m.length, a.sampleRate || E.SR));
	const pre = Math.round(E.SR * d.preGap / 1000);
	let preBad = 0;
	for (let i = 0; i < Math.min(pre, m.length); i++) if (a.left[i] !== 0 || a.right[i] !== 0) preBad++;
	if (preBad) errors.push(`直前の間（${d.preGap}ms）に音が ${preBad} サンプル`);
	if (pre >= m.length) errors.push('直前の間のあとに音がない');
	const b = renderOf(JSON.parse(JSON.stringify(data)));
	if (!Buffer.from(E.toWav(a.left, a.right)).equals(Buffer.from(E.toWav(b.left, b.right)))) errors.push('同じデータで同じ音にならない');
	if (out) writeWav(out, a);
	console.log(`${errors.length ? 'NG' : 'OK'} 効果音 ${name}: ${(m.length / E.SR * 1000).toFixed(0)}ms（直前の間 ${d.preGap}ms）  層 ${d.layers.length}  ` +
		`重要度 ${d.importance}  最大音量 ${m.peak.toFixed(3)}（指定 ${d.peak}）  RMS ${m.rms.toFixed(3)}  NaN ${m.bad}  書き出し ${ms}ms`);
	for (const e of errors) console.log('   - ' + e);
	return errors.length === 0;
}

// 長さ（直前の間を除く ms）・層の数・直前の間が重要度の範囲に入っているか
function rangeErrors(d, ms) {
	const imp = Sfx.IMPORTANCE[d.importance], errors = [];
	// ループする効果音は鳴らし続けるもの：長さは重要度の範囲でなく SFX_LOOP_MIN_MS 以上
	if (d.loop) { if (ms < SFX_LOOP_MIN_MS) errors.push(`ループの長さ ${ms.toFixed(0)}ms < ${SFX_LOOP_MIN_MS}ms`); }
	else if (ms < imp.length[0] || ms > imp.length[1]) errors.push(`長さ ${ms.toFixed(0)}ms が ${imp.label} の範囲 ${imp.length.join('〜')}ms の外`);
	if (d.layers.length < imp.layers[0] || d.layers.length > imp.layers[1]) errors.push(`層 ${d.layers.length} が ${imp.label} の範囲 ${imp.layers.join('〜')} の外`);
	if (d.preGap < imp.preGap[0] || d.preGap > imp.preGap[1]) errors.push(`直前の間 ${d.preGap}ms が ${imp.label} の範囲 ${imp.preGap.join('〜')}ms の外`);
	return errors;
}

// おまかせ生成：基準（checkSfx）と重要度の範囲。同じ種類・シード・重要度なら同じデータか
function checkGenerate(kind, seed, importance) {
	const name = `${kind} シード${seed}` + (importance ? ` ${importance}` : '');
	const d = Sfx.generate(kind, seed, importance);
	let ok = checkSfx(name, d);
	const errors = rangeErrors(Sfx.normalize(d), Sfx.soundMs(d));
	if (JSON.stringify(Sfx.generate(kind, seed, importance)) !== JSON.stringify(d)) errors.push('同じ種類・シードで同じデータにならない');
	if (importance && d.importance !== importance) errors.push(`重要度が ${d.importance}（${importance} のはず）`);
	for (const e of errors) console.log(`   - ${name}：${e}`);
	return ok && errors.length === 0;
}

// 少し変える・変化版：名前・数・もとと違うこと・基準
function checkVariations(kind, seed) {
	const base = Sfx.generate(kind, seed);
	const errors = [];
	const m = Sfx.mutate(base, seed + 1);
	if (Sfx.validate(m).length) errors.push('少し変えたデータにまちがい：' + Sfx.validate(m).join(' / '));
	if (JSON.stringify(m.layers) === JSON.stringify(base.layers)) errors.push('少し変えても同じ');
	const one = Sfx.variations(base, 1);
	if (one.length !== 1 || one[0].name !== base.name) errors.push('変化版1個の名前が ' + (one[0] && one[0].name));
	const list = Sfx.variations(base, 8);
	if (list.length !== 8) errors.push('変化版の数が ' + list.length);
	list.forEach((d, i) => { if (d.name !== `${base.name}_${i + 1}`) errors.push('変化版の名前が ' + d.name); });
	const pitch = (d) => { const l = Sfx.normalize(d).layers[0]; return l.type === 'seq' ? l.notes[0][0] : l.freq; };
	const f0 = pitch(base);
	for (const d of list.slice(1)) {
		const f = pitch(d);
		if (Math.abs(f / f0 - 1) > 0.031) errors.push(`${d.name} の高さのずれ ${((f / f0 - 1) * 100).toFixed(1)}%（±3% まで）`);
		const pk = Sfx.normalize(d).peak / Sfx.normalize(base).peak;
		if (Math.abs(pk - 1) > 0.101) errors.push(`${d.name} の音量のずれ ${((pk - 1) * 100).toFixed(1)}%（±10% まで）`);
	}
	if (new Set(list.map((d) => JSON.stringify(d.layers))).size !== 8) errors.push('同じ変化版がある');
	let ok = true;
	for (const d of [m, ...list]) {
		const a = Sfx.render(d), mm = measure(a);
		if (mm.bad || tailErrors(a, mm.length, E.SR).length) { ok = false; errors.push(d.name + ' が基準を外れた'); }
	}
	console.log(`${errors.length ? 'NG' : 'OK'} 変化版 ${kind} シード${seed}: 少し変える＋変化版8個（${list.map((d) => d.name).join(' ')}）`);
	for (const e of errors) console.log('   - ' + e);
	return ok && errors.length === 0;
}

function readSfxFile(file) { return { name: path.basename(file), data: JSON.parse(fs.readFileSync(file, 'utf8')) }; }

// 同じセットの中で、重要度が上の音ほど長さ・RMS・最大音量が大きいか（spec_detail §13）。
// あわせて、1つずつの基準（checkSfx）と、長さ（直前の間を除く）・層の数・直前の間が重要度の範囲に入っているかも見る。
// RMS は直前の間を除いた音の部分で測る。list は [{ name, data }]、outDir を渡すと <name>.wav を書き出す
function checkImportance(setName, list, outDir) {
	let ok = true;
	const rows = list.map(({ name, data }) => {
		const d = Sfx.normalize(data);
		ok = checkSfx(name, data, outDir ? path.join(outDir, d.name + '.wav') : null) && ok;
		const a = Sfx.render(data), pre = Math.round(E.SR * d.preGap / 1000);
		const body = measure({ left: a.left.subarray(pre), right: a.right.subarray(pre) });
		const errors = rangeErrors(d, body.length / E.SR * 1000);
		return { name, d, rank: Sfx.IMPORTANCES.indexOf(d.importance), length: a.left.length, rms: body.rms, peak: body.peak, errors };
	});
	const errors = [];
	for (const r of rows) for (const e of r.errors) errors.push(`${r.name}：${e}`);
	for (let i = 1; i < rows.length; i++) {
		const p = rows[i - 1], r = rows[i];
		if (r.rank <= p.rank) { errors.push(`${r.name} の重要度が ${p.name} より上ではない（重要度の順に並べる）`); continue; }
		for (const [key, label] of [['length', '長さ'], ['rms', 'RMS'], ['peak', '最大音量']]) {
			if (!(r[key] > p[key])) errors.push(`${r.name} の${label}が ${p.name} 以下`);
		}
	}
	console.log(`${errors.length ? 'NG' : 'OK'} 重要度の順 ${setName}: ` + rows.map((r) =>
		`${Sfx.IMPORTANCE[r.d.importance].label} ${(r.length / E.SR * 1000).toFixed(0)}ms/RMS ${r.rms.toFixed(3)}/最大 ${r.peak.toFixed(2)}`).join(' < '));
	for (const e of errors) console.log('   - ' + e);
	return ok && errors.length === 0;
}

function songKind(song) { return song.kind || 'loop'; }

function print(name, a, res, ms) {
	const m = res.m, sr = a.sampleRate || E.SR;
	console.log(`${res.errors.length ? 'NG' : 'OK'} ${name}: ${(m.length / sr).toFixed(2)}秒  最大音量 ${m.peak.toFixed(3)}  RMS ${m.rms.toFixed(3)}  ` +
		`つなぎ目の段差 ${m.seam.toFixed(4)}（曲中の最大 ${m.maxStep.toFixed(4)}）  NaN ${m.bad}` + (ms !== undefined ? `  書き出し ${ms}ms` : ''));
	for (const e of res.errors) console.log('   - ' + e);
	return res.errors.length === 0;
}

// rate を渡すと急げ版（E.renderHurry）で書き出す。after は、結果を出したあとに書き出した音を渡して呼ぶ
function checkSong(name, song, out, rate, after) {
	const errs = E.validateSong(song);
	if (errs.length) { console.log(`NG ${name}: 曲データのまちがい：${errs.join(' / ')}`); return false; }
	const { audio, ms } = renderSong(song, rate);
	audio.sampleRate = E.SR;
	const kind = songKind(song);
	const opts = { ms };
	if (kind === 'introLoop' && audio.intro) {
		const n = E.normalizeSong(song);
		if (rate !== undefined) n.bpm = Math.min(300, Math.max(30, n.bpm * Math.min(E.Engine.HURRY_RATE.max, Math.max(E.Engine.HURRY_RATE.min, rate))));
		opts.intro = audio.intro; opts.loop = audio.loop;
		opts.introSamples = Math.round(n.introBars * E.stepsPerBar(n) * E.Engine.stepSamples(n));
	}
	if (out) {
		if (kind === 'introLoop' && audio.intro) {
			const base = out.replace(/\.wav$/i, '');
			writeWav(base + '_intro.wav', audio.intro);
			writeWav(base + '_loop.wav', audio.loop);
		}
		else writeWav(out, audio);
	}
	const res = check(audio, kind, opts);
	if (rate !== undefined) res.errors.push(...hurryLengthErrors(song, audio, rate));
	const ok = print(name, audio, res, ms);
	if (opts.intro) console.log(`   イントロ ${opts.intro.left.length} サンプル（${opts.introSamples} のはず）・ループ ${(opts.loop.left.length / E.SR).toFixed(2)}秒`);
	if (after) after(audio);
	return ok;
}

// 08_03：急げ版の長さが「元の長さ ÷ 倍率」か。ループ・イントロ付きは ±1 サンプル。
// ジングルは余韻が付くので「音楽の部分 ÷ 倍率」以上、それ＋HURRY_JINGLE_TAIL_SEC 以下。テンポの上限で頭打ちのときは実際の倍率で比べる
const HURRY_JINGLE_TAIL_SEC = 4.1;
function hurryLengthErrors(song, audio, rate) {
	const n = E.normalizeSong(song);
	const H = E.Engine.HURRY_RATE;
	const r = Math.min(300, n.bpm * Math.min(H.max, Math.max(H.min, rate))) / n.bpm;
	const step = E.Engine.stepSamples(n) / r;
	const kind = songKind(n);
	const errs = [];
	const near = (got, want, what) => { if (Math.abs(got - want) > 1) errs.push(`急げ版の${what} ${got} サンプル ≠ 元の長さ÷${r.toFixed(3)} の ${want.toFixed(1)}`); };
	if (kind === 'introLoop' && audio.intro) {
		const introSteps = n.introBars * E.stepsPerBar(n);
		near(audio.intro.left.length, introSteps * step, 'イントロ');
		near(audio.loop.left.length, (E.totalSteps(n) - introSteps) * step, 'ループ');
	}
	else if (kind === 'jingle') {
		const want = E.totalSteps(n) * step, got = audio.left.length;
		if (got < want - 1 || got > want + HURRY_JINGLE_TAIL_SEC * E.SR) errs.push(`急げ版の長さ ${got} サンプルが 元の長さ÷${r.toFixed(3)} の ${want.toFixed(0)}〜＋${HURRY_JINGLE_TAIL_SEC}秒 にない`);
	}
	else near(audio.left.length, E.totalSteps(n) * step, '長さ');
	if (r < rate - 1e-9 && rate <= H.max) console.log(`   ※テンポの上限 300 で頭打ち（倍率 ${r.toFixed(3)}）`);
	return errs;
}

// 08_03：急げ版で音の高さが変わらないか（サイン波で A4 を伸ばした1小節を、元と急げ版×1.5 で比べる）
function checkHurryPitch() {
	const song = {
		version: 2, name: '急げ版の音の高さ', kind: 'loop', bpm: 100, meter: '4/4', swing: 0, bars: 1, master: 0.9,
		reverb: { size: 0.5, damp: 0.5, wet: 0 },
		parts: [{ id: 'melody', role: 'melody', instrument: 'sine', params: { env: 'long' }, volume: 0.5, pan: 0, notes: [{ s: 0, l: 16, p: 69, v: 1 }] }],
	};
	const cents = (a) => {
		const st = Math.round(E.SR * 0.1), n = Math.round(E.SR * 0.5);
		const x = new Float64Array(n);
		for (let i = 0; i < n; i++) x[i] = (a.left[st + i] + a.right[st + i]) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (n - 1)));
		let best = 0, bestC = 0;
		for (let c = -60; c <= 60; c += 0.25) {
			const w = 2 * Math.PI * 440 * Math.pow(2, c / 1200) / E.SR;
			let re = 0, im = 0;
			for (let i = 0; i < n; i++) { re += x[i] * Math.cos(w * i); im += x[i] * Math.sin(w * i); }
			if (re * re + im * im > best) { best = re * re + im * im; bestC = c; }
		}
		return bestC;
	};
	const c0 = cents(E.render(song)), c1 = cents(E.renderHurry(song, 1.5));
	const ok = Math.abs(c1 - c0) <= PITCH_CENTS;
	console.log(`${ok ? 'OK' : 'NG'} 急げ版の音の高さ：元 ${c0.toFixed(2)}セント・急げ版×1.5 ${c1.toFixed(2)}セント（A4 から。差 ${PITCH_CENTS}セント以内）`);
	return ok;
}

// 08_03：全スタイル × スタイルの拍子 で、シード1の曲の急げ版（既定の倍率）を調べる
function checkHurryStyles() {
	let ok = true, count = 0;
	for (const def of E.STYLES) {
		for (const meter of def.meters || ['4/4']) {
			const song = E.generate({ style: def.id, seed: 1, bars: 16, meter });
			ok = checkSong(`急げ版×${E.Engine.HURRY_RATE.def} ${def.id} ${meter} シード1`, song, null, E.Engine.HURRY_RATE.def) && ok;
			count++;
		}
	}
	console.log(`${ok ? 'OK' : 'NG'} 急げ版：全スタイル ${E.STYLES.length} 個・${count} 曲`);
	return ok;
}

// ループの長さ（秒）が拍子・BPM・小節数に合っているか
function checkSeconds(name, song, sec) {
	const got = E.lengthSeconds(E.normalizeSong(song));
	const ok = Math.abs(got - sec) < 0.001;
	console.log(`${ok ? 'OK' : 'NG'} ${name}: 長さ ${got.toFixed(3)} 秒（${sec} 秒のはず）`);
	return ok;
}

function checkWav(file, kind) {
	const a = readWav(file);
	return print(path.basename(file), a, check(a, kind || 'loop'));
}

function checkLevels(files) {
	const list = files.map(readWav);
	const n = Math.max(...list.map((a) => a.left.length));
	let peak = 0;
	for (let i = 0; i < n; i++) {
		let l = 0, r = 0;
		for (const a of list) { l += a.left[i] || 0; r += a.right[i] || 0; }
		peak = Math.max(peak, Math.abs(l), Math.abs(r));
	}
	const ok = peak < LIMIT_LEVELS_SUM;
	console.log(`${ok ? 'OK' : 'NG'} 強さレベル ${files.length}本の合計: 最大音量 ${peak.toFixed(3)}（${LIMIT_LEVELS_SUM} 未満）`);
	return ok;
}

// スロー版（spec_detail §13）：効果音の基準（renderSlow で）＋ 音の部分がもとの 1/倍率 より長い（余韻も足す）か
function checkSlow(name, data, rate) {
	const d = Sfx.normalize(data);
	const label = `${name} スロー版×${rate === undefined ? Sfx.SLOW_RATE.def : rate}`;
	let ok = checkSfx(label, data, null, (x) => Sfx.renderSlow(x, rate));
	const errors = [];
	const k = rate === undefined ? Sfx.SLOW_RATE.def : rate;
	const pre = Math.round(E.SR * d.preGap / 1000);
	const n0 = Sfx.render(data).left.length - pre, n1 = Sfx.renderSlow(data, rate).left.length - pre;
	if (!(n1 > n0 / k)) errors.push(`音の部分 ${(n1 / E.SR * 1000).toFixed(0)}ms がもと ${(n0 / E.SR * 1000).toFixed(0)}ms ÷ ${k} より短い`);
	const files = Sfx.exportFiles(data, rate).map((f) => f.file);
	if (d.importance === 'huge' && !files.includes(d.name + '_slow.wav')) errors.push('書き出しの一覧に _slow.wav がない');
	if (d.importance !== 'huge' && files.length !== 1) errors.push('特大でないのにスロー版がある');
	for (const e of errors) console.log('   - ' + label + '：' + e);
	return ok && errors.length === 0;
}

// プリセット（spec_detail §13）：グループの全部に、効果音の基準・重要度の範囲（特大はスロー版も）。
// 名前が se_ で始まり重ならないか、名前・表示名にゲームの固有名を使っていないか（「作らないもの」）。outDir を渡すと WAV を書き出す
const BANNED_WORDS = ['dragon', 'quest', 'dq', 'ドラゴン', 'クエスト', 'ドラクエ', 'ホイミ', 'ベホマ', 'メラ', 'ヒャド', 'ギラ', 'イオ', 'バギ', 'デイン', 'ルカニ', 'スカラ', 'ルーラ', 'リレミト', 'スライム', 'ザオリク'];
function checkPresets(groupId, outDir) {
	const g = Sfx.PRESET_GROUPS.find((x) => x.id === groupId);
	if (!g) { console.log(`NG プリセット ${groupId}: ない（${Sfx.PRESET_GROUPS.map((x) => x.id).join(', ')}）`); return false; }
	let ok = true;
	const errors = [];
	const all = Sfx.PRESET_GROUPS.flatMap((x) => x.items.map((it) => it.data.name));
	for (const it of g.items) {
		const d = Sfx.normalize(it.data);
		if (!/^se_[a-z0-9_]+$/.test(d.name)) errors.push(`名前 ${d.name} が se_<英小文字・数字・_> ではない`);
		if (all.filter((n) => n === d.name).length > 1) errors.push(`名前 ${d.name} が重なっている`);
		const text = (d.name + ' ' + it.label + ' ' + g.label).toLowerCase();
		for (const w of BANNED_WORDS) if (text.includes(w)) errors.push(`${d.name}（${it.label}）に固有名「${w}」`);
		if (!Sfx.IMPORTANCES.includes(it.data.importance)) errors.push(`${d.name} に重要度がない`);
		for (const f of Sfx.exportFiles(it.data)) {
			const out = outDir ? path.join(outDir, f.file) : null;
			if (f.slow) ok = checkSlow(d.name, it.data) && ok;
			else ok = checkSfx(`${g.label} ${it.label} ${d.name}`, it.data, out) && ok;
			if (f.slow && out) writeWav(out, f.render());
		}
		for (const e of rangeErrors(d, Sfx.soundMs(d))) errors.push(`${d.name}：${e}`);
	}
	console.log(`${errors.length ? 'NG' : 'OK'} プリセット ${g.genre}：${g.label}（${g.items.length}個）`);
	for (const e of errors) console.log('   - ' + e);
	return ok && errors.length === 0;
}

// 低い音（fc Hz 以下）の割合：1次の LPF を通した音のエネルギー ÷ もとの音のエネルギー
function lowRatio(x, fc) {
	const k = 1 - Math.exp(-2 * Math.PI * fc / E.SR);
	let y = 0, lo = 0, all = 0;
	for (let i = 0; i < x.length; i++) { y += k * (x[i] - y); lo += y * y; all += x[i] * x[i]; }
	return all > 0 ? lo / all : 0;
}

// セット生成（spec_detail §13）：1つずつの基準・重要度の範囲・名前・同じシードで同じデータ・
// 重要度がちがう音どうしで上ほど長さ・RMS・最大音量が大きいか・セットごとの作り分け（素材から変えているか）
function checkSet(setId, seed, outDir) {
	const list = Sfx.generateSet(setId, seed);
	const S = Sfx.SETS[setId];
	const name = `セット ${setId} シード${seed}`;
	let ok = true;
	const errors = [];
	if (JSON.stringify(Sfx.generateSet(setId, seed)) !== JSON.stringify(list)) errors.push('同じセット・シードで同じデータにならない');
	const rows = list.map((data, i) => {
		const d = Sfx.normalize(data);
		const item = S.items[i];
		if (d.name !== `se_${setId}_${item.id}`) errors.push(`名前が ${d.name}（se_${setId}_${item.id} のはず）`);
		if (d.importance !== item.importance) errors.push(`${d.name} の重要度が ${d.importance}（${item.importance} のはず）`);
		ok = checkSfx(d.name, data, outDir ? path.join(outDir, d.name + '.wav') : null) && ok;
		const a = Sfx.render(data), pre = Math.round(E.SR * d.preGap / 1000);
		const bodyL = a.left.subarray(pre);
		const body = measure({ left: bodyL, right: a.right.subarray(pre) });
		for (const e of rangeErrors(d, body.length / E.SR * 1000)) errors.push(`${d.name}：${e}`);
		return { id: item.id, d, rank: Sfx.IMPORTANCES.indexOf(d.importance), length: a.left.length, rms: body.rms, peak: body.peak,
			bass: lowRatio(bodyL, 150), high: 1 - lowRatio(bodyL, 2000) };
	});
	for (const p of rows) for (const r of rows) {
		if (r.rank <= p.rank) continue;
		for (const [key, label] of [['length', '長さ'], ['rms', 'RMS'], ['peak', '最大音量']]) {
			if (!(r[key] > p[key])) errors.push(`${r.d.name}（${r.d.importance}）の${label}が ${p.d.name}（${p.d.importance}）以下`);
		}
	}
	// 作り分け：音量だけでなく素材から変えているか
	const by = {};
	for (const r of rows) by[r.id] = r;
	const layers = (id) => by[id].d.layers;
	if (new Set(rows.map((r) => JSON.stringify(r.d.layers.map((l) => [l.type, l.wave])))).size < 2) errors.push('どの音も同じ音のもと');
	if (setId === 'hit') {
		if (!layers('critical').some((l) => l.wave === 'metal' || (l.jumpTime > 0 && l.jumpAmount > 1))) errors.push('会心に高い金属音・上へ跳ねる音がない');
		if (layers('miss').length !== 1 || layers('miss')[0].wave !== 'noise') errors.push('ミスが1層のノイズではない');
	}
	if (setId === 'damage') {
		if (!(by.enemy.high > by.ally.high)) errors.push(`敵へのダメージが味方の被弾より明るくない（高い音の割合 ${by.enemy.high.toFixed(2)} / ${by.ally.high.toFixed(2)}）`);
		if (!(by.heavy.bass > by.ally.bass)) errors.push(`痛恨の低音が味方の被弾より強くない（低い音の割合 ${by.heavy.bass.toFixed(2)} / ${by.ally.bass.toFixed(2)}）`);
	}
	if (setId === 'spell') {
		// 詠唱は1つだけ（どの効果でも同じ音を使う）
		if (rows.filter((r) => r.id === 'cast').length !== 1) errors.push('詠唱が1つではない');
		const fx = ['fire', 'ice', 'thunder', 'wind', 'heal', 'buff'];
		for (const id of fx) if (!by[id]) errors.push('効果 ' + id + ' がない');
		if (new Set(fx.map((id) => JSON.stringify(layers(id)))).size !== fx.length) errors.push('同じ効果の音がある');
		if (!by.fail) errors.push('失敗がない');
	}
	if (setId === 'defeat') {
		if (!(by.boss.d.preGap > 0)) errors.push('ボス撃破に直前の間がない');
		if (!(by.boss.bass > by.enemy.bass)) errors.push('ボス撃破の低音が雑魚の撃破より強くない');
	}
	console.log(`${errors.length ? 'NG' : 'OK'} ${name}: ` + rows.map((r) =>
		`${r.id}(${Sfx.IMPORTANCE[r.d.importance].label}) ${(r.length / E.SR * 1000).toFixed(0)}ms/RMS ${r.rms.toFixed(3)}/低 ${r.bass.toFixed(2)}/高 ${r.high.toFixed(2)}`).join('  '));
	for (const e of errors) console.log('   - ' + e);
	return ok && errors.length === 0;
}

function writeWav(file, a) {
	fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
	fs.writeFileSync(file, E.toWav(a.left, a.right));
}

// ------------------------------------------------------------ 合成とサンプルの音量の釣り合い（04d_08）
const BALANCE_DB = 2;          // 音量（RMS）の差の基準（±dB）
const BALANCE_SEC = { sustain: 1, decay: 0.5, drum: 0.5 };  // 音の長さと、RMS をとる長さ（秒）。伸びる音は、弓の立ち上がりが遅いので長めに見る
const BALANCE_VELS = [0.4, 0.6, 0.8, 1];
const BALANCE_EXPRESSION = 0.5;  // スタイルで作る曲の既定の表情の強さ
const hasWav = () => fs.existsSync(path.join(__dirname, '..', '音源', 'wav'));

// 対応表に無く、画面で選んだときだけ鳴る音源（04d_09）と、音量を比べる近い楽器
const BALANCE_LIKE = { guitar_steel: 'guitar', guitar_clean: 'guitar', piccolo: 'flute', harpsichord: 'pianolike', harmonica: 'clarinet', kalimba: 'marimba', dan_tranh: 'koto' };
// 比べる組の一覧：{ inst, artic, id（音源ID）, lo, hi, sampleId } と、ドラムの { kit, index, id }
function balancePairs() {
	const S = E.Samples, pairs = [];
	const add = (inst, artic, map, sampleId) => {
		let lo = 0;
		for (const [hi, id] of Array.isArray(map) ? map : [[Infinity, map]]) {
			if (id) pairs.push({ inst, artic, id, lo, hi, sampleId });
			lo = hi + 1;
		}
	};
	for (const inst of Object.keys(S.SAMPLE_MAP)) add(inst, undefined, S.SAMPLE_MAP[inst]);
	for (const inst of Object.keys(S.ARTIC_MAP)) for (const a of Object.keys(S.ARTIC_MAP[inst])) add(inst, a, S.ARTIC_MAP[inst][a]);
	const seen = new Set();
	for (const def of E.STYLES) for (const pal of Object.values(def.palettes)) for (const x of Object.values(pal)) {
		if (!x || !x.sampleId || seen.has(x.instrument + x.sampleId)) continue;
		seen.add(x.instrument + x.sampleId);
		add(x.instrument, undefined, x.sampleId, x.sampleId);  // スタイルの sampleId：もとの合成の音と比べる
	}
	for (const id of Object.keys(BALANCE_LIKE)) add(BALANCE_LIKE[id], undefined, id, id);
	for (const kit of Object.keys(S.DRUM_MAP)) for (let n = 0; n < E.KITS[kit].length; n++) pairs.push({ kit, index: n, id: S.resolveDrum(kit, n) });
	return pairs;
}
// 1組の音量の差（サンプル − 合成。dB）の { mean, min, max }。高さ（3半音おき）と強さの平均
function balanceOf(p) {
	const S = E.Samples, N = Math.round(BALANCE_SEC[S.getInstrument(p.id).kind] * E.SR);
	const rms = (samples, draw) => {
		const o = { L: new Float32Array(4 * E.SR), R: new Float32Array(4 * E.SR), gain: 1, pan: 0, expression: BALANCE_EXPRESSION, sampleId: p.sampleId, fallback: {}, samples };
		draw(o);
		let sum = 0;
		for (let i = 0; i < N; i++) sum += (o.L[i] * o.L[i] + o.R[i] * o.R[i]) / 2;
		return { db: 10 * Math.log10(sum / N + 1e-20), fell: Object.keys(o.fallback).length > 0 };
	};
	const list = [];
	const add = (draw, at) => { const a = rms(S, draw), b = rms(null, draw); if (!a.fell) list.push({ d: a.db - b.db, at }); };
	if (p.kit) for (const v of BALANCE_VELS) add((o) => E.Instruments.renderDrum(o, 0, p.kit, p.index, v), `強さ${v}`);
	else {
		const r = E.Instruments.getInstrument(p.inst).range, z = S.getInstrument(p.id).range;
		let lo = Math.max(p.lo, r[0], z[0]), hi = Math.min(p.hi, r[1], z[1]);
		if (lo > hi) { lo = Math.max(p.lo, z[0]); hi = Math.min(p.hi, z[1]); }  // 楽器の音域の外だけで使う音源（ピチカートの低い音など）
		for (let m = lo; m <= hi; m += 3) for (const v of BALANCE_VELS) add((o) => E.renderNote(o, 0, N, m, v, p.inst, { artic: p.artic, expression: BALANCE_EXPRESSION }), `${E.noteName(m)}・強さ${v}`);
	}
	if (!list.length) return null;
	list.sort((a, b) => a.d - b.d);
	return { mean: list.reduce((s, x) => s + x.d, 0) / list.length, min: list[0], max: list[list.length - 1] };
}
// part は "i/n"（分けて実行）
function checkBalance(part) {
	if (!hasWav()) { console.log('-- 音源/wav/ がないので、音量の釣り合いの確認は省略'); return true; }
	const m = /^(\d+)\/(\d+)$/.exec(part || ''), ids = [...new Set(balancePairs().map((p) => p.id))];
	let ok = true, count = 0;
	for (const id of m ? ids.filter((x, k) => k % Number(m[2]) === Number(m[1]) - 1) : ids) {
		const failed = E.Samples.loadWav([id]);
		if (failed.length) { console.log(`NG ${id}: ${failed[0].reason}`); ok = false; continue; }
		for (const p of balancePairs().filter((x) => x.id === id)) {
			const name = p.kit ? `${p.kit} ${p.index}` : p.inst + (p.artic ? ' ' + p.artic : ''), b = balanceOf(p);
			if (!b) { console.log(`NG ${id} ← ${name}: 鳴らせる高さがない`); ok = false; continue; }
			const good = Math.abs(b.mean) <= BALANCE_DB, why = E.Samples.BALANCE_NOTES[`${p.kit ? name : p.inst + (p.artic ? ':' + p.artic : '')}>${id}`];
			if (!good && !why) ok = false;
			count++;
			console.log(`${good ? 'OK' : why ? '--' : 'NG'} 釣り合い ${id} ← ${name}: ${b.mean.toFixed(1)}dB（${b.min.d.toFixed(1)} ${b.min.at} ～ ${b.max.d.toFixed(1)} ${b.max.at}）${!good && why ? ' 理由：' + why : ''}`);
		}
		E.Samples.unregister(id);
	}
	console.log(`${ok ? 'OK' : 'NG'} 音量の釣り合い（±${BALANCE_DB}dB）: ${count}組`);
	return ok;
}

// 生楽器風の音色セットがあるスタイル
function sampleStyles() { return E.STYLES.filter((d) => d.palettes && d.palettes.acoustic).map((d) => d.id); }
// スタイルをサンプル音源で作って調べる（基準は checkSong と同じ）。合成に替わった音符の数と割合も出す
function checkSampleStyle(id, seed, out) {
	if (!hasWav()) { console.log(`-- 音源/wav/ がないので、サンプルの ${id} は省略`); return true; }
	const song = E.generate({ style: id, seed: Number(seed), bars: 16, palette: 'acoustic' });
	song.sound = 'sample';
	const failed = E.Samples.loadWav(E.Samples.neededFor(song));
	for (const f of failed) console.log(`NG 音源 ${f.id}: ${f.reason}`);
	const ok = checkSong(`サンプル ${id} シード${seed}`, song, out, undefined, (audio) => {
		const all = song.parts.reduce((n, p) => n + p.notes.length, 0), fb = audio.fallback, name = (pid) => song.parts.find((p) => p.id === pid).instrument;
		const why = Object.keys(fb.parts).map((pid) => `${pid}(${name(pid)}) ${Object.entries(fb.parts[pid]).map(([k, n]) => k + ' ' + n).join('・')}`).join('、');
		console.log(`   合成に替わった音符 ${fb.notes}/${all}（${Math.round(100 * fb.notes / Math.max(1, all))}%）${why ? '：' + why : ''}`);
	});
	E.Samples.keepOnly([]);  // ほかの検査に残さない
	return ok && !failed.length;
}

// ------------------------------------------------------------ コマンド
function main(argv) {
	const outAt = argv.indexOf('--out');
	const out = outAt >= 0 ? argv.splice(outAt, 2)[1] : null;
	const kindAt = argv.indexOf('--kind');
	const kind = kindAt >= 0 ? argv.splice(kindAt, 2)[1] : null;
	const meterAt = argv.indexOf('--meter');
	const meter = meterAt >= 0 ? argv.splice(meterAt, 2)[1] : undefined;
	const [cmd, ...args] = argv;
	if (cmd === 'hurry-style') {
		// 元の曲と急げ版を両方調べる。--out なら <出力>.wav（元）と <出力>_hurry.wav（急げ版）
		const song = E.generate({ style: args[0], seed: Number(args[1]), bars: 16, meter });
		const rate = args[2] === undefined ? E.Engine.HURRY_RATE.def : Number(args[2]);
		const base = out ? out.replace(/\.wav$/i, '') : null;
		const a = checkSong(`${args[0]} ${song.meter} シード${args[1]}`, song, base && base + '.wav');
		return checkSong(`急げ版×${rate} ${args[0]} ${song.meter} シード${args[1]}`, song, base && base + '_hurry.wav', rate) && a;
	}
	if (cmd === 'hurry') {
		const song = JSON.parse(fs.readFileSync(args[0], 'utf8'));
		const rate = args[1] === undefined ? E.Engine.HURRY_RATE.def : Number(args[1]);
		return checkSong(`急げ版×${rate} ${path.basename(args[0])}`, song, out, rate);
	}
	if (cmd === 'song') {
		const song = JSON.parse(fs.readFileSync(args[0], 'utf8'));
		return checkSong(path.basename(args[0]), song, out);
	}
	if (cmd === 'style') return checkSong(`${args[0]} シード${args[1]}`, songFromStyle(args[0], args[1]), out);
	if (cmd === 'importance') return checkImportance('指定の' + args.length + 'つ', args.map(readSfxFile), out);
	if (cmd === 'slow') return checkSlow(path.basename(args[0]), JSON.parse(fs.readFileSync(args[0], 'utf8')), args[1] === undefined ? undefined : Number(args[1]));
	if (cmd === 'preset') {
		const ids = args[0] === 'all' || !args[0] ? Sfx.PRESET_GROUPS.map((g) => g.id) : args[0].split(',');
		let ok = true;
		for (const id of ids) ok = checkPresets(id, out ? path.join(out, id) : null) && ok;
		return ok;
	}
	if (cmd === 'set') return checkSet(args[0], Number(args[1]), out);
	if (cmd === 'sfx') return checkSfx(path.basename(args[0]), JSON.parse(fs.readFileSync(args[0], 'utf8')), out);
	if (cmd === 'wav') return checkWav(args[0], kind);
	if (cmd === 'levels') return checkLevels(args);
	if (cmd === 'license') return require('./check_licenses.js').checkLicenses(args.find((a) => !a.startsWith('--')), args.includes('--allow-pending'));
	if (cmd === 'ref') return checkRef();
	if (cmd === 'balance') return checkBalance(args[0]);
	if (cmd === 'sample') return (args[0] === 'all' ? sampleStyles() : [args[0]]).reduce((ok, id) => checkSampleStyle(id, args[1] || 1, args[0] === 'all' ? null : out) && ok, true);
	if (cmd === 'dyn') return require('./dyn_check.js').checkDyn();
	if (cmd === 'expr') return require('./expr_check.js').checkExpr();
	if (cmd === 'change') return require('./change_check.js').checkChange();
	if (cmd === 'noise') return require('./noise_check.js').checkNoise();
	if (cmd === 'move') return require('./move_check.js').checkMove();
	if (cmd === 'pitch') return InstDemo.idsOf(args[0]).reduce((ok, id) => checkPitch(id) && ok, true);
	if (cmd === 'inst') return InstDemo.idsOf(args[0]).reduce((ok, id) => checkInstrument(id) && ok, true);
	if (cmd === 'all') {
		let ok = true;
		const part = /^(\d+)\/(\d+)$/.exec(args[0] || '');  // 分けて実行：i/n なら、n 個おきに i 番目のものだけ
		for (const t of part ? TARGETS.filter((x, k) => k % Number(part[2]) === Number(part[1]) - 1) : TARGETS) {
			if (t.type === 'style') ok = checkSong(`${t.id} シード${t.seed}`, songFromStyle(t.id, t.seed)) && ok;
			else if (t.type === 'song') {
				const song = JSON.parse(fs.readFileSync(t.file, 'utf8'));
				ok = checkSong(path.basename(t.file), song) && ok;
				if (t.sec !== undefined) ok = checkSeconds(path.basename(t.file), song, t.sec) && ok;
			}
			else if (t.type === 'hurry' && t.style) {
				const song = E.generate({ style: t.style, seed: t.seed, bars: 16, meter: t.meter });
				ok = checkSong(`急げ版×${t.rate} ${t.style} ${t.meter} シード${t.seed}`, song, null, t.rate) && ok;
			}
			else if (t.type === 'hurry') {
				const song = JSON.parse(fs.readFileSync(t.file, 'utf8'));
				ok = checkSong(`急げ版×${t.rate} ${path.basename(t.file)}`, song, null, t.rate) && ok;
			}
			else if (t.type === 'hurryStyles') ok = checkHurryStyles() && ok;
			else if (t.type === 'hurryPitch') ok = checkHurryPitch() && ok;
			else if (t.type === 'sfx') ok = checkSfx(path.basename(t.file), JSON.parse(fs.readFileSync(t.file, 'utf8'))) && ok;
			else if (t.type === 'gen') ok = checkGenerate(t.kind, t.seed, t.importance) && ok;
			else if (t.type === 'var') ok = checkVariations(t.kind, t.seed) && ok;
			else if (t.type === 'slow') {
				const data = t.set ? Sfx.generateSet(t.set, t.seed).find((x) => Sfx.normalize(x).importance === 'huge') : Sfx.generate(t.kind, t.seed, t.importance);
				ok = checkSlow(`${data.name} シード${t.seed}`, data, t.rate) && ok;
			}
			else if (t.type === 'preset') ok = checkPresets(t.id) && ok;
			else if (t.type === 'set') ok = checkSet(t.id, t.seed) && ok;
			else if (t.type === 'importance') ok = checkImportance(t.name, t.files.map(readSfxFile)) && ok;
			else if (t.type === 'sfxLegacy') for (const se of Sfx.PRESETS) ok = checkSfx(se.file + '（古い形）', se) && ok;
			else if (t.type === 'wav') ok = checkWav(t.file, t.kind) && ok;
			else if (t.type === 'license') ok = require('./check_licenses.js').checkLicenses(undefined, true) && ok;  // 開発中なので --allow-pending と同じ
			else if (t.type === 'balance') ok = checkBalance(t.part) && ok;
			else if (t.type === 'sample') ok = checkSampleStyle(t.id, t.seed) && ok;
			else if (t.type === 'ref') ok = checkRef() && ok;
			else if (t.type === 'dyn') ok = require('./dyn_check.js').checkDyn(t.part) && ok;
			else if (t.type === 'expr') ok = require('./expr_check.js').checkExpr() && ok;
			else if (t.type === 'change') ok = require('./change_check.js').checkChange() && ok;
			else if (t.type === 'noise') ok = require('./noise_check.js').checkNoise() && ok;
			else if (t.type === 'move') ok = require('./move_check.js').checkMove() && ok;
			else if (t.type === 'pitch') for (const id of InstDemo.idsOf(t.ids)) ok = checkPitch(id) && ok;
			else if (t.type === 'inst') for (const id of InstDemo.idsOf(t.ids)) ok = checkInstrument(id) && ok;
			else if (t.type === 'test') ok = require(t.file).run() && ok;
			else if (t.type === 'reverb') {
				const song = t.file ? JSON.parse(fs.readFileSync(t.file, 'utf8')) : E.generate({ style: t.style, seed: t.seed, key: 0, bars: t.bars });
				ok = checkSong('リバーブあり ' + (t.file ? path.basename(t.file) : `${t.style} シード${t.seed} ${t.bars}小節`), withRoleSends(song)) && ok;
			}
			else if (t.type === 'reverb0') ok = checkReverbZero(`${t.style} シード${t.seed} ${t.bars}小節`, E.generate({ style: t.style, seed: t.seed, key: 0, bars: t.bars })) && ok;
			else if (t.type === 'def') ok = checkSong(`${t.style} シード${t.seed} ${t.bars}小節`, E.generate({ style: t.style, seed: t.seed, key: 0, bars: t.bars })) && ok;
		}
		console.log(ok ? 'すべて OK' : 'NG があります');
		return ok;
	}
	console.log('使い方は tools/check.js の先頭のコメントを見てください');
	return false;
}

if (require.main === module) {
	let ok = false;
	try { ok = main(process.argv.slice(2)); }
	catch (e) { console.log('エラー: ' + e.message); }
	process.exitCode = ok ? 0 : 1;
}

module.exports = { readWav, measure, check, checkSfx, checkSong, checkWav, checkLevels, songFromStyle };
