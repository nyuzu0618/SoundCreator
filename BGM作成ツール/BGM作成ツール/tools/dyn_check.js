/*
 * 強弱カーブ（dyn）の確認（開発用）  04c_01
 *   node tools/dyn_check.js          … ① 弱→強で単調か（全楽器・全ドラム）② 弱い音が小さすぎないか ③ expression 0 で今と1サンプルも変わらないか
 *   node tools/dyn_check.js makeref  … ③ の基準（tools/samples/dyn_ref.json）を作り直す。dyn を入れる前の instruments.js で実行したもの
 * check.js all からも checkDyn() を呼ぶ。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const E = require('../engine.js');
const Sfx = require('../sfx.js');
const I = E.Instruments;
const SR = I.SR;
const REF = path.join(__dirname, 'samples', 'dyn_ref.json');
const VELS = [0.25, 0.5, 0.75, 1.0];
const TOL_BRIGHT = 0.12, TOL_PEAK = 0.05, TOL_ATTACK_MS = 1.5;  // 単調さの許容（比の差・ms）
const MIN_PEAK_RATIO = 0.1;  // 強さ 0.25 の最大音量 ÷ 強さ 1.0 の最大音量の下限（弱い音が聞こえなくならない）

// 1つの音の指標：pk＝最大音量、bright＝（隣との差の2乗和÷2乗和＝高い音の多さ）、atk＝2ms ごとの音量が最大の半分に初めて届く時刻（ms）
function measure(buf, steady) {
	let pk = 0;
	const W = Math.round(0.001 * SR), env = [];
	for (let i = 0; i < buf.length; i++) pk = Math.max(pk, Math.abs(buf[i]));
	for (let i = 0; i + W <= buf.length; i += W) { let q = 0; for (let k = 0; k < W; k++) q += buf[i + k] * buf[i + k]; env.push(q / W); }
	const mx = Math.max(...env);
	const w0 = env.findIndex((q) => q >= mx * 0.25);
	// 明るさは、打楽器・撥弦（立ち上がりが速い）は音が立ち上がったところから 100ms、ゆっくり立ち上がる楽器は 0.7 秒のところの 100ms で見る
	const a = steady ? Math.round(0.7 * SR) : w0 * W, b = Math.min(buf.length, a + Math.round(0.1 * SR));
	let e = 0, d = 0;
	for (let i = a; i < b; i++) { e += buf[i] * buf[i]; if (i > a) { const y = buf[i] - buf[i - 1]; d += y * y; } }
	return { pk, bright: e > 0 ? d / e : 0, atk: a / SR * 1000 };
}
// 同じ強さを、シードの違う（始まりの位置が違う）8つで平均する（乱数で指標がぶれるのをならす）
function measureAvg(make, steady) {
	const ms = [];
	for (let k = 0; k < 8; k++) ms.push(measure(make(k), steady));
	const avg = (key) => ms.reduce((a, m) => a + m[key], 0) / ms.length;
	return { pk: avg('pk'), bright: avg('bright'), atk: avg('atk') };
}
function note(def, vel, expression, k) {
	const N = Math.round(1.0 * SR), L = new Float32Array(N), R = new Float32Array(N);
	const mid = Math.round((def.range[0] + def.range[1]) / 2);
	I.renderNote({ L, R, gain: 1, pan: 0 }, (k || 0) * 7, Math.round(0.9 * SR), mid, vel, def.id, { expression: expression || 0, randPhase: false });  // 位相の乱数は止める（強さごとのシードの違いで指標がぶれないように）
	return L;
}
function drum(kit, idx, vel, expression) {
	const N = Math.round(2 * SR), L = new Float32Array(N), R = new Float32Array(N);
	I.renderDrum({ L, R, gain: 1, pan: 0, expression }, 0, kit, idx, vel);
	return L;
}
function mono(list, name, errs) {
	// list：強さ順の measure の並び
	const m = list;
	for (let k = 1; k < m.length; k++) {
		if (m[k].pk < m[k - 1].pk * (1 - TOL_PEAK)) errs.push(`${name}：強さ ${VELS[k]} の最大音量が ${VELS[k - 1]} より小さい`);
		if (m[k].bright < m[k - 1].bright * (1 - TOL_BRIGHT)) errs.push(`${name}：強さ ${VELS[k]} が ${VELS[k - 1]} より暗い（${m[k].bright.toFixed(4)} < ${m[k - 1].bright.toFixed(4)}）`);
		if (m[k].atk > m[k - 1].atk + TOL_ATTACK_MS) errs.push(`${name}：強さ ${VELS[k]} の立ち上がりが ${VELS[k - 1]} より遅い`);
	}
	if (m[0].pk < m[3].pk * MIN_PEAK_RATIO) errs.push(`${name}：強さ 0.25 が小さすぎる（${(m[0].pk / m[3].pk).toFixed(3)} 倍）`);
}

function hashOf(x) { return crypto.createHash('sha256').update(Buffer.from(x.buffer, x.byteOffset, x.byteLength)).digest('hex').slice(0, 16); }
// ③ の対象：全スタイル×シード 101（16小節）、効果音のプリセット全部
function refHashes() {
	const out = {};
	for (const st of E.STYLES) { const r = E.render(E.generate({ style: st.id, seed: 101, bars: 16, expression: 0 })); out['song:' + st.id] = hashOf(r.left) + hashOf(r.right); }
	for (const kind of Object.keys(Sfx.KINDS)) { const r = Sfx.render(Sfx.generate(kind, 101)); out['sfx:' + kind] = hashOf(r.left); }
	return out;
}

// part：'curve'（①②と、1音での③）／'ref'（曲・効果音での③）。無ければ両方（check.js all は分けて呼ぶ）
function checkDyn(part) {
	if (part === 'ref') return checkRefs();
	const errs = [];
	let n = 0;
	for (const def of I.INSTRUMENTS) {
		if (def.category === 'drum') continue;
		n++;
		mono(VELS.map((v) => measureAvg((k) => note(def, v, 1, k), def.env.a >= 0.02)), def.id, errs);
		// expression 0（または無し）は、強さが同じなら params 無しと1サンプルも同じ
		for (const v of [0.4, 1]) {
			const a = note(def, v), b = note(def, v, 0);
			for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) { errs.push(`${def.id}：expression 0 で音が変わる`); break; }
		}
		if (!def.dyn) errs.push(`${def.id}：dyn がない`);
	}
	let nd = 0;
	for (const kit of I.KIT_IDS) {
		const len = I.kitNames(kit).length;
		for (let idx = 0; idx < len; idx++) {
			nd++;
			const m = VELS.map((v) => measure(drum(kit, idx, v, 1)));
			// ドラムは明るさの指標が ±（短い音でぶれる）ので、最大音量と下限だけ見る
			for (let k = 1; k < 4; k++) if (m[k].pk < m[k - 1].pk * (1 - TOL_PEAK)) errs.push(`${kit}#${idx}：強さ ${VELS[k]} の最大音量が小さい`);
			if (m[0].pk < m[3].pk * MIN_PEAK_RATIO) errs.push(`${kit}#${idx}：強さ 0.25 が小さすぎる`);
			const a = drum(kit, idx, 0.6), b = drum(kit, idx, 0.6, 0);
			for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) { errs.push(`${kit}#${idx}：expression 0 で音が変わる`); break; }
		}
	}
	console.log(`${errs.length ? 'NG' : 'OK'} 強弱カーブ：楽器 ${n} 個・ドラム ${nd} 音（弱→強で最大音量が下がらない・暗くならない・立ち上がりが遅くならない。強さ 0.25 は 1.0 の ${MIN_PEAK_RATIO} 倍以上）`);
	errs.slice(0, 30).forEach((e) => console.log('   ' + e));
	return part === 'curve' ? !errs.length : checkRefs() && !errs.length;
}
// ③ 曲・効果音の書き出しが基準と1サンプルも同じか
function checkRefs() {
	let ok = true;
	if (fs.existsSync(REF)) {
		const ref = JSON.parse(fs.readFileSync(REF, 'utf8')), cur = refHashes();
		const bad = Object.keys(ref).filter((k) => cur[k] !== ref[k]);
		console.log(`${bad.length ? 'NG' : 'OK'} 強弱カーブ前の書き出しと同じか：曲 ${E.STYLES.length}・効果音 ${Object.keys(Sfx.KINDS).length}（expression 無し＝0）${bad.length ? ' 違う：' + bad.join(', ') : ''}`);
		ok = ok && !bad.length;
	} else console.log('-- 基準 tools/samples/dyn_ref.json がない（makeref で作る）');
	return ok;
}

if (require.main === module) {
	if (process.argv[2] === 'makeref') { fs.writeFileSync(REF, JSON.stringify(refHashes(), null, 1)); console.log('書き出し：' + REF); }
	else if (process.argv[2] !== 'wav') process.exitCode = checkDyn() ? 0 : 1;
}
module.exports = { checkDyn };

// ------------------------------------------------------------ 聞き比べ（node tools/dyn_check.js wav [--out フォルダ]）
// 楽器ごとに1本：同じ高さを強さ 0.25・0.5・0.75・1.0 の順に鳴らす。前半は expression 0（今まで）、後半は expression 1（強弱カーブあり）
function writeWavs(dir) {
	fs.mkdirSync(dir, { recursive: true });
	const STEP = 0.9, GAP = 1.2;
	const put = (name, L, R) => { fs.writeFileSync(path.join(dir, name + '.wav'), Buffer.from(E.toWav(L, R))); };
	let n = 0;
	for (const def of I.INSTRUMENTS) {
		if (def.category === 'drum') continue;
		const N = Math.round((8 * STEP + GAP + 2) * SR), L = new Float32Array(N), R = new Float32Array(N), out = { L, R, gain: 0.35, pan: 0 };
		const mid = Math.round((def.range[0] + def.range[1]) / 2);
		for (let h = 0; h < 2; h++) VELS.forEach((v, k) => I.renderNote(out, Math.round(((h * 4 + k) * STEP + h * GAP) * SR), Math.round(0.7 * SR), mid, v, def.id, { expression: h }));
		put(String(++n).padStart(2, '0') + '_' + def.id, L, R);
	}
	for (const kit of I.KIT_IDS) {
		const idxs = [0, 1, 2, 7];  // キック・スネア・ハイハット・クラッシュ
		const N = Math.round((8 * idxs.length * 0.6 + GAP * 2 + 3) * SR), L = new Float32Array(N), R = new Float32Array(N);
		let t = 0;
		for (let h = 0; h < 2; h++) { for (const idx of idxs) { VELS.forEach((v) => { I.renderDrum({ L, R, gain: 0.6, pan: 0, expression: h }, Math.round(t * SR), kit, idx, v); t += 0.6; }); t += 0.3; } t += GAP; }
		put('drum_' + kit, L, R);
	}
	console.log('書き出し：' + dir);
}
if (require.main === module && process.argv[2] === 'wav') {
	const oi = process.argv.indexOf('--out');
	writeWavs(oi > 0 ? process.argv[oi + 1] : path.join(__dirname, '..', '..', '..', '試聴', '04c_表情', '強弱カーブ'));
}
