/*
 * ビブラートと音程の動き（しゃくり・ポルタメント・ベンド・漂い）の確認（開発用）  04c_05
 *   node tools/move_check.js      … ① ビブラートが、長いほど・強いほど深いか。短い音は 0 か（全楽器の計算値と、フルートの実際の音）
 *                                    ② scoop・porta・bend・drift の音の高さが指定どおりか　③ 指定が無い・expression 0・動かせない楽器なら音が変わらないか
 *                                    ④ rpg_sad と mys_deduce の melody に moves があり、書き出しに効いているか（expression 0 なら効かない）
 *   node tools/move_check.js wav  … 聞き比べを 試聴/04c_表情/音程/ に書き出す（--out で変更）
 * 曲・効果音の書き出しが expression 0 で前と同じかは、dyn_check.js（tools/samples/dyn_ref.json）で見る。
 * check.js all からも checkMove() を呼ぶ。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const E = require('../engine.js');
const I = E.Instruments;
const SR = I.SR;
const STYLES = ['rpg_sad', 'mys_deduce'];

// notes：[始まり（秒）, 長さ（秒）, 高さ, 強さ] を同じパートの音として鳴らす
function play(id, notes, params, sec, gain) {
	const N = Math.round(sec * SR), L = new Float32Array(N), R = new Float32Array(N), out = { L, R, gain: gain || 1, pan: 0 };
	for (const [t, d, p, v] of notes) I.renderNote(out, Math.round(t * SR), Math.round(d * SR), p, v, id, params);
	return L;
}
const same = (a, b) => a.every((x, i) => x === b[i]);
// t0〜t1 秒の音の高さの並び（[秒, 高さ midi からのずれ（セント）]）。上向きに 0 を横切る間隔から出す（サイン波だけの音で使う）
function track(b, midi, t0, t1) {
	const f0 = I.midiToFreq(midi), out = [];
	let last = null;
	for (let i = Math.max(1, Math.round(t0 * SR)); i < Math.round(t1 * SR); i++) {
		if (b[i - 1] < 0 && b[i] >= 0) {
			const x = i - 1 + b[i - 1] / (b[i - 1] - b[i]);
			if (last !== null) out.push([(x + last) / 2 / SR, 1200 * Math.log2(SR / (x - last) / f0)]);
			last = x;
		}
	}
	return out;
}
const span = (tr) => { const c = tr.map((x) => x[1]).sort((a, b) => a - b); return c[Math.floor(c.length * 0.98)] - c[Math.floor(c.length * 0.02)]; };

function checkMove() {
	const errs = [];
	const ok = (cond, msg) => { if (!cond) errs.push(msg); };
	// ① 計算値（全楽器）
	let nv = 0;
	for (const d of I.INSTRUMENTS) {
		if (!d.params.vibDepth) continue;
		nv++;
		const dep = (dur, vel, ex) => I.vibratoOf(d.params, ex === undefined ? 1 : ex, d.dyn.vib, vel, dur).vibDepth, dl = d.params.vibDelay;
		ok(d.dyn.vib > 0, `${d.id}：dyn.vib がない`);
		ok(dep(dl, 1) === 0 && dep(dl, 1, 0.5) === 0, `${d.id}：短い音にビブラートがかかる`);
		ok(dep(dl + 0.5, 0.7) < dep(dl + 0.9, 0.7) && dep(dl + 0.9, 0.7) < dep(dl + 1.4, 0.7), `${d.id}：長い音ほど深くならない`);
		ok(dep(3, 0.3) < dep(3, 0.6) && dep(3, 0.6) < dep(3, 1), `${d.id}：強い音ほど深くならない`);
	}
	// 実際の音（フルートをサイン波だけにして測る）
	const pure = { harm: [1], amps: [1], noise: 0, noiseSus: 0, noiseLayer: 0, expression: 1 };
	const vib = (dur, vel) => span(track(play('flute', [[0, dur, 72, vel]], pure, dur + 0.5), 72, 0.02, dur));
	const vs = [vib(0.3, 0.9), vib(0.9, 0.9), vib(2, 0.3), vib(2, 0.9)];
	ok(vs[0] < 1 && vs[1] > vs[0] + 1 && vs[3] > vs[1] + 2 && vs[3] > vs[2] + 2, `flute：実際の音のビブラートの幅が合わない（${vs.map((x) => x.toFixed(1)).join(' / ')} セント）`);
	// ② 音程の動き（サイン波）
	const P = (o) => Object.assign({ expression: 1 }, o);
	const near = (tr, t) => tr.reduce((a, x) => (Math.abs(x[0] - t) < Math.abs(a[0] - t) ? x : a))[1];
	const sc = track(play('sine', [[0, 1, 72, 0.8]], P({ scoop: 1, scoopTime: 0.1 }), 1.5), 72, 0, 1);
	ok(sc[0][1] < -90 && Math.abs(near(sc, 0.05) + 50) < 10 && Math.abs(near(sc, 0.2)) < 2, `scoop：高さが合わない（${sc[0][1].toFixed(0)} → ${near(sc, 0.2).toFixed(1)} セント）`);
	const pair = (gap, b) => track(play('sine', [[0, 0.5, 67, 0.8], [0.5 + gap, 0.6, b || 72, 0.8]], P({ porta: 0.15, env: { a: 0.001, d: 0, s: 1, r: 0.001 } }), 2), b || 72, 0.502 + gap, 1 + gap);
	const p1 = pair(0.02), p2 = pair(0.4), p3 = pair(0.02, 84);
	ok(p1[0][1] < -440 && Math.abs(near(p1, 0.52 + 0.075) + 250) < 40 && Math.abs(near(p1, 0.8)) < 2, `porta：前の音からつながらない（${p1[0][1].toFixed(0)} セント）`);
	ok(Math.abs(p2[0][1]) < 3, 'porta：間の空いた音もつながっている');
	ok(Math.abs(p3[0][1]) < 3, 'porta：1オクターブより離れた音もつながっている');
	const bd = track(play('sine', [[0, 1, 72, 0.8]], P({ bend: 2, bendTime: 0.2 }), 1.2), 72, 0, 0.995);
	ok(Math.abs(near(bd, 0.7)) < 2 && bd[bd.length - 1][1] < -185, `bend：終わりで下がらない（${bd[bd.length - 1][1].toFixed(0)} セント）`);
	const dr = track(play('sine', [[0, 6, 72, 0.8]], P({ drift: 6 }), 6.5), 72, 0, 6).map((x) => x[1]);
	ok(Math.max(...dr.map(Math.abs)) < 6.5 && Math.max(...dr) - Math.min(...dr) > 4, 'drift：揺れの幅が合わない');
	// ③ 音が変わらない場合・数値でない値
	const all = { scoop: 1, porta: 0.1, bend: 1, drift: 5 }, two = [[0, 0.3, 0, 0.8], [0.31, 0.4, 2, 0.8]];
	for (const d of I.INSTRUMENTS) {
		const mid = Math.round((d.range[0] + d.range[1]) / 2), ns = two.map(([t, l, p, v]) => [t, l, p + mid, v]);
		const base = play(d.id, ns, { expression: 1 }, 1), mv = play(d.id, ns, P(all), 1);
		ok(mv.every(Number.isFinite), `${d.id}：数値でない値`);
		ok(same(base, mv) === I.NO_MOVE.has(d.id), `${d.id}：音程の動きの有無が合わない`);
		ok(same(play(d.id, ns, {}, 1), play(d.id, ns, all, 1)), `${d.id}：expression 0 で音が変わる`);
		ok(same(base, play(d.id, ns, P({ scoop: 0, porta: 0, bend: 0, drift: 0 }), 1)), `${d.id}：すべて 0 なのに音が変わる`);
	}
	// ④ スタイルの例
	for (const style of STYLES) for (const expression of [0, 0.5]) {
		const song = E.generate({ style, palette: 'chip', seed: 101, bars: 8, expression }), mel = song.parts.find((p) => p.role === 'melody');
		ok(mel.params.scoop > 0 && mel.params.porta > 0, `${style}：melody に scoop と porta がない`);
		const a = E.render(song);
		mel.params = { env: mel.params.env };
		ok(same(a.left, E.render(song).left) === !expression, `${style}：表情 ${expression} の書き出しが合わない`);
	}
	console.log(`${errs.length ? 'NG' : 'OK'} 音程の動き：ビブラート ${nv} 楽器（長いほど・強いほど深い。flute は 0.3秒 ${vs[0].toFixed(1)}・0.9秒 ${vs[1].toFixed(1)}・2秒 弱 ${vs[2].toFixed(1)}・2秒 強 ${vs[3].toFixed(1)} セント幅）、scoop・porta・bend・drift、スタイルの例 ${STYLES.join('・')}`);
	errs.slice(0, 30).forEach((e) => console.log('   ' + e));
	return !errs.length;
}

function writeWavs(dir) {
	fs.mkdirSync(dir, { recursive: true });
	const put = (name, L, R) => fs.writeFileSync(path.join(dir, name + '.wav'), Buffer.from(E.toWav(L, R || L)));
	// ビブラート：短い音・長い弱い音・長い強い音を、表情 0 → 0.5 → 1 の順に
	for (const id of ['flute', 'violin', 'strings', 'oboe', 'sax', 'trombone']) {
		const d = I.getInstrument(id), mid = Math.round((d.range[0] + d.range[1]) / 2), bufs = [];
		for (const expression of [0, 0.5, 1]) bufs.push(play(id, [[0, 0.3, mid, 0.8], [0.5, 2.2, mid, 0.35], [3.1, 2.2, mid, 1]], { expression }, 6.5, 0.5));
		put(`ビブラート_${id}_表情0→05→1`, Float32Array.from(bufs.flatMap((b) => Array.from(b))));
	}
	// 音程の動き：同じ短いフレーズを、なし → あり の順に（表情 1）
	const phrase = [[0, 0.46, 0, 0.8], [0.5, 0.46, 2, 0.8], [1, 0.9, 7, 0.9], [2, 0.46, 5, 0.75], [2.5, 1.4, 4, 0.8]];
	for (const [id, base, label, params] of [['violin', 69, 'ポルタメント', { porta: 0.16 }], ['sax', 62, 'ポルタメント', { porta: 0.1 }], ['pulse25', 69, 'ポルタメント', { porta: 0.1 }],
		['clarinet', 67, 'しゃくり', { scoop: 1 }], ['violin', 69, 'しゃくり', { scoop: 1 }], ['trombone', 55, 'ベンド', { bend: 2, bendTime: 0.25 }],
		['strings', 62, '漂い', { drift: 8 }], ['choir', 62, '漂い', { drift: 8 }], ['synthpad', 60, '漂い', { drift: 8 }]]) {
		const ns = phrase.map(([t, l, p, v]) => [t, l, p + base, v]);
		const a = play(id, ns, { expression: 1 }, 5, 0.5), b = play(id, ns, Object.assign({ expression: 1 }, params), 5, 0.5);
		put(`${label}_${id}_なし→あり`, Float32Array.from([...a, ...b]));
	}
	// スタイルの例：チップの音色セットと、メロディを動かせる楽器に替えた生楽器風（表情 1）
	for (const [style, inst] of [['rpg_sad', 'violin'], ['mys_deduce', 'clarinet']]) for (const palette of ['chip', 'acoustic']) for (const on of [0, 1]) {
		const song = E.generate({ style, palette, seed: 101, bars: 16, expression: 1 }), mel = song.parts.find((p) => p.role === 'melody');
		if (palette === 'acoustic') mel.instrument = inst;
		if (!on) mel.params = { env: mel.params.env };
		const r = E.render(song);
		put(`曲_${style}_${mel.instrument}_${on ? 'あり' : 'なし'}`, r.left, r.right);
	}
	console.log('書き出し：' + dir);
}

if (require.main === module) {
	if (process.argv[2] === 'wav') {
		const oi = process.argv.indexOf('--out');
		writeWavs(oi > 0 ? process.argv[oi + 1] : path.join(__dirname, '..', '..', '..', '試聴', '04c_表情', '音程'));
	} else process.exitCode = checkMove() ? 0 : 1;
}
module.exports = { checkMove };
