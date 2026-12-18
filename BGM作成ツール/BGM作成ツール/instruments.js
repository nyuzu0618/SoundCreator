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
		// ---- 生楽器風・加算合成
		// オルガン：1・2・3・4・6・8 倍のサイン波を重ねる。音量ほぼ一定、立ち上がりに小さなクリック
		{ id: 'organ', label: 'オルガン', category: 'acoustic', method: 'additive',
			params: { harm: [1, 2, 3, 4, 6, 8], amps: [1, 0.8, 0.5, 0.35, 0.25, 0.2], velBright: 0, noise: 0.08, noiseDecay: 0.004, noiseMul: 6, noiseRes: 0.2 },
			range: [36, 96], env: { a: 0.008, d: 0, s: 1, r: 0.06 }, gain: 1.0 },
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
		// ---- 既存楽器の作り込み（別 ID。04b_05）
		// オルガン2：ドローバー 16'・5⅓'・8'・4'・2⅔'・2'・1⅗'・1⅓'・1'（高さの倍率 0.5・1.5・1・2・3・4・5・6・8）を重ね、パーカッション（第3倍音＝高さの 3 倍が速く消える）と、ゆるいロータリー風の揺らぎ（音量 5.5Hz ・高さ 6.2Hz）を足す
		{ id: 'organ2', label: 'オルガン2（ドローバー）', category: 'acoustic', method: 'additive',
			params: { harm: [0.5, 1.5, 1, 2, 3, 4, 5, 6, 8, 3], amps: [0.8, 0.3, 1, 0.8, 0.4, 0.45, 0.2, 0.2, 0.15, 0.7], decays: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0.18], velBright: 0,
				noise: 0.06, noiseDecay: 0.004, noiseMul: 6, noiseRes: 0.2, tremRate: 5.5, tremDepth: 0.12, vibRate: 6.2, vibDepth: 0.0012, vibDelay: 0 },
			range: [36, 96], env: { a: 0.008, d: 0, s: 1, r: 0.06 }, gain: 1.0 },
		// ピアノ2：非調和性 B を高さで変え（低音は小さく高音は大きく。C4 で 0.0004）、1つの部分音を 2本（±1.2セント）の弦のうなりにする
		{ id: 'piano2', label: 'ピアノ2', category: 'acoustic', method: 'additive',
			params: { harm: [1, 2, 3, 4, 5, 6, 7, 8], amps: [1, 0.5, 0.32, 0.22, 0.15, 0.1, 0.07, 0.05], inharm: 0.0004, inharmPitch: 1.0, unison: [-1.2, 1.2],
				decay: 3.5, decayPitch: 0.7, partialDecay: 0.35, velBright: 0.6, noise: 0.4, noiseDecay: 0.006, noiseMul: 4, noiseMax: 6000, noiseRes: 0.3 },
			range: [28, 100], env: { a: 0.001, d: 0, s: 1, r: 0.18 }, gain: 1.3 },
		// 合唱風2：母音を選べる（params.vowel：a あ・e え・i い・o お・u う。既定 あ）。歌手の共鳴（2800Hz 付近の帯域 singer）を足す
		{ id: 'choir2', label: '合唱風2（母音）', category: 'acoustic', method: 'stack',
			params: { wave: 'pulse', duty: 0.2, voices: 3, spread: 8, center: 2, spreadLow: 0.5, randPhase: true, lpMul: 6, lpMin: 1500, lpMax: 6000, velBright: 0.4,
				vowel: 'a', singer: [2800, 0.7, 0.4], formantDry: 0.3, vibRate: 5, vibDepth: 0.003, vibDelay: 0.3 },
			range: [48, 84], env: { a: 0.18, d: 0.3, s: 0.85, r: 0.4 }, gain: 0.7 },
		// ティンパニ（音程付き）：部分音 1.00 : 1.50 : 1.98 : 2.44、強さ 5:4:3:1、部分音ごとに減衰が違う（上ほど速い）。打った瞬間の低いノイズのバースト。ドラムキットの kit の音（番号 11）は別に残る
		{ id: 'timpani', label: 'ティンパニ（音程付き）', category: 'acoustic', method: 'additive',
			params: { harm: [1, 1.5, 1.98, 2.44], amps: [5, 4, 3, 1], decays: [1.6, 1.2, 0.7, 0.35], decayPitch: 0.5, velBright: 0.5,
				noise: 0.5, noiseDecay: 0.012, noiseMul: 2, noiseMax: 1500, noiseRes: 0.3 },
			range: [38, 60], env: { a: 0.001, d: 0, s: 1, r: 0.25 }, gain: 1.2 },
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
	// 音の終わりの形（04b_04）：はじく・たたく楽器は止めたあと先に急に減って尾を引く（relCurve 2）。ほかは直線
	for (const id of ['koto', 'shamisen', 'banjo', 'pizzicato', 'guitar', 'harp', 'glockenspiel', 'xylophone', 'celesta', 'musicbox', 'marimba2']) { const d = INSTRUMENTS.find((x) => x.id === id); if (d) d.relCurve = 2; }
	// 楽器ごとの強弱カーブ dyn（04c_01）：{ vol, bright, atk, noise }（renderNote の説明を参照）。方式ごとの値に、楽器ごとの上書きを重ねる。
	// 値を書かない楽器の dyn は、すべて 0（今と同じ音）。expression が 0 なら、どの楽器も dyn は効かない
	const DYN_BY_METHOD = {
		osc: { vol: 0.3, bright: 0, atk: 0, noise: 0 },          // チップの波形：音量の曲線だけ（音色の変わる場所がない）
		fm: { vol: 0.35, bright: 0.6, atk: 0.3, noise: 0 },       // 変調の深さが強さで変わる
		ks: { vol: 0.3, bright: 0.5, atk: 0, noise: 0 },          // ピックの強さ（高域の量）
		stack: { vol: 0.35, bright: 0.6, atk: 0.5, noise: 0.6 },  // フィルターの開き・弓のノイズ
		additive: { vol: 0.35, bright: 0.6, atk: 0.3, noise: 0.6 },  // 倍音の量・息やハンマーのノイズ
	};
	const DYN_OVERRIDE = {
		organ: { vol: 0.1, bright: 0.3, atk: 0, noise: 0.3 }, organ2: { vol: 0.1, bright: 0.3, atk: 0, noise: 0.3 },  // オルガンは強弱が付きにくい
		pad: { vol: 0.25, bright: 0.4, atk: 0.4, noise: 0 }, synthpad: { vol: 0.25, bright: 0.4, atk: 0.6, noise: 0 },
		choir: { vol: 0.25, bright: 0.4, atk: 0.6, noise: 0 }, choir2: { vol: 0.25, bright: 0.4, atk: 0.6, noise: 0.3 },
		brass: { vol: 0.4, bright: 0.7, atk: 0.6, noise: 0 }, horn: { vol: 0.4, bright: 0.7, atk: 0.6, noise: 0.4 },
		timpani: { vol: 0.3, bright: 0.6, atk: 0, noise: 0.8 }, pianolike: { vol: 0.35, bright: 0.7, atk: 0, noise: 0.8 }, piano2: { vol: 0.35, bright: 0.7, atk: 0, noise: 0.8 },
	};
	for (const d of INSTRUMENTS) d.dyn = Object.assign({ vol: 0, bright: 0, atk: 0, noise: 0 }, DYN_BY_METHOD[d.method], DYN_OVERRIDE[d.id]);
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

	// 母音の帯域 [中心 Hz, 共鳴 0～1, 量]（男声の目安。第1〜第3フォルマント）
	const VOWELS = {
		a: [[800, 0.75, 1.0], [1150, 0.75, 0.6], [2900, 0.7, 0.3]],
		e: [[400, 0.75, 1.0], [2000, 0.75, 0.55], [2800, 0.7, 0.3]],
		i: [[300, 0.75, 1.0], [2300, 0.75, 0.5], [3000, 0.7, 0.3]],
		o: [[450, 0.75, 1.0], [800, 0.75, 0.6], [2830, 0.7, 0.25]],
		u: [[325, 0.75, 1.0], [700, 0.75, 0.5], [2530, 0.7, 0.2]],
	};
	// 方式ごとの「1音の声」を作る関数。(p＝合わせたパラメータ, freq, vel, seed) → 1サンプルごとに voice(t, e)（e＝音量のエンベロープ）を呼ぶと値を返す
	const METHODS = {
		// 1つの波形（チップ系）
		// チップ楽器のオプション（04b_06。どれも無ければ前と同じ音）：
		//   dutyTo・dutyTime：矩形波の太さ duty を、dutyTime 秒かけて dutyTo へ変える（太さのエンベロープ）
		//   pitchFrom・pitchTime：出だしだけ高さが pitchFrom 半音ずれていて、pitchTime 秒で元の高さへ戻る（アタックだけのピッチエンベロープ）
		osc(p, freq) {
			let dt = freq / SR;
			let ph = 0;
			const pf = p.pitchFrom && p.pitchTime ? p.pitchFrom : 0, pk = pf ? 1 / (p.pitchTime * SR / 4) : 0;  // pk：1サンプルごとの減り方（時定数＝pitchTime の 1/4）
			let pe = pf, n = 0;
			const adv = () => { if (pf) { pe *= 1 - pk; dt = freq / SR * Math.pow(2, pe / 12); } ph += dt; if (ph >= 1) ph -= 1; };
			const dTo = p.dutyTo !== undefined && p.dutyTime ? p.dutyTo : null;
			switch (p.wave) {
				case 'pulse': return () => {
					const duty = dTo === null ? p.duty : p.duty + (dTo - p.duty) * Math.min(1, n++ / (p.dutyTime * SR));
					const v = oscPulse(ph, dt, duty); adv(); return v;
				};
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
			const fc = Math.max((p.lpMin || 0) * brightness(p.lpMinVel, vel), Math.min(p.lpMax, freq * p.lpMul * brightness(p.velBright, vel)));  // lpMinVel：弱い音ほど下限（lpMin）も下げる量（強弱カーブ用。無ければ前と同じ）
			const lpK = 1 - Math.exp(-2 * Math.PI * fc / SR);
			const poles = p.lpPoles || 1;
			const pulse = p.wave === 'pulse', duty = p.duty || 0.5;
			const vib = p.vibRate ? 2 * Math.PI * p.vibRate / SR : 0, vibDepth = p.vibDepth || 0, vibDelay = p.vibDelay || 0;
			const fmsRaw = p.formants || (p.vowel && VOWELS[p.vowel]) || null;  // vowel：あ・え・い・お・う（a e i o u）。singer：[Hz, 共鳴, 量] 歌手の共鳴を足す
			const fms = fmsRaw && p.singer ? fmsRaw.concat([p.singer]) : fmsRaw;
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
			// コーラス状の揺らぎ（chorus＝0～1、0 か無しならオフ＝前と同じ音）：本ごとに位相をずらした遅い変調（chorusRate＝既定 0.5Hz、1Hz 未満）で音の高さを少し揺らす
			const chorus = p.chorus || 0, chRate = 2 * Math.PI * Math.min(0.95, p.chorusRate || 0.5) / SR, chDepth = chorus * 0.0025;
			const chPh0 = chorus ? makeRng(seed ^ 0x2545f491)() * 6.2832 : 0;
			// トレモロ奏法（tremRate＝1秒に弓を往復する回数、tremDepth＝音量の揺れ 0～1）。弓の返しで音量が谷になる
			const tRate = p.tremRate ? 2 * Math.PI * p.tremRate / SR : 0, tDepth = p.tremDepth || 0;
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
				if (tRate) y *= 1 - tDepth * 0.5 * (1 - Math.cos(tRate * i));
				if (vib) {
					const t = i++ / SR;
					const kv = t > vibDelay ? 1 + vibDepth * Math.min(1, (t - vibDelay) * 2) * Math.sin(vib * i) : 1;
					if (chorus) for (let k = 0; k < n; k++) { ph[k] += dts[k] * kv * (1 + chDepth * Math.sin(chRate * i + chPh0 + k * 2.4)); if (ph[k] >= 1) ph[k] -= 1; }
					else for (let k = 0; k < n; k++) { ph[k] += dts[k] * kv; if (ph[k] >= 1) ph[k] -= 1; }
				} else {
					if (chorus) for (let k = 0; k < n; k++) { ph[k] += dts[k] * (1 + chDepth * Math.sin(chRate * i + chPh0 + k * 2.4)); if (ph[k] >= 1) ph[k] -= 1; }
					else for (let k = 0; k < n; k++) { ph[k] += dts[k]; if (ph[k] >= 1) ph[k] -= 1; }
					i++;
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
		additive(p, freq, vel, seed) {
			const bright = brightness(p.velBright, vel);
			const B = (p.inharm || 0) * (p.inharmPitch ? Math.pow(freq / 261.63, p.inharmPitch) : 1);  // inharmPitch：高い音ほど非調和性を大きく（べき乗。無しなら一定）
			const un = p.unison || [0], nu = un.length;  // unison：同じ部分音を数セントずらして重ねる（ピアノの2〜3本の弦のうなり。セントの並び）
			const rs = [], as = [], ks = [];
			const t60 = p.decay ? p.decay * Math.pow(261.63 / freq, p.decayPitch || 0) : 0;
			let sum = 0;
			for (let q = 0; q < p.harm.length; q++) {
				const h = p.harm[q];
				const r = B ? h * Math.sqrt(1 + B * h * h) : h;
				if (freq * r > SR * 0.42) continue;
				const amp = p.amps[q] * (h > 1 ? Math.pow(bright, (h - 1) * 0.5) : 1);
				sum += p.amps[q];
				let kq;
				if (p.decays) {  // 部分音ごとの減衰（C4 で 1/1000 になる秒数。高さで decayPitch の分だけ変える。0 で減衰しない）
					const d = p.decays[q] * Math.pow(261.63 / freq, p.decayPitch || 0);
					kq = d ? Math.exp(-6.9078 / (d * SR)) : 1;
				} else kq = t60 ? Math.exp(-6.9078 * (1 + (p.partialDecay || 0) * (h - 1)) / (t60 * SR)) : 1;  // 1サンプルごとにかける倍率（その秒数で 1/1000）
				for (let u = 0; u < nu; u++) { rs.push(r * freq / SR * (un[u] ? Math.pow(2, un[u] / 1200) : 1)); as.push(amp / nu); ks.push(kq); }
			}
			const np = rs.length;
			for (let q = 0; q < np; q++) as[q] /= sum || 1;
			const ph = new Float64Array(np);
			const nVel = brightness(p.noiseVel, vel);  // 強く吹くほど息のノイズを多く（noiseVel 0 か無しなら変えない）
			const noise = (p.noise || 0) * nVel, nSus = (p.noiseSus || 0) * nVel, nDecay = Math.max(1e-4, p.noiseDecay || 0.01);
			const nfc = Math.min(p.noiseMax || 8000, freq * (p.noiseMul || 1)), nRes = p.noiseRes || 0;
			const svf = noise ? makeSvf() : null;
			const rng = noise ? makeRng(seed) : null;
			const vib = p.vibRate ? 2 * Math.PI * p.vibRate / SR : 0, vibDepth = p.vibDepth || 0, vibDelay = p.vibDelay || 0;
			const tRate = p.tremRate ? 2 * Math.PI * p.tremRate / SR : 0, tDepth = p.tremDepth || 0;  // 音量の揺れ（オルガンのロータリー風）
			let i = 0;
			return () => {
				const t = i / SR;
				let v = 0;
				for (let q = 0; q < np; q++) { v += as[q] * Math.sin(2 * Math.PI * ph[q]); as[q] *= ks[q]; }
				if (noise) {
					const nl = nSus + (noise - nSus) * Math.exp(-t / nDecay);
					v += svf.step(rng() * 2 - 1, nfc, nRes).bp * nl;
				}
				if (tRate) v *= 1 - tDepth * 0.5 * (1 - Math.cos(tRate * i));
				i++;
				const kv = vib && t > vibDelay ? 1 + vibDepth * Math.min(1, (t - vibDelay) * 2) * Math.sin(vib * i) : 1;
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
	function renderNote(out, start, dur, midi, vel, instId, params) {
		const def = INSTRUMENT_MAP[instId] || INSTRUMENT_MAP.sine;
		let p = params ? Object.assign({}, def.params, params) : def.params;
		// 疑似エコー（echoDelay 秒ずつ遅らせ、echoAmount 倍ずつ小さくした同じ音を echoCount 回）・疑似コーラス（chipChorus セントずらした音を左右に振り分ける）：同じ音を描き足す（既定はオフ）
		if ((p.echoDelay && p.echoAmount) || p.chipChorus) {
			const base = Object.assign({}, p, { echoDelay: 0, echoAmount: 0, chipChorus: 0 });
			const g0 = out.gain === undefined ? 1 : out.gain, pan0 = out.pan || 0, cc = p.chipChorus || 0;
			const taps = p.echoDelay && p.echoAmount ? Math.min(6, p.echoCount || 2) : 0;
			for (let k = 0; k <= taps; k++) {
				const g = g0 * Math.pow(p.echoAmount || 0, k) * (cc ? 0.75 : 1), st = start + k * Math.round(p.echoDelay * SR);
				if (cc) {
					renderNote(Object.assign({}, out, { gain: g, pan: Math.max(-1, pan0 - 0.4) }), st, dur, midi, vel, instId, base);
					renderNote(Object.assign({}, out, { gain: g, pan: Math.min(1, pan0 + 0.4) }), st, dur, midi, vel, instId, Object.assign({}, base, { cents: cc }));
				} else renderNote(Object.assign({}, out, { gain: g }), st, dur, midi, vel, instId, base);
			}
			return;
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
		}
		let env = envOf(def, p.env);
		let freq = midiToFreq(midi) * (p.cents ? Math.pow(2, p.cents / 1200) : 1);
		let gain = (out.gain === undefined ? 1 : out.gain) * (velPow === 1 ? vel : Math.pow(vel, velPow)) * (INSTRUMENT_MAP[instId] ? def.gain : 0.5);
		// 奏法・人間らしさ（04b_04）。どれも無ければ（0 なら）前と同じ音。パートの params に書く：
		//   humanize（0～1）：音ごとに、シード付き（同じ曲なら同じ音）で 音量 ±1.2dB・高さ ±8セント・出だし ±6ms を揺らす。1 で最大
		//   velAttack（0～1）：弱い音ほど立ち上がりをゆっくりに（強さ 0 で a が 1+3×velAttack 倍。強さ 1 なら変えない）
		//   relCurve（1 以上）：音の終わりの形（1＝直線、大きいほど先に急に減って尾を引く。env に書いてもよい）。楽器の既定は def.relCurve
		//   stac（0～1）：スタッカート。音の長さをこの割合に縮め、終わりを短く切る（1 か無しなら変えない）
		if (p.stac && p.stac < 1) { dur = Math.max(1, Math.round(dur * p.stac)); env = Object.assign({}, env, { r: Math.min(env.r, 0.04) }); }
		if (p.velAttack) env = Object.assign({}, env, { a: env.a * (1 + 3 * p.velAttack * (1 - vel)) });
		const rc = p.relCurve || env.relCurve || def.relCurve;
		if (rc && rc !== 1) env = Object.assign({}, env, { relCurve: rc });
		if (p.humanize) {
			const h = Math.max(0, Math.min(1, p.humanize)), hr = makeRng(hash(def.id, midi, start, 'human'));
			gain *= Math.pow(10, (hr() * 2 - 1) * 1.2 * h / 20);
			freq *= Math.pow(2, (hr() * 2 - 1) * 8 * h / 1200);
			start = Math.max(0, start + Math.round((hr() * 2 - 1) * 0.006 * h * SR));
		}
		const method = METHODS[def.method] || METHODS.osc;
		const voice = method(p, freq, vel, hash(def.id, midi, start, vel));  // ノイズのシード：同じ曲なら同じ音
		renderEnv(out.L, out.R, start, dur, voice, env, gain, out.pan || 0, noteShape(p, vel, dur, velPow));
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
		let y = 0;
		return (i, t, x) => {
			const u = dur > 0 ? Math.min(1, i / dur) : 1;
			let m = 1 + (g1 - 1) * u, s = vel + (v1 - vel) * u;
			if (acc) { const a = Math.exp(-t / 0.08); m *= 1 + acc * a; s = Math.min(1, s * (1 + 0.5 * acc * a)); }
			if (swl) { const w = Math.min(1, t / swl), sw = 0.25 + 0.75 * w * w * (3 - 2 * w); m *= sw; s *= sw; }
			const fc = 1500 + 14000 * Math.pow(Math.max(0, Math.min(1, s)), 1.5);
			y += (1 - Math.exp(-2 * Math.PI * fc / SR)) * (x - y);
			return y * m;
		};
	}

	// 声 voice にエンベロープをかけて足す（前の renderTone と同じ計算）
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
		const rc1 = !env.relCurve || env.relCurve === 1;
		for (let i = 0; i < total; i++) {
			const t = i / SR;
			const e = i < durSamples ? envAt(t) : eOff * (rc1 ? 1 - (i - durSamples) / rel : Math.pow(1 - (i - durSamples) / rel, env.relCurve));
			if (e < 1e-5 && t > a) break;
			const v = shape ? shape(i, t, voice(t, e)) : voice(t, e);
			const idx = (start + i) % L;
			outL[idx] += v * e * gl;
			outR[idx] += v * e * gr;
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
		midiToFreq, oscPulse, oscSaw, renderNote, renderDrum, KIT_NAMES, KIT_IDS: Object.keys(DRUM_KITS), DRUM_DYN, kitNames, Reverb,
		makeSvf, METAL_FREQS, makeMetal, metallic,
	};
});
