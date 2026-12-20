/*
 * サンプル再生部（samples.js）の確認（開発用。配布には入れない）  spec_detail §18  04d_03
 *   node tools/test_samples.js   … すべて通れば終了コード 0
 * 高さ・ループ・ステレオは、計算で作ったサイン波のサンプルで調べる（音源ID は test_…。終わったら登録を消す）。
 * 本物の WAV の読み込みは、音源/wav/（Git に入れていない）があるときだけ調べる。
 * check.js all からも呼ばれる。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const I = require('../instruments.js');
const S = require('../samples.js');
const SR = I.SR;
const FILE = path.join(__dirname, '..', 'samples.js');
const CENTS = 5;           // 高さのずれの許容（セント）
const SINE_ERR = 0.003;    // 10秒鳴らしたときの、正しいサイン波とのずれの上限（段差があればここに出る）
const FLAT = { a: 0, d: 0, s: 1, r: 0.01 };  // 音の形をつけないエンベロープ

const sine = (freq, n, amp) => Float32Array.from({ length: n }, (_, i) => (amp || 0.5) * Math.sin(2 * Math.PI * freq * i / SR));
// 上向きに 0 を横切る点から、音の高さ（Hz）
function freqOf(b, from, to) {
	let first = null, last = null, n = 0;
	for (let i = from + 1; i < to; i++) if (b[i - 1] < 0 && b[i] >= 0) {
		last = i - 1 + b[i - 1] / (b[i - 1] - b[i]);
		if (first === null) first = last; else n++;
	}
	return n ? n * SR / (last - first) : 0;
}
// 声を renderEnv で描く
function play(voice, sec, opt) {
	const o = Object.assign({ env: FLAT, gain: 1, pan: 0, dur: sec }, opt), N = Math.round(sec * SR);
	const L = new Float32Array(N), R = new Float32Array(N);
	I.renderEnv(L, R, 0, Math.round(o.dur * SR), voice, o.env, o.gain, o.pan, o.shape);
	return { L, R };
}
const finite = (b) => b.every(Number.isFinite);
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const maxAbs = (b) => b.reduce((m, x) => Math.max(m, Math.abs(x)), 0);

// 1オクターブに1つ、全部の強さで鳴るサイン波の音源。opt：loop・cents（録音のずれ）・info（楽器の項目）・zone（音の項目）
const LOOP = { startSample: 1000, endSample: 1000 + 2205 * 4 };  // 440Hz は 2205 サンプルでちょうど22周期
function addSine(id, opt) {
	const o = Object.assign({ loop: LOOP, cents: 0, info: {}, zone: {}, n: 12000 }, opt);
	const x = sine(440 * Math.pow(2, o.cents / 1200), o.n);
	S.register(id, Object.assign({
		id, kind: o.loop ? 'sustain' : 'decay', gainDb: 0, release: 0.2, range: [66, 72], audio: { 'a.ogg': { L: x } },
		samples: [Object.assign({ file: 'a.ogg', rootNote: 69, minNote: 66, maxNote: 72, minVelocity: 1, maxVelocity: 127, take: 1, tuneCents: 0, gainDb: 0 }, o.loop ? { loop: o.loop } : {}, o.zone)],
	}, o.info));
	return id;
}
// 10秒鳴らしたときの、正しいサイン波とのずれの最大
function loopError(id, midi) {
	const f = I.midiToFreq(midi), b = play(S.voice(S.pickSample(id, midi, 1, 0), f), 10).L;
	let err = 0;
	for (let i = 0; i < b.length; i++) err = Math.max(err, Math.abs(b[i] - 0.5 * Math.sin(2 * Math.PI * f * i / SR)));
	return Number.isFinite(b[b.length - 1]) ? err : Infinity;
}

function run() {
	let ok = true, count = 0;
	const t = (name, cond, detail) => {
		count++;
		if (!cond) { ok = false; console.log(`  NG: ${name}${detail !== undefined ? '（' + detail + '）' : ''}`); }
	};
	const ids = ['test_loop', 'test_bad', 'test_tune', 'test_gain', 'test_decay', 'test_zones', 'test_stereo', 'test_single', 'test_gap', 'test_dc'];
	try {
		// ① 形：ブラウザ（require も module も無い）では BgmEngine.Samples にぶら下がる
		const src = fs.readFileSync(FILE, 'utf8'), self = {};
		vm.runInNewContext(src, { self });
		t('ブラウザで BgmEngine.Samples になる', self.BgmEngine && typeof self.BgmEngine.Samples.pickSample === 'function');
		t('ES モジュールを使っていない', !/^\s*(import|export)\b/m.test(src));
		for (const f of ['register', 'isReady', 'pickSample', 'voice']) t(`${f} がある`, typeof S[f] === 'function');
		t('登録していない音源', !S.isReady('test_loop') && S.pickSample('test_loop', 69, 1, 0) === null);

		// ② 選び方：高さ・強さ・別テイク
		const zones = [];
		for (const [lo, hi, root] of [[60, 62, 61], [63, 66, 64]]) for (const [v0, v1, layer] of [[1, 80, 'soft'], [81, 127, 'hard']]) for (const take of [3, 1, 2]) {
			zones.push({ file: `${root}_${layer}_${take}`, rootNote: root, minNote: lo, maxNote: hi, minVelocity: v0, maxVelocity: v1, take });
		}
		S.register('test_zones', { kind: 'decay', range: [60, 66], samples: zones, audio: Object.fromEntries(zones.map((z) => [z.file, { L: new Float32Array(8) }])) });
		t('登録すると isReady', S.isReady('test_zones'));
		const at = (midi, vel, seed) => { const z = S.pickSample('test_zones', midi, vel, seed); return z && z.file; };
		for (const [midi, vel, want] of [[60, 0.5, '61_soft'], [62, 1, '61_hard'], [63, 0.2, '64_soft'], [66, 0.9, '64_hard'],
			[60, 80 / 127, '61_soft'], [60, 81 / 127, '61_hard'], [60, 0, '61_soft'], [57, 1, '61_hard'], [69, 1, '64_hard']]) {
			t(`高さ ${midi}・強さ ${vel.toFixed(2)}`, (at(midi, vel, 5) || '').startsWith(want), at(midi, vel, 5));
		}
		t('音域の4半音外は null', at(56, 1, 5) === null && at(70, 1, 5) === null);
		const takes = new Map();
		let stable = true;
		for (let i = 0; i < 600; i++) {
			const seed = I.hash('test', 60, i * 4, 0.5), a = at(60, 0.5, seed);
			if (a !== at(60, 0.5, seed)) stable = false;
			takes.set(a, (takes.get(a) || 0) + 1);
		}
		t('同じ種なら同じテイク', stable);
		t('3つのテイクがかたよらず出る', takes.size === 3 && [...takes.values()].every((n) => n > 140 && n < 260), [...takes.values()].join('/'));
		S.register('test_gap', { kind: 'decay', range: [60, 60], samples: [{ file: 'a', rootNote: 60, minNote: 60, maxNote: 60, minVelocity: 40, maxVelocity: 127 }], audio: { a: { L: new Float32Array(8) } } });
		t('強さのすき間は近い音で鳴らす', !!S.pickSample('test_gap', 60, 0.1, 0));

		// ③ ループ：10秒鳴らして、正しいサイン波とのずれを見る（高さを変えても）。わざとずらしたループは見つかるか
		addSine('test_loop');
		const errs = [66, 67.5, 69, 70, 72].map((m) => loopError('test_loop', m));
		t('10秒のループに段差がない', errs.every((e) => e < SINE_ERR), errs.map((e) => e.toExponential(1)).join(' '));
		addSine('test_bad', { loop: { startSample: 1000, endSample: LOOP.endSample - 5 } });
		t('ずれたループは基準を外れる（検査の確認）', loopError('test_bad', 69) > SINE_ERR * 5, loopError('test_bad', 69).toFixed(4));

		// ④ 高さ：root と上下3半音（音域の端から3半音外まで）で ±5セント。録音のずれは tuneCents で直る
		addSine('test_tune', { cents: -30, zone: { tuneCents: 30 }, loop: null, n: SR });
		addSine('test_single', { info: { range: [69, 69] }, zone: { minNote: 69, maxNote: 69 } });
		const cents = [];
		for (const id of ['test_loop', 'test_tune', 'test_single']) for (const d of [-3, -2, -1, 0, 1, 2, 3]) {
			const f = I.midiToFreq(69 + d), z = S.pickSample(id, 69 + d, 1, 0);
			const c = z ? 1200 * Math.log2(freqOf(play(S.voice(z, f), 0.7).L, 200, Math.round(0.65 * SR)) / f) : NaN;
			cents.push(Math.abs(c));
			t(`${id} 高さ ${d >= 0 ? '+' : ''}${d}`, Math.abs(c) <= CENTS, c + 'セント');
		}
		t('1音だけの音源は4半音で null', S.pickSample('test_single', 73, 1, 0) === null && S.pickSample('test_single', 65, 1, 0) === null);

		// ⑤ 音量：楽器の gainDb ＋ 音の gainDb
		addSine('test_gain', { info: { gainDb: -8 }, zone: { gainDb: 2 } });
		const g = maxAbs(play(S.voice(S.pickSample('test_gain', 69, 1, 0), 440), 0.5).L) / maxAbs(play(S.voice(S.pickSample('test_loop', 69, 1, 0), 440), 0.5).L);
		t('音量は -6dB', Math.abs(20 * Math.log10(g) + 6) < 0.01, (20 * Math.log10(g)).toFixed(3) + 'dB');

		// ⑥ ステレオ：左 440Hz・右 660Hz が入れ替わらない。左だけの音は右に出ない。途中の強さの変化も左右別々
		const L440 = sine(440, SR), R660 = sine(660, SR, 0.3);
		const stereo = { file: 's', rootNote: 69, minNote: 60, maxNote: 80 };
		S.register('test_stereo', { kind: 'decay', range: [60, 80], samples: [stereo], audio: { s: { L: L440, R: R660 } } });
		const sv = () => S.voice(S.pickSample('test_stereo', 69, 1, 0), 440);
		const st = play(sv(), 0.6);
		const fl = freqOf(st.L, 100, 22000), fr = freqOf(st.R, 100, 22000);
		t('左右が入れ替わらない', Math.abs(fl - 440) < 1 && Math.abs(fr - 660) < 1, `左 ${fl.toFixed(1)}Hz 右 ${fr.toFixed(1)}Hz`);
		const right = play(sv(), 0.6, { pan: 1 }), left = play(sv(), 0.6, { pan: -1 });
		t('パンで左右の一方が消える', maxAbs(right.L) === 0 && same(right.R, st.R) && maxAbs(left.R) === 0 && same(left.L, st.L));
		S.register('test_dc', { kind: 'decay', range: [60, 80], samples: [stereo], audio: { s: { L: L440, R: new Float32Array(SR) } } });
		const only = play(S.voice(S.pickSample('test_dc', 69, 1, 0), 440), 0.6);
		t('左だけの音は右に出ない', maxAbs(only.L) > 0.4 && maxAbs(only.R) === 0);
		const change = () => ({ change: I.noteShape({ velEnd: 1, accent: 0.5 }, 0.3, Math.round(0.6 * SR), 1) });
		const both = play(sv(), 0.6, { shape: change() });
		const monoL = play(sv().L, 0.6, { shape: change() }), monoR = play(sv().R, 0.6, { shape: change() });
		t('強さの変化も左右で混ざらない', same(both.L, monoL.L) && same(both.R, monoR.L));

		// ⑦ モノラル：{ L, R: null } は、関数の声と同じ（曲・楽器の音が前と同じかは check.js の ref・dyn が見る）
		const z = S.pickSample('test_loop', 69, 1, 0), opt = { pan: 0.3, gain: 0.7, env: { a: 0.01, d: 0.1, s: 0.6, r: 0.1 }, dur: 0.4 };
		t('モノラルは R が null', S.voice(z, 440).R === null);
		const m1 = play(S.voice(z, 440), 0.6, opt), m2 = play(S.voice(z, 440).L, 0.6, opt);
		t('モノラルは関数の声と同じ', same(m1.L, m2.L) && same(m1.R, m2.R) && maxAbs(m1.L) > 0.1);

		// ⑧ 減る音：サンプルの終わりまで鳴って止まる。高さを変えても NaN が出ない
		addSine('test_decay', { loop: null, n: 8820 });
		for (const d of [0, 3, -3]) {
			const f = I.midiToFreq(69 + d), b = play(S.voice(S.pickSample('test_decay', 69 + d, 1, 0), f), 1).L;
			const end = Math.round(8820 / Math.pow(2, d / 12));  // 読む速さの分だけ長さが変わる
			t(`減る音（${d}半音）は終わりの手前まで鳴る`, maxAbs(b.slice(end - 700, end - 300)) > 0.4);
			t(`減る音（${d}半音）は終わりで止まる`, finite(b) && maxAbs(b.slice(end + 2)) === 0 && maxAbs(b.slice(end - 5, end + 2)) < 0.05);
		}

		// ⑨ 本物の WAV：使う音源ID の分だけ読む
		const wavDir = path.join(__dirname, '..', '音源', 'wav');
		const unknown = S.loadWav(['test_unknown']);
		t('無い音源は理由を返す（止まらない）', unknown.length === 1 && unknown[0].id === 'test_unknown' && !!unknown[0].reason);
		if (!fs.existsSync(wavDir)) console.log('-- 音源/wav/ がないので、本物の WAV の確認は省略');
		else {
			const want = ['violins', 'bass', 'drums'], failed = S.loadWav(want);
			t('WAV を読める', !failed.length && want.every(S.isReady), JSON.stringify(failed));
			t('頼んでいない音源は読まない', !S.isReady('piano') && !S.isReady('cellos'));
			t('ステレオとモノラル', !!S.getInstrument('violins').zones[0].R && !S.getInstrument('bass').zones[0].R);
			t('ドラムの番号ごとの音を読める', S.getInstrument('drums').pads.length > 10 && S.getInstrument('drums').pads.every((p) => p.samples.length && p.samples.every((x) => x.L.length)));
			for (const [id, midi, sec] of [['violins', 69, 8], ['bass', 40, 8]]) {
				const b = play(S.voice(S.pickSample(id, midi, 0.8, 1), I.midiToFreq(midi)), sec, { dur: sec - 0.5 });
				const tail = maxAbs(b.L.slice(Math.round(6 * SR), Math.round(7 * SR)));
				t(`${id} を鳴らせる`, finite(b.L) && finite(b.R) && maxAbs(b.L) > 0.05 && (id !== 'violins' || tail > 0.02), `最大 ${maxAbs(b.L).toFixed(3)} 6秒 ${tail.toFixed(3)}`);
			}
		}
		console.log(`   ループのずれ ${Math.max(...errs).toExponential(1)}　高さのずれ 最大 ${Math.max(...cents).toFixed(2)}セント`);
	} finally { for (const id of [...ids, 'violins', 'bass', 'drums']) S.unregister(id); }
	console.log(`${ok ? 'OK' : 'NG'} サンプル再生部: ${count}項目`);
	return ok;
}

if (require.main === module) process.exitCode = run() ? 0 : 1;

module.exports = { run };
