/*
 * 楽器の試聴用 WAV を書き出す（開発用。配布には入れない）  spec_detail §9
 *   node tools/instrument_demo.js <楽器ID[,楽器ID…]|acoustic|all> [--out フォルダ]
 *     … 1楽器につき1つの WAV（<楽器ID>.wav）：音階（音域の中ほどから1オクターブ上がって下がる）→ 和音（ド・ミ・ソ、ラ・ド・ミ）→ 短いフレーズ（強さを変える）
 *     既定の出力先はリポジトリの 試聴/04_楽器/
 * check.js からも demo(id) を使う（書き出さずに音だけ作る）。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const E = require('../engine.js');
const I = E.Instruments;

const SR = I.SR;
const BPM = 100;
const STEP = 60 / BPM / 4;  // 16分音符の秒数
const VOLUME = 0.35;         // パートの音量（和音でも割れないよう控えめ）
const TAIL_SEC = 2.5;        // 最後の余韻
const DEFAULT_OUT = path.join(__dirname, '..', '..', '..', '試聴', '04_楽器');

// 楽器の音域の中ほどの C（ド）
function baseC(def) {
	const mid = (def.range[0] + def.range[1]) / 2;
	return Math.max(def.range[0], Math.round((mid - 6) / 12) * 12);
}

// [開始ステップ, 長さステップ, MIDI, 強さ] の並び
function score(def) {
	const c = baseC(def);
	const major = [0, 2, 4, 5, 7, 9, 11, 12];
	const notes = [];
	let s = 0;
	for (const k of major) { notes.push([s, 2, c + k, 0.8]); s += 2; }
	for (const k of major.slice(0, -1).reverse()) { notes.push([s, 2, c + k, 0.8]); s += 2; }
	s += 4;
	for (const chord of [[0, 4, 7], [-3, 0, 4], [5, 9, 12], [7, 11, 14]]) {
		for (const k of chord) notes.push([s, 8, c + k, 0.75]);
		s += 10;
	}
	s += 4;
	// フレーズ：強さを変える（弱い→強い）
	const phrase = [[0, 1, 4, 0.5], [1, 1, 7, 0.6], [2, 2, 12, 0.9], [4, 1, 11, 0.6], [5, 1, 9, 0.5], [6, 2, 7, 0.7],
		[8, 1, 4, 0.4], [9, 1, 5, 0.5], [10, 2, 7, 0.8], [12, 4, 0, 1.0]];
	for (const [o, l, k, v] of phrase) notes.push([s + o * 2, l * 2, c + k, v]);
	s += 32;
	return { notes, steps: s };
}

// 書き出さずに音だけ作る。戻り値 { left, right }
function demo(id) {
	const def = I.getInstrument(id);
	if (!def) throw new Error('楽器IDが違います: ' + id + '（' + I.INSTRUMENTS.map((d) => d.id).join(', ') + '）');
	const { notes, steps } = score(def);
	const N = Math.round((steps * STEP + TAIL_SEC) * SR);
	const left = new Float32Array(N), right = new Float32Array(N);
	const out = { L: left, R: right, gain: VOLUME, pan: 0 };
	for (const [s, l, midi, v] of notes) {
		const start = Math.round(s * STEP * SR);
		I.renderNote(out, start, Math.round(l * STEP * SR * 0.92), midi, v, id, null);
	}
	// 回り込みはないが、最後に 10ms で 0 にする
	const fade = Math.round(SR * 0.01);
	for (let i = 0; i < fade; i++) { const g = i / fade; left[N - 1 - i] *= g; right[N - 1 - i] *= g; }
	return { left, right };
}

function idsOf(arg) {
	if (!arg || arg === 'all') return I.INSTRUMENTS.filter((d) => d.category !== 'drum').map((d) => d.id);
	if (arg === 'acoustic' || arg === 'chip') return I.INSTRUMENTS.filter((d) => d.category === arg).map((d) => d.id);
	return arg.split(',');
}

function main(argv) {
	const outAt = argv.indexOf('--out');
	const outDir = outAt >= 0 ? argv.splice(outAt, 2)[1] : DEFAULT_OUT;
	fs.mkdirSync(outDir, { recursive: true });
	for (const id of idsOf(argv[0])) {
		const a = demo(id);
		const file = path.join(outDir, id + '.wav');
		fs.writeFileSync(file, E.toWav(a.left, a.right));
		let peak = 0;
		for (let i = 0; i < a.left.length; i++) peak = Math.max(peak, Math.abs(a.left[i]), Math.abs(a.right[i]));
		console.log(`${id}（${I.getInstrument(id).label}）: ${(a.left.length / SR).toFixed(1)}秒  最大音量 ${peak.toFixed(3)} → ${file}`);
	}
	return true;
}

if (require.main === module) {
	let ok = false;
	try { ok = main(process.argv.slice(2)); }
	catch (e) { console.log('エラー: ' + e.message); }
	process.exitCode = ok ? 0 : 1;
}

module.exports = { demo, idsOf };
