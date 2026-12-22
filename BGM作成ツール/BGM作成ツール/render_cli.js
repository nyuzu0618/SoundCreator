/*
 * BGM作成ツール コマンド版（開発用。Node.js が必要）
 *   node render_cli.js generate <スタイルID> <シード> <ファイル名> <曲データの保存先フォルダ> <WAVの保存先フォルダ> [bright]
 *       ファイル名は拡張子なし（<ファイル名>.json と <ファイル名>.wav を書き出す）。16小節、調・テンポはシードで決まる
 *       bright を付けると「明るめ」で作る（スタイルに明るめの設定があるときだけ。テンポも少し速くなる）
 *       例）node render_cli.js generate basic_calm 101 bgm_title 曲データ ..\TypingGame\Assets\Sound
 *   node render_cli.js render <曲データ.json> <出力.wav>   … 曲データは v2 の形（version 1 は読み込めない）
 *       kind が introLoop なら <出力>_intro.wav と <出力>_loop.wav の2つを書き出す（jingle は余韻が消えるまで）
 *   generate・render（hurry も）に --sound sample を付けると、録音した生楽器の音（音源/wav/ の WAV）で鳴らす。--sound synth なら合成。
 *       generate の曲データにも sound が入る。省くと曲データの sound のまま。WAV が無い音源・音域の外は合成で鳴らし、その数を表示する
 *       例）node render_cli.js render 曲.json 曲_sample.wav --sound sample
 *   node render_cli.js hurry <曲データ.json> <出力.wav> [倍率]  … 急げ版（テンポ×倍率。1.1～1.5、既定 1.25）
 *   node render_cli.js se <種類|all> <シード> <WAVの保存先フォルダ> [重要度] [変化版の数] [--json]
 *       効果音のおまかせ生成（sfx.js の generate）。種類は jump coin shot explosion powerup hurt select decide cancel error
 *       slash heartbeat footstep creak wind chain。all で全種類。シードは 101 / 101-103 / 101,105 の形（複数ならシードごとのフォルダに）
 *       重要度は small / medium / large / huge / -（- か省略で種類ごとの既定）。変化版の数は 1〜8（既定 1。複数なら se_<名前>_1〜）
 *       --json を付けると効果音データ（.json）も同じフォルダに書き出す
 *       重要度 huge（特大）の効果音は、スロー版 se_<名前>_slow.wav も書き出す（--slow <倍率> で速さ。0.5〜0.8、既定 0.6。se-set も同じ）
 *       例）node render_cli.js se all 101-103 ..\..\試聴\03_効果音\おまかせ
 *   node render_cli.js se-set <セット|all> <シード> <WAVの保存先フォルダ> [--json]
 *       セット生成（sfx.js の generateSet）。セットは hit（打撃） damage（被弾） spell（呪文） defeat（撃破）。all で4つ全部
 *       ファイル名は se_<セット>_<中身>.wav。セットごとに続けて聞ける 通し_<セット>.wav（間に 0.5 秒の無音）も書き出す
 *       シードの書き方は se と同じ（複数ならシードごとのフォルダに）
 *       例）node render_cli.js se-set all 101-103 ..\..\試聴\03_効果音\セット
 *   node render_cli.js se-legacy <WAVの保存先フォルダ>  … 今の画面の古い効果音9つを書き出す
 * 書き出した音の長さ・最大音量・ループのつなぎ目の段差を表示する。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const E = require('./engine.js');
const Sfx = require('./sfx.js');

function stats(name, r) {
	const L = r.left.length;
	let peak = 0, sum = 0, maxStep = 0;
	for (let i = 0; i < L; i++) {
		const v = r.left[i];
		if (!Number.isFinite(v) || !Number.isFinite(r.right[i])) throw new Error(name + ': 数値でない値があります');
		peak = Math.max(peak, Math.abs(v), Math.abs(r.right[i]));
		sum += v * v;
		if (i > 0) maxStep = Math.max(maxStep, Math.abs(v - r.left[i - 1]));
	}
	const seam = Math.max(Math.abs(r.left[0] - r.left[L - 1]), Math.abs(r.right[0] - r.right[L - 1]));
	console.log(`${name}: ${(L / E.SR).toFixed(1)}秒  最大音量 ${peak.toFixed(3)}  平均音量(RMS) ${Math.sqrt(sum / L).toFixed(3)}  ` +
		`つなぎ目の段差 ${seam.toFixed(4)}（曲中の最大の段差 ${maxStep.toFixed(4)}）`);
	return { peak, seam, maxStep };
}

function writeWav(file, r) {
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(file, E.toWav(r.left, r.right));
}

// 曲で使うサンプル音源を読んでおく。読めないものは知らせて、合成で鳴らす
function loadSamples(song) {
	const failed = E.Samples.loadWav(E.Samples.neededFor(song));
	if (failed.length) {
		console.log(`音源の WAV を読めないので、合成で鳴らします：${failed.map((f) => f.id).join(', ')}`);
		console.log(`  理由：${failed[0].reason}`);
	}
}
// サンプルのはずが合成で鳴らした音符の数
const REASONS = { noMap: '対応する音源なし', notReady: '音源を読めない', range: '音域の外' };
function showFallback(song, r) {
	if (!r.fallback.notes) return;
	console.log(`合成に替えた音符 ${r.fallback.notes}：` + song.parts.filter((p) => r.fallback.parts[p.id])
		.map((p) => `${p.name} ${Object.entries(r.fallback.parts[p.id]).map(([why, n]) => `${n}（${REASONS[why]}）`).join('・')}`).join(' / '));
}

const [cmd, ...args] = process.argv.slice(2);
const soundAt = args.indexOf('--sound');
const soundOpt = soundAt >= 0 ? args.splice(soundAt, 2)[1] : undefined;
if (soundAt >= 0 && !E.Engine.SOUNDS.includes(soundOpt)) throw new Error('--sound は ' + E.Engine.SOUNDS.join(' / ') + ' です');
if (cmd === 'generate') {
	const [id, seed, file, songDir, wavDir, opt] = args;
	const bright = opt === 'bright';
	const st = E.getStyle(id);
	if (!st) throw new Error('スタイルIDが違います: ' + E.STYLES.map((x) => x.id).join(', '));
	if (!file || !songDir || !wavDir) throw new Error('使い方：generate <スタイルID> <シード> <ファイル名> <曲データの保存先> <WAVの保存先> [bright]');
	const song = E.generate({ style: id, seed: Number(seed), bars: 16, bright, name: st.label + (bright && st.bright ? '（明るめ）' : '') });
	if (soundOpt) song.sound = soundOpt;
	fs.mkdirSync(songDir, { recursive: true });
	fs.writeFileSync(path.join(songDir, file + '.json'), JSON.stringify(song, null, 1));
	loadSamples(song);
	const r = E.render(song);
	stats(file, r);
	showFallback(song, r);
	writeWav(path.join(wavDir, file + '.wav'), r);
}
else if (cmd === 'render' || cmd === 'hurry') {
	const [songFile, out, rate] = args;
	const raw = JSON.parse(fs.readFileSync(songFile, 'utf8'));
	const errs = E.validateSong(raw);
	if (errs.length) throw new Error(path.basename(songFile) + ' を読み込めません：' + errs.join(' / '));
	const song = E.normalizeSong(raw);
	if (soundOpt) song.sound = soundOpt;
	loadSamples(song);
	const r = cmd === 'hurry' ? E.renderHurry(song, rate === undefined ? undefined : Number(rate)) : E.render(song);
	const name = path.basename(songFile) + (cmd === 'hurry' ? '（急げ版）' : '');
	if (song.kind === 'introLoop' && r.intro) {
		// イントロ付きループは2ファイル（spec_detail §12）。イントロが 0 小節なら _intro は書き出さない
		const base = out.replace(/\.wav$/i, '');
		if (r.intro.left.length) { writeWav(base + '_intro.wav', r.intro); console.log(name + ' イントロ: ' + (r.intro.left.length / E.SR).toFixed(2) + '秒'); }
		stats(name + ' ループ', r.loop);
		writeWav(base + '_loop.wav', r.loop);
	}
	else {
		stats(name, r);
		writeWav(out, r);
	}
	showFallback(song, r);
}
function parseSeeds(seedArg) {
	const seeds = [];
	for (const part of String(seedArg).split(',')) {
		const m = part.match(/^(\d+)-(\d+)$/);
		if (m) for (let x = Number(m[1]); x <= Number(m[2]); x++) seeds.push(x);
		else if (/^\d+$/.test(part)) seeds.push(Number(part));
		else throw new Error('シードの書き方がちがいます：' + part);
	}
	return seeds;
}

function peakOf(a) {
	let peak = 0;
	for (let i = 0; i < a.left.length; i++) peak = Math.max(peak, Math.abs(a.left[i]));
	return peak;
}

const jsonAt = args.indexOf('--json');
const withJson = jsonAt >= 0;
if (withJson) args.splice(jsonAt, 1);
const slowAt = args.indexOf('--slow');
const slowRate = slowAt >= 0 ? Number(args.splice(slowAt, 2)[1]) : undefined;
if (slowRate !== undefined && !(slowRate >= Sfx.SLOW_RATE.min && slowRate <= Sfx.SLOW_RATE.max)) throw new Error(`スロー版の倍率は ${Sfx.SLOW_RATE.min}〜${Sfx.SLOW_RATE.max}`);

// 効果音を書き出す（特大ならスロー版も）。書き出した音（スロー版でないもの）を返す
function writeSfx(dir, d, seed) {
	let main = null;
	for (const f of Sfx.exportFiles(d, slowRate)) {
		const a = f.render();
		if (!f.slow) main = a;
		writeWav(path.join(dir, f.file), a);
		console.log(`シード${seed} ${f.file}: ${(a.left.length / E.SR * 1000).toFixed(0)}ms（直前の間 ${d.preGap}ms）  重要度 ${d.importance}  層 ${d.layers.length}  最大音量 ${peakOf(a).toFixed(3)}`);
	}
	if (withJson) fs.writeFileSync(path.join(dir, d.name + '.json'), JSON.stringify(d, null, 1));
	return main;
}

if (cmd === 'se') {
	const [kindArg, seedArg, wavDir, impArg, countArg] = args;
	if (!kindArg || !seedArg || !wavDir) throw new Error('使い方：se <種類|all> <シード> <WAVの保存先フォルダ> [重要度] [変化版の数] [--json]');
	const kinds = kindArg === 'all' ? Object.keys(Sfx.KINDS) : kindArg.split(',');
	for (const k of kinds) if (!Sfx.KINDS[k]) throw new Error('効果音の種類がちがいます：' + k + '（' + Object.keys(Sfx.KINDS).join(', ') + '）');
	const importance = impArg && impArg !== '-' ? impArg : undefined;
	if (importance && !Sfx.IMPORTANCES.includes(importance)) throw new Error('重要度がちがいます：' + importance + '（' + Sfx.IMPORTANCES.join(' / ') + '）');
	const seeds = parseSeeds(seedArg);
	const count = countArg === undefined ? 1 : Number(countArg);
	for (const seed of seeds) {
		const dir = seeds.length > 1 ? path.join(wavDir, String(seed)) : wavDir;
		for (const k of kinds) {
			for (const d of Sfx.variations(Sfx.generate(k, seed, importance), count)) writeSfx(dir, d, seed);
		}
	}
}
else if (cmd === 'se-set') {
	const [setArg, seedArg, wavDir] = args;
	if (!setArg || !seedArg || !wavDir) throw new Error('使い方：se-set <セット|all> <シード> <WAVの保存先フォルダ> [--json]');
	const sets = setArg === 'all' ? Object.keys(Sfx.SETS) : setArg.split(',');
	for (const id of sets) if (!Sfx.SETS[id]) throw new Error('セットがちがいます：' + id + '（' + Object.keys(Sfx.SETS).join(', ') + '）');
	const seeds = parseSeeds(seedArg);
	const gap = Math.round(E.SR * 0.5);  // 通しの WAV の間の無音
	for (const seed of seeds) {
		const dir = seeds.length > 1 ? path.join(wavDir, String(seed)) : wavDir;
		for (const id of sets) {
			const parts = [];
			for (const d of Sfx.generateSet(id, seed)) parts.push(writeSfx(dir, d, seed).left);
			const all = new Float32Array(parts.reduce((s, p) => s + p.length, 0) + gap * (parts.length - 1));
			let pos = 0;
			parts.forEach((p, i) => { all.set(p, pos); pos += p.length + (i < parts.length - 1 ? gap : 0); });
			writeWav(path.join(dir, `通し_${id}.wav`), { left: all, right: all });
			console.log(`シード${seed} 通し_${id}: ${(all.length / E.SR).toFixed(2)}秒（${parts.length}つ・間 0.5 秒）`);
		}
	}
}
else if (cmd === 'se-legacy') {
	const [wavDir] = args;
	for (const se of E.SE_PRESETS) {
		const r = E.renderSe(se);
		writeWav(path.join(wavDir, se.file + '.wav'), r);
		console.log(se.file + ': ' + (r.left.length / E.SR * 1000).toFixed(0) + 'ms');
	}
}
else {
	console.log('使い方は render_cli.js の先頭のコメントを見てください');
}
