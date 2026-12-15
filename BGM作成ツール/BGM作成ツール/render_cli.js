/*
 * BGM作成ツール コマンド版（開発用。Node.js が必要）
 *   node render_cli.js generate <スタイルID> <シード> <ファイル名> <曲データの保存先フォルダ> <WAVの保存先フォルダ> [bright]
 *       ファイル名は拡張子なし（<ファイル名>.json と <ファイル名>.wav を書き出す）。16小節、調・テンポはシードで決まる
 *       bright を付けると「明るめ」で作る（スタイルに明るめの設定があるときだけ。テンポも少し速くなる）
 *       例）node render_cli.js generate basic_calm 101 bgm_title 曲データ ..\TypingGame\Assets\Sound
 *   node render_cli.js render <曲データ.json> <出力.wav>   … 曲データは v2 の形（version 1 は読み込めない）
 *       kind が introLoop なら <出力>_intro.wav と <出力>_loop.wav の2つを書き出す（jingle は余韻が消えるまで）
 *   node render_cli.js hurry <曲データ.json> <出力.wav> [倍率]  … 急げ版（テンポ×倍率。1.1～1.5、既定 1.25）
 *   node render_cli.js se <WAVの保存先フォルダ>      … 効果音をすべて書き出す
 * 書き出した音の長さ・最大音量・ループのつなぎ目の段差を表示する。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const E = require('./engine.js');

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

const [cmd, ...args] = process.argv.slice(2);
if (cmd === 'generate') {
	const [id, seed, file, songDir, wavDir, opt] = args;
	const bright = opt === 'bright';
	const st = E.getStyle(id);
	if (!st) throw new Error('スタイルIDが違います: ' + E.STYLES.map((x) => x.id).join(', '));
	if (!file || !songDir || !wavDir) throw new Error('使い方：generate <スタイルID> <シード> <ファイル名> <曲データの保存先> <WAVの保存先> [bright]');
	const song = E.generate({ style: id, seed: Number(seed), bars: 16, bright, name: st.label + (bright && st.bright ? '（明るめ）' : '') });
	fs.mkdirSync(songDir, { recursive: true });
	fs.writeFileSync(path.join(songDir, file + '.json'), JSON.stringify(song, null, 1));
	const r = E.render(song);
	stats(file, r);
	writeWav(path.join(wavDir, file + '.wav'), r);
}
else if (cmd === 'render' || cmd === 'hurry') {
	const [songFile, out, rate] = args;
	const raw = JSON.parse(fs.readFileSync(songFile, 'utf8'));
	const errs = E.validateSong(raw);
	if (errs.length) throw new Error(path.basename(songFile) + ' を読み込めません：' + errs.join(' / '));
	const song = E.normalizeSong(raw);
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
}
else if (cmd === 'se') {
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
