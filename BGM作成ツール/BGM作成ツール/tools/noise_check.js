/*
 * ノイズの層（息・弓・ハンマー・クリック）の確認（開発用）  04c_04
 *   node tools/noise_check.js      … ① 楽器ごとに noise があるか（チップ系・電子の音は無し）② 強いほどノイズが多いか ③ 最大音量を押し上げすぎないか
 *                                     ④ 同じ音は毎回同じか ⑤ expression 0 で今までと同じか ⑥ release は既定で鳴らず、足したときは音の終わりより後だけ変わるか
 *   node tools/noise_check.js wav  … ノイズあり・なしの聞き比べを 試聴/04c_表情/ノイズ/ に書き出す（--out で変更）
 * 曲・効果音の書き出しが expression 0 で前と同じかは、dyn_check.js（tools/samples/dyn_ref.json）で見る。
 * check.js all からも checkNoise() を呼ぶ。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const E = require('../engine.js');
const I = E.Instruments;
const SR = I.SR;
const MAX_RAISE = 1.12;  // ノイズを足した音の最大音量 ÷ 足さない音の最大音量 の上限
const NO_NOISE = ['synthpad', 'synthbass'];  // 電子の音
const NEED = {
	breath: ['flute', 'clarinet', 'oboe', 'sax', 'ocarina', 'bassoon', 'recorder', 'panflute', 'brass', 'horn', 'trombone', 'tuba'],
	bow: ['strings', 'violin', 'cello'],
	hammer: ['pianolike', 'piano2', 'marimba', 'marimba2'],
	click: ['organ', 'organ2'],
};
const DUR = Math.round(0.6 * SR);

function note(def, vel, params, k) {
	const N = Math.round(1.6 * SR), L = new Float32Array(N), R = new Float32Array(N);
	I.renderNote({ L, R, gain: 1, pan: 0 }, (k || 0) * 7, DUR, Math.round((def.range[0] + def.range[1]) / 2), vel, def.id, params);
	return L;
}
const peak = (a) => { let m = 0; for (const x of a) m = Math.max(m, Math.abs(x)); return m; };
const energy = (a) => { let e = 0; for (const x of a) e += x * x; return e; };
const diff = (a, b) => a.map((x, i) => x - b[i]);
const same = (a, b) => a.every((x, i) => x === b[i]);

function checkNoise() {
	const errs = [];
	let n = 0, worst = 0, worstId = '';
	for (const kind of Object.keys(NEED)) for (const id of NEED[kind]) {
		const d = I.getInstrument(id);
		if (!d.noise || d.noise.kind !== kind) errs.push(`${id}：noise の種類が ${kind} ではない`);
	}
	for (const def of I.INSTRUMENTS) {
		if (!def.noise) {
			if (def.category === 'acoustic' && !NO_NOISE.includes(def.id)) errs.push(`${def.id}：noise がない`);
			if (!same(note(def, 0.8, { expression: 1 }), note(def, 0.8, { expression: 1, noiseLayer: 0 }))) errs.push(`${def.id}：noise がないのに音が変わる`);
			continue;
		}
		n++;
		// ② 本体に対するノイズの割合も、ノイズそのものの大きさも、強いほど大きい（シードの違う8つの平均）
		const lv = [0.25, 0.5, 0.75, 1].map((v) => {
			let nz = 0;
			for (let k = 0; k < 8; k++) {
				const off = note(def, v, { expression: 1, noiseLayer: 0 }, k), on = note(def, v, { expression: 1 }, k);
				nz += Math.sqrt(energy(diff(on, off)));
				const raise = peak(on) / peak(off);
				if (raise > worst) { worst = raise; worstId = def.id; }
				if (raise > MAX_RAISE) errs.push(`${def.id}：強さ ${v} で最大音量が ${raise.toFixed(3)} 倍になる（上限 ${MAX_RAISE}）`);
				if (on.some((x) => !Number.isFinite(x))) errs.push(`${def.id}：数値でない値`);
			}
			return nz / Math.pow(v, 1 - def.dyn.vol);  // 音量の曲線で割る＝本体に対する割合
		});
		for (let k = 1; k < lv.length; k++) if (!(lv[k] > lv[k - 1])) errs.push(`${def.id}：強くしてもノイズの割合が増えない（${lv.map((x) => x.toFixed(3)).join(' → ')}）`);
		// ④⑤
		if (!same(note(def, 0.8, { expression: 1 }), note(def, 0.8, { expression: 1 }))) errs.push(`${def.id}：同じ音が毎回同じにならない`);
		if (!same(note(def, 0.8, {}), note(def, 0.8, { expression: 0, noiseLayer: 2 }))) errs.push(`${def.id}：expression 0 で音が変わる`);
		// ⑥
		const base = note(def, 0.8, { expression: 1 }), rel = note(def, 0.8, { expression: 1, noiseRelease: 1 });
		if (!same(note(def, 0.8, {}), note(def, 0.8, { noiseRelease: 1 }))) errs.push(`${def.id}：expression 0 で release が鳴る`);
		if (!same(base.slice(0, DUR), rel.slice(0, DUR))) errs.push(`${def.id}：release で音の途中が変わる`);
		if (same(base, rel) !== !def.release) errs.push(`${def.id}：release の有無と音が合わない`);
	}
	console.log(`${errs.length ? 'NG' : 'OK'} ノイズの層：楽器 ${n} 個（強いほど増える・expression 0 で前と同じ・release は既定で無し）。最大音量の増え方は最大 ${worst.toFixed(3)} 倍（${worstId}。上限 ${MAX_RAISE}）`);
	errs.slice(0, 30).forEach((e) => console.log('   ' + e));
	return !errs.length;
}

// 楽器ごとに1本：同じ高さを強さ 0.3・0.6・1.0 で、ノイズなし → ノイズあり → ノイズ＋release あり（表情 1）。曲は、ノイズなし・ありを別々のファイルに
function writeWavs(dir) {
	fs.mkdirSync(dir, { recursive: true });
	let n = 0;
	for (const def of I.INSTRUMENTS) {
		if (!def.noise) continue;
		const sets = [{ noiseLayer: 0 }, {}].concat(def.release ? [{ noiseRelease: 1 }] : []), vs = [0.3, 0.6, 1];
		const STEP = 1.1, GAP = 0.8, N = Math.round((sets.length * (vs.length * STEP + GAP) + 2) * SR), L = new Float32Array(N), R = new Float32Array(N);
		const mid = Math.round((def.range[0] + def.range[1]) / 2);
		sets.forEach((p, h) => vs.forEach((v, k) => I.renderNote({ L, R, gain: 0.5, pan: 0 }, Math.round((h * (vs.length * STEP + GAP) + k * STEP) * SR), Math.round(0.75 * SR), mid, v, def.id, Object.assign({ expression: 1 }, p))));
		fs.writeFileSync(path.join(dir, `${String(++n).padStart(2, '0')}_${def.id}.wav`), Buffer.from(E.toWav(L, R)));
	}
	for (const [style, palette] of [['rpg_town', 'acoustic'], ['rpg_sad', 'acoustic'], ['mys_deduce', 'acoustic']]) for (const on of [0, 1]) {
		const song = E.generate({ style, palette, seed: 101, bars: 16, expression: 1 });
		for (const pt of song.parts) pt.params = Object.assign({}, pt.params, { noiseLayer: on });
		const r = E.render(song);
		fs.writeFileSync(path.join(dir, `曲_${style}_ノイズ${on ? 'あり' : 'なし'}.wav`), Buffer.from(E.toWav(r.left, r.right)));
	}
	console.log('書き出し：' + dir);
}

if (require.main === module) {
	if (process.argv[2] === 'wav') {
		const oi = process.argv.indexOf('--out');
		writeWavs(oi > 0 ? process.argv[oi + 1] : path.join(__dirname, '..', '..', '..', '試聴', '04c_表情', 'ノイズ'));
	} else process.exitCode = checkNoise() ? 0 : 1;
}
module.exports = { checkNoise };
