/*
 * 作曲の強弱（dynamics・expression）の確認（開発用）  04c_02
 *   node tools/expr_check.js          … ① expression 0 で今と1サンプルも同じ（全スタイル・シード 101。基準は tools/samples/dyn_ref.json）
 *                                        ② 同じシードで2回作ると一致　③ regeneratePart で他のパートの音符が変わらない
 *                                        ④ v が 0〜1・NaN なし、既定（0.5）は 0 と違い 1 は 0.5 と違う　⑤ 17+ スタイルすべてに dynamics がある
 *   node tools/expr_check.js wav      … 表情 0・0.5・1 で同じ曲（シード 101〜103）を 試聴/04c_表情/作曲/ に書き出す
 * check.js all からも checkExpr() を呼ぶ。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const E = require('../engine.js');

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const hashOf = (f32) => crypto.createHash('sha256').update(Buffer.from(f32.buffer, f32.byteOffset, f32.byteLength)).digest('hex').slice(0, 16);

function checkExpr() {
	const errs = [];
	// ⑤ 全スタイルに dynamics がある
	for (const st of E.STYLES) if (!st.dynamics) errs.push(`${st.id}：dynamics がありません`);
	// ① expression 0 の書き出しが基準と同じ（dyn_check の基準を共有）
	const REF = path.join(__dirname, 'samples', 'dyn_ref.json');
	if (fs.existsSync(REF)) {
		const ref = JSON.parse(fs.readFileSync(REF, 'utf8'));
		for (const st of E.STYLES) {
			const r = E.render(E.generate({ style: st.id, seed: 101, bars: 16, expression: 0 }));
			if (hashOf(r.left) + hashOf(r.right) !== ref['song:' + st.id]) errs.push(`${st.id}：expression 0 で書き出しが前と違う`);
		}
	}
	let nChanged = 0, nStyle = 0;
	for (const st of E.STYLES) {
		nStyle++;
		for (const seed of [101, 102]) {
			const p = { style: st.id, seed, bars: 16 };
			// ② 同じシードで一致
			const a = E.generate(p), b = E.generate(p);
			if (!same(a, b)) errs.push(`${st.id} シード${seed}：同じシードで2回作ると違う`);
			if (a.expression !== 0.5) errs.push(`${st.id}：既定の expression が 0.5 ではない`);
			// ④ v の範囲
			const half = a, zero = E.generate(Object.assign({ expression: 0 }, p)), one = E.generate(Object.assign({ expression: 1 }, p));
			for (const s of [zero, half, one]) for (const pt of s.parts) for (const n of pt.notes) {
				if (!(n.v >= 0 && n.v <= 1)) { errs.push(`${st.id} シード${seed}：${pt.id} の v が範囲外（${n.v}）`); break; }
			}
			// 音符の位置・高さは expression で変わらない
			const pos = (s) => s.parts.map((pt) => pt.notes.map((n) => [n.s, n.l, n.p]));
			if (!same(pos(zero), pos(half)) || !same(pos(zero), pos(one))) errs.push(`${st.id} シード${seed}：expression で音符の位置・高さが変わった`);
			const vs = (s) => s.parts.map((pt) => pt.notes.map((n) => n.v));
			if (same(vs(zero), vs(half))) errs.push(`${st.id} シード${seed}：expression 0.5 で強さが 0 と同じ`);
			if (same(vs(half), vs(one))) errs.push(`${st.id} シード${seed}：expression 1 で強さが 0.5 と同じ`);
			if (!same(vs(zero), vs(half))) nChanged++;
			// ③ パート作り直しで他のパートが変わらない
			const song = JSON.parse(JSON.stringify(a));
			const target = song.parts[0].id;
			E.regeneratePart(song, target, 12345);
			for (const pt of song.parts) {
				if (pt.id === target) continue;
				const orig = a.parts.find((x) => x.id === pt.id);
				if (!same(pt.notes, orig.notes)) errs.push(`${st.id} シード${seed}：${target} の作り直しで ${pt.id} が変わった`);
			}
		}
	}
	console.log(`${errs.length ? 'NG' : 'OK'} 作曲の強弱：スタイル ${nStyle}（expression 0 で前と同じ・同じシードで一致・作り直しで他が変わらない・v は 0〜1・0/0.5/1 で強さが違う）`);
	errs.slice(0, 30).forEach((e) => console.log('   ' + e));
	return !errs.length;
}

// 表情 0・0.5・1 で同じ曲を書き出す
function writeWavs() {
	const dir = path.join(__dirname, '..', '..', '..', '試聴', '04c_表情', '作曲');
	fs.mkdirSync(dir, { recursive: true });
	const ids = process.argv[3] ? process.argv[3].split(',') : ['basic_bright', 'rpg_battle', 'hor_explore', 'rpg_title'];
	for (const id of ids) for (const seed of [101, 102, 103]) for (const ex of [0, 0.5, 1]) {
		const r = E.render(E.generate({ style: id, seed, bars: 8, expression: ex }));
		fs.writeFileSync(path.join(dir, `${id}_${seed}_表情${String(ex).replace('.', '')}.wav`), Buffer.from(E.toWav(r.left, r.right)));
	}
	console.log('書き出し：' + dir);
}

if (require.main === module) {
	if (process.argv[2] === 'wav') writeWavs();
	else process.exitCode = checkExpr() ? 0 : 1;
}
module.exports = { checkExpr };
