/*
 * BGM作成ツール 音の生成エンジン
 * ブラウザ（BGM作成ツール.html）と Node.js（render_cli.js）の両方で同じ音を作る。
 *
 * 曲データは v2 の形（version: 2、parts は最大8）。項目と既定値は docs/曲データ形式.md。
 * 音符 { s: 開始ステップ, l: 長さ（ステップ）, p: 音の高さ（MIDI番号。ドラムはキット内の番号）, v: 強さ 0～1 }
 * 1ステップ = 16分音符。1小節のステップ数は拍子で変わる（4/4 は 16、3/4・6/8 は 12）
 */
/*
 * ファイルの分け方（読み込み順）：instruments.js → composer.js → styles.js → sfx.js → samples.js → engine.js
 *   ブラウザ：<script> を順に並べると、全部が名前空間 BgmEngine にぶら下がる
 *   Node   ：require('./engine.js') だけで全部使える（ほかのファイルは engine.js が読む）
 * engine.js は曲の書き出し（ミックス・WAV）と、公開 API のまとめを受け持つ。
 */
(function (root, factory) {
	if (typeof module === 'object' && module.exports) {
		module.exports = factory(require('./instruments.js'), require('./composer.js'), require('./styles.js'), require('./sfx.js'), require('./samples.js'));
	}
	else {
		const ns = root.BgmEngine = root.BgmEngine || {};
		Object.assign(ns, factory(ns.Instruments, ns.Composer, ns.Styles, ns.Sfx, ns.Samples));
	}
})(typeof self !== 'undefined' ? self : this, function (Instruments, Composer, Styles, Sfx, Samples) {
	'use strict';

	const { SR, makeRng, WAVES, ENVS, DRUM_NAMES, midiToFreq, renderNote, renderDrum, KIT_IDS, kitNames, Reverb } = Instruments;
	const TARGET_PEAK = 0.75;  // 書き出すときの最大音量（ゲームの効果音が聞こえるよう少し控えめ）

	// ------------------------------------------------------------ 曲データ v2（docs/曲データ形式.md）
	const SONG_VERSION = 2;
	const OLD_FORMAT_MESSAGE = '古い形式なので読み込めません';
	const SONG_KINDS = ['loop', 'jingle', 'introLoop'];
	const SOUNDS = ['synth', 'sample'];  // 音源：合成／サンプル（spec_detail §18）
	// samples.js を読んでいないときの代わり（全部、合成で鳴らす）
	const notReady = () => ({ id: null, zone: null, reason: 'notReady' });
	const NO_SAMPLES = { find: notReady, findDrum: notReady, usesSample: (song, part) => (part.sound || song.sound) === 'sample' };
	const SampleSource = Samples || NO_SAMPLES;
	const METERS = {};  // 拍子ID → Composer.meterInfo（stepsPerBar・stepsPerBeat・beatsPerBar・strong）
	for (const id of Composer.METER_IDS) METERS[id] = Composer.meterInfo(id);
	const MAX_PARTS = 8;
	const MAX_BARS = 64;
	const BPM_RANGE = [30, 300];
	// 今使える楽器ID（楽器の表 Instruments.INSTRUMENTS のうちドラム以外）とドラムキット（キット内の番号ごとの名前）
	const INSTRUMENT_IDS = Object.keys(WAVES);
	const KITS = {};
	for (const id of KIT_IDS) KITS[id] = kitNames(id);
	const isKit = (id) => Object.prototype.hasOwnProperty.call(KITS, id);
	const DEFAULT_SONG = {
		name: '名前なし', kind: 'loop', bpm: 120, meter: '4/4', swing: 0, bars: 16, beats: null, introBars: 0, master: 0.9,
		reverb: { size: 0.5, damp: 0.5, wet: 0.25 }, expression: 0, sound: 'synth', cresc: [], gen: null,
	};
	const DEFAULT_PART = { volume: 0.5, pan: 0, reverbSend: 0, level: 1 };
	// 役割ごとのリバーブの送り量の既定値（spec_detail §11）。曲データに reverbSend が無いときに使う
	const REVERB_SENDS = { drums: 0.1, perc: 0.1, bass: 0.05, melody: 0.3, chord: 0.4, pad: 0.4, counter: 0.3, arp: 0.3 };

	const num = (v, def) => (typeof v === 'number' && Number.isFinite(v) ? v : def);
	const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
	function isOldFormat(song) { return song.version === 1 || (song.version === undefined && Array.isArray(song.tracks)); }

	function meterOf(song) { return METERS[song.meter] || METERS['4/4']; }
	function stepsPerBar(song) { return meterOf(song).stepsPerBar; }
	function stepSamples(song) { return 60 / song.bpm / 4 * SR; }
	// ジングルで beats（拍の数）があれば小節数より優先
	function totalSteps(song) {
		if (song.kind === 'jingle' && song.beats) return song.beats * meterOf(song).stepsPerBeat;
		return song.bars * stepsPerBar(song);
	}
	function lengthSamples(song) { return Math.round(totalSteps(song) * stepSamples(song)); }
	function lengthSeconds(song) { return lengthSamples(song) / SR; }

	// スウィング（spec_detail §5）。音符の [始まり, 長さ]（ステップ、小数あり）を返す。
	// 4/4・3/4 では拍の後半の8分（s % 4 === 2）を swing × 2 ステップ遅らせる。
	// その位置で終わる音符（拍の頭から後半の8分までかかる音）は同じだけ伸ばす。6/8 と swing 0 はそのまま
	function swingNote(song, s, l) {
		const sw = song.meter === '6/8' ? 0 : song.swing || 0;
		if (!(sw > 0)) return [s, l];
		const d = sw * 2;
		const off = (x) => ((x % 4) + 4) % 4 === 2;
		const start = off(s) ? s + d : s;
		const end = off(s + l) ? s + l + d : s + l;
		return [start, Math.max(0.25, end - start)];
	}

	// 足りない項目に既定値を入れ、範囲外を丸めた「新しい」曲データを返す（元は変えない）。
	// version 1 や形式違いは例外（メッセージをそのまま画面に出せる）
	function normalizeSong(src) {
		if (!src || typeof src !== 'object' || Array.isArray(src)) throw new Error('曲データではありません');
		if (isOldFormat(src)) throw new Error(OLD_FORMAT_MESSAGE);
		if (src.version !== SONG_VERSION) throw new Error('曲データの版が違います（version: 2 だけ読み込めます）');
		const s = JSON.parse(JSON.stringify(src));
		const d = DEFAULT_SONG;
		s.name = typeof s.name === 'string' && s.name ? s.name : d.name;
		s.kind = SONG_KINDS.includes(s.kind) ? s.kind : d.kind;
		s.bpm = clamp(num(s.bpm, d.bpm), BPM_RANGE[0], BPM_RANGE[1]);
		s.meter = METERS[s.meter] ? s.meter : d.meter;
		s.swing = s.meter === '6/8' ? 0 : clamp(num(s.swing, d.swing), 0, 0.5);
		s.bars = clamp(Math.round(num(s.bars, d.bars)), 1, MAX_BARS);
		s.beats = s.beats == null || !Number.isFinite(s.beats) ? null : clamp(Math.round(s.beats), 1, MAX_BARS * 4);
		s.introBars = s.kind === 'introLoop' ? clamp(Math.round(num(s.introBars, 0)), 0, s.bars - 1) : 0;
		s.master = clamp(num(s.master, d.master), 0, 2);
		s.expression = clamp(num(s.expression, d.expression), 0, 1);  // 表情の強さ（04c_02）。無い曲は 0＝今までと同じ音
		s.sound = SOUNDS.includes(s.sound) ? s.sound : d.sound;  // 音源（04d_04）。無い曲は合成＝今までと同じ音
		const rv = s.reverb && typeof s.reverb === 'object' ? s.reverb : {};
		s.reverb = { size: clamp(num(rv.size, d.reverb.size), 0, 1), damp: clamp(num(rv.damp, d.reverb.damp), 0, 1), wet: clamp(num(rv.wet, d.reverb.wet), 0, 1) };
		// 強さの変化（04c_03）：[{ from, to（小節。from〜to の間）, a, b（from での倍率 → to での倍率。範囲の外は 1）, parts（id か役割の配列。無ければ全パート）}]
		s.cresc = (Array.isArray(s.cresc) ? s.cresc : []).filter((c) => c && Number.isFinite(c.from) && Number.isFinite(c.to) && c.to > c.from).map((c) => ({
			from: Math.max(0, c.from), to: c.to, a: clamp(num(c.a, 1), 0, 2), b: clamp(num(c.b, 1), 0, 2),
			parts: Array.isArray(c.parts) && c.parts.length ? c.parts.filter((x) => typeof x === 'string') : null,
		}));
		s.gen = s.gen && typeof s.gen === 'object' ? s.gen : null;
		const total = totalSteps(s);
		s.parts = (Array.isArray(s.parts) ? s.parts : []).filter((p) => p && typeof p === 'object').map((p, i) => {
			const role = typeof p.role === 'string' && p.role ? p.role : 'melody';
			const id = typeof p.id === 'string' && p.id ? p.id : role + (i + 1);
			const instrument = typeof p.instrument === 'string' && p.instrument ? p.instrument : (role === 'drums' ? 'kit_chip' : 'square');
			const notes = (Array.isArray(p.notes) ? p.notes : [])
				.filter((n) => n && Number.isFinite(n.s) && Number.isFinite(n.p) && n.s >= 0 && n.s < total)
				.map((n) => {
					const st = Math.round(n.s);
					return { s: st, l: clamp(Math.round(num(n.l, 1)), 1, total - st), p: Math.round(n.p), v: clamp(num(n.v, 1), 0, 1) };
				});
			return {
				id, role, name: typeof p.name === 'string' && p.name ? p.name : (Composer.TRACK_NAMES[role] || id), instrument,
				sound: SOUNDS.includes(p.sound) ? p.sound : null, sampleId: typeof p.sampleId === 'string' && p.sampleId ? p.sampleId : null,  // null＝曲と同じ・対応表どおり
				params: p.params && typeof p.params === 'object' ? p.params : {},
				volume: clamp(num(p.volume, DEFAULT_PART.volume), 0, 1), pan: clamp(num(p.pan, DEFAULT_PART.pan), -1, 1),
				reverbSend: clamp(num(p.reverbSend, num(REVERB_SENDS[role], DEFAULT_PART.reverbSend)), 0, 1),
				level: clamp(Math.round(num(p.level, DEFAULT_PART.level)), 1, 3),
				mute: !!p.mute, solo: !!p.solo, notes,
			};
		});
		return s;
	}

	// 曲データのまちがいを一覧で返す（空ならOK）。normalizeSong の前でも後でも使える
	function validateSong(song) {
		if (!song || typeof song !== 'object' || Array.isArray(song)) return ['曲データではありません'];
		if (isOldFormat(song)) return [OLD_FORMAT_MESSAGE];
		const errs = [];
		if (song.version !== SONG_VERSION) errs.push('version が 2 ではありません');
		if (song.kind !== undefined && !SONG_KINDS.includes(song.kind)) errs.push(`kind「${song.kind}」は使えません（${SONG_KINDS.join(' / ')}）`);
		if (song.meter !== undefined && !METERS[song.meter]) errs.push(`拍子「${song.meter}」は使えません（${Object.keys(METERS).join(' / ')}）`);
		if (song.bpm !== undefined && !(num(song.bpm, 0) >= BPM_RANGE[0] && song.bpm <= BPM_RANGE[1])) errs.push(`テンポは ${BPM_RANGE[0]}～${BPM_RANGE[1]} です`);
		if (song.bars !== undefined && !(num(song.bars, 0) >= 1 && song.bars <= MAX_BARS)) errs.push(`小節数は 1～${MAX_BARS} です`);
		if (song.sound !== undefined && !SOUNDS.includes(song.sound)) errs.push(`音源（sound）「${song.sound}」は使えません（${SOUNDS.join(' / ')}）`);
		if (!Array.isArray(song.parts)) { errs.push('パート（parts）がありません'); return errs; }
		if (song.parts.length === 0) errs.push('パートが1つもありません');
		if (song.parts.length > MAX_PARTS) errs.push(`パートは最大${MAX_PARTS}つです（今は${song.parts.length}）`);
		const ids = new Set();
		song.parts.forEach((p, i) => {
			const label = `パート${i + 1}${p && p.name ? '（' + p.name + '）' : ''}`;
			if (!p || typeof p !== 'object') { errs.push(label + 'の形が違います'); return; }
			if (p.id !== undefined) {
				if (ids.has(p.id)) errs.push(`${label}：id「${p.id}」が重なっています`);
				ids.add(p.id);
			}
			const inst = p.instrument;
			if (inst !== undefined && !INSTRUMENT_IDS.includes(inst) && !isKit(inst)) errs.push(`${label}：楽器ID「${inst}」はまだ使えません`);
			if (p.sound !== undefined && p.sound !== null && !SOUNDS.includes(p.sound)) errs.push(`${label}：音源（sound）「${p.sound}」は使えません（${SOUNDS.join(' / ')}）`);
			if (p.sampleId !== undefined && p.sampleId !== null && (typeof p.sampleId !== 'string' || !p.sampleId)) errs.push(`${label}：sampleId は音源ID の文字列です`);
			if (p.notes !== undefined && !Array.isArray(p.notes)) { errs.push(label + '：notes が配列ではありません'); return; }
			const kit = isKit(inst) ? KITS[inst] : null;
			let bad = 0, outKit = 0;
			for (const n of p.notes || []) {
				if (!n || !Number.isFinite(n.s) || !Number.isFinite(n.p) || (n.l !== undefined && !Number.isFinite(n.l))) bad++;
				else if (kit && (n.p < 0 || n.p >= kit.length)) outKit++;
			}
			if (bad) errs.push(`${label}：数値でない音符が${bad}個あります`);
			if (outKit) errs.push(`${label}：キットにない番号の音符が${outKit}個あります（0～${kit.length - 1}）`);
		});
		return errs;
	}

	// ------------------------------------------------------------ 書き出し（spec_detail §11, §12）
	const JINGLE_TAIL_SEC = 4;   // ジングルの余韻とリバーブを待つ最大の長さ
	const JINGLE_SILENCE = 0.001;  // 最大音量のこの割合（-60dB）より小さくなったら「消えた」とみなす
	const FADE_SEC = 0.01;       // ジングルの最後・イントロの境目で音量を 0 にする長さ
	const HURRY_RATE = { def: 1.25, min: 1.1, max: 1.5 };

	// 強さの変化の倍率（04c_03）：パート tr のステップ step での倍率。cresc が無ければ 1
	function crescFactor(song, tr, step) {
		let f = 1;
		const spb = stepsPerBar(song);
		for (const c of song.cresc) {
			if (c.parts && !c.parts.includes(tr.id) && !c.parts.includes(tr.role)) continue;
			const x = step / spb;
			if (x >= c.from && x <= c.to) f *= c.a + (c.b - c.a) * (x - c.from) / (c.to - c.from);
		}
		return f;
	}
	// 強さの変化があるとき、全体を mix 後に線形に縮めてから丸める（強さの上限で個々の音を潰さない）。m は master。変化が無ければそのまま m
	function limitedMaster(song, m, ...secs) {
		if (!song.cresc.length) return m;
		let raw = 0;
		for (const a of secs) for (let i = 0; i < a.left.length; i++) raw = Math.max(raw, Math.abs(a.left[i]), Math.abs(a.right[i]));
		return raw * m > 1 ? 1 / raw : m;
	}

	// ステップ fromStep～toStep の音符を描き、乾いた音と響きを足した音（丸める前）を返す。
	// wrap が真なら長さぴったりの輪として描く（余韻と響きを頭に回り込ませる）。
	// 偽なら tail サンプルだけ後ろに余白を取り、回り込ませない（音は区間の終わりで切る）。
	// 乾いた音（left/right）と、リバーブへ送る音（sendL/sendR）に分けて足し、最後に響きを混ぜる（docs/sequence/bgm_export.puml）
	// サンプルのパートで合成に替えた音は fb（パートの id → { 理由: 数 }）に数える
	function mixSection(song, playing, fromStep, toStep, wrap, tail, fb) {
		const ss = stepSamples(song);
		const off = Math.round(fromStep * ss);
		const N = Math.round(toStep * ss) - off;
		const B = wrap ? N : N + tail;
		const left = new Float32Array(B), right = new Float32Array(B);
		const noise = makeRng(12345);
		// リバーブを使うのは wet と送り量がどちらも 0 より大きいときだけ（どちらかが 0 なら前と1サンプルも変わらない）
		const useReverb = song.reverb.wet > 0 && playing.some((tr) => tr.reverbSend > 0);
		const sendL = useReverb ? new Float32Array(B) : null, sendR = useReverb ? new Float32Array(B) : null;
		const partL = useReverb ? new Float32Array(B) : null, partR = useReverb ? new Float32Array(B) : null;
		for (const tr of playing) {
			const send = useReverb ? tr.reverbSend : 0;
			// 送るパートは一度パート用の場所に描いてから、乾いた音と送る音に分けて足す
			const outL = send > 0 ? partL : left, outR = send > 0 ? partR : right;
			if (send > 0) { partL.fill(0); partR.fill(0); }
			const kit = isKit(tr.instrument) ? KITS[tr.instrument] : null;
			const exprParams = song.expression ? Object.assign({ expression: song.expression }, tr.params) : tr.params;  // パートの params に expression があればそちらが先
			const out = { L: outL, R: outR, gain: tr.volume, pan: tr.pan, rng: noise, expression: song.expression || 0 };  // 楽器へ渡す出力先（パートの音量・左右・ドラムのノイズ）
			if (SampleSource.usesSample(song, tr)) {
				fb[tr.id] = fb[tr.id] || {};
				Object.assign(out, { samples: SampleSource, sampleId: tr.sampleId, fallback: fb[tr.id], wrap });  // wrap：長い録音の余韻を頭に回り込ませてよいか（ドラム）
			}
			for (const n of tr.notes) {
				if (n.s < fromStep || n.s >= toStep) continue;
				const [ns, nl] = swingNote(song, n.s, n.l);  // 再生と書き出しだけ跳ねる（ピアノロールはそのまま）
				const start = Math.round(ns * ss) - off;
				let vel = n.v === undefined ? 1 : n.v;
				let nparams = exprParams;
				if (song.cresc.length) {
					const f0 = crescFactor(song, tr, n.s);
					if (!kit && nl * ss >= 0.3 * SR) {
						const v1 = Math.max(0, Math.min(1, vel * crescFactor(song, tr, n.s + n.l)));
						if (Math.abs(v1 - vel * f0) > 1e-6) nparams = Object.assign({}, exprParams, { velEnd: v1 });
					}
					vel = Math.max(0, Math.min(1, vel * f0));
				}
				if (kit) {
					if (n.p >= 0 && n.p < kit.length) renderDrum(out, start, tr.instrument, n.p, vel);
				}
				else {
					let dur = Math.max(1, Math.round(nl * ss * 0.92));
					if (!wrap) dur = Math.max(1, Math.min(dur, N - start));  // 区間の外へ伸びる音は区間の終わりで離す
					renderNote(out, start, dur, n.p, vel, tr.instrument, nparams);
				}
			}
			if (send > 0) {
				for (let i = 0; i < B; i++) {
					left[i] += partL[i]; right[i] += partR[i];
					sendL[i] += partL[i] * send; sendR[i] += partR[i] * send;
				}
			}
		}
		if (useReverb) {
			const rv = new Reverb(song.reverb).process(sendL, sendR, wrap);
			for (let i = 0; i < B; i++) { left[i] += rv.L[i]; right[i] += rv.R[i]; }
		}
		return { left, right };
	}

	// 全体の音量 → 音割れしないよう丸める。戻り値はその最大音量
	function saturate(a, m) {
		let peak = 0;
		for (let i = 0; i < a.left.length; i++) {
			a.left[i] = Math.tanh(a.left[i] * m * 1.2);
			a.right[i] = Math.tanh(a.right[i] * m * 1.2);
			peak = Math.max(peak, Math.abs(a.left[i]), Math.abs(a.right[i]));
		}
		return peak;
	}

	// 最後の n サンプルを 0 へ向けてまっすぐ小さくする（最後のサンプルが 0）
	function fadeOut(a, n) {
		const L = a.left.length;
		n = Math.min(n, L);
		for (let j = 0; j < n; j++) {
			const g = (n - 1 - j) / n;
			a.left[L - n + j] *= g;
			a.right[L - n + j] *= g;
		}
	}

	function scale(a, k) {
		for (let i = 0; i < a.left.length; i++) { a.left[i] *= k; a.right[i] *= k; }
	}

	// 合成に替えた数のまとめ：{ notes: 合計, parts: { パートの id: { noMap, notReady, range } } }（理由は samples.js の find。替えていないパートは入れない）
	function fallbackOf(fb) {
		const parts = {};
		let notes = 0;
		for (const id of Object.keys(fb)) for (const why of Object.keys(fb[id])) { notes += fb[id][why]; parts[id] = fb[id]; }
		return { notes, parts };
	}

	// 曲全体を描く。opts は今は使わない（区分03 以降で使う）。kind ごとの戻り値（spec_detail §12）：
	// どれにも fallback（サンプルのはずが合成で鳴らした音符の数。fallbackOf）が付く
	//   loop      … { left, right, sampleRate, peak }。余韻と響きを曲の頭に回り込ませる
	//   jingle    … 同上。回り込ませず、余韻と響きが消えるまで（最大＋4秒）。最後の 10ms で 0 にする
	//   introLoop … 上に加えて { intro: {left,right}, loop: {left,right} }。left/right は intro と loop をつないだもの（試聴用）。
	//               イントロはサンプル数ぴったりで、境目の余韻は 10ms で消す。loop は回り込ませる。音量の倍率は2つで共通
	function render(input, opts) {
		const song = normalizeSong(input);
		const L = lengthSamples(song);
		const total = totalSteps(song);
		const anySolo = song.parts.some((t) => t.solo);
		const playing = song.parts.slice(0, MAX_PARTS).filter((tr) => !(tr.mute || (anySolo && !tr.solo)));
		const m = song.master === undefined ? 0.9 : song.master;
		const fade = Math.round(FADE_SEC * SR);
		const fb = {};

		if (song.kind === 'jingle') {
			const a = mixSection(song, playing, 0, total, false, Math.round(JINGLE_TAIL_SEC * SR), fb);
			const peak = saturate(a, limitedMaster(song, m, a));
			// 余韻と響きが消えたところで切る（曲の長さより短くはしない）
			let end = L;
			for (let i = a.left.length - 1; i >= L; i--) {
				if (Math.abs(a.left[i]) > peak * JINGLE_SILENCE || Math.abs(a.right[i]) > peak * JINGLE_SILENCE) { end = i + 1; break; }
			}
			const out = { left: a.left.slice(0, end), right: a.right.slice(0, end) };
			fadeOut(out, fade);
			const k = peak > 0 ? TARGET_PEAK / peak : 1;
			scale(out, k);
			return { left: out.left, right: out.right, sampleRate: SR, peak: peak * k, fallback: fallbackOf(fb) };
		}

		if (song.kind === 'introLoop' && song.introBars > 0) {
			const introSteps = song.introBars * stepsPerBar(song);
			const ia = mixSection(song, playing, 0, introSteps, false, SR, fb);  // 余白は離した音の余韻が回り込まない長さ（境目より後は捨てる）
			const iN = ia.left.length - SR;
			const intro = { left: ia.left.slice(0, iN), right: ia.right.slice(0, iN) };
			const loop = mixSection(song, playing, introSteps, total, true, 0, fb);
			const mm = limitedMaster(song, m, intro, loop);
			const peak = Math.max(saturate(intro, mm), saturate(loop, mm));
			fadeOut(intro, fade);
			const k = peak > 0 ? TARGET_PEAK / peak : 1;
			scale(intro, k); scale(loop, k);
			const left = new Float32Array(L), right = new Float32Array(L);
			left.set(intro.left); left.set(loop.left, intro.left.length);
			right.set(intro.right); right.set(loop.right, intro.right.length);
			return { left, right, intro, loop, sampleRate: SR, peak: peak * k, fallback: fallbackOf(fb) };
		}

		// ループ曲（イントロが 0 小節のイントロ付きループも、イントロが空のループとして扱う）
		const a = mixSection(song, playing, 0, total, true, 0, fb);
		const peak = saturate(a, limitedMaster(song, m, a));
		const k = peak > 0 ? TARGET_PEAK / peak : 1;
		scale(a, k);
		const r = { left: a.left, right: a.right, sampleRate: SR, peak: peak * k, fallback: fallbackOf(fb) };
		if (song.kind === 'introLoop') { r.intro = { left: new Float32Array(0), right: new Float32Array(0) }; r.loop = { left: a.left, right: a.right }; }
		return r;
	}

	// 急げ版（spec_detail §12）：同じ曲データをテンポ×rate（1.1～1.5、既定 1.25）で書き出す
	function renderHurry(input, rate, opts) {
		const song = normalizeSong(input);
		const r = clamp(num(rate, HURRY_RATE.def), HURRY_RATE.min, HURRY_RATE.max);
		song.bpm = clamp(song.bpm * r, BPM_RANGE[0], BPM_RANGE[1]);
		return render(song, opts);
	}

	// ------------------------------------------------------------ WAV（16bit ステレオ）
	function toWav(left, right) {
		const n = left.length;
		const buf = new ArrayBuffer(44 + n * 4);
		const dv = new DataView(buf);
		const str = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
		str(0, 'RIFF'); dv.setUint32(4, 36 + n * 4, true); str(8, 'WAVE');
		str(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 2, true);
		dv.setUint32(24, SR, true); dv.setUint32(28, SR * 4, true); dv.setUint16(32, 4, true); dv.setUint16(34, 16, true);
		str(36, 'data'); dv.setUint32(40, n * 4, true);
		let o = 44;
		for (let i = 0; i < n; i++) {
			dv.setInt16(o, Math.max(-32768, Math.min(32767, Math.round(left[i] * 32767))), true);
			dv.setInt16(o + 2, Math.max(-32768, Math.min(32767, Math.round(right[i] * 32767))), true);
			o += 4;
		}
		return new Uint8Array(buf);
	}

	const Engine = {
		TARGET_PEAK, SONG_VERSION, SONG_KINDS, SOUNDS, METERS, MAX_PARTS, MAX_BARS, INSTRUMENT_IDS, KITS, DEFAULT_SONG, DEFAULT_PART, REVERB_SENDS,
		normalizeSong, validateSong, stepsPerBar, stepSamples, totalSteps, lengthSamples, lengthSeconds, swingNote, render, renderHurry, toWav, HURRY_RATE,
	};

	// 公開 API（HTML・コマンド版・確認ツールが使う名前）。古い雰囲気（MOODS・PRESETS）は 02_08 で外した
	return {
		Instruments, Composer, Styles, Sfx, Samples, Engine,
		SR, WAVES, ENVS, DRUM_NAMES,
		KEY_NAMES: Composer.KEY_NAMES, TRACK_NAMES: Composer.TRACK_NAMES, RANGES: Composer.RANGES,
		STYLES: Styles.STYLES, getStyle: Styles.getStyle, listStyles: Styles.listStyles, listGenres: Styles.listGenres, GENRE_NAMES: Styles.GENRE_NAMES, SCALES: Composer.SCALES, SCALE_NAMES: Composer.SCALE_NAMES,
		SE_WAVES: Sfx.WAVES, SE_PRESETS: Sfx.PRESETS,
		noteName: Composer.noteName, midiToFreq, totalSteps, lengthSamples, lengthSeconds,
		makeRng, render, renderHurry, renderNote, toWav, INSTRUMENTS: Instruments.INSTRUMENTS,
		normalizeSong, validateSong, stepsPerBar, METERS, meterInfo: Composer.meterInfo, swingNote, MAX_PARTS, MAX_BARS, INSTRUMENT_IDS, KITS,
		generate: Composer.generate, generateStyle: Composer.generateStyle, regeneratePart: Composer.regeneratePart, renderSe: Sfx.render,
	};
});
