/*
 * 既存楽器の作り込み（04b_05）の聞き比べ WAV と書き出し時間（開発用）
 *   node tools/rework_demo.js        … 旧版→新版を並べて 試聴/04b_楽器の拡張/聞き比べ/ に書き出す（choir2 は母音5つ）
 *   node tools/rework_demo.js time   … 64小節・8パートの書き出し秒数
 */
'use strict';
const fs = require('fs');
const path = require('path');
const E = require('../engine.js');
const I = E.Instruments;
const SR = I.SR, STEP = 60 / 100 / 4;
const OUT = path.join(__dirname, '..', '..', '..', '試聴', '04b_楽器の拡張', '聞き比べ');
// [楽器ID, パラメータ, 基準の高さ]
const SETS = [
	['organ', null, 60], ['organ2', null, 60], ['piano2', null, 60], ['pianolike', null, 60], ['choir', null, 60],
	...['a', 'e', 'i', 'o', 'u'].map((v) => ['choir2', { vowel: v }, 60]),
	['timpani', null, 43], ['timpani', null, 50],
];
function render(id, params, c) {
	const N = Math.round((40 * STEP + 3) * SR);
	const L = new Float32Array(N), R = new Float32Array(N), out = { L, R, gain: 0.35, pan: 0 };
	const at = (s) => Math.round(s * STEP * SR);
	[0, 4, 7, 12, 7, 4].forEach((k, q) => I.renderNote(out, at(q * 3), at(3) * 0.92, c + k, 0.55 + 0.07 * q, id, params));  // 上がって下がる（強さ変化）
	[[0, 4, 7], [-3, 0, 4], [5, 9, 12]].forEach((ch, q) => { for (const k of ch) I.renderNote(out, at(20 + q * 7), at(7) * 0.92, c + k, 0.7, id, params); });
	return { L, R };
}
if (process.argv[2] === 'time') {
	const t0 = Date.now(), N = Math.round((64 * 2 + 3) * SR);
	const L = new Float32Array(N), R = new Float32Array(N), out = { L, R, gain: 0.15, pan: 0 };
	for (const id of ['organ2', 'piano2', 'choir2', 'timpani', 'organ2', 'piano2', 'choir2', 'timpani'])
		for (let s = 0; s < 64 * 16; s += 2) I.renderNote(out, Math.round(s * 0.125 * SR), Math.round(0.4 * SR), 40 + (s * 7) % 30, 0.7, id, null);
	console.log('64小節・8パート', ((Date.now() - t0) / 1000).toFixed(1) + '秒');
} else {
	fs.mkdirSync(OUT, { recursive: true });
	SETS.forEach(([id, p, c], k) => {
		const name = String(k + 1).padStart(2, '0') + '_' + id + (p && p.vowel ? '_' + p.vowel : '') + (id === 'timpani' ? '_' + c : '');
		const d = render(id, p, c);
		fs.writeFileSync(path.join(OUT, name + '.wav'), Buffer.from(E.toWav(d.L, d.R)));
		console.log(name);
	});
}
