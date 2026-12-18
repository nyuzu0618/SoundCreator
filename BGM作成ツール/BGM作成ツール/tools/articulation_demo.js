/*
 * 奏法・人間らしさの聞き比べ WAV を書き出す（開発用）  04b_04
 *   node tools/articulation_demo.js [--out フォルダ]   … 既定は 試聴/04b_楽器の拡張/奏法/
 *   node tools/articulation_demo.js time               … 64小節・8パートを全部オンで書き出して秒数を見る（30秒以内）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const E = require('../engine.js');
const I = E.Instruments;
const SR = I.SR;
const STEP = 60 / 100 / 4;
const OUT = path.join(__dirname, '..', '..', '..', '試聴', '04b_楽器の拡張', '奏法');

// 同じ高さをくり返す（揺らぎの差が分かる）→ 和音
function phrase(id, params, vol) {
	const N = Math.round((64 * STEP + 2.5) * SR);
	const L = new Float32Array(N), R = new Float32Array(N), out = { L, R, gain: vol || 0.35, pan: 0 };
	const at = (s) => Math.round(s * STEP * SR);
	const c = 60;
	for (let k = 0; k < 16; k++) I.renderNote(out, at(k * 2), at(2) * 0.92, c + [0, 4, 7, 4][k % 4], 0.8, id, params);  // 同じ音の反復
	[[0, 4, 7], [-3, 0, 4], [5, 9, 12], [7, 11, 14]].forEach((ch, q) => { for (const k of ch) I.renderNote(out, at(40 + q * 6), at(6) * 0.92, c + k, 0.6 + 0.1 * q, id, params); });
	return { L, R };
}
function write(dir, name, d) {
	fs.mkdirSync(dir, { recursive: true });
	let peak = 0; for (let i = 0; i < d.L.length; i++) peak = Math.max(peak, Math.abs(d.L[i]), Math.abs(d.R[i]));
	fs.writeFileSync(path.join(dir, name + '.wav'), Buffer.from(E.toWav(d.L, d.R, SR)));
	console.log(name, '最大', peak.toFixed(3));
}
const CASES = [
	['01_marimba_なし', 'marimba2', null], ['02_marimba_humanize0.7', 'marimba2', { humanize: 0.7 }],
	['03_violin_なし', 'violin', null], ['04_violin_humanize1_velAttack0.8', 'violin', { humanize: 1, velAttack: 0.8 }],
	['05_strings_ふつう', 'strings', null], ['06_strings_スタッカート0.35', 'strings', { stac: 0.35 }],
	['07_strings_トレモロ', 'strings', { tremRate: 9, tremDepth: 0.7 }],
	['08_strings_コーラス', 'strings', { chorus: 1, chorusRate: 0.4 }],
	['09_koto_終わりの形・直線', 'koto', { relCurve: 1 }], ['10_koto_終わりの形・既定', 'koto', null],
];
if (process.argv[2] === 'time') {
	const ids = ['strings', 'violin', 'cello', 'marimba2', 'koto', 'oboe', 'horn', 'acousticbass'];
	const t0 = Date.now();
	const N = Math.round((64 * 4 * 60 / 120 + 3) * SR);
	const L = new Float32Array(N), R = new Float32Array(N), out = { L, R, gain: 0.15, pan: 0 };
	for (const id of ids) for (let s = 0; s < 64 * 16; s += 2) I.renderNote(out, Math.round(s * 60 / 120 / 4 * SR), Math.round(0.4 * SR), 48 + (s * 7) % 24, 0.7, id, { humanize: 1, velAttack: 0.5, chorus: 1, tremRate: 8, tremDepth: 0.3, stac: 0.8 });
	console.log('64小節・8パート（全部オン）', ((Date.now() - t0) / 1000).toFixed(1) + '秒');
} else {
	const oi = process.argv.indexOf('--out');
	const dir = oi > 0 ? process.argv[oi + 1] : OUT;
	for (const [name, id, p] of CASES) write(dir, name, phrase(id, p));
}
