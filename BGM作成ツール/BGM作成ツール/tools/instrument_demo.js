/*
 * 楽器の試聴用 WAV を書き出す（開発用。配布には入れない）  spec_detail §9
 *   node tools/instrument_demo.js <楽器ID[,楽器ID…]|acoustic|all> [--out フォルダ]
 *   node tools/instrument_demo.js compare [--out フォルダ]  … 聞き比べ：全楽器で同じ4小節（和音つき）。既定の出力先は 試聴/04_楽器/聞き比べ/（NN_<楽器ID>.wav）
 *   node tools/instrument_demo.js song [--out フォルダ]     … basic_bright（シード 102）を元の音色・生楽器風A・B で書き出す（同じフォルダ）
 *   node tools/instrument_demo.js compare04b [--out フォルダ] … 04b で足した楽器の聞き比べ（試聴/04b_楽器の拡張/聞き比べ/一覧_NN_<楽器ID>.wav）
 *   node tools/instrument_demo.js song04b [--out フォルダ]    … RPG の町・戦闘、ホラー探索を元の音色と 04b の楽器で（試聴/04b_楽器の拡張/曲/）
 *   node tools/instrument_demo.js song04c [--out フォルダ]    … 表情 0・0.5・1 の曲（basic_bright、RPG の町・戦闘、ホラー探索、ミステリー推理）（試聴/04c_表情/）
 *   node tools/instrument_demo.js inst04d [--out フォルダ]    … サンプル音源の試聴：対応表の全楽器・奏法・ドラムキットを合成とサンプルの組で（試聴/04d_サンプル音源/楽器/）
 *   node tools/instrument_demo.js song04d [i/n] [--out フォルダ] … 全場面のスタイルを、同じシードの合成とサンプルの組で（試聴/04d_サンプル音源/曲/ と ジングル/）。i/n は分けて実行するとき
 *   node tools/instrument_demo.js <キットID[,キットID…]|drums> [--out フォルダ]
 *     … ドラム：1キットにつき1つの WAV（<キットID>.wav）：0～13 番を DRUM_STEP 秒おきに順に鳴らす。既定の出力先は 試聴/04_楽器/ドラム/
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
const DRUM_OUT = path.join(DEFAULT_OUT, 'ドラム');
const DRUM_STEP = 0.7;   // ドラムの音と音の間（秒）
const DRUM_VOLUME = 0.6; // ドラムのパートの音量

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
	if (def.category === 'drum') return drumDemo(id);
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

// ドラム：キット内の 0～13 番を順に鳴らす（強さ 0.9）
function drumDemo(kitId) {
	const names = I.kitNames(kitId);
	const N = Math.round((names.length * DRUM_STEP + TAIL_SEC) * SR);
	const left = new Float32Array(N), right = new Float32Array(N);
	const out = { L: left, R: right, gain: DRUM_VOLUME, pan: 0 };
	for (let k = 0; k < names.length; k++) I.renderDrum(out, Math.round(k * DRUM_STEP * SR), kitId, k, 0.9);
	return { left, right };
}

function idsOf(arg) {
	if (arg === 'drums') return I.KIT_IDS.slice();
	if (!arg || arg === 'all') return I.INSTRUMENTS.filter((d) => d.category !== 'drum').map((d) => d.id);
	if (arg === 'acoustic' || arg === 'chip') return I.INSTRUMENTS.filter((d) => d.category === arg).map((d) => d.id);
	return arg.split(',');
}

// ------------------------------------------------------------ 聞き比べ（04_06）
// すべての楽器で同じフレーズ：4小節（C・Am・F・G の和音を1小節ずつ＋上のメロディ）。どの音もどの楽器の音域に近い C4～B5
const COMPARE_CHORDS = [[60, 64, 67], [60, 64, 69], [60, 65, 69], [62, 67, 71]];
const COMPARE_MELODY = [[0, 4, 72, 0.8], [4, 2, 76, 0.7], [6, 2, 79, 0.8], [8, 8, 76, 0.75],
	[16, 4, 76, 0.8], [20, 2, 72, 0.6], [22, 2, 69, 0.7], [24, 8, 72, 0.75],
	[32, 4, 77, 0.8], [36, 2, 76, 0.6], [38, 2, 74, 0.7], [40, 8, 72, 0.8],
	[48, 4, 74, 0.7], [52, 4, 79, 0.9], [56, 8, 79, 0.85]];
const COMPARE_OUT = path.join(DEFAULT_OUT, '聞き比べ');

function compareDemo(id) {
	const steps = 64;
	const N = Math.round((steps * STEP + TAIL_SEC) * SR);
	const left = new Float32Array(N), right = new Float32Array(N);
	const out = { L: left, R: right, gain: VOLUME, pan: 0 };
	const at = (s) => Math.round(s * STEP * SR);
	COMPARE_CHORDS.forEach((chord, k) => { for (const m of chord) I.renderNote(out, at(k * 16), Math.round(15 * STEP * SR * 0.92), m, 0.55, id, null); });
	for (const [s, l, m, v] of COMPARE_MELODY) I.renderNote(out, at(s), Math.round(l * STEP * SR * 0.92), m, v, id, null);
	const fade = Math.round(SR * 0.01);
	for (let i = 0; i < fade; i++) { const g = i / fade; left[N - 1 - i] *= g; right[N - 1 - i] *= g; }
	return { left, right };
}

// basic_bright（シード 102）を、音色を生楽器風に差し替えて書き出す。元の音色の版も並べて書き出す
const SONG_STYLE = 'basic_bright', SONG_SEED = 102;
const SONG_SETS = {
	'元の音色': null,
	'生楽器風A': { melody: 'flute', chord: 'pianolike', bass: 'pizzicato', drums: 'kit_standard' },
	'生楽器風B': { melody: 'brass', chord: 'strings', bass: 'guitar', drums: 'kit_orchestral' },
};

// ------------------------------------------------------------ 区分04b の楽器の試聴（04b_07）
//   node tools/instrument_demo.js compare04b [--out フォルダ] … 04b で足した楽器すべてで聞き比べと同じフレーズ（音域に合わせてオクターブを移す）。
//                                                              既定の出力先は 試聴/04b_楽器の拡張/聞き比べ/（一覧_NN_<楽器ID>.wav）
//   node tools/instrument_demo.js song04b [--out フォルダ]    … RPG の町・戦闘、ホラー探索を、元の音色と 04b の楽器に差し替えた版で（既定 試聴/04b_楽器の拡張/曲/）
const OUT_04B = path.join(__dirname, '..', '..', '..', '試聴', '04b_楽器の拡張');
const NEW_04B = ['glockenspiel', 'xylophone', 'celesta', 'musicbox', 'marimba2',  // 04b_01 鍵盤打楽器
	'oboe', 'bassoon', 'sax', 'horn', 'trombone', 'tuba', 'ocarina', 'recorder', 'panflute',  // 04b_02 管
	'acousticbass', 'electricbass', 'synthbass', 'violin', 'cello', 'koto', 'shamisen', 'banjo',  // 04b_03 低音・弦・和楽器
	'organ2', 'piano2', 'choir2', 'timpani'];  // 04b_05 作り込み
// 聞き比べのフレーズ（真ん中 MIDI 70 あたり）を楽器の音域の真ん中へ、オクターブ単位で移す
function shiftFor(def) { return Math.round(((def.range[0] + def.range[1]) / 2 - 70) / 12) * 12; }
function compareShifted(id) {
	const sh = shiftFor(I.getInstrument(id));
	const steps = 64;
	const N = Math.round((steps * STEP + TAIL_SEC) * SR);
	const left = new Float32Array(N), right = new Float32Array(N);
	const out = { L: left, R: right, gain: VOLUME, pan: 0 };
	const at = (s) => Math.round(s * STEP * SR);
	COMPARE_CHORDS.forEach((chord, k) => { for (const m of chord) I.renderNote(out, at(k * 16), Math.round(15 * STEP * SR * 0.92), m + sh, 0.55, id, null); });
	for (const [s, l, m, v] of COMPARE_MELODY) I.renderNote(out, at(s), Math.round(l * STEP * SR * 0.92), m + sh, v, id, null);
	const fade = Math.round(SR * 0.01);
	for (let i = 0; i < fade; i++) { const g = i / fade; left[N - 1 - i] *= g; right[N - 1 - i] *= g; }
	return { left, right, shift: sh };
}
// 差し替える楽器（パートの順番ごと。null は元のまま）。params は差し替えた楽器のパラメータ（元の params に重ねる）
const SONGS_04B = [
	{ style: 'rpg_town', seed: 1, set: [{ i: 'oboe' }, { i: 'celesta' }, { i: 'piano2' }, { i: 'acousticbass' }, null] },
	{ style: 'rpg_battle', seed: 1, set: [{ i: 'horn' }, { i: 'violin', p: { human: 0.4 } }, { i: 'organ2' }, { i: 'electricbass' }, null, null] },
	{ style: 'hor_explore', seed: 1, set: [{ i: 'piano2' }, { i: 'musicbox' }, { i: 'choir2', p: { vowel: 'u' } }, { i: 'cello', p: { artic: 'tremolo' } }] },
];

// 区分04c のまとめ：同じ曲（音符の高さと位置は同じ）を、表情の強さだけ変えて聞き比べる
const SONGS_04C = [['basic_bright', 102], ['rpg_town', 1], ['rpg_battle', 1], ['hor_explore', 1], ['mys_deduce', 1]];
const OUT_04C = path.join(__dirname, '..', '..', '..', '試聴', '04c_表情');

// ------------------------------------------------------------ 区分04d のサンプル音源の試聴（04d_10）
const OUT_04D = path.join(__dirname, '..', '..', '..', '試聴', '04d_サンプル音源');
const VELS_04D = [0.35, 0.95];   // 弱・強。録音の弱い層（〜80/127）と強い層（81/127〜）に1つずつ
const LONG_04D = { vel: 0.7, sec: 3 };  // のばす音（つなぎ目を聞く）の強さと長さ
const EXPRESSION_04D = 0.5;      // スタイルで作る曲の既定の表情の強さ
const SONG_SEED_04D = 1;
const DRUM_VOLUME_04D = 0.4;     // 録音のドラムは打つ瞬間が大きいので、割れないように合成とそろえて下げる
const VOLUME_04D = { kalimba: 0.2 };  // 同じ理由で下げる音源（ほかは VOLUME）
// 対応表に無く、画面で選んだときだけ鳴る音源（合成の組は無い）。[音源ID, 合成に替わるときの楽器ID]
const EXTRA_04D = [['guitar_distortion', 'saw'], ['guitar_steel', 'guitar'], ['guitar_clean', 'guitar'], ['piccolo', 'flute'], ['harpsichord', 'pianolike'],
	['harmonica', 'clarinet'], ['kalimba', 'marimba'], ['dan_tranh', 'koto']];

// 試聴する組：{ name, inst, artic, sampleId } とドラムの { name, kit }
function items04d() {
	const S = E.Samples, list = [];
	for (const inst of Object.keys(S.SAMPLE_MAP)) {
		list.push({ name: inst, inst });
		for (const artic of Object.keys(S.ARTIC_MAP[inst] || {})) list.push({ name: inst + '_' + artic, inst, artic });
	}
	for (const kit of Object.keys(S.DRUM_MAP)) list.push({ name: kit, kit });
	for (const [sampleId, inst] of EXTRA_04D) list.push({ name: '画面で選ぶ_' + sampleId, inst, sampleId });
	return list;
}
const map04d = (x) => (x.sampleId ? x.sampleId : (x.artic && E.Samples.ARTIC_MAP[x.inst][x.artic]) || E.Samples.SAMPLE_MAP[x.inst]);
// 組で使う音源ID（奏法の表に無い高さは、ふつうの音源を使う）
function ids04d(x) {
	const S = E.Samples;
	if (x.kit) return [...new Set(I.kitNames(x.kit).map((n, k) => S.resolveDrum(x.kit, k)))];
	const of = (m) => (Array.isArray(m) ? m.map((r) => r[1]) : [m]);
	return [...new Set([...of(map04d(x)), ...(x.sampleId ? [] : of(S.SAMPLE_MAP[x.inst]))].filter(Boolean))];
}
// 鳴らす音 [秒, 長さ, 高さ（ドラムは番号）, 強さ] の並び。合成とサンプルで同じ。音源を読み込んだあとに呼ぶ
//   楽器：録音で鳴らせる音域の全部をドレミで下から上へ、弱 → 強。のばす楽器は最後に低・中・高の長い音　ドラム：全番号を弱 → 強
function score04d(x) {
	const notes = [];
	let t = 0;
	if (x.kit) {
		for (const v of VELS_04D) { I.kitNames(x.kit).forEach((n, k) => { notes.push([t, 0, k, v]); t += DRUM_STEP; }); t += 1; }
		return { notes, sec: t };
	}
	const S = E.Samples, r = x.sampleId ? S.getInstrument(x.sampleId).range : I.getInstrument(x.inst).range, pitches = [];
	for (let m = r[0]; m <= r[1]; m++) {
		if ([0, 2, 4, 5, 7, 9, 11].includes(m % 12) && S.find(x.inst, m, 0.7, 0, x.artic, x.sampleId).zone) pitches.push(m);
	}
	const sustain = !x.artic && ids04d(x).some((id) => S.getInstrument(id).kind === 'sustain') || x.artic === 'tremolo';
	const step = sustain ? 0.45 : 0.3;
	for (const v of VELS_04D) { for (const m of pitches) { notes.push([t, step * 0.92, m, v]); t += step; } t += 1; }
	if (sustain) for (const k of [0.15, 0.5, 0.85]) { notes.push([t, LONG_04D.sec, pitches[Math.round(k * (pitches.length - 1))], LONG_04D.vel]); t += LONG_04D.sec + 0.6; }
	return { notes, sec: t };
}
function demo04d(x, sample) {
	const { notes, sec } = score04d(x), N = Math.round((sec + TAIL_SEC) * SR);
	const left = new Float32Array(N), right = new Float32Array(N), fallback = {};
	const out = { L: left, R: right, gain: x.kit ? DRUM_VOLUME_04D : VOLUME_04D[x.sampleId] || VOLUME, pan: 0, expression: EXPRESSION_04D, fallback, samples: sample ? E.Samples : null, sampleId: x.sampleId };
	for (const [t, d, p, v] of notes) {
		if (x.kit) I.renderDrum(out, Math.round(t * SR), x.kit, p, v);
		else I.renderNote(out, Math.round(t * SR), Math.round(d * SR), p, v, x.inst, { artic: x.artic, expression: EXPRESSION_04D });
	}
	const fade = Math.round(SR * 0.01);
	for (let i = 0; i < fade; i++) { const g = i / fade; left[N - 1 - i] *= g; right[N - 1 - i] *= g; }
	return { left, right, notes, fallback };
}
function loadOrStop(ids) {
	const failed = E.Samples.loadWav(ids);
	if (failed.length) throw new Error('音源の WAV を読めません：' + failed.map((f) => f.id + '（' + f.reason + '）').join('、'));
}
function writeInst04d(outDir) {
	items04d().forEach((x, k) => {
		const ids = ids04d(x), base = path.join(outDir, String(k + 1).padStart(2, '0') + '_' + x.name);
		E.Samples.keepOnly(ids);
		loadOrStop(ids);
		for (const sample of x.sampleId ? [true] : [false, true]) {
			const a = demo04d(x, sample), used = [...new Set(a.notes.map((n) => (x.kit ? E.Samples.resolveDrum(x.kit, n[2]) : E.Samples.resolve(x.inst, n[2], x.artic, x.sampleId))))], fell = Object.values(a.fallback).reduce((n, c) => n + c, 0);
			writeWav(base + (sample ? '_サンプル.wav' : '_合成.wav'), a, `${x.name}（${used.join('・')}、${a.notes.length}音${fell ? '、合成に替わった音 ' + fell : ''}）`);
		}
	});
}
// part は "i/n"（分けて実行）
function writeSongs04d(part, outArg) {
	const m = /^(\d+)\/(\d+)$/.exec(part || ''), styles = E.STYLES.filter((d) => d.palettes && d.palettes.acoustic);
	for (const d of m ? styles.filter((x, k) => k % Number(m[2]) === Number(m[1]) - 1) : styles) {
		const song = E.generate({ style: d.id, seed: SONG_SEED_04D, bars: 16, palette: 'acoustic' });
		for (const sound of ['synth', 'sample']) {
			song.sound = sound;
			if (sound === 'sample') { E.Samples.keepOnly(E.Samples.neededFor(song)); loadOrStop(E.Samples.neededFor(song)); }
			const r = E.render(song), name = sound === 'sample' ? 'サンプル' : '合成';
			const base = path.join(outArg || path.join(OUT_04D, d.kind === 'jingle' ? 'ジングル' : '曲'), `${d.id}_s${SONG_SEED_04D}_${name}`);
			const all = song.parts.reduce((n, p) => n + p.notes.length, 0), fell = sound === 'sample' ? r.fallback.notes : 0;
			const label = `${d.id} ${name}${fell ? `（合成に替わった音符 ${fell}/${all}）` : ''}`;
			if (r.intro) {  // イントロ付きループは2つ
				if (r.intro.left.length) writeWav(base + '_intro.wav', r.intro, label + ' イントロ');
				writeWav(base + '_loop.wav', r.loop, label + ' ループ');
			}
			else writeWav(base + '.wav', r, label);
		}
	}
}

function writeWav(file, a, label) {
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(file, E.toWav(a.left, a.right));
	let peak = 0;
	for (let i = 0; i < a.left.length; i++) peak = Math.max(peak, Math.abs(a.left[i]), Math.abs(a.right[i]));
	console.log(`${label}: ${(a.left.length / SR).toFixed(1)}秒  最大音量 ${peak.toFixed(3)} → ${file}`);
}

function main(argv) {
	const outAt = argv.indexOf('--out');
	const outArg = outAt >= 0 ? argv.splice(outAt, 2)[1] : null;
	if (argv[0] === 'compare') {
		// 01_square.wav … の順（チップ系 → 生楽器風）
		idsOf('all').forEach((id, k) => writeWav(path.join(outArg || COMPARE_OUT, String(k + 1).padStart(2, '0') + '_' + id + '.wav'), compareDemo(id), `${id}（${I.getInstrument(id).label}）`));
		return true;
	}
	if (argv[0] === 'compare04b') {
		NEW_04B.forEach((id, k) => {
			const a = compareShifted(id);
			writeWav(path.join(outArg || path.join(OUT_04B, '聞き比べ'), '一覧_' + String(k + 1).padStart(2, '0') + '_' + id + '.wav'), a,
				`${id}（${I.getInstrument(id).label}${a.shift ? `、${a.shift > 0 ? '+' : ''}${a.shift / 12}オクターブ` : ''}）`);
		});
		return true;
	}
	if (argv[0] === 'song04b') {
		for (const { style, seed, set } of SONGS_04B) {
			for (const swap of [false, true]) {
				const song = E.generate({ style, seed });
				if (swap) song.parts.forEach((p, k) => { const s = set[k]; if (s) { p.instrument = s.i; if (s.p) p.params = Object.assign({}, p.params, s.p); } });
				writeWav(path.join(outArg || path.join(OUT_04B, '曲'), `${style}_${swap ? '04b楽器' : '元の音色'}.wav`), E.render(song),
					`${style} ${swap ? '04b楽器' : '元の音色'}（${song.parts.map((p) => p.role + '=' + p.instrument).join(' ')}）`);
			}
		}
		return true;
	}
	if (argv[0] === 'song04c') {
		for (const [style, seed] of SONGS_04C) for (const expression of [0, 0.5, 1]) {
			const song = E.generate({ style, seed, bars: 16, expression });
			writeWav(path.join(outArg || OUT_04C, `${style}_表情${String(expression).replace('.', '')}.wav`), E.render(song), `${style} 表情 ${expression}（${song.parts.map((p) => p.role + '=' + p.instrument).join(' ')}）`);
		}
		return true;
	}
	if (argv[0] === 'inst04d') { writeInst04d(outArg || path.join(OUT_04D, '楽器')); return true; }
	if (argv[0] === 'song04d') { writeSongs04d(argv[1], outArg); return true; }
	if (argv[0] === 'song') {
		for (const [name, set] of Object.entries(SONG_SETS)) {
			const song = E.generate({ style: SONG_STYLE, seed: SONG_SEED });
			if (set) for (const p of song.parts) if (set[p.role]) p.instrument = set[p.role];
			const r = E.render(song);
			writeWav(path.join(outArg || COMPARE_OUT, `${SONG_STYLE}_${name}.wav`), r, `${SONG_STYLE} ${name}（${song.parts.map((p) => p.role + '=' + p.instrument).join(' ')}）`);
		}
		return true;
	}
	for (const id of idsOf(argv[0])) {
		const def = I.getInstrument(id);
		const outDir = outArg || (def && def.category === 'drum' ? DRUM_OUT : DEFAULT_OUT);
		fs.mkdirSync(outDir, { recursive: true });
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

module.exports = { demo, drumDemo, compareDemo, idsOf, compareShifted, NEW_04B };
