/*
 * BGM作成ツール 場面スタイル（雰囲気・おすすめの条件・明るめ）
 * BgmEngine.Styles にぶら下がる。ほかのファイルには依存しない。
 */
(function (root, factory) {
	if (typeof module === 'object' && module.exports) module.exports = factory();
	else { root.BgmEngine = root.BgmEngine || {}; root.BgmEngine.Styles = factory(); }
})(typeof self !== 'undefined' ? self : this, function () {
	'use strict';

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

	return { MOODS, PRESETS, BRIGHT, BRIGHT_BPM_ADD };
});
