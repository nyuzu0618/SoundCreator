/*
 * BGM作成ツール 楽器（音色・発音・ドラム）と共通の道具（乱数）
 * 読み込み順は 1番目（ほかのファイルが使う）。BgmEngine.Instruments にぶら下がる。
 */
(function (root, factory) {
	if (typeof module === 'object' && module.exports) module.exports = factory();
	else { root.BgmEngine = root.BgmEngine || {}; root.BgmEngine.Instruments = factory(); }
})(typeof self !== 'undefined' ? self : this, function () {
	'use strict';

	const SR = 44100;

	// ------------------------------------------------------------ 乱数（シードが同じなら同じ曲になる）
	function makeRng(seed) {
		let a = (seed >>> 0) || 1;
		return function () {
			a = (a + 0x6D2B79F5) | 0;
			let t = Math.imul(a ^ (a >>> 15), 1 | a);
			t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
			return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
		};
	}
	function pick(rng, arr) { return arr[Math.floor(rng() * arr.length) % arr.length]; }
	function hash(...xs) {
		let h = 2166136261;
		for (const x of xs) {
			const s = String(x);
			for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
		}
		return h >>> 0;
	}

	// ------------------------------------------------------------ 音の長さ（エンベロープ）
	const ENVS = {
		short: { label: '短く切れる', a: 0.002, d: 0.10, s: 0.0, r: 0.04 },
		normal: { label: 'ふつう', a: 0.005, d: 0.15, s: 0.55, r: 0.08 },
		long: { label: '長く伸びる', a: 0.01, d: 0.40, s: 0.75, r: 0.30 },
		soft: { label: 'ふんわり', a: 0.08, d: 0.50, s: 0.80, r: 0.50 },
	};
	const DRUM_NAMES = ['キック', 'スネア', 'ハイハット', 'オープンハイハット'];

	function midiToFreq(m) { return 440 * Math.pow(2, (m - 69) / 12); }

	// ------------------------------------------------------------ 楽器の表（spec_detail §9）
	// id・label（名前）・category（chip / acoustic / drum）・method（osc / fm / ks / stack / additive / noise / kit）・
	// params（方式ごとの既定値。パートの params で上書きできる）・range（音域 [低い MIDI, 高い MIDI]。生成器はこの中で作る。外の音も鳴らす）・
	// env（既定のエンベロープ。ENVS の名前）・gain（楽器ごとの音量のそろえ）
	// velBright：強さ（v）で明るさを変える量（0 で変えない。1 で v に比例）
	const INSTRUMENTS = [
		{ id: 'square', label: '矩形波（ピコピコ）', category: 'chip', method: 'osc', params: { wave: 'pulse', duty: 0.5 }, range: [36, 96], env: 'normal', gain: 0.45 },
		{ id: 'pulse25', label: '矩形波・細め', category: 'chip', method: 'osc', params: { wave: 'pulse', duty: 0.25 }, range: [36, 96], env: 'normal', gain: 0.45 },
		{ id: 'pulse12', label: '矩形波・とても細い', category: 'chip', method: 'osc', params: { wave: 'pulse', duty: 0.125 }, range: [36, 96], env: 'normal', gain: 0.45 },
		{ id: 'triangle', label: '三角波（やわらか）', category: 'chip', method: 'osc', params: { wave: 'triangle' }, range: [24, 84], env: 'normal', gain: 0.9 },
		{ id: 'saw', label: 'のこぎり波（ギラギラ）', category: 'chip', method: 'osc', params: { wave: 'saw' }, range: [36, 96], env: 'normal', gain: 0.45 },
		{ id: 'sine', label: 'サイン波（まるい）', category: 'chip', method: 'osc', params: { wave: 'sine' }, range: [24, 96], env: 'normal', gain: 0.9 },
		// 今の pad：ずらした2本ののこぎり波＋1次ローパス（遮断＝音の高さ×lpMul、上限 lpMax）
		{ id: 'pad', label: 'やわらかシンセ', category: 'chip', method: 'stack', params: { wave: 'saw', detune: [1, 1.006], lpMul: 5, lpMax: 5000, velBright: 0 }, range: [36, 88], env: 'normal', gain: 0.7 },
		// 今の bell：周波数比 3.5、深さ 1.6 を毎秒 7 の速さで減らす FM
		{ id: 'bell', label: 'ベル（きらきら）', category: 'chip', method: 'fm', params: { ratio: 3.5, depth: 1.6, depthDecay: 7, velBright: 0 }, range: [48, 108], env: 'normal', gain: 0.75 },
		// ---- 生楽器風・FM（spec_detail §9）。env はオブジェクト（exp＝減衰の時定数 秒。指数で s へ近づく）
		// エレピ：比 1.003（整数から少しずらしてゆれる）の体＋比 14 の金属っぽいアタック（速く消える）
		{ id: 'epiano', label: 'エレクトリックピアノ', category: 'acoustic', method: 'fm',
			params: { ratio: 1.003, depth: 1.3, depthDecay: 1.5, depthFloor: 0.25, ratio2: 14, depth2: 1.8, depthDecay2: 30, velBright: 0.7 },
			range: [40, 96], env: { a: 0.002, d: 0, s: 0, r: 0.25, exp: 1.2 }, gain: 0.8 },
		// ブラス：比 1:1、深さを音量の形で動かす（大きいほど明るい）。立ち上がり遅め
		{ id: 'brass', label: 'ブラス', category: 'acoustic', method: 'fm',
			params: { ratio: 1, depth: 4.5, depthFollow: true, velBright: 0.6, vibRate: 5, vibDepth: 0.004, vibDelay: 0.35 },
			range: [40, 84], env: { a: 0.05, d: 0.25, s: 0.75, r: 0.12 }, gain: 0.55 },
		// 鐘・チャイム：整数でない比 5:7（1.4）、深さ 10 から減らす。長く減衰
		{ id: 'tubularbell', label: '鐘・チャイム', category: 'acoustic', method: 'fm',
			params: { ratio: 1.4, depth: 10, depthDecay: 1.2, depthFloor: 0.08, velBright: 0.5 },
			range: [55, 96], env: { a: 0.001, d: 0, s: 0, r: 2.0, exp: 1.8 }, gain: 0.55 },
		// マリンバ：整数比 4、弱い変調（速く消える）、打つような速い減衰
		{ id: 'marimba', label: 'マリンバ・木琴', category: 'acoustic', method: 'fm',
			params: { ratio: 4, depth: 1.2, depthDecay: 40, velBright: 0.6 },
			range: [45, 96], env: { a: 0.001, d: 0, s: 0, r: 0.08, exp: 0.22 }, gain: 0.9 },
		// ビブラフォン：マリンバより長い減衰＋音量を 5Hz で揺らす
		{ id: 'vibraphone', label: 'ビブラフォン', category: 'acoustic', method: 'fm',
			params: { ratio: 4, depth: 0.7, depthDecay: 12, velBright: 0.5, tremRate: 5, tremDepth: 0.35 },
			range: [53, 89], env: { a: 0.001, d: 0, s: 0, r: 0.5, exp: 1.4 }, gain: 0.85 },
		// クラリネット：比 4 で奇数倍音（1・3・5・7…）を強く。弱い変調、遅い立ち上がり、遅れてビブラート
		{ id: 'clarinet', label: 'クラリネット・木管', category: 'acoustic', method: 'fm',
			params: { ratio: 4, depth: 1.4, depthFollow: true, velBright: 0.5, vibRate: 5, vibDepth: 0.003, vibDelay: 0.4 },
			range: [50, 91], env: { a: 0.06, d: 0.2, s: 0.85, r: 0.1 }, gain: 0.65 },
		// ---- 生楽器風・Karplus-Strong（弦をはじく）。bright＝明るさ 0～1、decay＝C4 で音が 1/1000 になる秒数、
		// decayPitch＝高さによる減衰の変え方（低いほど長く）、pluck＝はじく位置 0～0.5（0 で使わない）。音量のエンベロープは離すまで一定
		{ id: 'guitar', label: 'ギター', category: 'acoustic', method: 'ks',
			params: { bright: 0.55, decay: 2.4, decayPitch: 0.5, pluck: 0.18, velBright: 0.6 },
			range: [40, 88], env: { a: 0.001, d: 0, s: 1, r: 0.12 }, gain: 1.1 },
		{ id: 'harp', label: 'ハープ', category: 'acoustic', method: 'ks',
			params: { bright: 0.75, decay: 3.2, decayPitch: 0.5, pluck: 0.3, soft: 0.006, velBright: 0.5 },
			range: [24, 103], env: { a: 0.004, d: 0, s: 1, r: 0.6 }, gain: 1.5 },
		{ id: 'pizzicato', label: 'ピチカート・琴', category: 'acoustic', method: 'ks',
			params: { bright: 0.6, decay: 0.45, decayPitch: 0.4, pluck: 0.12, velBright: 0.6 },
			range: [36, 96], env: { a: 0.001, d: 0, s: 1, r: 0.08 }, gain: 1.2 },
	];
	const INSTRUMENT_MAP = {};
	for (const d of INSTRUMENTS) INSTRUMENT_MAP[d.id] = d;
	function getInstrument(id) { return INSTRUMENT_MAP[id] || null; }
	// 前からある名前（画面の選択肢・音量のそろえ）。表から作る
	const WAVES = {}, WAVE_GAIN = {};
	for (const d of INSTRUMENTS) if (d.category !== 'drum') { WAVES[d.id] = d.label; WAVE_GAIN[d.id] = d.gain; }

	// ------------------------------------------------------------ 発音
	// 帯域制限（ギザギザ音のノイズを減らす）
	function blep(t, dt) {
		if (t < dt) { t /= dt; return t + t - t * t - 1; }
		if (t > 1 - dt) { t = (t - 1) / dt; return t * t + t + t + 1; }
		return 0;
	}
	function oscPulse(ph, dt, duty) {
		let v = ph < duty ? 1 : -1;
		v += blep(ph, dt);
		v -= blep((ph - duty + 1) % 1, dt);
		return v;
	}
	function oscSaw(ph, dt) { return 2 * ph - 1 - blep(ph, dt); }

	// 強さで明るさを変える倍率。amount 0 なら 1（音は変わらない）
	function brightness(amount, vel) { return amount ? 1 - amount + amount * vel : 1; }

	// 方式ごとの「1音の声」を作る関数。(p＝合わせたパラメータ, freq, vel, seed) → 1サンプルごとに voice(t, e)（e＝音量のエンベロープ）を呼ぶと値を返す
	const METHODS = {
		// 1つの波形（チップ系）
		osc(p, freq) {
			const dt = freq / SR;
			let ph = 0;
			const adv = () => { ph += dt; if (ph >= 1) ph -= 1; };
			switch (p.wave) {
				case 'pulse': { const duty = p.duty; return () => { const v = oscPulse(ph, dt, duty); adv(); return v; }; }
				case 'triangle': return () => { const v = 4 * Math.abs(ph - 0.5) - 1; adv(); return v; };
				case 'saw': return () => { const v = oscSaw(ph, dt); adv(); return v; };
				default: return () => { const v = Math.sin(2 * Math.PI * ph); adv(); return v; };
			}
		},
		// 重ねた波形：detune の倍率ごとにのこぎり波を重ね、1次ローパスをかける。強さで遮断を開ける
		stack(p, freq, vel) {
			const dt = freq / SR;
			const mul = p.detune;
			const n = mul.length;
			const ph = new Float64Array(n);
			const dts = mul.map((m) => (m === 1 ? dt : dt * m));
			const lpK = 1 - Math.exp(-2 * Math.PI * Math.min(p.lpMax, freq * p.lpMul * brightness(p.velBright, vel)) / SR);
			let lp = 0;
			return () => {
				let v = oscSaw(ph[0], dts[0]);
				for (let k = 1; k < n; k++) v += oscSaw(ph[k], dts[k]);
				v *= 1 / n;
				lp += (v - lp) * lpK;
				for (let k = 0; k < n; k++) { ph[k] += dts[k]; if (ph[k] >= 1) ph[k] -= 1; }
				return lp;
			};
		},
		// Karplus-Strong：1周期ぶんのノイズを入れ、[a, 1-2a, a] のフィルター（遅延がちょうど1サンプル）を通して循環させる。
		// 周期 P＝SR÷高さ の端数は線形補間で合わせる。減衰：高さ f の基本の音が decay×(261.6÷f)^decayPitch 秒で 1/1000 になるよう、
		// 1周ごとの音量 g をフィルターの減り分も入れて決める（低い音ほど長く、速すぎない）。強さが強いほど明るい（ノイズとフィルターを開ける）
		ks(p, freq, vel, seed) {
			const P = SR / freq;
			const Pi = Math.floor(P), fr = P - Pi;
			const be = Math.min(1, Math.max(0, p.bright * brightness(p.velBright, vel)));
			const a = 0.25 - 0.15 * be;  // フィルターの強さ（0.25 で一番暗い）
			const w = 2 * Math.PI * freq / SR;
			const hLoss = Math.abs(1 - 2 * a + 2 * a * Math.cos(w)) * Math.sqrt((1 - fr) * (1 - fr) + fr * fr + 2 * fr * (1 - fr) * Math.cos(w));
			const t60 = p.decay * Math.pow(261.63 / freq, p.decayPitch || 0);
			const g = Math.min(0.99999, Math.pow(10, -3 / (t60 * freq)) / hLoss);
			// はじく音：シード付きのノイズ → 1次ローパス（明るさ）→ はじく位置のくし形 →（やわらかく）→ 平均を 0 に → 最大を 1 に
			const rng = makeRng(seed);
			const exLen = Math.max(2, Math.round(P));
			const exc = new Float64Array(exLen);
			const k = 0.12 + 0.88 * be;
			let lp = 0, mean = 0;
			for (let i = 0; i < exLen; i++) { lp += (rng() * 2 - 1 - lp) * k; exc[i] = lp; }
			const pd = p.pluck ? Math.max(1, Math.round(exLen * p.pluck)) : 0;
			if (pd) for (let i = exLen - 1; i >= pd; i--) exc[i] -= exc[i - pd];
			const soft = p.soft ? Math.max(1, Math.round(p.soft * SR)) : 0;  // 入れ始めをやわらかく（ハープ）
			if (soft) for (let i = 0; i < exLen && i < soft; i++) exc[i] *= i / soft;
			for (let i = 0; i < exLen; i++) mean += exc[i];
			mean /= exLen;  // 平均（直流）は循環で消えにくいので、やわらかくしたあとで引く
			let pk = 0;
			for (let i = 0; i < exLen; i++) { exc[i] -= mean; pk = Math.max(pk, Math.abs(exc[i])); }
			if (pk > 0) for (let i = 0; i < exLen; i++) exc[i] /= pk;  // 最大を 1 にそろえる（音ごとの音量のばらつきを減らす）
			const M = Pi + 4;
			const h = new Float64Array(M);
			let n = 0;
			const y = (j) => (j < 0 ? 0 : h[j % M]);
			return () => {
				const b = n - Pi;  // y(n - P) ＝ (1-fr)・y[b] ＋ fr・y[b-1]
				const d0 = (1 - fr) * y(b + 1) + fr * y(b);       // y(n - P + 1)
				const d1 = (1 - fr) * y(b) + fr * y(b - 1);       // y(n - P)
				const d2 = (1 - fr) * y(b - 1) + fr * y(b - 2);   // y(n - P - 1)
				const v = (n < exLen ? exc[n] : 0) + g * (a * d0 + (1 - 2 * a) * d1 + a * d2);
				h[n % M] = v;
				n++;
				return v;
			};
		},
		// FM：キャリア（音の高さ）をモジュレーター（高さ×ratio）で揺らす。強さで深さを変える（velBright）。
		// 深さのエンベロープ：depthDecay の速さで depth×depthFloor まで減る。depthFollow なら音量のエンベロープの形でも動く。
		// 2つ目のモジュレーター（ratio2・depth2・depthDecay2）はキャリアへ並べて足す。
		// tremRate・tremDepth：音量の揺れ。vibRate・vibDepth（高さの比）・vibDelay（秒）：遅れて始まるビブラート
		fm(p, freq, vel) {
			const dt = freq / SR;
			const dm = dt * p.ratio;
			const bright = brightness(p.velBright, vel);
			const depth = p.depth * bright;
			const decay = p.depthDecay || 0;
			const floor = p.depthFloor || 0;
			const follow = !!p.depthFollow;
			const two = p.ratio2 !== undefined;
			const dm2 = two ? dt * p.ratio2 : 0, depth2 = two ? p.depth2 * bright : 0, decay2 = p.depthDecay2 || 0;
			const trem = p.tremRate ? 2 * Math.PI * p.tremRate / SR : 0, tremDepth = p.tremDepth || 0;
			const vib = p.vibRate ? 2 * Math.PI * p.vibRate / SR : 0, vibDepth = p.vibDepth || 0, vibDelay = p.vibDelay || 0;
			let ph = 0, pm = 0, pm2 = 0, i = 0;
			return (_t, e) => {
				const t = i++ / SR;
				let d = floor ? depth * (floor + (1 - floor) * Math.exp(-t * decay)) : depth * Math.exp(-t * decay);
				if (follow) d *= e;
				let mod = d * Math.sin(2 * Math.PI * pm);
				if (two) {
					mod += depth2 * Math.exp(-t * decay2) * Math.sin(2 * Math.PI * pm2);
					pm2 += dm2; if (pm2 >= 1) pm2 -= 1;
				}
				let v = Math.sin(2 * Math.PI * ph + mod);
				if (trem) v *= 1 - tremDepth * (0.5 - 0.5 * Math.cos(trem * i));
				let k = 1;
				if (vib && t > vibDelay) k = 1 + vibDepth * Math.min(1, (t - vibDelay) * 2) * Math.sin(vib * i);
				pm += dm * k; if (pm >= 1) pm -= 1;
				ph += k === 1 ? dt : dt * k; if (ph >= 1) ph -= 1;
				return v;
			};
		},
	};

	// 使うエンベロープ。チップ系はパートの env（ENVS の名前）。生楽器風は楽器の既定（パートの名前は使わない）。
	// どちらも params.env にオブジェクト { a, d, s, r, exp } を書けば上書きできる
	function envOf(def, penv) {
		if (penv && typeof penv === 'object') return penv;
		if (def.category === 'chip' && ENVS[penv]) return ENVS[penv];
		return typeof def.env === 'object' ? def.env : (ENVS[def.env] || ENVS.normal);
	}

	// 1音を描く（楽器の入口）。out は { L, R, gain（パートの音量）, pan }。start・dur はサンプル数。vel は強さ 0～1。
	// params はパートの params（env や方式のパラメータ）で、楽器の既定値を上書きする。
	// 曲の最後からはみ出した余韻は曲の頭に回り込ませるので、ループしてもつなぎ目が出ない
	function renderNote(out, start, dur, midi, vel, instId, params) {
		const def = INSTRUMENT_MAP[instId] || INSTRUMENT_MAP.sine;
		const p = params ? Object.assign({}, def.params, params) : def.params;
		const env = envOf(def, p.env);
		const freq = midiToFreq(midi);
		const method = METHODS[def.method] || METHODS.osc;
		const voice = method(p, freq, vel, hash(def.id, midi, start, vel));  // ノイズのシード：同じ曲なら同じ音
		const gain = (out.gain === undefined ? 1 : out.gain) * vel * (INSTRUMENT_MAP[instId] ? def.gain : 0.5);
		renderEnv(out.L, out.R, start, dur, voice, env, gain, out.pan || 0);
	}

	// 声 voice にエンベロープをかけて足す（前の renderTone と同じ計算）
	function renderEnv(outL, outR, start, durSamples, voice, env, gain, pan) {
		const L = outL.length;
		const rel = Math.max(1, Math.round(env.r * SR));
		const total = Math.min(durSamples + rel, L);
		const gl = gain * Math.min(1, 1 - pan), gr = gain * Math.min(1, 1 + pan);
		const a = env.a, d = env.d, s = env.s;
		const ex = env.exp;  // あれば、立ち上がりのあと時定数 ex 秒で s へ指数で近づく（打楽器・弦の減衰）
		const envAt = ex ? (t) => (t < a ? t / a : s + (1 - s) * Math.exp(-(t - a) / ex))
			: (t) => (t < a ? t / a : (t < a + d ? 1 - (1 - s) * (t - a) / d : s));
		const eOff = envAt(durSamples / SR);
		for (let i = 0; i < total; i++) {
			const t = i / SR;
			const e = i < durSamples ? envAt(t) : eOff * (1 - (i - durSamples) / rel);
			if (e < 1e-5 && t > a) break;
			const v = voice(t, e);
			const idx = (start + i) % L;
			outL[idx] += v * e * gl;
			outR[idx] += v * e * gr;
		}
	}

	function renderDrum(outL, outR, start, type, gain, pan, rng) {
		const L = outL.length;
		const len = Math.min(L, Math.round([0.35, 0.2, 0.05, 0.3][type] * SR));
		const gl = gain * Math.min(1, 1 - pan), gr = gain * Math.min(1, 1 + pan);
		let ph = 0, prev = 0;
		for (let i = 0; i < len; i++) {
			const t = i / SR;
			let v;
			if (type === 0) {
				const f = 45 + 110 * Math.exp(-t * 35);
				ph += f / SR;
				v = Math.sin(2 * Math.PI * ph) * Math.exp(-t * 8);
			}
			else {
				const n = rng() * 2 - 1;
				const hp = n - prev; prev = n;  // 高い音だけ残す
				if (type === 1) v = hp * 0.45 * Math.exp(-t * 18) + Math.sin(2 * Math.PI * 185 * t) * 0.35 * Math.exp(-t * 30);
				else if (type === 2) v = hp * 0.3 * Math.exp(-t * 90);
				else v = hp * 0.22 * Math.exp(-t * 14);
			}
			const idx = (start + i) % L;
			outL[idx] += v * gl;
			outR[idx] += v * gr;
		}
	}

	// ------------------------------------------------------------ フィルター（状態変数フィルター・TPT 方式。どの周波数でも安定）
	// step(v, fc, res) のあと lp（低い音を通す）・bp（帯域）・hp（高い音を通す）を読む。res は 0～1（共鳴）
	function makeSvf() {
		let ic1 = 0, ic2 = 0, lastFc = -1, lastRes = -1, a1 = 0, a2 = 0, a3 = 0, k = 2;
		const f = { lp: 0, bp: 0, hp: 0 };
		f.step = function (v, fc, res) {
			if (fc !== lastFc || res !== lastRes) {
				const g = Math.tan(Math.PI * Math.min(SR * 0.49, Math.max(10, fc)) / SR);
				k = 2 - 1.96 * Math.min(1, Math.max(0, res));
				a1 = 1 / (1 + g * (g + k)); a2 = g * a1; a3 = g * a2;
				lastFc = fc; lastRes = res;
			}
			const v3 = v - ic2, v1 = a1 * ic1 + a2 * v3, v2 = ic2 + a2 * ic1 + a3 * v3;
			ic1 = 2 * v1 - ic1; ic2 = 2 * v2 - ic2;
			f.lp = v2; f.bp = v1; f.hp = v - k * v1 - v2;
			return f;
		};
		return f;
	}

	// ------------------------------------------------------------ 金属音（spec_detail §10）
	// 6個の矩形波を整数比にならない周波数で混ぜ、中高音を通すフィルター（帯域）をかける
	const METAL_FREQS = [205.3, 304.4, 369.6, 522.7, 540, 800];
	const METAL_BAND = 35;  // フィルターの中心＝いちばん低い周波数 × これ

	// 1サンプルずつ鳴らす関数を返す。ratio で全体の高さを変える（1 で freqs のまま）
	function makeMetal(freqs) {
		freqs = freqs || METAL_FREQS;
		const ph = new Float64Array(freqs.length);
		const svf = makeSvf();
		return function (ratio) {
			let v = 0;
			for (let k = 0; k < freqs.length; k++) {
				const dt = Math.min(0.45, freqs[k] * ratio / SR);
				v += oscPulse(ph[k], dt, 0.5);
				ph[k] += dt; if (ph[k] >= 1) ph[k] -= 1;
			}
			const fc = Math.min(12000, Math.max(1000, freqs[0] * ratio * METAL_BAND));
			return svf.step(v / 3, fc, 0.3).bp;
		};
	}

	// out（モノラル）の start から dur サンプル、金属音を足す。だんだん消える（最後でほぼ無音）。vel は音量
	function metallic(out, start, dur, freqs, vel) {
		const osc = makeMetal(freqs);
		const atk = Math.round(SR * 0.001);
		for (let i = 0; i < dur; i++) {
			const idx = start + i;
			if (idx >= out.length) break;
			const e = Math.exp(-6.9 * i / dur) * Math.min(1, (i + 1) / atk) * (1 - i / dur);
			const v = osc(1) * e * vel;
			if (idx >= 0) out[idx] += v;
		}
	}

	// ------------------------------------------------------------ リバーブ（Freeverb 方式・パブリックドメイン）spec_detail §11
	// 並列のローパス付きコムフィルター8つ → 直列のオールパスフィルター4つ。右は遅延を 23 サンプル（44.1kHz 換算）長くする
	const REVERB_COMB = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617];
	const REVERB_ALLPASS = [556, 441, 341, 225];
	const REVERB_SPREAD = 23;
	const REVERB_IN_GAIN = 0.015;   // 入力の音量（Freeverb の fixedgain）
	const REVERB_WET_SCALE = 3;     // 出力の音量（Freeverb の scalewet）
	const REVERB_LOOP_MIN_SEC = 4;  // ループ曲：1周がこれより短ければ、2周より多く回して残響を落ち着かせる
	const REVERB_LOOP_MAX_PASSES = 8;

	// size・damp・wet は 0～1。process は響きだけ（乾いた音は含まない）を返す
	function Reverb(opts) {
		opts = opts || {};
		this.size = opts.size === undefined ? 0.5 : opts.size;
		this.damp = opts.damp === undefined ? 0.5 : opts.damp;
		this.wet = opts.wet === undefined ? 0.25 : opts.wet;
	}

	// 片側（L か R）のフィルター一式
	function reverbChannel(spread, size, damp) {
		const sc = SR / 44100;
		const combs = REVERB_COMB.map((n) => ({ buf: new Float32Array(Math.max(1, Math.round((n + spread) * sc))), i: 0, store: 0 }));
		const aps = REVERB_ALLPASS.map((n) => ({ buf: new Float32Array(Math.max(1, Math.round((n + spread) * sc))), i: 0 }));
		const fb = size * 0.28 + 0.7, d1 = damp * 0.4, d2 = 1 - d1;
		return function (x) {
			let out = 0;
			for (let k = 0; k < 8; k++) {
				const c = combs[k];
				const y = c.buf[c.i];
				c.store = y * d2 + c.store * d1;
				c.buf[c.i] = x + c.store * fb;
				if (++c.i >= c.buf.length) c.i = 0;
				out += y;
			}
			for (let k = 0; k < 4; k++) {
				const a = aps[k];
				const b = a.buf[a.i];
				a.buf[a.i] = out + b * 0.5;
				if (++a.i >= a.buf.length) a.i = 0;
				out = b - out;
			}
			return out;
		};
	}

	// inL・inR（同じ長さ）を通した響きを返す。
	// loop が真なら入力を周期とみなし、2周以上つなげて処理して最後の1周を使う（残響が曲の頭に回り込み、つなぎ目が出ない）
	Reverb.prototype.process = function (inL, inR, loop) {
		const N = inL.length;
		const outL = new Float32Array(N), outR = new Float32Array(N);
		if (!N || !(this.wet > 0)) return { L: outL, R: outR };
		const chL = reverbChannel(0, this.size, this.damp), chR = reverbChannel(REVERB_SPREAD, this.size, this.damp);
		const g = this.wet * REVERB_WET_SCALE;
		const passes = loop ? Math.min(REVERB_LOOP_MAX_PASSES, Math.max(2, 1 + Math.ceil(REVERB_LOOP_MIN_SEC * SR / N))) : 1;
		for (let p = 0; p < passes; p++) {
			const last = p === passes - 1;
			for (let i = 0; i < N; i++) {
				const x = (inL[i] + inR[i]) * REVERB_IN_GAIN;
				const l = chL(x), r = chR(x);
				if (last) { outL[i] = l * g; outR[i] = r * g; }
			}
		}
		return { L: outL, R: outR };
	};

	return {
		SR, makeRng, pick, hash,
		INSTRUMENTS, getInstrument, WAVES, WAVE_GAIN, ENVS, DRUM_NAMES,
		midiToFreq, oscPulse, oscSaw, renderNote, renderDrum, Reverb,
		makeSvf, METAL_FREQS, makeMetal, metallic,
	};
});
