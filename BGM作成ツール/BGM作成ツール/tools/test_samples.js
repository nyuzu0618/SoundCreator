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
const E = require('../engine.js');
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

		// ⑩ 対応表（spec_detail §18）：[合成の楽器ID, 高さ, 音源ID]。境目は両側を見る。null は合成のまま
		const table = [
			['pianolike', 60, 'piano'], ['piano2', 60, 'piano'], ['marimba', 60, 'marimba'], ['marimba2', 60, 'marimba'],
			['vibraphone', 60, 'vibraphone'], ['glockenspiel', 80, 'glockenspiel'], ['harp', 60, 'harp'], ['timpani', 45, 'timpani'],
			['tubularbell', 78, 'tubular_bells'], ['tubularbell', 79, 'tubular_bells_high'], ['guitar', 60, 'guitar_nylon'],
			['strings', 52, 'cellos'], ['strings', 53, 'violas'], ['strings', 59, 'violas'], ['strings', 60, 'violins'], ['violin', 60, 'violins'], ['cello', 60, 'cellos'],
			['pizzicato', 35, 'contrabass_pizz'], ['pizzicato', 36, 'cellos_pizz'], ['pizzicato', 54, 'cellos_pizz'], ['pizzicato', 55, 'violins_pizz'],
			['acousticbass', 40, 'contrabass_pizz'], ['electricbass', 40, 'bass'], ['brass', 55, 'trombone'], ['brass', 56, 'trumpet'],
			['horn', 63, 'horn'], ['horn', 64, 'trumpet'], ['trombone', 50, 'trombone'], ['tuba', 40, 'tuba'],
			...['flute', 'clarinet', 'oboe', 'bassoon', 'ocarina', 'recorder'].map((x) => [x, 70, x]), ['sax', 60, 'tenor_sax'], ['organ', 60, 'pipe_organ'],
			...['epiano', 'synthpad', 'choir', 'choir2', 'organ2', 'synthbass', 'xylophone', 'celesta', 'musicbox', 'panflute', 'koto', 'shamisen', 'banjo',
				'square', 'pulse25', 'pulse12', 'triangle', 'saw', 'sine', 'pad', 'bell'].map((x) => [x, 60, null]),
		];
		for (const [inst, midi, want] of table) t(`対応表 ${inst} ${midi}`, S.resolve(inst, midi) === want, S.resolve(inst, midi));
		t('対応表に余分な楽器がない', Object.keys(S.SAMPLE_MAP).every((x) => I.getInstrument(x) && table.some(([y, , w]) => y === x && w)));
		t('sampleId は対応表より先', S.resolve('violin', 60, undefined, 'harpsichord') === 'harpsichord' && S.resolve('square', 60, undefined, 'piano') === 'piano');

		// ⑪ 曲データの sound・sampleId：既定と丸め方・まちがいの検査
		const song = (sound, parts) => Object.assign({ version: 2, bars: 1, bpm: 120, reverb: { wet: 0 }, parts }, sound ? { sound } : {});
		const part = (o) => Object.assign({ id: 'a', instrument: 'violin', notes: [{ s: 0, l: 8, p: 69, v: 0.8 }] }, o);
		const n0 = E.normalizeSong(song(null, [part()])), n1 = E.normalizeSong(song('sample', [part({ sound: 'synth', sampleId: 'piano' })])), n2 = E.normalizeSong(song('x', [part({ sound: 'x', sampleId: 5 })]));
		t('既定は合成', n0.sound === 'synth' && n0.parts[0].sound === null && n0.parts[0].sampleId === null);
		t('sound・sampleId が残る', n1.sound === 'sample' && n1.parts[0].sound === 'synth' && n1.parts[0].sampleId === 'piano');
		t('まちがった値は既定に戻る', n2.sound === 'synth' && n2.parts[0].sound === null && n2.parts[0].sampleId === null);
		t('検査：正しい曲', [n0, n1].every((x) => !E.validateSong(x).length));
		t('検査：まちがった値', E.validateSong(song('x', [part({ sound: 'x', sampleId: 5 })])).length === 3);

		// ⑫ 曲で鳴らす：サンプルのパートは test_loop（440Hz のサイン波。66～72）を sampleId で使う
		const R = (sound, o, songOpt) => E.render(Object.assign(song(sound, [].concat(o).map(part)), songOpt));
		const eq = (a, b) => same(a.left, b.left) && same(a.right, b.right);
		const use = { sampleId: 'test_loop' };
		const syn = R(null, {}), smp = R('sample', use);
		t('sound が無い曲は sampleId があっても合成', eq(syn, R('synth', use)) && eq(syn, R(null, use)) && syn.fallback.notes === 0);
		t('サンプルで鳴る', !eq(syn, smp) && smp.fallback.notes === 0 && Math.abs(freqOf(smp.left, 2000, 20000) - 440) < 1);
		t('同じ曲なら同じ音', eq(smp, R('sample', use)));
		t('パートの sound が曲より先', eq(R('sample', Object.assign({ sound: 'synth' }, use)), syn) && eq(R('synth', Object.assign({ sound: 'sample' }, use)), smp));
		// 合成に替わる音：音域の外（66～72 の3半音外まで）・読んでいない音源・対応の無い楽器・ドラム
		const at2 = (p) => ({ notes: [{ s: 0, l: 8, p, v: 0.8 }] });
		const far = R('sample', Object.assign(at2(80), use));
		t('音域の外は合成', eq(far, R('synth', at2(80))) && far.fallback.parts.a.range === 1, JSON.stringify(far.fallback));
		const none = R('sample', { sampleId: 'test_unknown' });
		t('読んでいない音源は合成', eq(none, syn) && none.fallback.parts.a.notReady === 1, JSON.stringify(none.fallback));
		const chip = R('sample', [{ instrument: 'square' }, { id: 'd', role: 'drums', instrument: 'kit_chip', notes: [{ s: 0, p: 0 }, { s: 4, p: 1 }] }, Object.assign({ id: 'b' }, use)]);
		t('対応の無い楽器とドラムは合成と数える', chip.fallback.notes === 3 && chip.fallback.parts.a.noMap === 1 && chip.fallback.parts.d.noMap === 2 && !chip.fallback.parts.b, JSON.stringify(chip.fallback));
		for (const kind of ['jingle', 'introLoop']) t(`${kind} でも数える`, R('sample', { sampleId: 'test_unknown', notes: [{ s: 0, l: 4, p: 69 }, { s: 16, l: 4, p: 69 }] }, { kind, bars: 2, introBars: 1 }).fallback.notes === 2);
		// 表情など：合成と同じ指定が、サンプルの音にも効く（つける前と比べる）
		const note = (params, vel, d) => {
			const o = { L: new Float32Array(SR), R: new Float32Array(SR), gain: 1, pan: 0, samples: S, sampleId: 'test_loop' };
			I.renderNote(o, 0, d || Math.round(0.8 * SR), 69, vel === undefined ? 0.5 : vel, 'violin', params);
			return o.L;
		};
		const lev = (b, from, to) => maxAbs(b.slice(Math.round(from * SR), Math.round(to * SR)));
		const base = note({});
		t('強さは音量に効く', Math.abs(lev(note({}, 1), 0.2, 0.7) / lev(base, 0.2, 0.7) - 2) < 0.01);
		const ex1 = note({ expression: 1 });
		t('expression で弱い音の音量が上がる', lev(ex1, 0.2, 0.7) > lev(base, 0.2, 0.7) * 1.1);
		t('録音にない息・弓のノイズは重ねない（noiseLayer を書けば重なる）', Math.abs(lev(ex1, 0.2, 0.3) - lev(ex1, 0.5, 0.7)) < 0.002 && !same(ex1, note({ expression: 1, noiseLayer: 1 })));
		const ve = note({ velEnd: 1 });
		t('velEnd で終わりが強くなる', lev(ve, 0.7, 0.8) > lev(ve, 0, 0.1) * 1.6);
		const ac = note({ accent: 1 }), sw = note({ swell: 0.5 });
		t('accent で頭が強くなる', lev(ac, 0, 0.05) > lev(ac, 0.5, 0.7) * 1.3);
		t('swell で膨らむ', lev(sw, 0, 0.05) < lev(sw, 0.6, 0.7) * 0.5);
		const hu = note({ human: 1 });
		t('human で高さと音量が少し揺れる', !same(hu, base) && Math.abs(1200 * Math.log2(freqOf(hu, 4000, 30000) / 440)) <= 4.5 && same(hu, note({ human: 1 })));
		const be = note({ expression: 1, bend: 2, bendTime: 0.3 });
		t('音程の動き（bend）も効く', freqOf(be, 33000, 35200) < 440 * 0.92, freqOf(be, 33000, 35200).toFixed(1));
		t('staccato で短くなる', lev(note({ artic: 'staccato' }), 0.5, 0.8) === 0);
		const st2 = { L: new Float32Array(SR), R: new Float32Array(SR), gain: 1, pan: 0, samples: S, sampleId: 'test_stereo' };
		I.renderNote(st2, 0, 30000, 69, 0.5, 'violin', { expression: 1, bend: 2, velEnd: 1 });
		t('ステレオの音も左右別々に動く', finite(st2.L) && finite(st2.R) && Math.abs(freqOf(st2.L, 2000, 15000) - 440) < 1 && Math.abs(freqOf(st2.R, 2000, 15000) - 660) < 1);
		// 使う音源の一覧：使う高さの分だけ。合成のパート・ドラムは入らない
		const need = S.neededFor(song('sample', [part({ instrument: 'strings', notes: [{ s: 0, p: 50 }, { s: 1, p: 61 }] }), part({ id: 'b', instrument: 'flute', sound: 'synth' }),
			part({ id: 'c', instrument: 'cello', params: { artic: 'pizz' }, notes: [{ s: 0, p: 40 }] }), part({ id: 'd', instrument: 'kit_standard', notes: [{ s: 0, p: 0 }, { s: 0, p: 11 }] }), part({ id: 'f', instrument: 'kit_electronic', notes: [{ s: 0, p: 9 }] }), part({ id: 'e', instrument: 'pianolike', sampleId: 'harpsichord' })]));
		t('neededFor', need.sort().join() === 'cellos,cellos_pizz,drums,harpsichord,timpani,violins', need.join());

		// ⑬ ドラム（04d_05）：番号ごとに違う大きさの一定の音（DC）を登録し、出た値でどの音かを見る。別テイクは少しずつ値を変える
		const pads = { drums: [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 13], percussion: [0, 7, 8, 9] };
		const padValue = (id, n, take) => (id === 'drums' ? 0.1 : 0.5) + n * 0.02 + take * 0.001;
		const PAD_LEN = SR;
		const setDrums = () => {
			for (const id of Object.keys(pads)) {
				const audio = {}, list = pads[id].map((n) => ({
					id: 'p' + n, drumNumber: n, gainDb: 0, chokeGroup: id === 'drums' && (n === 2 || n === 3) ? 'hihat' : undefined,
					samples: [1, 2, 3].map((take) => { const file = n + '_' + take; audio[file] = { L: new Float32Array(PAD_LEN).fill(padValue(id, n, take)) }; return { file, take, minVelocity: 1, maxVelocity: 127, tuneCents: 0, gainDb: 0 }; }),
				}));
				S.register(id, { kind: 'drum', pads: list, audio });
			}
			addSine('timpani', { loop: null, n: SR, info: { range: [38, 59] }, zone: { rootNote: 69, minNote: 38, maxNote: 59 } });
		};
		setDrums();
		const drum = (kit, hits, opt) => {
			const o = Object.assign({ L: new Float32Array(3 * SR), R: new Float32Array(3 * SR), gain: 1, pan: 0, samples: S, fallback: {}, expression: 0 }, opt);
			if (opt && opt.len) { o.L = new Float32Array(opt.len); o.R = new Float32Array(opt.len); }
			for (const [at3, n, v] of hits) I.renderDrum(o, at3, kit, n, v === undefined ? 1 : v);
			return o;
		};
		for (const kit of ['kit_standard', 'kit_orchestral']) for (let n = 0; n <= 13; n++) {
			const o = drum(kit, [[0, n]]), v = o.L[1000], name = `${kit} ${n}`;
			if (n === 11) {
				const f = kit === 'kit_standard' ? 95 : 98, got = freqOf(o.L, 1000, 40000);
				t(name + ' はティンパニ（合成と同じ高さ）', Math.abs(1200 * Math.log2(got / f)) < CENTS, got.toFixed(2) + 'Hz');
				continue;
			}
			const id = n === 9 || (kit === 'kit_orchestral' && (n === 0 || n === 7 || n === 8)) ? 'percussion' : 'drums';
			t(name + ' は ' + id, [1, 2, 3].some((k) => Math.abs(v - padValue(id, n, k)) < 1e-6) && !Object.keys(o.fallback).length, v);
		}
		for (const kit of ['kit_chip', 'kit_electronic']) {
			const hits = Array.from({ length: 14 }, (_, n) => [n * 3000, n]);
			const a = drum(kit, hits, { rng: I.makeRng(1) }), b = drum(kit, hits, { rng: I.makeRng(1), samples: null });
			t(kit + ' は合成のまま', same(a.L, b.L) && same(a.R, b.R) && a.fallback.noMap === 14);
		}
		// 別テイク：続けて同じ録音を使わない。同じ曲なら同じ順
		const roll = Array.from({ length: 24 }, (_, i) => [i * 3000, 1, 0.8]);
		const takeOrder = () => {  // 1打ずつ、前のテイクの記録だけ引き継いで描く
			const takes2 = {};
			return roll.map(([s, n, v]) => { drum('kit_standard', [[s, n, v]], { takes: takes2 }); return takes2[n]; });
		};
		const order = takeOrder();
		t('同じ番号が続くとき別テイクになる', order.every((x, i) => !i || x !== order[i - 1]) && new Set(order).size === 3, order.join(' '));
		t('毎回同じ順になる', order.join() === takeOrder().join());
		// ハイハット：開（3）の直後の閉（2）で、開が短く消える
		const F = Math.round(0.02 * SR);
		const open = (o, i) => Math.abs(o.L[i] - padValue('drums', 3, 2)) < 0.0015, closed = (o, i) => Math.abs(o.L[i] - padValue('drums', 2, 2)) < 0.0015;
		const hh = drum('kit_standard', [[1000, 3], [9000, 2]]);
		t('開ハイハットは閉で消える', open(hh, 8999) && closed(hh, 9000 + F) && closed(hh, 40000), [8999, 9000 + F].map((i) => hh.L[i].toFixed(4)).join(' '));
		t('消えるときに段差がない', Array.from({ length: F }, (_, i) => Math.abs(hh.L[9001 + i] - hh.L[9000 + i])).every((x) => x < 0.001));
		const rev = drum('kit_standard', [[9000, 2], [1000, 3]]);
		t('描く順番が逆でも同じ', closed(rev, 9000 + F) && open(rev, 8999) && closed(rev, 40000));
		const kick = drum('kit_standard', [[1000, 0], [9000, 2]]);
		t('ほかの音は消えない', kick.L[20000] > padValue('drums', 0, 1) + padValue('drums', 2, 1) - 1e-6);
		// ループの頭へ回り込む分：終わりの開が、頭の閉（500）で消える
		const LEN = 60000, lp = drum('kit_standard', [[500, 2], [50000, 3]], { len: LEN });
		t('回り込んだ開も頭の閉で消える', open(lp, LEN - 1) && open(lp, 499) && closed(lp, 500 + F) && closed(lp, 40000), [499, 500 + F, 40000].map((i) => lp.L[i].toFixed(4)).join(' '));
		const alone = drum('kit_standard', [[10000, 3]], { len: 20000 });
		t('開が1つだけなら1周で消える（重なり続けない）', alone.L.every((x, i) => (i >= 10000 && i < 10000 + F) || open(alone, i)));
		const nowrap = drum('kit_standard', [[50000, 7], [50000, 3]], { len: LEN, wrap: false });
		t('イントロ・ジングルでは頭に回り込まない', maxAbs(nowrap.L.slice(0, 50000)) === 0 && nowrap.L[LEN - 1] > 0.2);
		const wrapped = drum('kit_standard', [[50000, 7]], { len: LEN });
		t('ループでは回り込む', wrapped.L[0] > 0.2);
		// 曲から：イントロの終わりの長い音がイントロの頭に出ない。synth は今までどおり
		const dSong = (sound) => E.render(song(sound, [part({ id: 'd', role: 'drums', instrument: 'kit_standard', notes: [{ s: 15, p: 7 }] })].map((x) => Object.assign(x, { reverbSend: 0 })))), introSong = E.render(Object.assign(song('sample', [part({ id: 'd', role: 'drums', instrument: 'kit_standard', notes: [{ s: 15, p: 7 }] })]), { kind: 'introLoop', bars: 2, introBars: 1, bpm: 300 }));
		t('イントロの頭に余韻が混ざらない', maxAbs(introSong.intro.left.slice(0, 1000)) === 0 && maxAbs(introSong.intro.left) > 0.1);
		t('ループの頭には回り込む', maxAbs(dSong('sample').left.slice(0, 1000)) > 0.1 && dSong('sample').fallback.notes === 0);
		const weak = drum('kit_standard', [[0, 0, 0.3]], { expression: 1 }), weak0 = drum('kit_standard', [[0, 0, 0.3]]);
		t('ドラムにも強さと expression が効く', Math.abs(weak0.L[1000] / padValue('drums', 0, 2) - 0.3) < 0.01 && weak.L[1000] > weak0.L[1000] * 1.2);
		for (const id of ['drums', 'percussion', 'timpani']) S.unregister(id);
		t('音源を読んでいないドラムは合成', drum('kit_standard', [[0, 0], [0, 9], [0, 11]]).fallback.notReady === 3 && same(drum('kit_standard', [[0, 0]]).L, drum('kit_standard', [[0, 0]], { samples: null }).L));

		// ⑭ 奏法（04d_06）：[楽器, 奏法, 高さ, 音源ID, 録音された奏法か]
		const artics = [];
		for (const inst of ['strings', 'violin', 'cello']) {
			artics.push([inst, 'staccato', 54, 'cellos_spiccato', true], [inst, 'staccato', 55, 'violins_spiccato', true], [inst, 'tremolo', 54, 'cellos_tremolo', true], [inst, 'tremolo', 55, 'violins_tremolo', true],
				[inst, 'pizz', 35, 'contrabass_pizz', true], [inst, 'pizz', 36, 'cellos_pizz', true], [inst, 'pizz', 54, 'cellos_pizz', true], [inst, 'pizz', 55, 'violins_pizz', true]);
		}
		artics.push(['brass', 'staccato', 56, 'trumpet_short', true], ['brass', 'staccato', 55, 'trombone', false], ['brass', 'tremolo', 60, 'trumpet', false], ['brass', 'pizz', 60, 'trumpet', false],
			['horn', 'staccato', 63, 'horn_short', true], ['horn', 'staccato', 64, 'trumpet', false], ['horn', 'tremolo', 60, 'horn', false], ['horn', 'pizz', 60, 'horn', false],
			['flute', 'staccato', 70, 'flute', false], ['pianolike', 'staccato', 60, 'piano', false], ['pizzicato', 'staccato', 60, 'violins_pizz', false], ['xylophone', 'staccato', 60, null, false]);
		// 鳴らして確かめる：名前と奏法だけ本物と同じにした、一定の音（値 1）を登録する。計算が重なれば、短くなる・揺れる
		const flat = new Float32Array(SR).fill(1), fakes = new Set();
		for (const [, artic, , id, rec] of artics) if (id && !fakes.has(id)) {
			fakes.add(id); ids.push(id);
			S.register(id, { kind: 'sustain', articulation: rec ? artic : 'sustain', release: 0.1, range: [0, 127], samples: [{ file: 'f', rootNote: 60, minNote: 0, maxNote: 127, loop: { startSample: 100, endSample: SR } }], audio: { f: { L: flat } } });
		}
		const artNote = (inst, artic, midi, extra) => {
			const o = Object.assign({ L: new Float32Array(SR), R: new Float32Array(SR), gain: 1, pan: 0, samples: S, fallback: {} }, extra);
			I.renderNote(o, 0, SR / 2, midi, 1, inst, { artic });
			return o;
		};
		const steady = (b) => b.slice(200, 20000).every((x) => Math.abs(x - 1) < 1e-4);
		for (const [inst, artic, midi, want, rec] of artics) {
			const name = `${inst} ${artic} ${midi}`;
			t(name + ' の音源', S.resolve(inst, midi, artic) === want, S.resolve(inst, midi, artic));
			if (!want) continue;
			const b = artNote(inst, artic, midi).L;
			if (rec) t(name + ' は計算を重ねない', steady(b));
			else if (artic === 'tremolo') t(name + ' は今の計算で揺れる', !steady(b) && maxAbs(b.slice(12000, 20000)) > 0.9 && Math.min(...b.slice(200, 20000)) < 0.6);
			else t(name + ' は今の計算で短くなる', b[5000] > 0.9 && maxAbs(b.slice(14000)) === 0);
		}
		// sampleId は奏法の表より先。sampleId で選んだ音源が同じ奏法の録音なら、計算は重ねない
		t('sampleId は奏法の表より先', S.resolve('violin', 60, 'staccato', 'flute') === 'flute' && maxAbs(artNote('violin', 'staccato', 60, { sampleId: 'flute' }).L.slice(14000)) === 0);
		t('sampleId が同じ奏法の録音なら重ねない', steady(artNote('flute', 'staccato', 60, { sampleId: 'violins_spiccato' }).L));
		// 奏法の音源を読んでいなければ、その奏法の合成で鳴る
		S.unregister('violins_spiccato'); S.unregister('violins_pizz');
		for (const a of ['staccato', 'pizz']) {
			const o = artNote('violin', a, 60);
			t(a + ' の音源が無ければ合成の奏法', same(o.L, artNote('violin', a, 60, { samples: null }).L) && o.fallback.notReady === 1);
		}
		const needA = S.neededFor(song('sample', [part({ instrument: 'strings', params: { artic: 'staccato' }, notes: [{ s: 0, p: 50 }, { s: 1, p: 61 }] })]));
		t('neededFor は奏法の音源を挙げる', needA.sort().join() === 'cellos_spiccato,violins_spiccato', needA.join());
		for (const id of fakes) S.unregister(id);

		// ⑮ 区分とクレジット（04d_09。docs/LICENSE_POLICY.md）：samples.js の一覧が manifest.json・規則の文書と合っているか
		const mf = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '音源', 'manifest.json'), 'utf8')), info = new Map(mf.instruments.map((x) => [x.id, x]));
		const items = S.listCatalog().flatMap((g) => g.items), listed = [...items, ...['drums', 'percussion'].map(S.catalogInfo)];
		t('一覧の名前と区分は manifest.json と同じ', listed.every((x) => info.has(x.id) && x.displayName === info.get(x.id).displayName && x.group === info.get(x.id).licenseGroup), listed.filter((x) => !info.has(x.id) || x.displayName !== info.get(x.id).displayName).map((x) => x.id).join());
		const usable = mf.instruments.filter((x) => x.licenseGroup !== 'original' || x.id === 'tubular_bells_high').map((x) => x.id);
		t('使える音源が全部一覧にある', usable.every((id) => S.catalogInfo(id)) && listed.length === usable.length, usable.filter((id) => !S.catalogInfo(id)).join());
		t('ドラムは選べない・種類は合っている', listed.every((x) => x.drum === (info.get(x.id).kind === 'drum')) && !items.some((x) => x.drum));
		t('選べる音源には音量の補正がある', items.every((x) => typeof S.TRIM_DB[x.id] === 'number'), items.filter((x) => typeof S.TRIM_DB[x.id] !== 'number').map((x) => x.id).join());
		t('配布元の一覧は manifest.json と同じ', S.SOURCES.length === mf.credits.length && mf.credits.every((c) => S.SOURCES.some((x) => ['text', 'url', 'license', 'licenseUrl'].every((k) => x[k] === c[k]) && x.group === c.licenseGroup)));
		const policy = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'docs', 'LICENSE_POLICY.md'), 'utf8');
		t('表記は LICENSE_POLICY 5章のまま', policy.includes('> ' + S.CREDIT_LINE));
		// CC BY（試験用のデータ。製品の 音源/ には無い）
		const credit = { author: '試験 太郎', copyright: '© 2026 試験 太郎', title: '試験の箏', url: 'https://example.com/koto', license: 'CC BY 4.0', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/', changes: '頭出し・音量調整', disclaimer: '無保証' };
		const throws = (f) => { try { f(); return false; } catch (e) { return true; } };
		t('CC BY は ID と表記の項目がそろわないと足せない', throws(() => S.addCatalog('ccby', 'test_koto', '箏', { credit })) && throws(() => S.addCatalog('cc0', 'ccby_test', '箏')) && throws(() => S.addCatalog('ccby', 'ccby_test', '箏', { credit: Object.assign({}, credit, { changes: '' }) })) && !S.catalogInfo('ccby_test'));
		t('区分の無い音源は足せない', throws(() => S.addCatalog('nc', 'test_nc', '箏')));
		t('製品の音源に CC BY は無い', !mf.instruments.some((x) => x.licenseGroup === 'ccby') && !items.some((x) => S.isCcBy(x.id)));
		S.addCatalog('ccby', 'ccby_test', '箏', { credit });
		const groups = S.listCatalog(), last = groups[groups.length - 1];
		t('CC BY の見出しは別', last.id === 'ccby' && last.items.length === 1 && last.items[0].displayName === '箏 [CC BY]' && groups.slice(0, -1).every((g) => g.items.every((x) => !S.isCcBy(x.id))));
		const autoIds = [];
		for (const d of I.INSTRUMENTS) for (let m = 0; m < 128; m++) for (const a of [undefined, 'staccato', 'tremolo', 'pizz']) autoIds.push(S.resolve(d.id, m, a));
		for (const k of Object.keys(S.DRUM_MAP)) for (let n = 0; n < 14; n++) autoIds.push(S.resolveDrum(k, n));
		for (const d of E.STYLES) for (const p of Object.values(d.palettes)) for (const x of Object.values(p)) if (x && x.sampleId) autoIds.push(x.sampleId);
		t('自動で選ぶ音源は、一覧にあり CC BY でない', autoIds.every((id) => !id || (S.catalogInfo(id) && !S.isCcBy(id))));
		const oldMap = S.SAMPLE_MAP.koto;
		S.SAMPLE_MAP.koto = 'ccby_test';  // 対応表にまちがって書いても、自動では選ばない
		t('対応表に CC BY を書いても自動では選ばない', S.resolve('koto', 60) === null && S.resolve('koto', 60, undefined, 'ccby_test') === 'ccby_test');
		if (oldMap === undefined) delete S.SAMPLE_MAP.koto; else S.SAMPLE_MAP.koto = oldMap;
		// 曲に入っている音源：鳴らないパート・合成に替わった音は数えない
		ids.push('ccby_test', 'flute');
		for (const id of ['ccby_test', 'flute']) addSine(id);  // 鳴らせるのは 63～75
		const used = (parts, sound) => S.creditsFor(E.normalizeSong(song(sound || 'sample', parts.map(part)))).map((x) => x.id).join();
		const flutePart = { instrument: 'flute' }, kotoPart = { id: 'b', instrument: 'koto', sampleId: 'ccby_test' };
		t('使った音源の一覧（CC BY は後）', used([kotoPart, flutePart]) === 'flute,ccby_test', used([kotoPart, flutePart]));
		t('消音・ソロ・合成のパートは入らない', used([Object.assign({ mute: true }, kotoPart), flutePart]) === 'flute' && used([Object.assign({ solo: true }, kotoPart), flutePart]) === 'ccby_test' && used([kotoPart], 'synth') === '' && used([Object.assign({ sound: 'synth' }, kotoPart)]) === '');
		t('合成に替わった音は入らない', used([Object.assign({}, flutePart, { notes: [{ s: 0, l: 2, p: 100, v: 1 }] })]) === '' && used([{ instrument: 'square' }]) === '');
		const text = S.creditText(S.creditsFor(E.normalizeSong(song('sample', [part(kotoPart), part(Object.assign({ id: 'c' }, flutePart))]))));
		t('CC BY のクレジット文に全項目が入る', Object.values(credit).every((x) => text.includes(x)) && !text.includes('フルート'), text);
		t('CC BY が無ければクレジット文は空', S.creditText(S.creditsFor(E.normalizeSong(song('sample', [part(flutePart)])))) === '');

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
			const v = E.render(song('sample', [part()]));
			t('曲から本物の音を鳴らせる', v.fallback.notes === 0 && !eq(v, syn) && finite(v.left) && v.peak > 0.5);
			const realArt = { staccato: ['violins_spiccato', 'cellos_spiccato', 'trumpet_short', 'horn_short'], tremolo: ['violins_tremolo', 'cellos_tremolo'] };
			for (const a of Object.keys(realArt)) for (const id of realArt[a]) t(`${id} の録音の奏法は ${a}`, S.manifestInfo(id).articulation === a);
			for (const [id, midi, sec] of [['violins', 69, 8], ['bass', 40, 8]]) {
				const b = play(S.voice(S.pickSample(id, midi, 0.8, 1), I.midiToFreq(midi)), sec, { dur: sec - 0.5 });
				const tail = maxAbs(b.L.slice(Math.round(6 * SR), Math.round(7 * SR)));
				t(`${id} を鳴らせる`, finite(b.L) && finite(b.R) && maxAbs(b.L) > 0.05 && (id !== 'violins' || tail > 0.02), `最大 ${maxAbs(b.L).toFixed(3)} 6秒 ${tail.toFixed(3)}`);
			}
		}
		console.log(`   ループのずれ ${Math.max(...errs).toExponential(1)}　高さのずれ 最大 ${Math.max(...cents).toFixed(2)}セント`);
	} finally { S.removeCatalog('ccby_test'); for (const id of [...ids, 'violins', 'bass', 'drums', 'percussion', 'timpani']) S.unregister(id); }
	console.log(`${ok ? 'OK' : 'NG'} サンプル再生部: ${count}項目`);
	return ok;
}

if (require.main === module) process.exitCode = run() ? 0 : 1;

module.exports = { run };
