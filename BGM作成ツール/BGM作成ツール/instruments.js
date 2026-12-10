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

	// ------------------------------------------------------------ 音色・音の長さ
	const WAVES = {
		square: '矩形波（ピコピコ）',
		pulse25: '矩形波・細め',
		pulse12: '矩形波・とても細い',
		triangle: '三角波（やわらか）',
		saw: 'のこぎり波（ギラギラ）',
		sine: 'サイン波（まるい）',
		pad: 'やわらかシンセ',
		bell: 'ベル（きらきら）',
	};
	const WAVE_GAIN = { square: 0.45, pulse25: 0.45, pulse12: 0.45, triangle: 0.9, saw: 0.45, sine: 0.9, pad: 0.7, bell: 0.75 };
	const ENVS = {
		short: { label: '短く切れる', a: 0.002, d: 0.10, s: 0.0, r: 0.04 },
		normal: { label: 'ふつう', a: 0.005, d: 0.15, s: 0.55, r: 0.08 },
		long: { label: '長く伸びる', a: 0.01, d: 0.40, s: 0.75, r: 0.30 },
		soft: { label: 'ふんわり', a: 0.08, d: 0.50, s: 0.80, r: 0.50 },
	};
	const DRUM_NAMES = ['キック', 'スネア', 'ハイハット', 'オープンハイハット'];

	function midiToFreq(m) { return 440 * Math.pow(2, (m - 69) / 12); }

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

	// 1音を描く。曲の最後からはみ出した余韻は曲の頭に回り込ませるので、ループしてもつなぎ目が出ない
	function renderTone(outL, outR, start, durSamples, freq, wave, env, gain, pan) {
		const L = outL.length;
		const rel = Math.max(1, Math.round(env.r * SR));
		const total = Math.min(durSamples + rel, L);
		const dt = freq / SR;
		const gl = gain * Math.min(1, 1 - pan), gr = gain * Math.min(1, 1 + pan);
		const a = env.a, d = env.d, s = env.s;
		const envAt = (t) => (t < a ? t / a : (t < a + d ? 1 - (1 - s) * (t - a) / d : s));
		const eOff = envAt(durSamples / SR);
		const lpK = 1 - Math.exp(-2 * Math.PI * Math.min(5000, freq * 5) / SR);
		let ph = 0, ph2 = 0, pm = 0, lp = 0;
		for (let i = 0; i < total; i++) {
			const t = i / SR;
			const e = i < durSamples ? envAt(t) : eOff * (1 - (i - durSamples) / rel);
			if (e < 1e-5 && t > a) break;
			let v;
			switch (wave) {
				case 'square': v = oscPulse(ph, dt, 0.5); break;
				case 'pulse25': v = oscPulse(ph, dt, 0.25); break;
				case 'pulse12': v = oscPulse(ph, dt, 0.125); break;
				case 'triangle': v = 4 * Math.abs(ph - 0.5) - 1; break;
				case 'saw': v = oscSaw(ph, dt); break;
				case 'pad': {
					const v2 = oscSaw(ph2, dt * 1.006);
					v = (oscSaw(ph, dt) + v2) * 0.5;
					lp += (v - lp) * lpK;
					v = lp;
					ph2 += dt * 1.006; if (ph2 >= 1) ph2 -= 1;
					break;
				}
				case 'bell':
					v = Math.sin(2 * Math.PI * ph + 1.6 * Math.exp(-t * 7) * Math.sin(2 * Math.PI * pm));
					pm += dt * 3.5; if (pm >= 1) pm -= 1;
					break;
				default: v = Math.sin(2 * Math.PI * ph); break;
			}
			ph += dt; if (ph >= 1) ph -= 1;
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
		WAVES, WAVE_GAIN, ENVS, DRUM_NAMES,
		midiToFreq, oscPulse, oscSaw, renderTone, renderDrum, Reverb,
	};
});
