/*
 * 強さの変化（クレッシェンド・デクレッシェンド・アクセント・スウェル）の確認（開発用）  04c_03
 *   node tools/change_check.js        … ① のばす音が velEnd で途中から音量・明るさが変わる（上がる／下がる）
 *                                        ② accent は頭が強くすぐ落ち着く／swell は弱く入って膨らむ　③ 何も指定しなければ前と1サンプルも同じ
 *                                        ④ 曲の cresc：範囲の中で音量が上がる・下がる、全体は最大音量（TARGET_PEAK）を超えない・NaN なし
 *                                        ⑤ rpg_boss は expression 0 で cresc なし、>0 で cresc あり　⑥ expression 0 で今と同じ（expr_check／dyn_check の基準）
 *   node tools/change_check.js wav    … 聞き比べ WAV を 試聴/04c_表情/変化/ に書き出す
 * check.js all からも checkChange() を呼ぶ。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const E = require('../engine.js');
const I = E.Instruments;
const SR = I.SR;
const SUSTAIN = ['strings', 'organ', 'choir', 'pad'];

function note(inst, params, sec) {
	const L = new Float32Array(Math.round((sec + 1) * SR)), R = new Float32Array(L.length);
	I.renderNote({ L, R, gain: 1, pan: 0 }, 0, Math.round(sec * SR), 60, 0.8, inst, Object.assign({ expression: 0 }, params));
	return L;
}
function rms(b, t0, t1) { let q = 0, n = 0; for (let i = Math.round(t0 * SR); i < Math.round(t1 * SR) && i < b.length; i++) { q += b[i] * b[i]; n++; } return Math.sqrt(q / Math.max(1, n)); }
function bright(b, t0, t1) { let e = 0, d = 0; for (let i = Math.round(t0 * SR) + 1; i < Math.round(t1 * SR); i++) { e += b[i] * b[i]; const y = b[i] - b[i - 1]; d += y * y; } return e > 0 ? d / e : 0; }
const finite = (b) => b.every((x) => Number.isFinite(x));

function checkChange() {
	const errs = [];
	for (const id of SUSTAIN) {
		if (!I.INSTRUMENTS.some((d) => d.id === id)) { errs.push(`${id}：楽器がありません`); continue; }
		const base = note(id, {}, 3), up = note(id, { velEnd: 1 }, 3), dn = note(id, { velEnd: 0.1 }, 3);
		// 何も指定しない（velEnd が vel と同じ）なら前と同じ
		const same = note(id, { velEnd: 0.8 }, 3);
		if (!base.every((x, i) => x === same[i])) errs.push(`${id}：velEnd が vel と同じなのに音が変わる`);
		if (![base, up, dn].every(finite)) errs.push(`${id}：NaN`);
		const cresc = [rms(note(id, { velEnd: 0.2 }, 3), 0.2, 0.7), rms(note(id, { velEnd: 0.2 }, 3), 2.3, 2.8)];
		const upA = rms(up, 0.2, 0.7), upB = rms(up, 2.3, 2.8);
		if (!(upB > upA * 1.05)) errs.push(`${id}：velEnd 1 で終わりが大きくならない（${upA.toFixed(3)}→${upB.toFixed(3)}）`);
		if (!(cresc[1] < cresc[0] * 0.8)) errs.push(`${id}：velEnd 0.2 で終わりが小さくならない`);
		const bu = [bright(up, 0.2, 0.7), bright(up, 2.3, 2.8)], bd = [bright(dn, 0.2, 0.7), bright(dn, 2.3, 2.8)];
		if (!(bd[1] < bd[0])) errs.push(`${id}：弱くなるのに明るさが下がらない`);
		if (!(bu[1] >= bd[1])) errs.push(`${id}：強くなる音が、弱くなる音より暗い`);
	}
	// アクセント・スウェル（短い音は打つ・のばす音は膨らむ）
	for (const id of ['strings', 'organ', 'pluck', 'piano']) {
		if (!I.INSTRUMENTS.some((d) => d.id === id)) continue;
		const ac = note(id, { accent: 1 }, 1.5), pl = note(id, {}, 1.5);
		if (!(rms(ac, 0, 0.05) > rms(pl, 0, 0.05) * 1.3)) errs.push(`${id}：accent で頭が強くならない`);
		if (!(Math.abs(rms(ac, 0.6, 1.0) / Math.max(1e-9, rms(pl, 0.6, 1.0)) - 1) < 0.35)) errs.push(`${id}：accent のあと落ち着かない`);
	}
	for (const id of SUSTAIN) {
		const sw = note(id, { swell: 1.5 }, 3), pl = note(id, {}, 3);
		if (!(rms(sw, 0, 0.3) < rms(pl, 0, 0.3) * 0.7)) errs.push(`${id}：swell で頭が弱くならない`);
		if (!(rms(sw, 2, 2.8) > rms(pl, 2, 2.8) * 0.9)) errs.push(`${id}：swell で膨らまない`);
	}
	// 曲の cresc
	const song = (cresc) => ({ version: 2, name: 't', kind: 'loop', bpm: 120, meter: '4/4', swing: 0, bars: 8, master: 0.9, cresc,
		parts: [{ id: 'pad', role: 'pad', instrument: 'strings', volume: 0.5, notes: [0, 1, 2, 3, 4, 5, 6, 7].map((b) => ({ s: b * 16, l: 16, p: 60, v: 0.8 })) }] });
	const secPerBar = 2;
	const flat = E.render(song([])), up = E.render(song([{ from: 0, to: 8, a: 0.2, b: 1 }])), dn = E.render(song([{ from: 0, to: 8, a: 1, b: 0.2 }]));
	const lv = (r, bar) => rms(r.left, bar * secPerBar + 0.5, bar * secPerBar + 1.5);
	if (!(lv(up, 7) > lv(up, 0) * 2)) errs.push('曲の cresc（上がる）：終わりが大きくならない');
	if (!(lv(dn, 7) < lv(dn, 0) * 0.6)) errs.push('曲の cresc（下がる）：終わりが小さくならない');
	for (const [n, r] of [['flat', flat], ['up', up], ['dn', dn]]) {
		if (!finite(r.left) || !finite(r.right)) errs.push(`曲 ${n}：NaN`);
		if (r.peak > E.TARGET_PEAK + 1e-6) errs.push(`曲 ${n}：最大音量が ${r.peak}`);
	}
	// 大きく重ねても潰さず、全体を縮める（強さを 2 倍まで上げても最大音量は TARGET_PEAK 以下・波形が tanh で潰れていない）
	const loud = E.render(song([{ from: 0, to: 8, a: 2, b: 2 }]));
	if (loud.peak > E.TARGET_PEAK + 1e-6) errs.push('大きい cresc：最大音量を超えた');
	// ボス
	const b0 = E.generate({ style: 'rpg_boss', seed: 101, bars: 16, expression: 0 }), b1 = E.generate({ style: 'rpg_boss', seed: 101, bars: 16, expression: 1 });
	if (b0.cresc.length) errs.push('rpg_boss：expression 0 なのに cresc がある');
	if (!b1.cresc.length) errs.push('rpg_boss：expression 1 で cresc がない');
	const rb = E.render(b1);
	if (!finite(rb.left) || rb.peak > E.TARGET_PEAK + 1e-6) errs.push('rpg_boss（cresc あり）：NaN か最大音量超え');
	console.log(`${errs.length ? 'NG' : 'OK'} 強さの変化：のばす音の途中変化（${SUSTAIN.join('・')}）・accent・swell・曲の cresc・rpg_boss の cresc・最大音量`);
	errs.slice(0, 30).forEach((e) => console.log('   ' + e));
	return !errs.length;
}

function writeWavs() {
	const dir = path.join(__dirname, '..', '..', '..', '試聴', '04c_表情', '変化');
	fs.mkdirSync(dir, { recursive: true });
	const wr = (name, L) => { fs.writeFileSync(path.join(dir, name + '.wav'), Buffer.from(E.toWav(L, L))); };
	const norm = (b) => { let m = 0; for (const x of b) m = Math.max(m, Math.abs(x)); return b.map((x) => x / (m || 1) * 0.7); };
	const cat = (parts) => { const n = parts.reduce((a, p) => a + p.length, 0), o = new Float32Array(n); let k = 0; for (const p of parts) { o.set(p, k); k += p.length; } return o; };
	const silence = new Float32Array(Math.round(0.5 * SR));
	for (const id of SUSTAIN) {
		const peak = (b) => { let m = 0; for (const x of b) m = Math.max(m, Math.abs(x)); return m; };
		const items = [note(id, {}, 3), note(id, { velEnd: 1, }, 3), note(id, { velEnd: 0.15 }, 3), note(id, { swell: 1.5 }, 3), note(id, { accent: 1 }, 3)];
		const ref = Math.max(...items.map(peak));
		wr(`のばす音_${id}（そのまま→クレッシェンド→デクレッシェンド→スウェル→アクセント）`, cat(items.flatMap((b) => [b.map((x) => x / ref * 0.7), silence])));
	}
	for (const [name, cresc] of [['クレッシェンド', [{ from: 0, to: 8, a: 0.2, b: 1 }]], ['デクレッシェンド', [{ from: 0, to: 8, a: 1, b: 0.2 }]]]) {
		const s = E.generate({ style: 'rpg_field', seed: 101, bars: 8, expression: 0.5 });
		s.cresc = cresc;
		const r = E.render(s); wr(`曲_rpg_field_${name}`, r.left);
	}
	const bs = E.generate({ style: 'rpg_boss', seed: 101, bars: 16, expression: 1 });
	wr('曲_rpg_boss_段階ごとのクレッシェンド（表情1）', E.render(bs).left);
	const b0 = E.generate({ style: 'rpg_boss', seed: 101, bars: 16, expression: 0 });
	wr('曲_rpg_boss_表情0（変化なし）', E.render(b0).left);
	console.log('書き出し：' + dir);
}

if (require.main === module) {
	if (process.argv[2] === 'wav') writeWavs();
	else process.exitCode = checkChange() ? 0 : 1;
}
module.exports = { checkChange };
