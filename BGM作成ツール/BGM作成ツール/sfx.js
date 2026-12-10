/*
 * BGM作成ツール 効果音
 * BgmEngine.Sfx にぶら下がる。Instruments（波形・乱数）を使う。
 */
(function (root, factory) {
	if (typeof module === 'object' && module.exports) module.exports = factory(require('./instruments.js'));
	else { root.BgmEngine = root.BgmEngine || {}; root.BgmEngine.Sfx = factory(root.BgmEngine.Instruments); }
})(typeof self !== 'undefined' ? self : this, function (Instruments) {
	'use strict';

	const { SR, makeRng, oscPulse, oscSaw } = Instruments;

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

	return { WAVES: SE_WAVES, PRESETS: SE_PRESETS, render: renderSe };
});
