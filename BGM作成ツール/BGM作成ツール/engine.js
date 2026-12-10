/*
 * BGM作成ツール 音の生成エンジン
 * ブラウザ（BGM作成ツール.html）と Node.js（render_cli.js）の両方で同じ音を作る。
 *
 * 曲データ（song）の形：
 * {
 *   version: 1, name, bpm, bars, master,
 *   gen: { mood, key, seed, partSeeds: { melody, bass, chord, drums } },  // おまかせ生成の条件
 *   tracks: [ { kind, name, wave, env, volume, pan, mute, solo, notes: [ { s, l, p, v } ] } ]
 * }
 * 音符 { s: 開始ステップ, l: 長さ（ステップ）, p: 音の高さ（MIDI番号。ドラムは 0～3）, v: 強さ 0～1 }
 * 1小節 = 16ステップ（16分音符）
 */
(function (root, factory) {
	if (typeof module === 'object' && module.exports) module.exports = factory();
	else root.BgmEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
	'use strict';

	const SR = 44100;
	const STEPS_PER_BAR = 16;
	const TARGET_PEAK = 0.75;  // 書き出すときの最大音量（ゲームの効果音が聞こえるよう少し控えめ）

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
	const NOTE_NAMES = ['ド', 'ド#', 'レ', 'レ#', 'ミ', 'ファ', 'ファ#', 'ソ', 'ソ#', 'ラ', 'ラ#', 'シ'];
	const KEY_NAMES = ['C（ハ）', 'C#', 'D（ニ）', 'D#', 'E（ホ）', 'F（ヘ）', 'F#', 'G（ト）', 'G#', 'A（イ）', 'A#', 'B（ロ）'];
	const TRACK_NAMES = { melody: 'メロディ', bass: 'ベース', chord: '和音', drums: 'ドラム' };
	const KINDS = ['melody', 'bass', 'chord', 'drums'];
	// ピアノロールに出す音の範囲（MIDI番号）
	const RANGES = { melody: [53, 89], chord: [41, 77], bass: [24, 60], drums: [0, 3] };

	function noteName(m) { return NOTE_NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1); }
	function midiToFreq(m) { return 440 * Math.pow(2, (m - 69) / 12); }
	function stepSamples(song) { return 60 / song.bpm / 4 * SR; }
	function totalSteps(song) { return song.bars * STEPS_PER_BAR; }
	function lengthSamples(song) { return Math.round(totalSteps(song) * stepSamples(song)); }
	function lengthSeconds(song) { return lengthSamples(song) / SR; }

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

	// 曲全体を描く。戻り値 { left, right, sampleRate, peak }
	function render(song) {
		const L = lengthSamples(song);
		const left = new Float32Array(L), right = new Float32Array(L);
		const ss = stepSamples(song);
		const anySolo = song.tracks.some((t) => t.solo);
		const noise = makeRng(12345);
		for (const tr of song.tracks) {
			if (tr.mute || (anySolo && !tr.solo)) continue;
			for (const n of tr.notes) {
				if (n.s < 0 || n.s >= totalSteps(song)) continue;
				const start = Math.round(n.s * ss);
				const vel = n.v === undefined ? 1 : n.v;
				if (tr.kind === 'drums') {
					renderDrum(left, right, start, n.p, tr.volume * vel, tr.pan, noise);
				}
				else {
					const dur = Math.max(1, Math.round(n.l * ss * 0.92));
					renderTone(left, right, start, dur, midiToFreq(n.p), tr.wave, ENVS[tr.env] || ENVS.normal,
						tr.volume * vel * (WAVE_GAIN[tr.wave] || 0.5), tr.pan);
				}
			}
		}
		// 全体の音量 → 音割れしないよう丸める → 最大音量をそろえる
		const m = song.master === undefined ? 0.9 : song.master;
		let peak = 0;
		for (let i = 0; i < L; i++) {
			left[i] = Math.tanh(left[i] * m * 1.2);
			right[i] = Math.tanh(right[i] * m * 1.2);
			peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
		}
		const k = peak > 0 ? TARGET_PEAK / peak : 1;
		for (let i = 0; i < L; i++) { left[i] *= k; right[i] *= k; }
		return { left, right, sampleRate: SR, peak: peak * k };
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

	// ------------------------------------------------------------ おまかせ生成
	const MAJOR = [0, 2, 4, 5, 7, 9, 11];
	const MINOR = [0, 2, 3, 5, 7, 8, 10];

	const MOODS = {
		calm: {
			label: '落ち着いた', minor: false,
			progs: [[0, 5, 3, 4], [0, 4, 5, 3], [3, 4, 0, 0], [5, 3, 0, 4], [0, 3, 5, 4]],
			rhythms: [
				[[0, 4], [4, 4], [8, 8]], [[0, 6], [6, 2], [8, 4], [12, 4]],
				[[0, 8], [8, 4], [12, 4]], [[0, 4], [4, 2], [6, 2], [8, 8]],
			],
			ending: [[0, 4], [4, 4], [8, 8]],
			tracks: {
				melody: { wave: 'bell', env: 'long', volume: 0.5, pan: 0 },
				bass: { wave: 'triangle', env: 'long', volume: 0.6, pan: 0 },
				chord: { wave: 'sine', env: 'normal', volume: 0.28, pan: -0.2 },
				drums: { volume: 0.35, pan: 0.1 },
			},
		},
		bright: {
			label: '明るい', minor: false,
			progs: [[0, 4, 5, 3], [3, 4, 0, 5], [0, 3, 4, 4], [5, 3, 4, 0], [0, 5, 3, 4]],
			rhythms: [
				[[0, 2], [2, 2], [4, 2], [6, 2], [8, 4], [12, 4]], [[0, 3], [3, 3], [6, 2], [8, 2], [10, 2], [12, 4]],
				[[0, 4], [4, 2], [6, 2], [8, 6], [14, 2]], [[0, 2], [4, 2], [6, 2], [8, 2], [10, 2], [12, 2], [14, 2]],
			],
			ending: [[0, 2], [2, 2], [4, 4], [8, 8]],
			tracks: {
				melody: { wave: 'square', env: 'normal', volume: 0.4, pan: 0 },
				bass: { wave: 'triangle', env: 'normal', volume: 0.7, pan: 0 },
				chord: { wave: 'pulse25', env: 'short', volume: 0.25, pan: -0.25 },
				drums: { volume: 0.55, pan: 0.1 },
			},
		},
		intense: {
			label: '激しい', minor: true,
			progs: [[0, 5, 6, 0], [0, 3, 6, 5], [5, 6, 0, 0], [0, 6, 5, 4], [0, 5, 2, 6]],
			rhythms: [
				[[0, 2], [2, 1], [3, 1], [4, 2], [6, 2], [8, 2], [10, 2], [12, 4]],
				[[0, 1], [1, 1], [2, 2], [4, 1], [5, 1], [6, 2], [8, 4], [12, 2], [14, 2]],
				[[0, 3], [3, 3], [6, 2], [8, 3], [11, 3], [14, 2]],
				[[0, 2], [2, 2], [4, 2], [6, 2], [8, 1], [9, 1], [10, 2], [12, 2], [14, 2]],
			],
			ending: [[0, 2], [2, 2], [4, 2], [6, 2], [8, 8]],
			tracks: {
				melody: { wave: 'pulse25', env: 'normal', volume: 0.4, pan: 0 },
				bass: { wave: 'saw', env: 'short', volume: 0.5, pan: 0 },
				chord: { wave: 'pulse12', env: 'short', volume: 0.22, pan: -0.25 },
				drums: { volume: 0.65, pan: 0.1 },
			},
		},
	};

	// ゲームで使うファイル名と、おすすめの条件
	const PRESETS = [
		{ id: 'title', label: 'タイトル用（落ち着いた）', file: 'bgm_title', mood: 'calm', bpm: 96, key: 0, bars: 16 },
		{ id: 'game', label: 'ゲーム用（明るい）', file: 'bgm_game', mood: 'bright', bpm: 150, key: 2, bars: 16 },
		{ id: 'result', label: 'リザルト用（明るい・ゆったり）', file: 'bgm_result', mood: 'bright', bpm: 116, key: 5, bars: 8 },
		{ id: 'title2', label: 'タイトル用2（落ち着いた）※ゲーム側は次の段階で対応', file: 'bgm_title2', mood: 'calm', bpm: 88, key: 7, bars: 16 },
		{ id: 'game_normal', label: 'ゲーム用・ふつう ※ゲーム側は次の段階で対応', file: 'bgm_game_normal', mood: 'bright', bpm: 160, key: 9, bars: 16 },
		{ id: 'game_hard', label: 'ゲーム用・むずかしい（激しい）※ゲーム側は次の段階で対応', file: 'bgm_game_hard', mood: 'intense', bpm: 172, key: 9, bars: 16 },
	];

	function blockLabels(blocks) {
		const table = {
			1: ['A'], 2: ['A', 'A2'], 3: ['A', 'A2', 'B'], 4: ['A', 'A2', 'B', 'A3'],
			5: ['A', 'A2', 'B', 'B2', 'A3'], 6: ['A', 'A2', 'B', 'B2', 'A', 'A3'],
			7: ['A', 'A2', 'B', 'A3', 'A', 'B', 'A3'], 8: ['A', 'A2', 'B', 'A3', 'A', 'A2', 'B', 'A3'],
		};
		return table[blocks] || table[4];
	}

	function melodyBase(key) { return 60 + (key > 5 ? key - 12 : key); }

	// 「明るめ」にしたときの和音の進行（長調。暗い和音を減らす）と音色
	const BRIGHT = {
		calm: {
			progs: [[0, 4, 5, 3], [3, 4, 0, 0], [0, 3, 4, 0], [0, 5, 3, 4], [3, 0, 4, 0]],
			tracks: { chord: { wave: 'triangle', env: 'normal', volume: 0.3, pan: -0.2 }, drums: { volume: 0.4, pan: 0.1 } },
		},
		bright: {
			progs: [[0, 4, 5, 3], [3, 4, 0, 5], [0, 3, 4, 4], [0, 3, 0, 4], [3, 4, 2, 5]],
			tracks: { melody: { wave: 'pulse25', env: 'normal', volume: 0.42, pan: 0 }, chord: { wave: 'square', env: 'short', volume: 0.22, pan: -0.25 }, drums: { volume: 0.6, pan: 0.1 } },
		},
		intense: {
			progs: [[0, 4, 5, 3], [0, 5, 3, 4], [0, 3, 4, 4], [3, 4, 0, 0], [0, 4, 3, 4]],
			tracks: { melody: { wave: 'square', env: 'normal', volume: 0.4, pan: 0 }, chord: { wave: 'pulse25', env: 'short', volume: 0.22, pan: -0.25 } },
		},
	};
	const BRIGHT_BPM_ADD = 8;  // 明るめのときのおすすめテンポの上げ幅

	// おまかせ生成。params = { mood, bpm, key, bars, seed, partSeeds, name, bright }
	// bright（明るめ）が false のときは、これまでと同じ曲になる
	function generate(params) {
		const mood = MOODS[params.mood] || MOODS.bright;
		const bright = !!params.bright;
		const brightSet = bright ? (BRIGHT[params.mood] || BRIGHT.bright) : null;
		const scale = mood.minor && !bright ? MINOR : MAJOR;
		const progs = bright ? brightSet.progs : mood.progs;
		const degLo = bright ? 2 : 0, degHi = bright ? 13 : 11;  // 明るめはメロディを少し高く
		const seed = params.seed >>> 0;
		const ps = Object.assign({ melody: seed + 1, bass: seed + 2, chord: seed + 3, drums: seed + 4 }, params.partSeeds || {});
		const bars = Math.max(4, Math.min(32, Math.round(params.bars / 4) * 4));
		const melBase = melodyBase(params.key);
		const deg2midi = (base, deg) => { const o = Math.floor(deg / 7); return base + o * 12 + scale[deg - o * 7]; };

		// 和音の進行（Aの部分とBの部分で別の進行）
		const prng = makeRng(hash('prog', seed));
		const progA = pick(prng, progs);
		let progB = pick(prng, progs);
		for (let i = 0; i < 5 && progB === progA; i++) progB = pick(prng, progs);
		const labels = blockLabels(bars / 4);
		const chordOf = []; // 小節ごとの和音（音階の何番目の音から作るか）
		labels.forEach((lb) => { const pr = lb[0] === 'B' ? progB : progA; for (let k = 0; k < 4; k++) chordOf.push(pr[k]); });

		const tracks = {};
		for (const kind of KINDS) {
			tracks[kind] = Object.assign({ kind, name: TRACK_NAMES[kind], wave: 'square', env: 'normal', mute: false, solo: false, notes: [] }, mood.tracks[kind],
				bright ? brightSet.tracks[kind] : null);
		}

		// ベース・和音・ドラムは、雰囲気ごとの型からAの部分・Bの部分でそれぞれ選ぶ
		// 型の音符 [ステップ, 長さ, 根音からの半音の数]
		const BASS = {
			calm: [
				[[0, 8, 0], [8, 8, 7]],
				[[0, 12, 0], [12, 4, 7]],
				[[0, 4, 0], [4, 4, 7], [8, 4, 12], [12, 4, 7]],
				[[0, 6, 0], [6, 2, 7], [8, 8, 0]],
			],
			bright: [
				[[0, 2, 0], [2, 2, 12], [4, 2, 0], [6, 2, 12], [8, 2, 0], [10, 2, 12], [12, 2, 0], [14, 2, 7]],
				[[0, 3, 0], [3, 3, 0], [6, 2, 7], [8, 3, 0], [11, 3, 0], [14, 2, 7]],
				[[0, 2, 0], [2, 2, 0], [4, 2, 7], [6, 2, 0], [8, 2, 12], [10, 2, 0], [12, 2, 7], [14, 2, 5]],
				[[0, 4, 0], [4, 2, 12], [6, 2, 0], [8, 4, 7], [12, 2, 12], [14, 2, 7]],
			],
			intense: [
				[[0, 2, 0], [2, 1, 0], [3, 1, 0], [4, 2, 0], [6, 2, 12], [8, 2, 0], [10, 1, 0], [11, 1, 0], [12, 2, 12], [14, 2, 7]],
				[...Array(16).keys()].map((s) => [s, 1, [0, 0, 12, 0][s % 4]]),
				[[0, 2, 0], [2, 2, 0], [4, 2, 12], [6, 2, 0], [8, 2, 0], [10, 2, 10], [12, 2, 12], [14, 2, 7]],
				[[0, 3, 0], [3, 3, 0], [6, 2, 0], [8, 3, 0], [11, 3, 12], [14, 2, 10]],
			],
		}[params.mood] || [[[0, 4, 0], [4, 4, 0], [8, 4, 0], [12, 4, 0]]];
		const brng = makeRng(hash('bass', ps.bass));
		const bassFor = { A: pick(brng, BASS), B: pick(brng, BASS) };
		for (let b = 0; b < bars; b++) {
			const letter = labels[Math.floor(b / 4)][0];
			const root = deg2midi(melBase - 24, chordOf[b]);
			const toNext = b % 4 === 3 && brng() < 0.5;  // まとまりの終わりで次の和音へつなぐ
			for (const [st, len, semi] of bassFor[letter]) {
				const p = toNext && st >= 12 ? root + (st === 12 ? 7 : 5) : root + semi;
				tracks.bass.notes.push({ s: b * 16 + st, l: len, p, v: st % 4 === 0 ? 1 : 0.8 });
			}
		}

		// 和音。t: 和音の何番目の音か（0 根音, 1 3度, 2 5度, 3 1オクターブ上）。'all' は3つ同時
		const CHORD = {
			calm: [
				{ step: 2, seq: [0, 1, 2, 3, 2, 1, 0, 1] },
				{ step: 2, seq: [0, 2, 1, 3, 1, 2, 0, 2] },
				{ step: 2, seq: [0, 1, 2, 1, 3, 2, 1, 2] },
				{ hits: [[0, 8], [8, 8]] },
			],
			bright: [
				{ hits: [[2, 2], [6, 2], [10, 2], [14, 2]] },
				{ hits: [[0, 3], [3, 3], [6, 2], [8, 3], [11, 3], [14, 2]] },
				{ step: 2, seq: [0, 1, 2, 3, 0, 1, 2, 3] },
				{ hits: [[0, 4], [6, 2], [8, 4], [14, 2]] },
			],
			intense: [
				{ step: 1, seq: [0, 2, 3, 2] },
				{ step: 1, seq: [0, 1, 2, 3] },
				{ step: 1, seq: [3, 2, 1, 0] },
				{ hits: [[0, 2], [2, 2], [4, 2], [6, 2], [8, 2], [10, 2], [12, 2], [14, 2]] },
			],
		}[params.mood] || [{ hits: [[0, 4], [4, 4], [8, 4], [12, 4]] }];
		const crng = makeRng(hash('chord', ps.chord));
		const chordFor = { A: pick(crng, CHORD), B: pick(crng, CHORD) };
		for (let b = 0; b < bars; b++) {
			const letter = labels[Math.floor(b / 4)][0];
			const c = chordOf[b];
			const tones = [deg2midi(melBase - 12, c), deg2midi(melBase - 12, c + 2), deg2midi(melBase - 12, c + 4), deg2midi(melBase - 12, c + 7)];
			const pat = chordFor[letter];
			if (pat.seq) {
				for (let i = 0; i * pat.step < 16; i++) {
					tracks.chord.notes.push({ s: b * 16 + i * pat.step, l: pat.step, p: tones[pat.seq[i % pat.seq.length]], v: i % 2 === 0 ? 1 : 0.75 });
				}
			}
			else {
				for (const [st, len] of pat.hits) for (let k = 0; k < 3; k++) tracks.chord.notes.push({ s: b * 16 + st, l: len, p: tones[k], v: 0.85 });
			}
		}

		// ドラム。k キック, s スネア, h ハイハット, o オープンハイハット（ステップと強さ）
		const DRUMS = {
			calm: [
				{ k: [[0, 0.8], [10, 0.5]], s: [[8, 0.4]], h: [[2, 0.35], [6, 0.35], [10, 0.35], [14, 0.35]] },
				{ k: [[0, 0.8], [8, 0.6]], h: [[4, 0.3], [12, 0.3]] },
				{ k: [[0, 0.8]], s: [[4, 0.3], [12, 0.3]], h: [[2, 0.3], [6, 0.3], [10, 0.3], [14, 0.3]] },
			],
			bright: [
				{ k: [[0, 1], [8, 1]], s: [[4, 0.9], [12, 0.9]], h: [0, 2, 4, 6, 8, 10, 12, 14].map((x) => [x, x % 4 ? 0.3 : 0.45]) },
				{ k: [[0, 1], [6, 0.7], [8, 1]], s: [[4, 0.9], [12, 0.9]], h: [0, 2, 4, 6, 8, 10, 12].map((x) => [x, 0.35]), o: [[14, 0.4]] },
				{ k: [[0, 1], [3, 0.7], [8, 1], [11, 0.7]], s: [[4, 0.9], [12, 0.9]], h: [0, 2, 4, 6, 8, 10, 12, 14].map((x) => [x, 0.35]) },
			],
			intense: [
				{ k: [[0, 1], [4, 1], [8, 1], [12, 1]], s: [[4, 1], [12, 1]], h: [...Array(16).keys()].map((x) => [x, x % 2 ? 0.2 : 0.4]), o: [[14, 0.4]] },
				{ k: [[0, 1], [2, 0.8], [8, 1], [10, 0.8]], s: [[4, 1], [12, 1]], h: [...Array(16).keys()].map((x) => [x, x % 2 ? 0.2 : 0.4]) },
				{ k: [[0, 1], [10, 1]], s: [[8, 1]], h: [...Array(16).keys()].map((x) => [x, x % 2 ? 0.25 : 0.45]) },
			],
		}[params.mood] || [{ k: [[0, 1], [8, 1]], s: [[4, 1], [12, 1]] }];
		const drng = makeRng(hash('drums', ps.drums));
		const drumFor = { A: pick(drng, DRUMS), B: pick(drng, DRUMS) };
		const fills = { calm: [], bright: [[14, 0.6], [15, 0.8]], intense: [[12, 0.5], [13, 0.65], [14, 0.8], [15, 0.95]] }[params.mood] || [];
		const withFill = drng() < 0.8;
		for (let b = 0; b < bars; b++) {
			const letter = labels[Math.floor(b / 4)][0];
			const pat = drumFor[letter];
			const add = (st, p, v) => tracks.drums.notes.push({ s: b * 16 + st, l: 1, p, v });
			const fill = withFill && b % 4 === 3 && fills.length > 0;
			for (const [st, v] of pat.k || []) add(st, 0, v);
			for (const [st, v] of pat.s || []) if (!(fill && st >= fills[0][0])) add(st, 1, v);
			for (const [st, v] of pat.h || []) add(st, 2, v);
			for (const [st, v] of pat.o || []) if (!fill) add(st, 3, v);
			if (fill) for (const [st, v] of fills) add(st, 1, v);
			// 明るめ：落ち着いた曲は4分音符のハイハットでリズムを軽く、他はオープンハイハットで華やかに
			if (bright) {
				if (params.mood === 'calm') for (const st of [0, 4, 8, 12]) add(st, 2, 0.22);
				else if (!(pat.o || []).length && !fill && b % 2 === 1) add(14, 3, 0.35);
			}
		}
		// メロディ：4小節のまとまりごとに作り、同じ記号（A など）の部分は同じメロディをくり返す
		let prevDeg = 4;
		labels.forEach((lb, bi) => {
			const letter = lb[0];
			for (let k = 0; k < 4; k++) {
				const b = bi * 4 + k;
				const varied = k === 3 && lb !== letter;  // A2・A3 は最後の小節だけ変える
				const r = makeRng(hash('mel', ps.melody, varied ? lb : letter, k));
				const isEnd = k === 3;
				const rhythm = isEnd && !varied ? mood.ending : pick(r, mood.rhythms);
				const c = chordOf[b];
				const chordDegs = [c, c + 2, c + 4, c - 7, c - 5, c - 3, c + 7].concat(bright ? [c + 9] : []).filter((d) => d >= degLo && d <= degHi);
				if (k === 0) prevDeg = (letter === 'B' ? 6 : 4) + degLo;
				rhythm.forEach(([st, len], ni) => {
					let deg;
					const last = ni === rhythm.length - 1;
					if (isEnd && last) {
						const roots = [c, c + 7, c - 7].concat(bright ? [c + 14] : []).filter((d) => d >= degLo && d <= degHi);
						deg = roots.reduce((x, y) => (Math.abs(y - prevDeg) < Math.abs(x - prevDeg) ? y : x));
					}
					else if (st % 4 === 0) {
						const sorted = chordDegs.slice().sort((x, y) => Math.abs(x - prevDeg) - Math.abs(y - prevDeg));
						deg = sorted[Math.min(sorted.length - 1, r() < 0.7 ? 0 : 1)];
					}
					else {
						deg = prevDeg + pick(r, [-2, -1, -1, 1, 1, 2]);
					}
					deg = Math.max(degLo, Math.min(degHi, deg));
					tracks.melody.notes.push({ s: b * 16 + st, l: len, p: deg2midi(melBase, deg), v: st % 4 === 0 ? 1 : 0.85 });
					prevDeg = deg;
				});
			}
		});

		return {
			version: 1,
			name: params.name || (mood.label + 'の曲'),
			bpm: params.bpm,
			bars,
			master: 0.9,
			gen: Object.assign({ mood: params.mood, key: params.key, seed, partSeeds: ps }, bright ? { bright: true } : {}),
			tracks: KINDS.map((k) => tracks[k]),
		};
	}

	// 1つのパートだけ作り直す（他のパートと音色の設定はそのまま）
	function regeneratePart(song, kind, newSeed) {
		const g = song.gen || { mood: 'bright', key: 0, seed: 1, partSeeds: {} };
		const partSeeds = Object.assign({}, g.partSeeds, { [kind]: newSeed >>> 0 });
		const fresh = generate({ mood: g.mood, bpm: song.bpm, key: g.key, bars: song.bars, seed: g.seed, partSeeds, bright: !!g.bright });
		const tr = song.tracks.find((t) => t.kind === kind);
		const nt = fresh.tracks.find((t) => t.kind === kind);
		if (tr && nt) tr.notes = nt.notes;
		song.gen = Object.assign({}, g, { partSeeds });
		return song;
	}

	// ------------------------------------------------------------ 効果音
	const SE_WAVES = { sine2: '倍音つきサイン波（ゲームの仮の音と同じ）', sine: 'サイン波', square: '矩形波', triangle: '三角波', saw: 'のこぎり波' };
	const SE_PRESETS = [
		{ file: 'se_type', label: '正しく打った', wave: 'sine2', notes: [[1400, 35]], volume: 0.35, slide: 1, noise: 0 },
		{ file: 'se_miss', label: 'ミス', wave: 'sine2', notes: [[160, 140]], volume: 0.6, slide: 0.8, noise: 0.15 },
		{ file: 'se_word', label: '1単語打ち終えた', wave: 'sine2', notes: [[880, 60], [1320, 110]], volume: 0.5, slide: 1, noise: 0 },
		{ file: 'se_cursor', label: 'カーソル移動', wave: 'sine2', notes: [[660, 45]], volume: 0.45, slide: 1, noise: 0 },
		{ file: 'se_decide', label: '決定', wave: 'sine2', notes: [[990, 60], [1480, 100]], volume: 0.5, slide: 1, noise: 0 },
		{ file: 'se_start', label: 'スタート', wave: 'sine2', notes: [[523, 90], [659, 90], [784, 90], [1046, 200]], volume: 0.5, slide: 1, noise: 0 },
		{ file: 'se_finish', label: 'ゲーム終了', wave: 'sine2', notes: [[1046, 120], [784, 120], [659, 120], [523, 300]], volume: 0.5, slide: 1, noise: 0 },
		{ file: 'se_levelup', label: 'レベルアップ', wave: 'sine2', notes: [[784, 70], [988, 70], [1318, 180]], volume: 0.5, slide: 1, noise: 0 },
		{ file: 'se_combo', label: 'コンボレベルアップ', wave: 'sine2', notes: [[880, 60], [1175, 60], [1760, 140]], volume: 0.45, slide: 1, noise: 0 },
	];

	function renderSe(se) {
		let total = 0;
		for (const [, ms] of se.notes) total += Math.round(SR * ms / 1000);
		const out = new Float32Array(Math.max(1, total));
		const nrng = makeRng(777);
		let pos = 0, ph = 0;
		for (const [freq, ms] of se.notes) {
			const len = Math.round(SR * ms / 1000);
			for (let i = 0; i < len; i++) {
				const k = i / len;
				const f = freq * Math.pow(se.slide || 1, k);
				const dt = f / SR;
				let v;
				switch (se.wave) {
					case 'square': v = oscPulse(ph, dt, 0.5) * 0.5; break;
					case 'triangle': v = 4 * Math.abs(ph - 0.5) - 1; break;
					case 'saw': v = oscSaw(ph, dt) * 0.5; break;
					case 'sine': v = Math.sin(2 * Math.PI * ph); break;
					default: v = (Math.sin(2 * Math.PI * ph) + 0.3 * Math.sin(4 * Math.PI * ph)) / 1.3; break;
				}
				if (se.noise) v = v * (1 - se.noise) + (nrng() * 2 - 1) * se.noise;
				const env = (1 - k) * Math.min(1, i / (SR * 0.003));  // だんだん小さく・プチノイズ防止
				ph += dt; if (ph >= 1) ph -= 1;
				out[pos + i] = v * env * (se.volume || 0.5);
			}
			pos += len;
		}
		return { left: out, right: out, sampleRate: SR };
	}

	return {
		SR, STEPS_PER_BAR, WAVES, ENVS, DRUM_NAMES, KEY_NAMES, TRACK_NAMES, KINDS, RANGES, MOODS, PRESETS, SE_WAVES, SE_PRESETS,
		MAJOR, MINOR, BRIGHT_BPM_ADD, noteName, midiToFreq, totalSteps, lengthSamples, lengthSeconds, melodyBase,
		makeRng, render, renderTone, toWav, generate, regeneratePart, renderSe,
	};
});
