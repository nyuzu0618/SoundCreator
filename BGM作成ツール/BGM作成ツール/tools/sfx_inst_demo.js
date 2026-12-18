/*
 * 効果音の「楽器の層」と、チップ楽器のオプションの聞き比べ WAV（開発用）  04b_06
 *   node tools/sfx_inst_demo.js [--out フォルダ]  … 既定は 試聴/04b_楽器の拡張/効果音/。NN_<種類>_<重要度>_なし/あり.wav
 */
'use strict';
const fs = require('fs');
const path = require('path');
const E = require('../engine.js');
const Sfx = require('../sfx.js');
const I = E.Instruments;
const oi = process.argv.indexOf('--out');
const OUT = oi > 0 ? process.argv[oi + 1] : path.join(__dirname, '..', '..', '..', '試聴', '04b_楽器の拡張', '効果音');
fs.mkdirSync(OUT, { recursive: true });
function put(name, r) { fs.writeFileSync(path.join(OUT, name + '.wav'), Buffer.from(E.toWav(r.left, r.right))); console.log(name, (r.left.length / I.SR).toFixed(2) + '秒'); }
// 効果音：層なし／あり（重要度ごとに層が増える。調は C 長調と D 短調）
let k = 1;
for (const [kind, imp, o] of [['coin', 'medium', { inst: 'glockenspiel', key: 'C' }], ['powerup', 'large', { inst: 'harp', key: 'C' }],
	['powerup', 'huge', { inst: 'celesta', key: 'D', minor: true }], ['decide', 'medium', { inst: 'marimba2', key: 'C' }]]) {
	const d = Sfx.generate(kind, 5, imp);
	const nn = String(k++).padStart(2, '0') + '_' + kind + '_' + imp;
	put(nn + '_なし', Sfx.render(d));
	put(nn + '_あり', Sfx.render(Sfx.addInstLayers(d, o)));
}
// チップ楽器のオプション：同じフレーズを オプションなし／あり
function chip(name, params) {
	const N = Math.round(4 * I.SR), L = new Float32Array(N), R = new Float32Array(N), out = { L, R, gain: 0.3, pan: 0 };
	[0, 4, 7, 12, 7, 4, 0].forEach((m, q) => I.renderNote(out, Math.round(q * 0.4 * I.SR), Math.round(0.3 * I.SR), 60 + m, 0.9, 'square', params));
	put('chip_' + name, { left: L, right: R });
}
chip('なし', null);
chip('太さの変化', { dutyTo: 0.1, dutyTime: 0.25 });
chip('出だしの高さ', { pitchFrom: 12, pitchTime: 0.05 });
chip('疑似エコー', { echoDelay: 0.12, echoAmount: 0.45, echoCount: 3 });
chip('疑似コーラス', { chipChorus: 9 });
