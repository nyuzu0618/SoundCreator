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
		// ---- 生楽器風・重ねた波形（今の pad を一般化）。spread＝外側の本のずらし（セント）、spreadLow＝低音域でのずらしの倍率
		// ストリングス：のこぎり波5本を ±10セント、2段のローパスで高い音を削る。遅い立ち上がり、遅れてビブラート
		{ id: 'strings', label: 'ストリングス', category: 'acoustic', method: 'stack',
			params: { wave: 'saw', voices: 5, spread: 10, center: 2, spreadLow: 0.4, randPhase: true, lpMul: 4, lpMin: 1400, lpMax: 5000, lpPoles: 2, velBright: 0.5,
				vibRate: 5.2, vibDepth: 0.0035, vibDelay: 0.4 },
			range: [36, 96], env: { a: 0.12, d: 0.3, s: 0.85, r: 0.35 }, gain: 1.6 },
		// パッド：ストリングスよりやわらか。3本・ずらし少なめ、フィルターを閉じ気味、とても遅い立ち上がり
		{ id: 'synthpad', label: 'パッド', category: 'acoustic', method: 'stack',
			params: { wave: 'saw', voices: 3, spread: 7, center: 1.5, spreadLow: 0.5, randPhase: true, lpMul: 2, lpMin: 500, lpMax: 2000, lpPoles: 2, velBright: 0.3,
				vibRate: 4.5, vibDepth: 0.002, vibDelay: 0.6 },
			range: [36, 88], env: { a: 0.35, d: 0.5, s: 0.8, r: 0.8 }, gain: 1.7 },
		// 合唱風：細い矩形波3本を重ね、「アー」の母音に近い3つの帯域（700・1150・2600Hz）で中域を強める
		{ id: 'choir', label: '合唱風', category: 'acoustic', method: 'stack',
			params: { wave: 'pulse', duty: 0.2, voices: 3, spread: 8, center: 2, spreadLow: 0.5, randPhase: true, lpMul: 6, lpMin: 1500, lpMax: 6000, velBright: 0.4,
				formants: [[700, 0.75, 1.0], [1150, 0.75, 0.7], [2600, 0.7, 0.35]], formantDry: 0.3, vibRate: 5, vibDepth: 0.003, vibDelay: 0.3 },
			range: [48, 84], env: { a: 0.18, d: 0.3, s: 0.85, r: 0.4 }, gain: 0.7 },
		// 合唱（母音つき）04b_05：のこぎり波5本をゆっくり揺らし（chorus）、母音 vowel（a・e・i・o・u）の3つの帯域＋歌手の共鳴（singer。2800Hz 付近）で形を作る
		{ id: 'choir2', label: '合唱（母音つき）', category: 'acoustic', method: 'stack',
			params: { wave: 'saw', voices: 5, spread: 10, center: 3, spreadLow: 0.5, randPhase: true, chorus: true, chorusDepth: 2, lpMul: 8, lpMin: 2000, lpMax: 7000, lpPoles: 1, velBright: 0.4,
				vowel: 'a', singer: 0.5, singerFreq: 2800, singerRes: 0.8, formantDry: 0.15,
				noise: 0.03, noiseDecay: 0.08, noiseSus: 0.015, noiseMul: 4, noiseMax: 6000, noiseRes: 0.2, noiseVel: 0.5,
				vibRate: 5, vibDepth: 0.004, vibDelay: 0.35 },
			range: [48, 84], env: { a: 0.2, d: 0.3, s: 0.85, r: 0.45 }, gain: 1.6 },
		// ---- 生楽器風・加算合成
		// オルガン：1・2・3・4・6・8 倍のサイン波を重ねる。音量ほぼ一定、立ち上がりに小さなクリック
		{ id: 'organ', label: 'オルガン', category: 'acoustic', method: 'additive',
			params: { harm: [1, 2, 3, 4, 6, 8], amps: [1, 0.8, 0.5, 0.35, 0.25, 0.2], velBright: 0, noise: 0.08, noiseDecay: 0.004, noiseMul: 6, noiseRes: 0.2 },
			range: [36, 96], env: { a: 0.008, d: 0, s: 1, r: 0.06 }, gain: 1.0 },
		// オルガン（ドローバー）04b_05：drawbars＝16'・5⅓'・8'・4'・2⅔'・2'・1⅗'・1⅓'・1' の量 0～8（1段 3dB）。
		// パーカッション（percHarm 倍の速く消える音）と、ゆるい揺らぎ（ロータリー風。rotRate・rotDepth・rotPitch）
		{ id: 'organ2', label: 'オルガン（ドローバー）', category: 'acoustic', method: 'additive',
			params: { drawbars: [8, 8, 8, 6, 0, 0, 0, 0, 0], perc: 0.6, percHarm: 3, percDecay: 0.5, rotRate: 0.8, rotDepth: 0.25, rotPitch: 0.0008,
				velBright: 0, noise: 0.08, noiseDecay: 0.004, noiseMul: 6, noiseRes: 0.2 },
			range: [36, 96], env: { a: 0.008, d: 0, s: 1, r: 0.06 }, gain: 1.1 },
		// フルート：サイン波（少しの倍音）＋立ち上がりの息のノイズ（少し残る）＋遅れてくるビブラート
		{ id: 'flute', label: 'フルート・オカリナ', category: 'acoustic', method: 'additive',
			params: { harm: [1, 2, 3, 4], amps: [1, 0.22, 0.07, 0.03], velBright: 0.5, noise: 0.5, noiseDecay: 0.05, noiseSus: 0.05, noiseMul: 1.5, noiseRes: 0.6,
				vibRate: 5, vibDepth: 0.004, vibDelay: 0.3 },
			range: [60, 96], env: { a: 0.04, d: 0.1, s: 0.9, r: 0.12 }, gain: 0.8 },
		// ピアノ風：倍音を少し高くずらした加算＋ハンマーのノイズ。高い音ほど・上の倍音ほど減衰が速い（声の中で減らすので音量のエンベロープは一定）
		{ id: 'pianolike', label: 'ピアノ風', category: 'acoustic', method: 'additive',
			params: { harm: [1, 2, 3, 4, 5, 6, 7, 8], amps: [1, 0.5, 0.32, 0.22, 0.15, 0.1, 0.07, 0.05], inharm: 0.0004, decay: 3.5, decayPitch: 0.7, partialDecay: 0.35,
				velBright: 0.6, noise: 0.4, noiseDecay: 0.006, noiseMul: 4, noiseMax: 6000, noiseRes: 0.3 },
			range: [28, 100], env: { a: 0.001, d: 0, s: 1, r: 0.18 }, gain: 1.3 },
		// ピアノ 04b_05：非調和性 B を高さで変え（C4 で inharm、1オクターブごとに 2^inharmOct 倍）、
		// 1音を 1～3本の弦（unisonSplit より低いと 1本・2本）で鳴らし、わずかにずらして（unison セント）うならせる
		{ id: 'piano2', label: 'ピアノ', category: 'acoustic', method: 'additive',
			params: { harm: [1, 2, 3, 4, 5, 6, 7, 8], amps: [1, 0.5, 0.32, 0.22, 0.15, 0.1, 0.07, 0.05], inharm: 0.0004, inharmOct: 1, unison: 1.2, unisonSplit: [35, 47],
				decay: 3.5, decayPitch: 0.7, partialDecay: 0.35,
				velBright: 0.6, noise: 0.4, noiseDecay: 0.006, noiseMul: 4, noiseMax: 6000, noiseRes: 0.3 },
			range: [28, 100], env: { a: 0.001, d: 0, s: 1, r: 0.18 }, gain: 1.3 },
		// ティンパニ（音程付き）04b_05：膜の部分音 1.00:1.50:1.98:2.44、強さ 5:4:3:1、上の部分音ほど速く消える＋打つ瞬間のノイズ。
		// ドラムキットのティンパニ（kit_* の 11 番）は残す
		{ id: 'timpani', label: 'ティンパニ（音程付き）', category: 'acoustic', method: 'additive',
			params: { harm: [1, 1.5, 1.98, 2.44], amps: [5, 4, 3, 1], decays: [3.5, 2.2, 1.6, 0.9], decayPitch: 0.3, velBright: 0.6,
				noise: 0.6, noiseDecay: 0.01, noiseMul: 4, noiseMax: 2500, noiseRes: 0.25, noiseVel: 0.5 },
			range: [38, 57], env: { a: 0.001, d: 0, s: 1, r: 0.6 }, gain: 0.9 },
		// ---- 生楽器風・鍵盤打楽器（加算合成。部分音の比率 harm と部分音ごとの減衰 decays を表に書く。基本音以外は速く消える）04b_01
		// 鉄琴：棒の部分音 1:2.756:5.404:8.933。上の部分音ほどとても速く消え、基本音が長く残る。マレットの硬い音
		{ id: 'glockenspiel', label: '鉄琴・グロッケン', category: 'acoustic', method: 'additive',
			params: { harm: [1, 2.756, 5.404, 8.933], amps: [1, 0.45, 0.22, 0.1], decays: [3.0, 0.7, 0.25, 0.1], decayPitch: 0.3, velBright: 0.6,
				noise: 0.25, noiseDecay: 0.002, noiseMul: 2, noiseMax: 9000, noiseRes: 0.2 },
			range: [72, 108], env: { a: 0.001, d: 0, s: 1, r: 0.3 }, gain: 1.1 },
		// シロフォン：基本音＋3倍前後（共鳴管で 3倍に合わせる）＋少しの 6倍。短く乾いた減衰、木を打つ音
		{ id: 'xylophone', label: 'シロフォン', category: 'acoustic', method: 'additive',
			params: { harm: [1, 3.0, 6.1], amps: [1, 0.35, 0.08], decays: [0.6, 0.22, 0.06], decayPitch: 0.5, velBright: 0.6,
				noise: 0.4, noiseDecay: 0.003, noiseMul: 3, noiseMax: 7000, noiseRes: 0.3 },
			range: [65, 108], env: { a: 0.001, d: 0, s: 1, r: 0.1 }, gain: 1.2 },
		// チェレスタ：やわらかい鐘。ほぼ整数の部分音（4倍だけ少し高い）を弱めに。立ち上がりを少しやわらかく、打つ音は小さく
		{ id: 'celesta', label: 'チェレスタ', category: 'acoustic', method: 'additive',
			params: { harm: [1, 2, 3.01, 4.2], amps: [1, 0.22, 0.07, 0.04], decays: [2.2, 0.6, 0.25, 0.12], decayPitch: 0.4, velBright: 0.5,
				noise: 0.08, noiseDecay: 0.002, noiseMul: 2, noiseMax: 8000, noiseRes: 0.2 },
			range: [60, 108], env: { a: 0.003, d: 0, s: 1, r: 0.4 }, gain: 1.0 },
		// オルゴール：櫛の歯（片持ちの棒）の部分音 1:6.27 と少しの 2倍。高音で短く響く。はじく小さな音
		{ id: 'musicbox', label: 'オルゴール', category: 'acoustic', method: 'additive',
			params: { harm: [1, 2, 6.27], amps: [1, 0.12, 0.3], decays: [1.4, 0.35, 0.05], decayPitch: 0.4, velBright: 0.5,
				noise: 0.12, noiseDecay: 0.0015, noiseMul: 3, noiseMax: 10000, noiseRes: 0.3 },
			range: [72, 108], env: { a: 0.001, d: 0, s: 1, r: 0.15 }, gain: 1.05 },
		// 比較用：部分音 1:4:10 のマリンバ（marimba は FM のまま変えない）。基本音が長め、4倍・10倍は速く消える
		{ id: 'marimba2', label: 'マリンバ（加算）', category: 'acoustic', method: 'additive',
			params: { harm: [1, 4, 10], amps: [1, 0.3, 0.08], decays: [0.9, 0.18, 0.05], decayPitch: 0.5, velBright: 0.6,
				noise: 0.3, noiseDecay: 0.003, noiseMul: 2, noiseMax: 5000, noiseRes: 0.3 },
			range: [45, 96], env: { a: 0.001, d: 0, s: 1, r: 0.1 }, gain: 1.1 },
		// ---- 生楽器風・リード（加算合成。奇数倍音が中心＋偶数倍音を少し残す。小さなリードのノイズ、遅れてビブラート）04b_02
		// オーボエ：鼻にかかった細い音。奇数倍音を強く、上の倍音も残す
		{ id: 'oboe', label: 'オーボエ', category: 'acoustic', method: 'additive',
			params: { harm: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], amps: [1, 0.25, 0.7, 0.2, 0.45, 0.12, 0.25, 0.06, 0.12, 0.04], velBright: 0.6,
				noise: 0.08, noiseDecay: 0.03, noiseSus: 0.02, noiseMul: 3, noiseMax: 7000, noiseRes: 0.3, noiseVel: 0.5,
				vibRate: 5.5, vibDepth: 0.003, vibDelay: 0.3 },
			range: [58, 91], env: { a: 0.03, d: 0.1, s: 0.9, r: 0.08 }, gain: 1.25 },
		// ファゴット：低い木管。オーボエより倍音が少なくやわらかい
		{ id: 'bassoon', label: 'ファゴット', category: 'acoustic', method: 'additive',
			params: { harm: [1, 2, 3, 4, 5, 6, 7, 8], amps: [1, 0.3, 0.6, 0.2, 0.3, 0.1, 0.12, 0.05], velBright: 0.5,
				noise: 0.06, noiseDecay: 0.04, noiseSus: 0.015, noiseMul: 4, noiseMax: 4000, noiseRes: 0.3, noiseVel: 0.5,
				vibRate: 5, vibDepth: 0.002, vibDelay: 0.4 },
			range: [34, 75], env: { a: 0.04, d: 0.12, s: 0.9, r: 0.1 }, gain: 1.2 },
		// サックス：倍音が多く明るい。強さで明るさとノイズが大きく変わる。ビブラートは深め
		{ id: 'sax', label: 'サックス', category: 'acoustic', method: 'additive',
			params: { harm: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], amps: [1, 0.35, 0.8, 0.3, 0.6, 0.2, 0.4, 0.12, 0.25, 0.08, 0.15, 0.05], velBright: 0.8,
				noise: 0.12, noiseDecay: 0.03, noiseSus: 0.04, noiseMul: 2.5, noiseMax: 6000, noiseRes: 0.25, noiseVel: 0.7,
				vibRate: 5, vibDepth: 0.005, vibDelay: 0.25 },
			range: [49, 81], env: { a: 0.025, d: 0.15, s: 0.85, r: 0.1 }, gain: 1.5 },
		// ---- 生楽器風・ブラス（FM。比 1:1、変調の深さ＝指数を音量に比例させる depthFollow。立ち上がりのあと少し下がるので出だしが一番明るい）04b_02
		// ホルン：やわらかく丸い（深さ小さめ）。立ち上がり遅め
		{ id: 'horn', label: 'ホルン', category: 'acoustic', method: 'fm',
			params: { ratio: 1, depth: 2.6, depthFollow: true, velBright: 0.6, vibRate: 4.8, vibDepth: 0.002, vibDelay: 0.45 },
			range: [41, 77], env: { a: 0.06, d: 0.3, s: 0.7, r: 0.15 }, gain: 0.6 },
		// トロンボーン：ブラスより低く、強く吹くと明るい
		{ id: 'trombone', label: 'トロンボーン', category: 'acoustic', method: 'fm',
			params: { ratio: 1, depth: 4, depthFollow: true, velBright: 0.7, vibRate: 5, vibDepth: 0.002, vibDelay: 0.4 },
			range: [40, 72], env: { a: 0.045, d: 0.25, s: 0.7, r: 0.12 }, gain: 0.55 },
		// チューバ：低音域専用。深さ小さめで太く、立ち上がり遅め
		{ id: 'tuba', label: 'チューバ', category: 'acoustic', method: 'fm',
			params: { ratio: 1, depth: 2.2, depthFollow: true, velBright: 0.6 },
			range: [28, 58], env: { a: 0.06, d: 0.3, s: 0.75, r: 0.12 }, gain: 0.65 },
		// ---- 生楽器風・息の楽器（加算合成。息のノイズの量で表情を変える。強く吹くほど息が多い noiseVel）04b_02
		// オカリナ：ほぼサイン波。息は少なめ、やわらかいビブラート
		{ id: 'ocarina', label: 'オカリナ', category: 'acoustic', method: 'additive',
			params: { harm: [1, 2, 3], amps: [1, 0.06, 0.03], velBright: 0.3, noise: 0.2, noiseDecay: 0.04, noiseSus: 0.03, noiseMul: 1.5, noiseRes: 0.7, noiseVel: 0.6,
				vibRate: 4.5, vibDepth: 0.004, vibDelay: 0.35 },
			range: [60, 89], env: { a: 0.035, d: 0.1, s: 0.9, r: 0.1 }, gain: 0.7 },
		// リコーダー：倍音が少しあり、出だしに「チッ」という短い息（ビブラートはほぼなし）
		{ id: 'recorder', label: 'リコーダー', category: 'acoustic', method: 'additive',
			params: { harm: [1, 2, 3, 4], amps: [1, 0.15, 0.12, 0.04], velBright: 0.5, noise: 0.7, noiseDecay: 0.012, noiseSus: 0.04, noiseMul: 3, noiseMax: 8000, noiseRes: 0.4, noiseVel: 0.5,
				vibRate: 5, vibDepth: 0.0015, vibDelay: 0.5 },
			range: [65, 93], env: { a: 0.02, d: 0.08, s: 0.9, r: 0.07 }, gain: 0.8 },
		// パンフルート：息のノイズが多く残る（かすれた音）。立ち上がり遅め
		{ id: 'panflute', label: 'パンフルート', category: 'acoustic', method: 'additive',
			params: { harm: [1, 2, 3], amps: [1, 0.1, 0.05], velBright: 0.4, noise: 0.6, noiseDecay: 0.08, noiseSus: 0.2, noiseMul: 1.2, noiseRes: 0.55, noiseVel: 0.8,
				vibRate: 4.5, vibDepth: 0.003, vibDelay: 0.3 },
			range: [55, 88], env: { a: 0.06, d: 0.12, s: 0.85, r: 0.15 }, gain: 0.75 },
		// ---- 生楽器風・低音（04b_03。低音域でも聞こえるよう、上の倍音を残す）
		// ウッドベース：はじく弦（Karplus-Strong）。暗めだが基本音より上の倍音が残る位置ではじく。減衰は遅め
		{ id: 'acousticbass', label: 'ウッドベース', category: 'acoustic', method: 'ks',
			params: { bright: 0.45, decay: 2.2, decayPitch: 0.35, pluck: 0.22, velBright: 0.6 },
			range: [28, 60], env: { a: 0.002, d: 0, s: 1, r: 0.1 }, gain: 1.15 },
		// エレキベース：はじく位置を端に寄せて倍音を多く、明るめ。減衰はさらに長い
		{ id: 'electricbass', label: 'エレキベース', category: 'acoustic', method: 'ks',
			params: { bright: 0.65, decay: 3.5, decayPitch: 0.35, pluck: 0.1, velBright: 0.5 },
			range: [28, 64], env: { a: 0.001, d: 0, s: 1, r: 0.08 }, gain: 1.2 },
		// シンセベース：のこぎり波3本（真ん中を強くして高さをはっきり）＋閉じ気味のローパス。低い音でも遮断を 450Hz より下げない
		{ id: 'synthbass', label: 'シンセベース', category: 'acoustic', method: 'stack',
			params: { wave: 'saw', voices: 3, spread: 6, center: 2, spreadLow: 0.5, randPhase: true, lpMul: 6, lpMin: 450, lpMax: 3000, lpPoles: 2, velBright: 0.6 },
			range: [24, 60], env: { a: 0.003, d: 0.25, s: 0.6, r: 0.06 }, gain: 1.3 },
		// ---- 生楽器風・独奏の弦（重ねた波形：のこぎり波1〜2本＋弓の細かいノイズ＋遅れてビブラート。strings は変えない）04b_03
		{ id: 'violin', label: 'バイオリン', category: 'acoustic', method: 'stack',
			params: { wave: 'saw', voices: 2, spread: 3, spreadLow: 1, randPhase: true, lpMul: 6, lpMin: 2000, lpMax: 8000, lpPoles: 2, velBright: 0.5,
				noise: 0.1, noiseDecay: 0.06, noiseSus: 0.04, noiseMul: 4, noiseMax: 9000, noiseRes: 0.2, noiseVel: 0.5,
				vibRate: 5.5, vibDepth: 0.005, vibDelay: 0.25 },
			range: [55, 100], env: { a: 0.06, d: 0.2, s: 0.9, r: 0.15 }, gain: 1.2 },
		{ id: 'cello', label: 'チェロ', category: 'acoustic', method: 'stack',
			params: { wave: 'saw', voices: 2, spread: 3, spreadLow: 1, randPhase: true, lpMul: 5, lpMin: 900, lpMax: 4500, lpPoles: 2, velBright: 0.5,
				noise: 0.08, noiseDecay: 0.08, noiseSus: 0.03, noiseMul: 6, noiseMax: 5000, noiseRes: 0.2, noiseVel: 0.5,
				vibRate: 5, vibDepth: 0.004, vibDelay: 0.3 },
			range: [36, 76], env: { a: 0.08, d: 0.25, s: 0.9, r: 0.2 }, gain: 1.3 },
		// ---- 生楽器風・撥弦の和楽器ほか（Karplus-Strong の派生。硬さ bright と撥の位置 pluck を変える）04b_03
		// 箏：やや硬い爪で、弦の中ほど寄りをはじく。余韻は中くらい
		{ id: 'koto', label: '箏', category: 'acoustic', method: 'ks',
			params: { bright: 0.7, decay: 1.8, decayPitch: 0.45, pluck: 0.2, velBright: 0.5 },
			range: [48, 91], env: { a: 0.001, d: 0, s: 1, r: 0.12 }, gain: 1.2 },
		// 三味線：硬い撥で端（駒の近く）をはじく。明るく短い
		{ id: 'shamisen', label: '三味線', category: 'acoustic', method: 'ks',
			params: { bright: 0.9, decay: 0.9, decayPitch: 0.4, pluck: 0.07, velBright: 0.4 },
			range: [50, 86], env: { a: 0.001, d: 0, s: 1, r: 0.08 }, gain: 1.0 },
		// バンジョー：とても明るく、端寄りをはじく。減衰が速い
		{ id: 'banjo', label: 'バンジョー', category: 'acoustic', method: 'ks',
			params: { bright: 0.95, decay: 0.7, decayPitch: 0.4, pluck: 0.1, velBright: 0.4 },
			range: [48, 86], env: { a: 0.001, d: 0, s: 1, r: 0.06 }, gain: 1.1 },
	];
	// 楽器ごとの強弱カーブ dyn（04c_01）：{ vol, bright, atk, noise }（renderNote の説明を参照）。方式ごとの値に、楽器ごとの上書きを重ねる。
	// 値を書かない楽器の dyn は、すべて 0（今と同じ音）。expression が 0 なら、どの楽器も dyn は効かない
	const DYN_BY_METHOD = {
		osc: { vol: 0.3, bright: 0, atk: 0, noise: 0 },          // チップの波形：音量の曲線だけ（音色の変わる場所がない）
		fm: { vol: 0.35, bright: 0.6, atk: 0.3, noise: 0.6 },     // 変調の深さが強さで変わる。noise は 04c_04 のノイズの層だけに効く
		ks: { vol: 0.3, bright: 0.5, atk: 0, noise: 0.6 },        // ピックの強さ（高域の量）。noise は同上
		stack: { vol: 0.35, bright: 0.6, atk: 0.5, noise: 0.6 },  // フィルターの開き・弓のノイズ
		additive: { vol: 0.35, bright: 0.6, atk: 0.3, noise: 0.6 },  // 倍音の量・息やハンマーのノイズ
	};
	const DYN_OVERRIDE = {
		organ: { vol: 0.1, bright: 0.3, atk: 0, noise: 0.3 }, organ2: { vol: 0.1, bright: 0.3, atk: 0, noise: 0.3 },  // オルガンは強弱が付きにくい
		pad: { vol: 0.25, bright: 0.4, atk: 0.4, noise: 0 }, synthpad: { vol: 0.25, bright: 0.4, atk: 0.6, noise: 0 },
		choir: { vol: 0.25, bright: 0.4, atk: 0.6, noise: 0.3 }, choir2: { vol: 0.25, bright: 0.4, atk: 0.6, noise: 0.3 },
		brass: { vol: 0.4, bright: 0.7, atk: 0.6, noise: 0.6 }, horn: { vol: 0.4, bright: 0.7, atk: 0.6, noise: 0.4 },
		timpani: { vol: 0.3, bright: 0.6, atk: 0, noise: 0.8 }, pianolike: { vol: 0.35, bright: 0.7, atk: 0, noise: 0.8 }, piano2: { vol: 0.35, bright: 0.7, atk: 0, noise: 0.8 },
	};
	const DYN_VIB = 0.5;  // 強さでビブラートの深さを変える量 dyn.vib（04c_05）。ビブラートのある楽器だけ
	for (const d of INSTRUMENTS) d.dyn = Object.assign({ vol: 0, bright: 0, atk: 0, noise: 0, vib: d.params.vibDepth ? DYN_VIB : 0 }, DYN_BY_METHOD[d.method], DYN_OVERRIDE[d.id]);
	// ------------------------------------------------------------ ノイズの層（04c_04）
	// 楽器ごとの noise：音の本体とは別に重ねるノイズ。量は expression に比例（0 なら鳴らない＝前と同じ音）、強いほど多い（dyn.noise と連動）。
	//   kind：息 breath・弓 bow（音のあいだ続く）／ハンマー hammer・クリック click（出だしだけ）
	//   amp：強さ 1・expression 1 での出だしの最大の大きさ（楽器の音量 gain をかける前の、パートの音量に対する倍率。NOISE_MAX まで）
	//   band：[高さの倍率, 下限 Hz, 上限 Hz]＝帯域の中心（高さ×倍率を下限～上限に収める）　res：帯域の狭さ 0～1
	//   decay：出だしの大きさから減る時定数（秒）　sus：続く量（出だしに対する割合。hammer・click は 0）
	// 楽器ごとの release：音の終わりの小さな音（鍵盤の戻り key・弦を止める音 damp・息の抜け breath・弓を離す音 bow）。{ kind, amp, band, res, decay }。
	// 既定では鳴らさない。パートの params の noiseRelease（0～1）× expression で量を決める。noiseLayer（0～2。既定 1）は noise の量の倍率
	const NOISE_MAX = 0.18;
	const NZ = (kind, amp, band, res, decay, sus) => ({ kind, amp, band, res, decay, sus: sus || 0 });
	const REL_KEY = NZ('key', 0.04, [0, 700, 700], 0.3, 0.012), REL_DAMP = NZ('damp', 0.05, [3, 500, 2500], 0.3, 0.02);
	const REL_BREATH = NZ('breath', 0.045, [2, 1200, 4000], 0.2, 0.05), REL_BOW = NZ('bow', 0.025, [3, 1500, 4000], 0.2, 0.03);
	const NOISE_LAYERS = {
		// 息（管・合唱）
		flute: [NZ('breath', 0.12, [2, 1500, 6000], 0.25, 0.06, 0.4), REL_BREATH], ocarina: [NZ('breath', 0.075, [2, 1500, 5000], 0.35, 0.05, 0.35), REL_BREATH],
		recorder: [NZ('breath', 0.105, [3, 2000, 7000], 0.3, 0.02, 0.3), REL_BREATH], panflute: [NZ('breath', 0.15, [1.5, 1000, 5000], 0.3, 0.09, 0.5), REL_BREATH],
		clarinet: [NZ('breath', 0.068, [3, 1500, 5000], 0.2, 0.04, 0.3), REL_BREATH], oboe: [NZ('breath', 0.053, [3, 2000, 6000], 0.3, 0.03, 0.3), REL_BREATH],
		bassoon: [NZ('breath', 0.06, [5, 900, 3500], 0.2, 0.04, 0.3), REL_BREATH], sax: [NZ('breath', 0.105, [3, 1500, 5000], 0.2, 0.04, 0.45), REL_BREATH],
		brass: [NZ('breath', 0.075, [3, 1200, 5000], 0.2, 0.03, 0.25), REL_BREATH], horn: [NZ('breath', 0.06, [3, 800, 3000], 0.2, 0.05, 0.3), REL_BREATH],
		trombone: [NZ('breath', 0.075, [4, 900, 3500], 0.2, 0.04, 0.25), REL_BREATH], tuba: [NZ('breath', 0.075, [5, 500, 2000], 0.2, 0.05, 0.3), REL_BREATH],
		choir: [NZ('breath', 0.06, [6, 2500, 6000], 0.1, 0.1, 0.4), REL_BREATH], choir2: [NZ('breath', 0.06, [6, 2500, 6000], 0.1, 0.1, 0.4), REL_BREATH],
		// 弓
		strings: [NZ('bow', 0.075, [5, 2000, 6000], 0.1, 0.1, 0.45), REL_BOW], violin: [NZ('bow', 0.09, [4, 2500, 7000], 0.15, 0.06, 0.4), REL_BOW],
		cello: [NZ('bow', 0.09, [6, 1200, 4500], 0.15, 0.08, 0.4), REL_BOW],
		// ハンマー・ばち（release は鍵盤のあるものだけ）
		pianolike: [NZ('hammer', 0.135, [2, 600, 3000], 0.1, 0.01), REL_KEY], piano2: [NZ('hammer', 0.135, [2, 600, 3000], 0.1, 0.01), REL_KEY],
		epiano: [NZ('hammer', 0.075, [3, 900, 3500], 0.2, 0.008), REL_KEY], celesta: [NZ('hammer', 0.06, [2, 1200, 5000], 0.2, 0.006), REL_KEY],
		marimba: [NZ('hammer', 0.12, [2, 500, 2500], 0.2, 0.01)], marimba2: [NZ('hammer', 0.12, [2, 500, 2500], 0.2, 0.01)],
		vibraphone: [NZ('hammer', 0.09, [3, 900, 4000], 0.2, 0.008)], xylophone: [NZ('hammer', 0.15, [2, 1500, 5000], 0.2, 0.006)],
		glockenspiel: [NZ('hammer', 0.105, [2, 4000, 9000], 0.2, 0.004)], tubularbell: [NZ('hammer', 0.075, [3, 1200, 5000], 0.2, 0.012)],
		timpani: [NZ('hammer', 0.15, [6, 300, 1200], 0.1, 0.02)],
		// クリック（鍵盤の接点・爪・撥・歯をはじく音）
		organ: [NZ('click', 0.075, [4, 1500, 5000], 0.1, 0.004), REL_KEY], organ2: [NZ('click', 0.075, [4, 1500, 5000], 0.1, 0.004), REL_KEY],
		musicbox: [NZ('click', 0.075, [2, 4000, 9000], 0.3, 0.003)],
		guitar: [NZ('click', 0.105, [5, 1500, 5000], 0.2, 0.006), REL_DAMP], harp: [NZ('click', 0.06, [4, 800, 4000], 0.2, 0.006), REL_DAMP],
		pizzicato: [NZ('click', 0.09, [3, 700, 3000], 0.2, 0.008), REL_DAMP], koto: [NZ('click', 0.12, [5, 2000, 6000], 0.2, 0.005), REL_DAMP],
		shamisen: [NZ('click', 0.13, [4, 1000, 4500], 0.1, 0.012), REL_DAMP], banjo: [NZ('click', 0.12, [5, 2000, 6500], 0.2, 0.004), REL_DAMP],
		acousticbass: [NZ('click', 0.105, [8, 700, 2500], 0.2, 0.01), REL_DAMP], electricbass: [NZ('click', 0.09, [10, 1000, 3500], 0.2, 0.006), REL_DAMP],
		// チップ系と電子の音（synthpad・synthbass）は、こすれる・打つ所がないので持たない
	};
	for (const d of INSTRUMENTS) { const nl = NOISE_LAYERS[d.id]; d.noise = nl ? nl[0] : null; d.release = nl && nl[1] ? nl[1] : null; }
	const INSTRUMENT_MAP = {};
	for (const d of INSTRUMENTS) INSTRUMENT_MAP[d.id] = d;
	function getInstrument(id) { return INSTRUMENT_MAP[id] || null; }

	// ------------------------------------------------------------ 奏法と人間らしさ（04b_04）
	// 楽器ごとの「出だしと終わりの形」（def.style）。チップ系は持たない（前と同じ音）。
	//   cut：離したあとの減り方。lin＝まっすぐ（前と同じ）／ring＝響きが自然に消える／damp＝押さえて速く止める
	//   velAttack：弱い音ほど立ち上がりを遅くする量（a ×（1 ＋ velAttack ×（1 − v）））。0 で変えない
	//   pizz：奏法 pizz のときに代わりに鳴らす楽器
	const STYLE_GROUPS = [
		[{ cut: 'ring', velAttack: 0.5 }, ['marimba', 'vibraphone', 'tubularbell', 'glockenspiel', 'xylophone', 'celesta', 'musicbox', 'marimba2', 'harp', 'koto', 'timpani']],
		[{ cut: 'damp', velAttack: 1 }, ['guitar', 'pizzicato', 'shamisen', 'banjo', 'acousticbass', 'electricbass']],
		[{ cut: 'lin', velAttack: 1.5, pizz: 'pizzicato' }, ['strings', 'violin', 'cello']],
		[{ cut: 'ring', velAttack: 1 }, ['flute', 'clarinet', 'oboe', 'bassoon', 'sax', 'ocarina', 'recorder', 'panflute', 'brass', 'horn', 'trombone', 'tuba']],
		[{ cut: 'damp', velAttack: 0.5 }, ['epiano', 'pianolike', 'piano2']],
		[{ cut: 'lin', velAttack: 0 }, ['organ', 'organ2']],
		[{ cut: 'lin', velAttack: 0.6 }, ['synthpad', 'choir', 'choir2', 'synthbass']],
	];
	for (const [st, ids] of STYLE_GROUPS) for (const id of ids) if (INSTRUMENT_MAP[id]) INSTRUMENT_MAP[id].style = st;
	const CH_STEP = 32;  // stack の chorus の揺れを計算する間隔（サンプル）
	const CUT_K = { lin: 0, ring: 4, damp: 9 };  // 離したあとの減り方の急さ（0＝まっすぐ）
	// 人間らしさ（params.human 0～1）の最大の揺らぎ：音量 ±dB・音の高さ ±セント・出だしの遅れ（秒、遅れる向きだけ）
	const HUMAN = { db: 1.5, cents: 4, delay: 0.012 };
	// 奏法（params.artic）：staccato＝短く切る／tremolo＝弓を細かく往復（音量の速い揺れ）／pizz＝弦をはじく（style.pizz の楽器で鳴らす。無ければ staccato）
	const STACCATO = { ratio: 0.45, min: 0.05, r: 0.05 };  // 長さ×ratio（min 秒より短くしない）、離したあと r 秒以内
	const TREMOLO = { rate: 12, depth: 0.6 };  // 1秒に何回往復するか（params.bowRate）・音量の落ち込み（params.bowDepth）
	// ------------------------------------------------------------ 作り込んだ楽器の表（04b_05）
	// ドローバーの高さの倍率（8' を 1）：16'・5⅓'・8'・4'・2⅔'・2'・1⅗'・1⅓'・1'
	const DRAWBAR_RATIO = [0.5, 1.5, 1, 2, 3, 4, 5, 6, 8];
	// ドローバーの量 0～8 → 倍音の部分音（harm・amps・decays）。1段ごとに 3dB。パーカッション（perc＞0）は percHarm 倍で、percDecay 秒で 1/1000
	function drawbarPartials(p) {
		const harm = [], amps = [], decays = [];
		p.drawbars.forEach((lv, k) => {
			if (!(lv > 0) || k >= DRAWBAR_RATIO.length) return;
			harm.push(DRAWBAR_RATIO[k]); amps.push(Math.pow(10, -3 * (8 - Math.min(8, lv)) / 20)); decays.push(0);
		});
		if (p.perc > 0) { harm.push(p.percHarm || 3); amps.push(p.perc); decays.push(p.percDecay || 0.5); }
		return { harm, amps, decays };
	}
	// 母音の帯域（[中心 Hz, 共鳴 0～1, 量]。日本語の母音のおおよその第1～第3フォルマント）
	const VOWELS = {
		a: [[800, 0.75, 1.0], [1200, 0.75, 0.7], [2500, 0.7, 0.3]],
		e: [[500, 0.75, 1.0], [1850, 0.75, 0.6], [2500, 0.7, 0.3]],
		i: [[300, 0.75, 1.0], [2300, 0.75, 0.5], [3000, 0.7, 0.3]],
		o: [[500, 0.75, 1.0], [850, 0.75, 0.6], [2500, 0.7, 0.25]],
		u: [[350, 0.75, 1.0], [1300, 0.75, 0.45], [2400, 0.7, 0.2]],
	};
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

	// チップ系の波形に、太さの段の変化（dutyEnv）と出だしの高さの変化（pitchAtk）を付けた声（04b_06。METHODS.osc から使う）
	function oscShaped(p, freq) {
		const steps = Array.isArray(p.dutyEnv) ? p.dutyEnv.filter((x) => Array.isArray(x) && x.length >= 2).map(([t, d]) => [Math.round(t * SR), Math.min(0.95, Math.max(0.05, d))]) : [];
		const atk = p.pitchAtk || 0, atkS = Math.max(1, Math.round((p.pitchAtkTime || 0.03) * SR));
		const dt0 = freq / SR;
		let ph = 0, i = 0, si = 0, duty = p.duty === undefined ? 0.5 : p.duty;
		return () => {
			while (si < steps.length && i >= steps[si][0]) duty = steps[si++][1];
			const dt = atk && i < atkS ? dt0 * Math.pow(2, atk * (1 - i / atkS) / 12) : dt0;
			let v;
			switch (p.wave) {
				case 'pulse': v = oscPulse(ph, dt, duty); break;
				case 'triangle': v = 4 * Math.abs(ph - 0.5) - 1; break;
				case 'saw': v = oscSaw(ph, dt); break;
				default: v = Math.sin(2 * Math.PI * ph);
			}
			ph += dt; if (ph >= 1) ph -= 1;
			i++;
			return v;
		};
	}

	// 方式ごとの「1音の声」を作る関数。(p＝合わせたパラメータ, freq, vel, seed) → 1サンプルごとに voice(t, e)（e＝音量のエンベロープ）を呼ぶと値を返す
	const METHODS = {
		// 1つの波形（チップ系）
		// 04b_06（どれも既定はオフ。無ければ前と同じ音）：
		//   dutyEnv：[[秒, 太さ], …] 時刻ごとに矩形波の太さを切り替える（チップ音源のように段で変える。最初の時刻より前は params.duty）
		//   pitchAtk・pitchAtkTime：出だしだけ高さを pitchAtk 半音ずらし、pitchAtkTime 秒でまっすぐ 0 に戻す
		osc(p, freq) {
			if (p.dutyEnv || p.pitchAtk) return oscShaped(p, freq);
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
		// 重ねた波形：何本かの波形（wave：saw／pulse＋duty）を少しずつずらして重ね、ローパスをかける。強さで遮断を開ける。
		// ずらし方：detune（倍率の並び。今の pad）か、voices 本を ±spread セントに等間隔（低音域ほど少なく：MIDI 36 で spreadLow 倍、60 から上は 1 倍）。
		// ローパス：遮断＝高さ×lpMul（lpMin～lpMax）、lpPoles 本（1 か 2）。randPhase：各本の始まりの位相をシードで散らす。
		// center：真ん中の本の重み（奇数本のとき。既定 1）。formants：[[中心 Hz, 共鳴 0～1, 量], …] の帯域を足して中域を強める（formantDry＝もとの音の量）。vibRate・vibDepth・vibDelay は FM と同じ
		stack(p, freq, vel, seed) {
			const dt = freq / SR;
			let mul = p.detune;
			if (!mul) {
				const nv = Math.max(1, p.voices || 1);
				const m = 69 + 12 * Math.log2(freq / 440);
				const low = p.spreadLow === undefined ? 1 : p.spreadLow;
				const sp = (p.spread || 0) * (m >= 60 ? 1 : m <= 36 ? low : low + (1 - low) * (m - 36) / 24);
				mul = [];
				for (let k = 0; k < nv; k++) mul.push(nv === 1 ? 1 : Math.pow(2, sp * (2 * k / (nv - 1) - 1) / 1200));
			}
			const n = mul.length;
			const ph = new Float64Array(n);
			if (p.randPhase) { const rng = makeRng(seed); for (let k = 0; k < n; k++) ph[k] = rng(); }
			const dts = mul.map((m) => (m === 1 ? dt : dt * m));
			// chorus（04b_04）：true なら各本の高さを 1Hz 未満でゆっくり別々に揺らす（深さ chorusDepth セント、既定 6。速さ chorusRate～2倍 Hz、既定 0.25）。
			// 無しなら前と同じ音。揺れは CH_STEP サンプルごとに計算する
			const chorus = !!p.chorus && n > 1;
			const adv = chorus ? Float64Array.from(dts) : dts;
			let chRate = null, chPh = null, chD = 0, chI = 0;
			if (chorus) {
				const cr = makeRng(seed ^ 0x27d4eb2d), base = p.chorusRate || 0.25;
				chD = (p.chorusDepth === undefined ? 6 : p.chorusDepth) * Math.LN2 / 1200;
				chRate = new Float64Array(n); chPh = new Float64Array(n);
				for (let k = 0; k < n; k++) { chRate[k] = 2 * Math.PI * Math.min(0.95, base * (1 + cr())) / SR; chPh[k] = 2 * Math.PI * cr(); }
			}
			const fc = Math.max((p.lpMin || 0) * brightness(p.lpMinVel, vel), Math.min(p.lpMax, freq * p.lpMul * brightness(p.velBright, vel)));  // lpMinVel：弱い音ほど下限（lpMin）も下げる量（強弱カーブ用。無ければ前と同じ）
			const lpK = 1 - Math.exp(-2 * Math.PI * fc / SR);
			const poles = p.lpPoles || 1;
			const pulse = p.wave === 'pulse', duty = p.duty || 0.5;
			const vib = p.vibRate ? 2 * Math.PI * p.vibRate / SR : 0, vibDepth = p.vibDepth || 0, vibDelay = p.vibDelay || 0;
			// vowel（04b_05）：母音の帯域を VOWELS から選ぶ（formants より優先）。singer：歌手の共鳴（singerFreq Hz、共鳴 singerRes）を量 singer で足す
			let fms = (p.vowel && VOWELS[p.vowel]) || p.formants || null;
			if (p.singer > 0) fms = (fms || []).concat([[p.singerFreq || 2800, p.singerRes === undefined ? 0.8 : p.singerRes, p.singer]]);
			const svfs = fms ? fms.map(() => makeSvf()) : null;
			const dry = p.formantDry === undefined ? 1 : p.formantDry;
			const ci = p.center && n % 2 ? (n - 1) / 2 : -1, cExtra = ci >= 0 ? p.center - 1 : 0;  // 真ん中の本の重み（音の高さがはっきりする）
			const norm = 1 / (n + cExtra);
			// 弓のノイズ（あれば）：加算合成の noise と同じ書き方（noise・noiseDecay・noiseSus・noiseMul・noiseMax・noiseRes・noiseVel）。フィルターの後に足す
			const nVel = brightness(p.noiseVel, vel);
			const noise = (p.noise || 0) * nVel, nSus = (p.noiseSus || 0) * nVel, nDecay = Math.max(1e-4, p.noiseDecay || 0.01);
			const nfc = Math.min(p.noiseMax || 8000, freq * (p.noiseMul || 1)), nRes = p.noiseRes || 0;
			const nSvf = noise ? makeSvf() : null;
			const nRng = noise ? makeRng(seed ^ 0x5bd1e995) : null;  // 位相の乱数とは別（noise の無い楽器は前と同じ音）
			let ni = 0;
			let lp = 0, lp2 = 0, i = 0;
			return () => {
				let v = pulse ? oscPulse(ph[0], dts[0], duty) : oscSaw(ph[0], dts[0]);
				for (let k = 1; k < n; k++) v += pulse ? oscPulse(ph[k], dts[k], duty) : oscSaw(ph[k], dts[k]);
				if (cExtra) v += cExtra * (pulse ? oscPulse(ph[ci], dts[ci], duty) : oscSaw(ph[ci], dts[ci]));
				v *= norm;
				lp += (v - lp) * lpK;
				let y = lp;
				if (poles > 1) { lp2 += (lp - lp2) * lpK; y = lp2; }
				if (fms) {
					let f = y * dry;
					for (let q = 0; q < fms.length; q++) {
						const res = fms[q][1];
						f += svfs[q].step(y, fms[q][0], res).bp * (2 - 1.96 * res) * fms[q][2];  // 帯域の真ん中を 1 倍にそろえて量をかける
					}
					y = f;
				}
				if (noise) {
					const nl = nSus + (noise - nSus) * Math.exp(-(ni++ / SR) / nDecay);
					y += nSvf.step(nRng() * 2 - 1, nfc, nRes).bp * nl;
				}
				if (chorus && chI++ % CH_STEP === 0) for (let k = 0; k < n; k++) adv[k] = dts[k] * (1 + chD * Math.sin(chRate[k] * chI + chPh[k]));
				if (vib) {
					const t = i++ / SR;
					const kv = t > vibDelay ? 1 + vibDepth * Math.min(1, (t - vibDelay) * 2) * Math.sin(vib * i) : 1;
					for (let k = 0; k < n; k++) { ph[k] += adv[k] * kv; if (ph[k] >= 1) ph[k] -= 1; }
				} else {
					for (let k = 0; k < n; k++) { ph[k] += adv[k]; if (ph[k] >= 1) ph[k] -= 1; }
				}
				return y;
			};
		},
		// 加算合成：倍音のサイン波（harm＝高さの倍率、amps＝量）を重ねる。強さが弱いほど上の倍音を減らす（velBright）。
		// inharm：倍音を少し高くずらす（ピアノ風。n 倍 → n×√(1＋inharm×n²)）。
		// decay：C4 で 1/1000 になる秒数（0 で減衰しない）、decayPitch：高い音ほど速く、partialDecay：上の倍音ほど速く。
		// harm は整数でなくてよい（鍵盤打楽器の部分音。例 1, 2.756, 5.404）。
		// decays：部分音ごとの「C4 で 1/1000 になる秒数」の並び（harm と同じ順。あれば decay・partialDecay より優先。decayPitch は使う）。
		// noise：ノイズ（ハンマー・息）。量 noise、時定数 noiseDecay 秒で noiseSus まで減る。帯域の中心＝高さ×noiseMul（noiseMax まで）、共鳴 noiseRes。
		// noiseVel：強さ（v）でノイズの量を変える量（velBright と同じ考え方。強いほど息が多い）。
		// vibRate・vibDepth・vibDelay は FM と同じ。ナイキストに近い倍音は鳴らさない
		// 04b_05 で足したもの（無ければ前と同じ音）：
		//   drawbars：オルガンのドローバー（harm・amps・decays の代わり。perc・percHarm・percDecay でパーカッション。drawbarPartials を見る）
		//   inharmOct：非調和性を高さで変える（B＝inharm × 2^(inharmOct ×（MIDI − 60）÷ 12)。0.02 まで）
		//   unison：1音を何本かの弦で鳴らし、±unison セント（シードで 0.7～1.3倍）ずらしてうならせる。unisonSplit [a, b]：a より低いと 1本、b より低いと 2本、ほかは 3本
		//   rotRate・rotDepth・rotPitch：ロータリー風の揺らぎ（速さ Hz・音量の揺れ・高さの揺れ）。上の倍音ほど深く揺れる。曲の中の時刻で回すので和音はそろう
		additive(p, freq, vel, seed, start) {
			const bright = brightness(p.velBright, vel);
			const dbp = p.drawbars ? drawbarPartials(p) : null;
			const harm = dbp ? dbp.harm : p.harm, amps = dbp ? dbp.amps : p.amps, decays = dbp ? dbp.decays : p.decays;
			const midi = 69 + 12 * Math.log2(freq / 440);
			const B = p.inharmOct ? Math.min(0.02, (p.inharm || 0) * Math.pow(2, p.inharmOct * (midi - 60) / 12)) : (p.inharm || 0);
			let det = [1];
			if (p.unison) {
				const sp = p.unisonSplit || [0, 0];
				const ns = midi < sp[0] ? 1 : midi < sp[1] ? 2 : 3;
				const base = ns === 1 ? [0] : ns === 2 ? [0.5, -0.5] : [0, 1, -1];
				const ur = makeRng(seed ^ 0x3c6ef372);  // ノイズの乱数とは別
				det = base.map((b) => Math.pow(2, p.unison * b * (0.7 + 0.6 * ur()) / 1200));
			}
			const rs = [], as = [], ks = [], hs = [];
			const t60 = p.decay ? p.decay * Math.pow(261.63 / freq, p.decayPitch || 0) : 0;
			let sum = 0;
			for (let q = 0; q < harm.length; q++) {
				const h = harm[q];
				const r = B ? h * Math.sqrt(1 + B * h * h) : h;
				if (freq * r > SR * 0.42) continue;
				const amp = amps[q] * (h > 1 ? Math.pow(bright, (h - 1) * 0.5) : 1);
				sum += amps[q];
				let k;
				if (decays) {  // 部分音ごとの減衰（C4 で 1/1000 になる秒数。高さで decayPitch の分だけ変える。0 で減衰しない）
					const d = decays[q] * Math.pow(261.63 / freq, p.decayPitch || 0);
					k = d ? Math.exp(-6.9078 / (d * SR)) : 1;
				} else k = t60 ? Math.exp(-6.9078 * (1 + (p.partialDecay || 0) * (h - 1)) / (t60 * SR)) : 1;  // 1サンプルごとにかける倍率（その秒数で 1/1000）
				for (const m of det) { rs.push(r * m * freq / SR); as.push(amp / det.length); ks.push(k); hs.push(h); }
			}
			const np = rs.length;
			const rot = p.rotRate ? 2 * Math.PI * p.rotRate / SR : 0, rotDepth = p.rotDepth || 0, rotPitch = p.rotPitch || 0;
			const rot0 = rot * (start || 0);
			const am = rot ? new Float64Array(np).fill(1) : null;
			const rw = rot ? hs.map((h) => Math.min(1, 0.3 + 0.2 * h)) : null;  // 揺れの深さの重み（低い音ほど浅い）
			let kRot = 1;
			for (let q = 0; q < np; q++) as[q] /= sum || 1;
			const ph = new Float64Array(np);
			const nVel = brightness(p.noiseVel, vel);  // 強く吹くほど息のノイズを多く（noiseVel 0 か無しなら変えない）
			const noise = (p.noise || 0) * nVel, nSus = (p.noiseSus || 0) * nVel, nDecay = Math.max(1e-4, p.noiseDecay || 0.01);
			const nfc = Math.min(p.noiseMax || 8000, freq * (p.noiseMul || 1)), nRes = p.noiseRes || 0;
			const svf = noise ? makeSvf() : null;
			const rng = noise ? makeRng(seed) : null;
			const vib = p.vibRate ? 2 * Math.PI * p.vibRate / SR : 0, vibDepth = p.vibDepth || 0, vibDelay = p.vibDelay || 0;
			let i = 0;
			return () => {
				const t = i / SR;
				let v = 0;
				if (rot) {
					if (i % CH_STEP === 0) {
						const a = rot0 + rot * i;
						for (let q = 0; q < np; q++) am[q] = 1 - rotDepth * rw[q] * (0.5 + 0.5 * Math.sin(a + 0.7 * hs[q]));
						kRot = 1 + rotPitch * Math.cos(a);
					}
					for (let q = 0; q < np; q++) { v += as[q] * am[q] * Math.sin(2 * Math.PI * ph[q]); as[q] *= ks[q]; }
				} else for (let q = 0; q < np; q++) { v += as[q] * Math.sin(2 * Math.PI * ph[q]); as[q] *= ks[q]; }
				if (noise) {
					const nl = nSus + (noise - nSus) * Math.exp(-t / nDecay);
					v += svf.step(rng() * 2 - 1, nfc, nRes).bp * nl;
				}
				i++;
				const kv = (vib && t > vibDelay ? 1 + vibDepth * Math.min(1, (t - vibDelay) * 2) * Math.sin(vib * i) : 1) * kRot;
				for (let q = 0; q < np; q++) { ph[q] += rs[q] * kv; if (ph[q] >= 1) ph[q] -= 1; }
				return v;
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
	// 奏法と人間らしさ（04b_04）も params で：artic（staccato / tremolo / pizz）・human（0～1。0 または無しで前と同じ音）・
	// bowRate・bowDepth（tremolo の速さと深さ）。stack の楽器は chorus（true でゆっくり揺れる。下の stack を見る）
	// out.samples（samples.js の Samples。04d_04）があればサンプルで鳴らす。使えるサンプルが無い音は合成で鳴らし、out.fallback[理由] を1つ増やす。
	// out.sampleId はパートの音源ID の指定。サンプルでも、強さ・表情・人間らしさ・音程の動き・奏法・エコーの計算は合成と同じ
	function renderNote(out, start, dur, midi, vel, instId, params) {
		let def = INSTRUMENT_MAP[instId] || INSTRUMENT_MAP.sine;
		const known = !!INSTRUMENT_MAP[instId];
		let artic = params ? params.artic : undefined;
		let p;
		if (artic === 'pizz' && def.style && def.style.pizz) {
			def = INSTRUMENT_MAP[def.style.pizz];  // はじく楽器に替える（パートの params は人間らしさと表情だけ引き継ぐ）
			p = Object.assign({}, def.params, { human: params.human, expression: params.expression, velEnd: params.velEnd, accent: params.accent, swell: params.swell, noiseLayer: params.noiseLayer, noiseRelease: params.noiseRelease });
			artic = undefined;
		} else {
			p = params ? Object.assign({}, def.params, params) : def.params;
			if (artic === 'pizz') artic = 'staccato';
		}
		// 楽器ごとの強弱カーブ（04c_01）。expression（0～1。パートの params。既定 0＝今と同じ音）が大きいほど def.dyn が効く：
		//   bright：強さで明るさ（velBright）を変える量を足す　noise：強さでノイズ量（noiseVel）を足す　atk：弱いほど立ち上がりをゆっくりに（velAttack）
		//   vol：音量の曲線をなだらかにする（音量＝強さ^(1-vol×expression)。弱い音が聞こえなくならない）
		const ex = Math.max(0, Math.min(1, p.expression || 0)), dy = ex && def.dyn;
		let velPow = 1;
		if (dy) {
			p = Object.assign({}, p);
			if (dy.bright) { p.velBright = Math.min(1, (p.velBright || 0) + ex * dy.bright); p.lpMinVel = ex * dy.bright; }
			if (dy.noise) p.noiseVel = Math.min(1, (p.noiseVel || 0) + ex * dy.noise);
			if (dy.atk) p.velAttack = Math.min(1, (p.velAttack || 0) + ex * dy.atk);
			velPow = 1 - dy.vol * ex;
			if (p.vibRate && p.vibDepth) Object.assign(p, vibratoOf(p, ex, dy.vib, vel, dur / SR));
		}
		const seed = hash(def.id, midi, start, vel);  // ノイズのシード：同じ曲なら同じ音。サンプルの別テイクもこれで選ぶ
		const move = ex ? pitchMove(out, p, def, ex, start, dur, midi, artic, seed) : null;  // 音程の動き（04c_05）
		const smp = out.samples ? sampleFor(out, def.id, midi, vel, seed, params ? params.artic : undefined) : null;
		if (smp && smp.articulation === artic) artic = undefined;  // その奏法で録音された音源なら、下の staccato・tremolo の計算を重ねない（04d_06）
		// サンプルは立ち上がりも減り方も録音に入っているので、離したあとの長さだけを音源から取る
		let env = smp && !(p.env && typeof p.env === 'object') ? { a: SAMPLE_ATTACK, d: 0, s: 1, r: smp.release } : envOf(def, p.env);
		let freq = midiToFreq(midi);
		const method = METHODS[def.method] || METHODS.osc;
		const instGain = smp ? 1 : known ? def.gain : 0.5;  // サンプルの音量は音源の gainDb（voice に入っている）で決まる
		let gain = (out.gain === undefined ? 1 : out.gain) * (velPow === 1 ? vel : Math.pow(vel, velPow)) * instGain;
		const st = def.style;
		let shape = null;  // renderEnv の追加の形（無ければ前と同じ計算）
		const h = Math.max(0, Math.min(1, +p.human || 0));
		let trem = null;
		if (h > 0) {
			const r = makeRng(seed ^ 0x9e3779b9);  // 声の乱数とは別
			gain *= Math.pow(10, h * HUMAN.db * (2 * r() - 1) / 20);
			freq *= Math.pow(2, h * HUMAN.cents * (2 * r() - 1) / 1200);
			start += Math.round(h * HUMAN.delay * r() * SR);
			if (artic === 'tremolo') trem = { rate: (p.bowRate || TREMOLO.rate) * (1 + 0.08 * h * (2 * r() - 1)) };
		}
		if (st) {
			if (st.velAttack && vel < 1) env = Object.assign({}, env, { a: env.a * (1 + st.velAttack * (1 - vel)) });
			if (st.cut && CUT_K[st.cut]) shape = { cut: CUT_K[st.cut] };
		}
		if (p.velAttack) env = Object.assign({}, env, { a: env.a * (1 + 3 * p.velAttack * (1 - vel)) });  // 強弱カーブの atk（04c_01）。style.velAttack に重ねる
		if (artic === 'staccato') {
			dur = Math.min(dur, Math.max(Math.round(STACCATO.min * SR), Math.round(dur * STACCATO.ratio)));
			env = Object.assign({}, env, { r: Math.min(env.r, STACCATO.r) });
			shape = Object.assign({}, shape, { cut: CUT_K.damp });
		} else if (artic === 'tremolo') {
			const rate = trem ? trem.rate : (p.bowRate || TREMOLO.rate);
			shape = Object.assign({}, shape, { trem: 2 * Math.PI * rate / SR, tremDepth: p.bowDepth === undefined ? TREMOLO.depth : p.bowDepth });
		}
		// 途中の強さの変化（04c_03）は音ごとに状態を持つので、描くたびに作る
		const shaped = () => { const change = noteShape(p, vel, dur, velPow); return change ? Object.assign({}, shape, { change }) : shape; };
		const sound = (f, sd, at) => {
			if (smp) {
				const v = out.samples.voice(smp.zone, f);
				return move ? { L: moveVoice(v.L, move), R: v.R ? moveVoice(v.R, move) : null } : v;
			}
			const v = method(p, f, vel, sd, at);
			return move ? moveVoice(v, move) : v;
		};
		const voice = sound(freq, seed, start);  // start は加算合成のロータリー風の揺らぎだけが使う（04b_05）
		renderEnv(out.L, out.R, start, dur, voice, env, gain, out.pan || 0, shaped());
		// ノイズの層（04c_04）：expression 0 なら何もしない。疑似コーラスの重ねた音には付けない。
		// サンプルには録音の息・弓の音が入っているので、パートに noiseLayer を書いたときだけ重ねる
		const nGain = gain / instGain * brightness(def.dyn ? def.dyn.noise : 0, vel);
		const nAmt = ex && def.noise ? Math.min(NOISE_MAX, def.noise.amp * ex * Math.max(0, Math.min(2, p.noiseLayer === undefined ? (smp ? 0 : 1) : +p.noiseLayer || 0))) : 0;
		const nRel = def.release ? def.release.amp * ex * Math.max(0, Math.min(1, +p.noiseRelease || 0)) : 0;
		const layer = (at, k) => {
			if (nAmt) renderNoise(out, at, dur, def.noise, freq, seed, env, nGain * k * nAmt, shaped());
			if (nRel) renderNoise(out, at + dur, 0, def.release, freq, seed ^ 0x1b873593, null, nGain * k * nRel, null);
		};
		if (nAmt || nRel) layer(start, 1);
		// 疑似コーラス（04b_06）：dualCents セントずらした同じ音を、別のチャンネルのように量 dualMix で重ねる（既定 0.5）
		const dual = +p.dualCents || 0, dualMix = p.dualMix === undefined ? 0.5 : +p.dualMix;
		if (dual && dualMix > 0) {
			const f2 = freq * Math.pow(2, dual / 1200);
			renderEnv(out.L, out.R, start, dur, sound(f2, seed ^ 0x2545f491, start), env, gain * dualMix, out.pan || 0, shaped());
		}
		// 疑似エコー（04b_06）：echo（0～0.9）倍ずつ小さくした同じ音を echoDelay 秒（既定 0.15）おきに echoRepeat 回（既定 2）。重ねた音（dual）は繰り返さない
		const echo = Math.min(0.9, +p.echo || 0);
		if (echo > 0) {
			const dS = Math.max(1, Math.round((p.echoDelay || 0.15) * SR)), reps = Math.max(1, Math.min(8, Math.round(p.echoRepeat || 2)));
			let g = gain;
			for (let k = 1; k <= reps; k++) {
				g *= echo;
				renderEnv(out.L, out.R, start + k * dS, dur, sound(freq, seed, start + k * dS), env, g, out.pan || 0, shaped());
				if (nAmt || nRel) layer(start + k * dS, g / gain);
			}
		}
	}

	// 1音に使うサンプル { zone, release（離したあとの秒数）, articulation（録音の奏法）}。無ければ null（合成で鳴らす）にして、理由ごとに数える
	const SAMPLE_ATTACK = 0.001;  // 録音の頭で「プツッ」と言わないための短い立ち上がり（秒）
	function sampleFor(out, instId, midi, vel, seed, artic) {
		const f = out.samples.find(instId, midi, vel, seed, artic, out.sampleId);
		if (!f.zone) {
			if (out.fallback) out.fallback[f.reason] = (out.fallback[f.reason] || 0) + 1;
			return null;
		}
		const { release, articulation } = out.samples.getInstrument(f.id);
		return { zone: f.zone, release: release > 0 ? release : 0.2, articulation };
	}

	// ------------------------------------------------------------ ビブラートと音程の動き（04c_05。どれも expression 0 なら効かない）
	const smooth = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
	// ビブラートを音の長さ durS（秒）と強さ vel で変える。楽器の vibDepth・vibRate・vibDelay がもと（始まる遅れは楽器ごと）。
	//   深さ：長い音ほど深い（始まる遅れ＋0.1 秒より短い音は 0、＋1.3 秒以上で 1.7 倍）、強いほど深い（dv＝dyn.vib。強さ 0.7 で 1 倍）
	//   速さ：強いほど少し速い（±5% まで）　遅れ：長い音は少し遅く、強い音は少し早く始まる
	function vibratoOf(p, ex, dv, vel, durS) {
		const delay = p.vibDelay || 0, len = smooth((durS - delay - 0.1) / 1.2);
		if (!len) return { vibDepth: 0 };
		const k = 1.7 * len * (1 + 1.2 * dv * (vel - 0.7));
		return {
			vibDepth: p.vibDepth * (1 + ex * (k - 1)),
			vibRate: p.vibRate * (1 + ex * 0.1 * (vel - 0.5)),
			vibDelay: delay * (1 + ex * (0.2 * len - 0.3 * (vel - 0.5))),
		};
	}
	// 音程を動かせない楽器（打つ・鍵盤・ハープ）。下の指定があっても無視する
	const NO_MOVE = new Set(['pianolike', 'piano2', 'epiano', 'organ', 'organ2', 'celesta', 'musicbox', 'marimba', 'marimba2', 'vibraphone', 'xylophone', 'glockenspiel', 'tubularbell', 'timpani', 'harp', 'bell']);
	// 音程の動き。パートの params で指定する（既定は無し）。戻り値は「時刻（秒）→ 半音のずれ」の関数か null。大きさは expression 倍
	//   scoop（半音）・scoopTime（秒。既定 0.09）：しゃくり＝頭で少し下から入る。前の音からつないだ音には付けない
	//   porta（秒）：ポルタメント＝前の音の高さから、その秒数でなめらかに動く。すぐ前の音が終わってすぐ始まる音だけ（1オクターブまで。和音・スタッカートは除く）
	//   bend（半音）・bendTime（秒。既定 0.15）：ベンド＝音の終わりで下がる（マイナスなら上がる）
	//   drift（セント）：ゆるい音程の揺れ。ゆっくり漂う（パッド・ストリングス・合唱・リード向け。数セントまで）
	function pitchMove(out, p, def, ex, start, dur, midi, artic, seed) {
		const durS = dur / SR;
		let from = null;
		if (p.porta > 0) {
			const b = out.lastNote;  // out はパートごとに1つなので、前の音を覚えておける
			if (b && start > b.start && start - b.end <= Math.max(0.03 * SR, 0.12 * (b.end - b.start)) && Math.abs(b.midi - midi) <= 12 && b.midi !== midi) from = b.midi;
			out.lastNote = { start, end: start + dur, midi };
		}
		if (NO_MOVE.has(def.id) || artic === 'staccato') return null;
		const porta = from === null ? 0 : Math.min(p.porta * ex, durS * 0.5), gap = from === null ? 0 : from - midi;
		const scoop = !porta && p.scoop > 0 && durS >= 0.15 ? Math.min(12, p.scoop) * ex : 0, scoopT = Math.min(p.scoopTime || 0.09, durS * 0.5);
		const bend = Number.isFinite(p.bend) ? Math.max(-12, Math.min(12, p.bend)) * ex : 0, bendT = Math.min(p.bendTime || 0.15, durS * 0.5);
		const drift = p.drift > 0 ? Math.min(50, p.drift) * ex / 100 : 0;
		if (!porta && !scoop && !bend && !drift) return null;
		let w = null;
		if (drift) { const r = makeRng(seed ^ 0x510e527f); w = [0.17 + 0.12 * r(), 0.41 + 0.25 * r(), r(), r()]; }
		return (t) => {
			let s = 0;
			if (porta) s += gap * (1 - smooth(t / porta));
			if (scoop) s -= scoop * (1 - smooth(t / scoopT));
			if (bend) s -= bend * smooth((t - durS + bendT) / bendT);
			if (drift) s += drift * (0.65 * Math.sin(2 * Math.PI * (w[0] * t + w[2])) + 0.35 * Math.sin(2 * Math.PI * (w[1] * t + w[3])));
			return s;
		};
	}
	// 声を読む速さを move（半音のずれ）に合わせて変える。どの方式の声にも使える（4点の補間）
	const MOVE_STEP = 16;  // ずれを計算し直す間隔（サンプル）
	function moveVoice(voice, move) {
		let i = 0, frac = 0, ratio = 1, n = 0, b0 = 0, b1 = 0, b2 = 0, b3 = 0;
		const read = (e) => { b0 = b1; b1 = b2; b2 = b3; b3 = voice(n++ / SR, e); };
		return (t, e) => {
			if (!n) { read(e); read(e); read(e); }
			const c = 0.5 * (b2 - b0), d = b0 - 2.5 * b1 + 2 * b2 - 0.5 * b3, f = 0.5 * (b3 - b0) + 1.5 * (b1 - b2);
			const y = ((f * frac + d) * frac + c) * frac + b1;
			if (i++ % MOVE_STEP === 0) ratio = Math.pow(2, move(t) / 12);
			frac += ratio;
			while (frac >= 1) { frac -= 1; read(e); }
			return y;
		};
	}

	// ノイズの層を1つ描く（04c_04）。spec は NOISE_LAYERS の形、gain は出だしの最大の大きさ（どの帯域でも |ノイズ| ≦ gain）。
	// 続くノイズ（sus > 0）は音のエンベロープ env に沿う（息・弓は音より先に聞こえるので立ち上がりは 0.4 倍）。出だしだけのものは decay で消える
	function renderNoise(out, start, dur, spec, freq, seed, env, gain, shape) {
		const fc = Math.min(spec.band[2], Math.max(spec.band[1], freq * spec.band[0])), res = spec.res;
		const bw = 2 - 1.96 * res;  // 帯域の真ん中を 1 倍にする係数＝帯域の広さ
		const norm = bw / (3 * Math.sqrt(Math.PI * fc * bw / (3 * SR)));  // 帯域によらず、ふつうの山（標準偏差の3倍）が 1 になる
		const svf = makeSvf(), rng = makeRng(seed ^ 0x6a09e667);
		const hiss = () => Math.max(-1, Math.min(1, svf.step(rng() * 2 - 1, fc, res).bp * norm));
		if (spec.sus) {
			renderEnv(out.L, out.R, start, dur, (t) => hiss() * (spec.sus + (1 - spec.sus) * Math.exp(-t / spec.decay)), Object.assign({}, env, { a: env.a * 0.4 }), gain, out.pan || 0, shape);
		} else {
			renderEnv(out.L, out.R, start, Math.round(8 * spec.decay * SR), hiss, { a: 0.0005, d: 0, s: 0, r: 0.002, exp: spec.decay }, gain, out.pan || 0, shape);
		}
	}

	// 音の途中の強さの変化（04c_03）。どれも無ければ null（前と同じ音）。パートの params（または曲の強弱の変化から）：
	//   velEnd（0～1）：音の終わりの強さ。のばす音の途中で、音量と明るさが vel から velEnd へ滑らかに変わる（クレッシェンド・デクレッシェンド）
	//   accent（0～1）：頭だけ強く、すぐ（約 0.08 秒で）落ち着く　swell（秒）：弱く入って、その秒数かけて本来の強さへ膨らむ
	// 明るさは、強さに応じて動く 1 次のローパス（強さ 1 でほぼそのまま、弱いほど高域を減らす）
	function noteShape(p, vel, dur, velPow) {
		const hasEnd = p.velEnd !== undefined && p.velEnd !== null && Math.abs(p.velEnd - vel) > 1e-6;
		const acc = Math.max(0, Math.min(1, p.accent || 0)), swl = Math.max(0, p.swell || 0);
		if (!hasEnd && !acc && !swl) return null;
		const v1 = hasEnd ? Math.max(0, Math.min(1, p.velEnd)) : vel;
		const g1 = hasEnd ? Math.pow(Math.max(v1, 0.02) / Math.max(vel, 0.02), velPow) : 1;
		let y = 0, yR = 0;
		return (i, t, x, right) => {  // right が真なら、ステレオの声の右（フィルターの状態を左と分ける）
			const u = dur > 0 ? Math.min(1, i / dur) : 1;
			let m = 1 + (g1 - 1) * u, s = vel + (v1 - vel) * u;
			if (acc) { const a = Math.exp(-t / 0.08); m *= 1 + acc * a; s = Math.min(1, s * (1 + 0.5 * acc * a)); }
			if (swl) { const w = Math.min(1, t / swl), sw = 0.25 + 0.75 * w * w * (3 - 2 * w); m *= sw; s *= sw; }
			const fc = 1500 + 14000 * Math.pow(Math.max(0, Math.min(1, s)), 1.5);
			if (right) { yR += (1 - Math.exp(-2 * Math.PI * fc / SR)) * (x - yR); return yR * m; }
			y += (1 - Math.exp(-2 * Math.PI * fc / SR)) * (x - y);
			return y * m;
		};
	}

	// 声 voice にエンベロープをかけて足す（前の renderTone と同じ計算）。
	// shape（省略できる）：cut＝離したあとの減り方の急さ（0 でまっすぐ）、trem・tremDepth＝弓のトレモロ（1サンプルあたりの角度・落ち込み）、
	// change＝途中の強さの変化（noteShape が作る関数）
	// voice は関数（モノラル）か { L, R }（サンプル音源。左右を別々に読む。R が null ならモノラル）
	function renderEnv(outL, outR, start, durSamples, voice, env, gain, pan, shape) {
		const L = outL.length;
		const rel = Math.max(1, Math.round(env.r * SR));
		const total = Math.min(durSamples + rel, L);
		const gl = gain * Math.min(1, 1 - pan), gr = gain * Math.min(1, 1 + pan);
		const a = env.a, d = env.d, s = env.s;
		const ex = env.exp;  // あれば、立ち上がりのあと時定数 ex 秒で s へ指数で近づく（打楽器・弦の減衰）
		const envAt = ex ? (t) => (t < a ? t / a : s + (1 - s) * Math.exp(-(t - a) / ex))
			: (t) => (t < a ? t / a : (t < a + d ? 1 - (1 - s) * (t - a) / d : s));
		const eOff = envAt(durSamples / SR);
		const ck = shape && shape.cut ? shape.cut : 0, cEnd = Math.exp(-ck);
		const relAt = ck ? (x) => (Math.exp(-ck * x) - cEnd) / (1 - cEnd) : (x) => 1 - x;
		const trem = shape && shape.trem ? shape.trem : 0, tDepth = trem ? shape.tremDepth : 0;
		const change = shape && shape.change ? shape.change : null;
		const voiceR = voice.R || null;
		if (voice.L) voice = voice.L;
		for (let i = 0; i < total; i++) {
			const t = i / SR;
			let e = i < durSamples ? envAt(t) : eOff * relAt((i - durSamples) / rel);
			if (e < 1e-5 && t > a) break;
			if (trem) { const c = 0.5 - 0.5 * Math.cos(trem * i); e *= 1 - tDepth * c * c; }  // 弓を返すところで細く落ち込む（出だしは落ち込みの外から始まる）
			const v = change ? change(i, t, voice(t, e)) : voice(t, e);
			const idx = (start + i) % L;
			outL[idx] += v * e * gl;
			if (voiceR) outR[idx] += (change ? change(i, t, voiceR(t, e), true) : voiceR(t, e)) * e * gr;
			else outR[idx] += v * e * gr;
		}
	}

	// ------------------------------------------------------------ ドラムキット（spec_detail §10）
	// 音符の p＝キット内の番号（0～13）。キットはパートの instrument に kit_xxx で指定する
	const KIT_NAMES = ['キック', 'スネア', 'クローズドハイハット', 'オープンハイハット', 'ロータム', 'ミッドタム', 'ハイタム',
		'クラッシュシンバル', 'ライドシンバル', 'クラップ', 'リム', 'ティンパニ', 'シェイカー', 'ブラシのスネア'];
	// 1音の作り方。len＝長さ（秒）。部品を足し合わせる（どれも省略できる）：
	//   tones：[{ f（高さ Hz）, from（始まりの倍率。下がっていく）, sweep（下がる速さ）, decay（減る速さ 1/秒）, amp, wave（sine／tri／square）,
	//            harm（[[倍率, 量], …] 同じ動きで重ねる倍音） }]
	//   noise：{ amp, decay, attack（立ち上がり秒）, filter（hp1＝隣との差・hp・bp・lp）, fc, res, bursts（[秒, …] 短くくり返す。最後だけ decay で伸ばす）, burstDecay }
	//   metal：{ amp, ratio（金属音の高さの倍率）, len（秒。省略で len）, hp（高い音だけ通す Hz） }
	//   hp：全体にかける「高い音だけ通す」Hz（リム）
	// 最後の 5ms で 0 にする（つなぎ目の音が出ない）
	const TOM_F = [90, 135, 185];
	const tomsOf = (fn) => TOM_F.map((f, k) => fn(f, k));
	const DRUM_KITS = {
		// 今の4音（0～3 は renderDrum の中の前と同じ計算）。4 からはノイズと矩形波
		kit_chip: [null, null, null, null,
			...tomsOf((f, k) => ({ len: 0.4 - 0.05 * k, tones: [{ f, from: 1.5, sweep: 25, decay: 10, amp: 0.35, wave: 'square' }] })),
			{ len: 1.0, noise: { amp: 0.25, decay: 3, filter: 'hp1' } },
			{ len: 0.6, noise: { amp: 0.15, decay: 8, filter: 'hp1' }, tones: [{ f: 1800, decay: 12, amp: 0.08, wave: 'square' }] },
			{ len: 0.25, noise: { amp: 0.4, decay: 15, filter: 'hp1', bursts: [0, 0.01, 0.02], burstDecay: 300 } },
			{ len: 0.06, tones: [{ f: 455, decay: 70, amp: 0.25, wave: 'square' }, { f: 1667, decay: 90, amp: 0.15, wave: 'square' }] },
			{ len: 1.2, tones: [{ f: 90, from: 1.06, sweep: 8, decay: 3, amp: 0.8, wave: 'tri' }] },
			{ len: 0.1, noise: { amp: 0.25, decay: 40, attack: 0.008, filter: 'hp1' } },
			{ len: 0.45, noise: { amp: 0.2, decay: 7, attack: 0.015, filter: 'hp1' } },
		],
		// 生ドラム風
		kit_standard: [
			{ len: 0.45, tones: [{ f: 52, from: 2.8, sweep: 30, decay: 7, amp: 1 }], noise: { amp: 0.15, decay: 120, filter: 'bp', fc: 3000, res: 0.2 } },
			{ len: 0.3, tones: [{ f: 180, from: 1.15, sweep: 20, decay: 25, amp: 0.4 }, { f: 330, decay: 35, amp: 0.15 }],
				noise: { amp: 0.55, decay: 14, filter: 'hp', fc: 1500, res: 0.1 } },
			{ len: 0.07, metal: { amp: 3.5, ratio: 1.6, hp: 7000 } },
			{ len: 0.45, metal: { amp: 2.0, ratio: 1.6, hp: 6000 } },
			...tomsOf((f, k) => ({ len: 0.55 - 0.05 * k, tones: [{ f, from: 1.6, sweep: 12, decay: 6 + 1.5 * k, amp: 0.8 }],
				noise: { amp: 0.08, decay: 60, filter: 'bp', fc: f * 8, res: 0.3 } })),
			{ len: 1.6, metal: { amp: 0.85, ratio: 1.3, hp: 5000 }, noise: { amp: 0.48, decay: 2.5, filter: 'hp', fc: 6000, res: 0.1 } },
			{ len: 0.9, metal: { amp: 0.6, ratio: 1.1, hp: 3000 }, tones: [{ f: 3200, decay: 6, amp: 0.24 }] },
			{ len: 0.3, noise: { amp: 1.3, decay: 12, filter: 'bp', fc: 1200, res: 0.4, bursts: [0, 0.01, 0.02, 0.03], burstDecay: 250 } },
			{ len: 0.08, tones: [{ f: 455, decay: 60, amp: 0.4 }, { f: 1667, decay: 80, amp: 0.3 }], hp: 400 },
			{ len: 1.6, tones: [{ f: 95, from: 1.08, sweep: 5, decay: 2.2, amp: 0.65, harm: [[1.5, 0.3], [1.99, 0.2], [2.44, 0.1]] }],
				noise: { amp: 0.16, decay: 60, filter: 'bp', fc: 300, res: 0.2 } },
			{ len: 0.12, noise: { amp: 0.4, decay: 30, attack: 0.01, filter: 'hp', fc: 7000, res: 0.1 } },
			{ len: 0.5, noise: { amp: 0.35, decay: 6, attack: 0.015, filter: 'bp', fc: 3500, res: 0.2 } },
		],
		// TR-808 風：低く長いキック、金属音のハット、サイン波のタム
		kit_electronic: [
			{ len: 0.9, tones: [{ f: 45, from: 2.7, sweep: 18, decay: 3.5, amp: 1 }] },
			{ len: 0.3, tones: [{ f: 180, decay: 20, amp: 0.35 }, { f: 330, decay: 22, amp: 0.2 }], noise: { amp: 0.5, decay: 20, filter: 'hp', fc: 2500, res: 0.1 } },
			{ len: 0.05, metal: { amp: 3.8, ratio: 1.8, hp: 8000 } },
			{ len: 0.35, metal: { amp: 2.2, ratio: 1.8, hp: 7000 } },
			...tomsOf((f, k) => ({ len: 0.6 - 0.05 * k, tones: [{ f: f * 0.9, from: 1.3, sweep: 10, decay: 5, amp: 0.85 }] })),
			{ len: 1.2, metal: { amp: 2.4, ratio: 1.5, hp: 6000 } },
			{ len: 0.7, metal: { amp: 0.75, ratio: 1.2, hp: 4000 }, tones: [{ f: 3000, decay: 8, amp: 0.25 }] },
			{ len: 0.3, noise: { amp: 1.4, decay: 9, filter: 'bp', fc: 1100, res: 0.5, bursts: [0, 0.012, 0.024, 0.036], burstDecay: 220 } },
			{ len: 0.06, tones: [{ f: 455, decay: 90, amp: 0.45 }, { f: 1667, decay: 110, amp: 0.35 }], hp: 500 },
			{ len: 1.4, tones: [{ f: 80, from: 1.15, sweep: 6, decay: 2.5, amp: 0.85, harm: [[2, 0.12]] }] },
			{ len: 0.08, noise: { amp: 0.45, decay: 45, attack: 0.002, filter: 'hp', fc: 9000, res: 0.1 } },
			{ len: 0.5, noise: { amp: 0.3, decay: 5, attack: 0.02, filter: 'bp', fc: 4000, res: 0.2 } },
		],
		// オーケストラ：大太鼓・小太鼓・合わせシンバル・ティンパニ（倍音を整えた低い音）など
		kit_orchestral: [
			{ len: 1.2, tones: [{ f: 55, from: 1.45, sweep: 8, decay: 3.5, amp: 0.9 }], noise: { amp: 0.3, decay: 8, filter: 'lp', fc: 200, res: 0.1 } },
			{ len: 0.35, tones: [{ f: 220, decay: 30, amp: 0.25 }], noise: { amp: 0.55, decay: 10, filter: 'hp', fc: 1200, res: 0.1 } },
			{ len: 0.08, metal: { amp: 3.0, ratio: 1.4, hp: 6000 } },
			{ len: 0.8, metal: { amp: 1.6, ratio: 1.2, hp: 4000 } },
			...tomsOf((f, k) => ({ len: 0.7 - 0.05 * k, tones: [{ f: f * 1.1, from: 1.15, sweep: 6, decay: 4.5, amp: 0.8, harm: [[1.5, 0.15]] }] })),
			{ len: 2.4, metal: { amp: 0.52, ratio: 1.15, hp: 3500 }, noise: { amp: 0.45, decay: 1.5, filter: 'hp', fc: 5000, res: 0.1 } },
			{ len: 1.2, metal: { amp: 0.7, ratio: 1.0, hp: 3000 }, tones: [{ f: 2500, decay: 5, amp: 0.22 }] },
			{ len: 0.3, noise: { amp: 1.1, decay: 12, filter: 'bp', fc: 1300, res: 0.4, bursts: [0, 0.01, 0.02, 0.03], burstDecay: 250 } },
			{ len: 0.12, tones: [{ f: 455, decay: 35, amp: 0.4 }, { f: 1667, decay: 50, amp: 0.25 }], hp: 350 },
			{ len: 2.5, tones: [{ f: 98, from: 1.04, sweep: 6, decay: 1.5, amp: 0.5, harm: [[1.504, 0.5], [1.742, 0.25], [2.0, 0.2], [2.245, 0.1]] }],
				noise: { amp: 0.16, decay: 50, filter: 'lp', fc: 400, res: 0.1 } },
			{ len: 0.14, noise: { amp: 0.35, decay: 25, attack: 0.015, filter: 'hp', fc: 6000, res: 0.1 } },
			{ len: 0.55, noise: { amp: 0.3, decay: 4, attack: 0.02, filter: 'bp', fc: 3000, res: 0.3 } },
		],
	};
	const KIT_LABELS = { kit_chip: 'ドラム（チップ）', kit_standard: 'ドラム（生ドラム風）', kit_electronic: 'ドラム（電子・808風）', kit_orchestral: 'ドラム（オーケストラ）' };
	for (const id of Object.keys(DRUM_KITS)) {
		INSTRUMENTS.push({ id, label: KIT_LABELS[id], category: 'drum', method: 'kit', params: {}, range: [0, KIT_NAMES.length - 1], env: 'normal', gain: 1 });
		INSTRUMENT_MAP[id] = INSTRUMENTS[INSTRUMENTS.length - 1];
	}
	// ピアノロール用の音の名前（キット内の番号の順）。キットでなければ null
	function kitNames(kitId) { return DRUM_KITS[kitId] ? KIT_NAMES.slice() : null; }

	// 1音を mono の配列に描く（spec は DRUM_KITS の1つ）
	function drumVoice(spec, rng) {
		const n = Math.max(1, Math.round(spec.len * SR));
		const buf = new Float64Array(n);
		for (const tn of spec.tones || []) {
			const parts = [[1, 1]].concat(tn.harm || []);
			const ph = new Float64Array(parts.length);
			const from = tn.from || 1, sweep = tn.sweep || 0, wave = tn.wave || 'sine';
			for (let i = 0; i < n; i++) {
				const t = i / SR;
				const f = tn.f * (from === 1 ? 1 : 1 + (from - 1) * Math.exp(-t * sweep));
				const e = tn.amp * Math.exp(-t * tn.decay);
				let v = 0;
				for (let q = 0; q < parts.length; q++) {
					const dt = Math.min(0.45, f * parts[q][0] / SR);
					const x = ph[q];
					const w = wave === 'square' ? oscPulse(x, dt, 0.5) : wave === 'tri' ? 4 * Math.abs(x - 0.5) - 1 : Math.sin(2 * Math.PI * x);
					v += w * parts[q][1];
					ph[q] = x + dt >= 1 ? x + dt - 1 : x + dt;
				}
				buf[i] += v * e;
			}
		}
		const nz = spec.noise;
		if (nz) {
			const svf = nz.filter === 'hp1' ? null : makeSvf();
			const bursts = nz.bursts || [0];
			const last = bursts[bursts.length - 1];
			let prev = 0;
			for (let i = 0; i < n; i++) {
				const t = i / SR;
				let e = 0;
				for (const o of bursts) if (t >= o) e = Math.max(e, Math.exp(-(t - o) * (o === last ? nz.decay : nz.burstDecay)));
				if (nz.attack && t < nz.attack) e *= t / nz.attack;
				const r = rng() * 2 - 1;
				let v;
				if (!svf) { v = r - prev; prev = r; }
				else { const f = svf.step(r, nz.fc, nz.res || 0); v = nz.filter === 'lp' ? f.lp : nz.filter === 'bp' ? f.bp * (2 - 1.96 * (nz.res || 0)) : f.hp; }
				buf[i] += v * e * nz.amp;
			}
		}
		const mt = spec.metal;
		if (mt) {
			const m = Math.min(n, Math.round((mt.len || spec.len) * SR));
			const tmp = new Float64Array(m);
			metallic(tmp, 0, m, METAL_FREQS.map((f) => f * (mt.ratio || 1)), mt.amp);
			const svf = mt.hp ? makeSvf() : null;
			for (let i = 0; i < m; i++) buf[i] += svf ? svf.step(tmp[i], mt.hp, 0.1).hp : tmp[i];
		}
		if (spec.hp) { const svf = makeSvf(); for (let i = 0; i < n; i++) buf[i] = svf.step(buf[i], spec.hp, 0.1).hp; }
		const fade = Math.min(n, Math.round(SR * 0.005));
		for (let i = 0; i < fade; i++) buf[n - 1 - i] *= i / fade;
		return buf;
	}

	// ドラムを1音鳴らす（ドラムの入口）。out は { L, R, gain（パートの音量）, pan, rng（あれば kit_chip の 1～3 のノイズに使う） }。
	// kitId＝kit_xxx、index＝キット内の番号、vel＝強さ 0～1。曲の最後からはみ出した分は頭に回り込む
	const DRUM_DYN = { vol: 0.3, noise: 0.5, pitch: 0.6 };  // ドラムの強弱カーブ（全キット共通）
	function renderDrum(out, start, kitId, index, vel) {
		const kit = DRUM_KITS[kitId] || DRUM_KITS.kit_chip;
		if (!(index >= 0 && index < kit.length)) return;
		// 強弱カーブ（04c_01）：out.expression（0～1。既定 0＝今と同じ）が大きいほど、弱い打撃はノイズが減り、音の高さの下がり幅が小さく、音量の曲線がなだらかになる
		const ex = Math.max(0, Math.min(1, out.expression || 0)), v0 = vel === undefined ? 1 : vel;
		const gain = (out.gain === undefined ? 1 : out.gain) * (ex ? Math.pow(v0, 1 - DRUM_DYN.vol * ex) : v0);
		const pan = out.pan || 0;
		if (out.samples && renderSampleDrum(out, start, kitId, index, v0, gain, pan)) return;  // サンプル（04d_05）。使えなければ下の合成
		let spec = kit[index];
		if (ex && spec) {
			const nf = 1 - ex * DRUM_DYN.noise * (1 - v0), pf = 1 - ex * DRUM_DYN.pitch * (1 - v0);
			spec = Object.assign({}, spec);
			if (spec.noise) spec.noise = Object.assign({}, spec.noise, { amp: spec.noise.amp * nf });
			if (spec.tones) spec.tones = spec.tones.map((t) => (t.from ? Object.assign({}, t, { from: 1 + (t.from - 1) * pf }) : t));
		}
		if (!spec) { renderChipDrum(out.L, out.R, start, index, gain, pan, out.rng || makeRng(hash(kitId, index, start))); return; }
		const buf = drumVoice(spec, makeRng(hash(kitId, index, start, vel)));
		const L = out.L.length;
		const gl = gain * Math.min(1, 1 - pan), gr = gain * Math.min(1, 1 + pan);
		for (let i = 0; i < buf.length && i < L; i++) {
			const idx = (start + i) % L;
			out.L[idx] += buf[i] * gl;
			out.R[idx] += buf[i] * gr;
		}
	}

	// ドラムの1打をサンプルで描く（04d_05）。使えるサンプルが無ければ、理由を数えて false。強さと表情は音量（gain）と録音の強弱の段で付く。
	// out に覚えておくもの：takes＝番号ごとの前のテイク（続けて同じ録音を使わない）、chokes＝止め合う組ごとの、これまでの打（ハイハットの開と閉）。
	// out.wrap が false（イントロ・ジングル）なら、終わりからはみ出した余韻を頭に回り込ませない
	const CHOKE_FADE = Math.round(0.015 * SR);  // 前の音を止めるときに消す長さ（サンプル数）
	function renderSampleDrum(out, start, kitId, index, vel, gain, pan) {
		const takes = out.takes || (out.takes = {}), tone = DRUM_KITS[kitId][index] && (DRUM_KITS[kitId][index].tones || [])[0];
		const f = out.samples.findDrum(kitId, index, vel, hash(kitId, index, start, vel), takes[index], tone ? 69 + 12 * Math.log2(tone.f / 440) : undefined);  // 高さは合成の音と同じ
		if (!f.zone) {
			if (out.fallback) out.fallback[f.reason] = (out.fallback[f.reason] || 0) + 1;
			return false;
		}
		takes[index] = f.zone.file;
		const L = out.L.length, wrap = out.wrap !== false;
		const hit = { start, zone: f.zone, freq: midiToFreq(f.midi), len: Math.ceil(f.zone.L.length / out.samples.speedOf(f.zone, f.midi)), gl: gain * Math.min(1, 1 - pan), gr: gain * Math.min(1, 1 + pan), cut: Infinity };
		if (!wrap) hit.len = Math.min(hit.len, L - start);
		if (f.choke) {
			// 次に同じ組の音が鳴るまでの長さ。ループなら曲の頭の音まで（自分しか無ければ1周）。同時の音は止め合わない
			const gap = (a, b) => (wrap ? ((b - a) % L + L) % L || L : b > a ? b - a : Infinity);
			const group = (out.chokes = out.chokes || {})[f.choke] || (out.chokes[f.choke] = []);
			hit.cut = gap(start, start);
			for (const h of group) {
				hit.cut = Math.min(hit.cut, gap(start, h.start));
				const c = gap(h.start, start);
				if (c < h.cut) { if (c < h.len) drawHit(out, h, h.cut, c); h.cut = c; }  // もう描いた音の、止めたあとの分を引く
			}
			group.push(hit);
		}
		drawHit(out, hit, null, hit.cut);
		return true;
	}
	// 打 h を「cut で止めた音」として足す。from（前に描いたときの cut）があれば、それとの差だけを足す
	function drawHit(out, h, from, cut) {
		const L = out.L.length, v = out.samples.voice(h.zone, h.freq);
		const env = (i, c) => (i < c ? 1 : i < c + CHOKE_FADE ? 1 - (i - c) / CHOKE_FADE : 0);
		const end = Math.min(h.len, (from === null ? cut : from) + CHOKE_FADE);
		for (let i = 0; i < end; i++) {
			const l = v.L(), r = v.R ? v.R() : l, g = from === null ? env(i, cut) : env(i, cut) - env(i, from);
			if (!g) continue;
			const idx = (h.start + i) % L;
			out.L[idx] += l * g * h.gl;
			out.R[idx] += r * g * h.gr;
		}
	}

	// kit_chip の 0～3（前の renderDrum と同じ計算。basic_* の音を変えない）
	function renderChipDrum(outL, outR, start, type, gain, pan, rng) {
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
		midiToFreq, oscPulse, oscSaw, renderNote, renderEnv, noteShape, renderDrum, KIT_NAMES, KIT_IDS: Object.keys(DRUM_KITS), DRUM_DYN, NOISE_MAX, NO_MOVE, vibratoOf, kitNames, Reverb,
		makeSvf, METAL_FREQS, makeMetal, metallic,
	};
});
