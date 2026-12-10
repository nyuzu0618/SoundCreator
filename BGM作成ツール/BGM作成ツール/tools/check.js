/*
 * 確認用スクリプト（開発用。配布には入れない）  spec_detail §16
 *   node tools/check.js song <曲データ.json> [--out 出力.wav]     … 曲データを書き出して調べる（kind ごとの基準。introLoop の --out は _intro / _loop の2つ）
 *   node tools/check.js hurry <曲データ.json> [倍率] [--out 出力.wav] … 急げ版（テンポ×倍率、既定 1.25）を書き出して調べる
 *   node tools/check.js style <スタイルID> <シード> [--out 出力.wav] … スタイル＋シードで作って調べる
 *   node tools/check.js mood <雰囲気> <シード> [--out 出力.wav]       … 今の雰囲気（calm / bright / intense）で作って調べる
 *   node tools/check.js wav <ファイル.wav> [--kind loop|jingle]   … WAV を直接調べる（既定は loop）
 *   node tools/check.js levels <a.wav> <b.wav> ...               … 強さレベル別：合計の最大音量
 *   node tools/check.js all                                      … 下の TARGETS をまとめて調べる
 * 基準を外れたものがあれば終了コード 1。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const E = require('../engine.js');

const LIMIT_PEAK = 0.76;       // 最大音量の上限
const LIMIT_LEVELS_SUM = 1.0;  // 強さレベル別の合計の上限（未満）
const JINGLE_TAIL_MS = 10;     // ジングルの最後の何 ms を見るか
const JINGLE_END_MAX = 0.01;   // ジングルの最後のサンプルの上限
const SLOW_RENDER_MS = 30000;  // 書き出し時間の目安

// all で調べる対象
const BASE_WAV = path.join(__dirname, '基準_02_01.wav');
const TARGETS = [
	{ type: 'style', id: 'title', seed: 101 },
	{ type: 'style', id: 'game', seed: 101 },
	{ type: 'style', id: 'result', seed: 101 },
	{ type: 'style', id: 'title2', seed: 101 },
	{ type: 'style', id: 'game_normal', seed: 101 },
	{ type: 'style', id: 'game_hard', seed: 101 },
	{ type: 'same', id: 'title', seed: 101, wav: BASE_WAV },  // 02_01 のファイル分割・02_02 の v2 化で音が変わっていないか
	// 02_02：今の3つの雰囲気 × シード 101～103（曲データ v2）
	...['calm', 'bright', 'intense'].flatMap((mood) => [101, 102, 103].map((seed) => ({ type: 'mood', mood, seed }))),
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
];

// ------------------------------------------------------------ 曲を作る
function songFromMood(mood, seed) {
	if (!E.MOODS[mood]) throw new Error('雰囲気が違います: ' + mood + '（' + Object.keys(E.MOODS).join(', ') + '）');
	return E.generate({ mood, bpm: 120, key: 0, bars: 16, seed: Number(seed) });
}
function songFromStyle(id, seed) {
	if (typeof E.generateStyle === 'function') return E.generateStyle(id, Number(seed));  // 新しいスタイル（02_ 以降）
	const p = E.PRESETS.find((x) => x.id === id);
	if (!p) throw new Error('スタイルIDが違います: ' + id + '（' + E.PRESETS.map((x) => x.id).join(', ') + '）');
	return E.generate({ mood: p.mood, bpm: p.bpm, key: p.key, bars: p.bars, seed: Number(seed), name: p.label });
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
	const a = E.render(song), b = E.render(withRoleSends(song, 0));
	const ok = Buffer.from(E.toWav(a.left, a.right)).equals(Buffer.from(E.toWav(b.left, b.right)));
	console.log(`${ok ? 'OK' : 'NG'} ${name}: リバーブ 0 なら送り量 0 と同じ音`);
	return ok;
}

function renderSong(song, rate) {
	const t0 = Date.now();
	const r = rate === undefined ? E.render(song) : E.renderHurry(song, rate);
	return { audio: { left: r.left, right: r.right, intro: r.intro, loop: r.loop }, ms: Date.now() - t0 };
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
	if (kind === 'jingle') {
		const n = Math.min(m.length, Math.round(sr * JINGLE_TAIL_MS / 1000));
		const seg = Math.max(1, Math.floor(n / 4)), start = m.length - n;
		let prev = Infinity;
		for (let k = 0; k < 4 && n > 0; k++) {
			let mx = 0;
			for (let i = start + k * seg; i < Math.min(m.length, start + (k + 1) * seg); i++) mx = Math.max(mx, Math.abs(a.left[i]), Math.abs(a.right[i]));
			if (mx > prev + 1e-4) { errors.push(`最後の ${JINGLE_TAIL_MS}ms が小さくなっていない`); break; }
			prev = mx;
		}
		const end = Math.max(Math.abs(a.left[m.length - 1] || 0), Math.abs(a.right[m.length - 1] || 0));
		if (end > JINGLE_END_MAX) errors.push(`最後のサンプル ${end.toFixed(4)} > ${JINGLE_END_MAX}`);
	}
	if (opts.ms !== undefined && opts.ms > SLOW_RENDER_MS) console.log(`  ※書き出しに ${(opts.ms / 1000).toFixed(1)}秒（目安 ${SLOW_RENDER_MS / 1000}秒）`);
	return { m, errors };
}

function songKind(song) { return song.kind || 'loop'; }

function print(name, a, res, ms) {
	const m = res.m, sr = a.sampleRate || E.SR;
	console.log(`${res.errors.length ? 'NG' : 'OK'} ${name}: ${(m.length / sr).toFixed(2)}秒  最大音量 ${m.peak.toFixed(3)}  RMS ${m.rms.toFixed(3)}  ` +
		`つなぎ目の段差 ${m.seam.toFixed(4)}（曲中の最大 ${m.maxStep.toFixed(4)}）  NaN ${m.bad}` + (ms !== undefined ? `  書き出し ${ms}ms` : ''));
	for (const e of res.errors) console.log('   - ' + e);
	return res.errors.length === 0;
}

// rate を渡すと急げ版（E.renderHurry）で書き出す
function checkSong(name, song, out, rate) {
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
	const ok = print(name, audio, check(audio, kind, opts), ms);
	if (opts.intro) console.log(`   イントロ ${opts.intro.left.length} サンプル（${opts.introSamples} のはず）・ループ ${(opts.loop.left.length / E.SR).toFixed(2)}秒`);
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

// 同じ曲が基準の WAV と 1 サンプルも違わないか
function checkSame(id, seed, wavFile) {
	const name = `一致 ${id} シード${seed} = ${path.basename(wavFile)}`;
	if (!fs.existsSync(wavFile)) { console.log(`NG ${name}: 基準の WAV がありません`); return false; }
	const { audio } = renderSong(songFromStyle(id, seed));
	const a = Buffer.from(E.toWav(audio.left, audio.right)), b = fs.readFileSync(wavFile);
	const ok = a.equals(b);
	console.log(`${ok ? 'OK' : 'NG'} ${name}` + (ok ? '' : `（${a.length} / ${b.length} バイト）`));
	return ok;
}

function writeWav(file, a) {
	fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
	fs.writeFileSync(file, E.toWav(a.left, a.right));
}

// ------------------------------------------------------------ コマンド
function main(argv) {
	const outAt = argv.indexOf('--out');
	const out = outAt >= 0 ? argv.splice(outAt, 2)[1] : null;
	const kindAt = argv.indexOf('--kind');
	const kind = kindAt >= 0 ? argv.splice(kindAt, 2)[1] : null;
	const [cmd, ...args] = argv;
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
	if (cmd === 'mood') return checkSong(`${args[0]} シード${args[1]}`, songFromMood(args[0], args[1]), out);
	if (cmd === 'wav') return checkWav(args[0], kind);
	if (cmd === 'levels') return checkLevels(args);
	if (cmd === 'all') {
		let ok = true;
		for (const t of TARGETS) {
			if (t.type === 'style') ok = checkSong(`${t.id} シード${t.seed}`, songFromStyle(t.id, t.seed)) && ok;
			else if (t.type === 'mood') ok = checkSong(`${t.mood} シード${t.seed}`, songFromMood(t.mood, t.seed)) && ok;
			else if (t.type === 'song') {
				const song = JSON.parse(fs.readFileSync(t.file, 'utf8'));
				ok = checkSong(path.basename(t.file), song) && ok;
				if (t.sec !== undefined) ok = checkSeconds(path.basename(t.file), song, t.sec) && ok;
			}
			else if (t.type === 'hurry') {
				const song = JSON.parse(fs.readFileSync(t.file, 'utf8'));
				ok = checkSong(`急げ版×${t.rate} ${path.basename(t.file)}`, song, null, t.rate) && ok;
			}
			else if (t.type === 'wav') ok = checkWav(t.file, t.kind) && ok;
			else if (t.type === 'same') ok = checkSame(t.id, t.seed, t.wav) && ok;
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

module.exports = { readWav, measure, check, checkSong, checkWav, checkLevels, checkSame, songFromStyle };
