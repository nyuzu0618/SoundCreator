/*
 * BGM作成ツール 場面スタイル定義（型の表・スタイル・役割ごとのミックス）
 * BgmEngine.Styles にぶら下がる。ほかのファイルには依存しない。
 */
(function (root, factory) {
	if (typeof module === 'object' && module.exports) module.exports = factory();
	else { root.BgmEngine = root.BgmEngine || {}; root.BgmEngine.Styles = factory(); }
})(typeof self !== 'undefined' ? self : this, function () {
	'use strict';

	// ============================================================ 場面スタイル定義（spec_detail §6）
	// 共通の作曲部（Composer.generate）が使う。

	// ------------------------------------------------------------ 型の表（スタイル間で使い回す）
	// PATTERN_LIB[型の名前] = { role, meters: { 拍子: { items, ending?, fills? } } }。items から A・B… ごとに1つ選ぶ
	//   melody / counter  items：リズム [[ステップ, 長さ], ...]。ending：まとまりの最後の小節のリズム
	//   chord / arp       items：{ step, seq }（seq は和音の音の番号。0 根音 1 3度 2 5度 3 オクターブ上 4… さらに上）
	//                            または { hits: [[ステップ, 長さ]] }（和音の音を同時に）
	//   pad               items：{ hits: [[ステップ, 長さ]] }。drone: true なら和音でなく主音と5度を伸ばす
	//   bass              items：[[ステップ, 長さ, 根音からの半音], ...]
	//   drums / perc      items：[[ステップ, キット番号, 強さ], ...]。fills：まとまりの最後の小節のフィル（同じ形）
	const PATTERN_LIB = {
		melody_basic: {
			role: 'melody',
			meters: {
				'4/4': {
					items: [
						[[0, 4], [4, 2], [6, 2], [8, 4], [12, 4]], [[0, 6], [6, 2], [8, 4], [12, 2], [14, 2]],
						[[0, 2], [2, 2], [4, 4], [8, 2], [10, 2], [12, 4]], [[0, 4], [4, 4], [8, 8]],
					],
					ending: [[0, 4], [4, 4], [8, 8]],
				},
			},
		},
		counter_simple: {
			role: 'counter',
			meters: {
				'4/4': {
					items: [[[2, 4], [6, 2], [10, 6]], [[3, 5], [11, 5]], [[2, 6], [14, 2]], [[6, 4], [10, 2], [12, 4]]],
					ending: [[2, 6], [10, 6]],
				},
			},
		},
		chord_basic: {
			role: 'chord',
			meters: {
				'4/4': { items: [{ hits: [[0, 4], [6, 2], [8, 4], [14, 2]] }, { hits: [[2, 2], [6, 2], [10, 2], [14, 2]] }, { hits: [[0, 8], [8, 8]] }] },
			},
		},
		arp_16th: {
			role: 'arp',
			meters: {
				'4/4': { items: [{ step: 1, seq: [0, 1, 2, 3] }, { step: 1, seq: [0, 2, 3, 4, 3, 2] }, { step: 2, seq: [0, 1, 2, 3, 4, 3, 2, 1] }] },
			},
		},
		pad_whole: {
			role: 'pad',
			meters: { '4/4': { items: [{ hits: [[0, 16]] }, { hits: [[0, 8], [8, 8]] }] } },
		},
		bass_basic: {
			role: 'bass',
			meters: {
				'4/4': {
					items: [
						[[0, 4, 0], [4, 4, 7], [8, 4, 12], [12, 4, 7]],
						[[0, 2, 0], [2, 2, 12], [4, 2, 0], [6, 2, 12], [8, 2, 0], [10, 2, 12], [12, 2, 0], [14, 2, 7]],
						[[0, 6, 0], [6, 2, 7], [8, 8, 0]],
					],
				},
			},
		},
		drums_basic: {
			role: 'drums',
			meters: {
				'4/4': {
					items: [
						[[0, 0, 1], [8, 0, 1], [4, 1, 0.9], [12, 1, 0.9], ...[0, 2, 4, 6, 8, 10, 12, 14].map((x) => [x, 2, x % 4 ? 0.3 : 0.45])],
						[[0, 0, 1], [6, 0, 0.7], [8, 0, 1], [4, 1, 0.9], [12, 1, 0.9], ...[0, 2, 4, 6, 8, 10, 12].map((x) => [x, 2, 0.35]), [14, 3, 0.4]],
					],
					fills: [[12, 1, 0.5], [13, 1, 0.65], [14, 1, 0.8], [15, 1, 0.95]],
				},
			},
		},
		perc_light: {
			role: 'perc',
			meters: { '4/4': { items: [[[2, 2, 0.25], [6, 2, 0.25], [10, 2, 0.25], [14, 2, 0.25]], [[7, 3, 0.3], [15, 3, 0.3]]] } },
		},

		// ---------------------------------------- 基本スタイル（basic_calm / basic_bright / basic_intense）用。前の雰囲気の型を移したもの
		melody_calm: {
			role: 'melody',
			meters: {
				'4/4': {
					items: [[[0, 4], [4, 4], [8, 8]], [[0, 6], [6, 2], [8, 4], [12, 4]], [[0, 8], [8, 4], [12, 4]], [[0, 4], [4, 2], [6, 2], [8, 8]]],
					ending: [[0, 4], [4, 4], [8, 8]],
				},
			},
		},
		melody_bright: {
			role: 'melody',
			meters: {
				'4/4': {
					items: [
						[[0, 2], [2, 2], [4, 2], [6, 2], [8, 4], [12, 4]], [[0, 3], [3, 3], [6, 2], [8, 2], [10, 2], [12, 4]],
						[[0, 4], [4, 2], [6, 2], [8, 6], [14, 2]], [[0, 2], [4, 2], [6, 2], [8, 2], [10, 2], [12, 2], [14, 2]],
					],
					ending: [[0, 2], [2, 2], [4, 4], [8, 8]],
				},
			},
		},
		melody_intense: {
			role: 'melody',
			meters: {
				'4/4': {
					items: [
						[[0, 2], [2, 1], [3, 1], [4, 2], [6, 2], [8, 2], [10, 2], [12, 4]],
						[[0, 1], [1, 1], [2, 2], [4, 1], [5, 1], [6, 2], [8, 4], [12, 2], [14, 2]],
						[[0, 3], [3, 3], [6, 2], [8, 3], [11, 3], [14, 2]],
						[[0, 2], [2, 2], [4, 2], [6, 2], [8, 1], [9, 1], [10, 2], [12, 2], [14, 2]],
					],
					ending: [[0, 2], [2, 2], [4, 2], [6, 2], [8, 8]],
				},
			},
		},
		chord_calm: {
			role: 'chord',
			meters: {
				'4/4': {
					items: [
						{ step: 2, seq: [0, 1, 2, 3, 2, 1, 0, 1] }, { step: 2, seq: [0, 2, 1, 3, 1, 2, 0, 2] },
						{ step: 2, seq: [0, 1, 2, 1, 3, 2, 1, 2] }, { hits: [[0, 8], [8, 8]] },
					],
				},
			},
		},
		chord_bright: {
			role: 'chord',
			meters: {
				'4/4': {
					items: [
						{ hits: [[2, 2], [6, 2], [10, 2], [14, 2]] }, { hits: [[0, 3], [3, 3], [6, 2], [8, 3], [11, 3], [14, 2]] },
						{ step: 2, seq: [0, 1, 2, 3, 0, 1, 2, 3] }, { hits: [[0, 4], [6, 2], [8, 4], [14, 2]] },
					],
				},
			},
		},
		chord_intense: {
			role: 'chord',
			meters: {
				'4/4': {
					items: [
						{ step: 1, seq: [0, 2, 3, 2] }, { step: 1, seq: [0, 1, 2, 3] }, { step: 1, seq: [3, 2, 1, 0] },
						{ hits: [[0, 2], [2, 2], [4, 2], [6, 2], [8, 2], [10, 2], [12, 2], [14, 2]] },
					],
				},
			},
		},
		bass_calm: {
			role: 'bass',
			meters: {
				'4/4': {
					items: [
						[[0, 8, 0], [8, 8, 7]], [[0, 12, 0], [12, 4, 7]],
						[[0, 4, 0], [4, 4, 7], [8, 4, 12], [12, 4, 7]], [[0, 6, 0], [6, 2, 7], [8, 8, 0]],
					],
				},
			},
		},
		bass_bright: {
			role: 'bass',
			meters: {
				'4/4': {
					items: [
						[[0, 2, 0], [2, 2, 12], [4, 2, 0], [6, 2, 12], [8, 2, 0], [10, 2, 12], [12, 2, 0], [14, 2, 7]],
						[[0, 3, 0], [3, 3, 0], [6, 2, 7], [8, 3, 0], [11, 3, 0], [14, 2, 7]],
						[[0, 2, 0], [2, 2, 0], [4, 2, 7], [6, 2, 0], [8, 2, 12], [10, 2, 0], [12, 2, 7], [14, 2, 5]],
						[[0, 4, 0], [4, 2, 12], [6, 2, 0], [8, 4, 7], [12, 2, 12], [14, 2, 7]],
					],
				},
			},
		},
		bass_intense: {
			role: 'bass',
			meters: {
				'4/4': {
					items: [
						[[0, 2, 0], [2, 1, 0], [3, 1, 0], [4, 2, 0], [6, 2, 12], [8, 2, 0], [10, 1, 0], [11, 1, 0], [12, 2, 12], [14, 2, 7]],
						[...Array(16).keys()].map((s) => [s, 1, [0, 0, 12, 0][s % 4]]),
						[[0, 2, 0], [2, 2, 0], [4, 2, 12], [6, 2, 0], [8, 2, 0], [10, 2, 10], [12, 2, 12], [14, 2, 7]],
						[[0, 3, 0], [3, 3, 0], [6, 2, 0], [8, 3, 0], [11, 3, 12], [14, 2, 10]],
					],
				},
			},
		},
		drums_calm: {
			role: 'drums',
			meters: {
				'4/4': {
					items: [
						kit({ k: [[0, 0.8], [10, 0.5]], s: [[8, 0.4]], h: [[2, 0.35], [6, 0.35], [10, 0.35], [14, 0.35]] }),
						kit({ k: [[0, 0.8], [8, 0.6]], h: [[4, 0.3], [12, 0.3]] }),
						kit({ k: [[0, 0.8]], s: [[4, 0.3], [12, 0.3]], h: [[2, 0.3], [6, 0.3], [10, 0.3], [14, 0.3]] }),
					],
				},
			},
		},
		drums_bright: {
			role: 'drums',
			meters: {
				'4/4': {
					items: [
						kit({ k: [[0, 1], [8, 1]], s: [[4, 0.9], [12, 0.9]], h: [0, 2, 4, 6, 8, 10, 12, 14].map((x) => [x, x % 4 ? 0.3 : 0.45]) }),
						kit({ k: [[0, 1], [6, 0.7], [8, 1]], s: [[4, 0.9], [12, 0.9]], h: [0, 2, 4, 6, 8, 10, 12].map((x) => [x, 0.35]), o: [[14, 0.4]] }),
						kit({ k: [[0, 1], [3, 0.7], [8, 1], [11, 0.7]], s: [[4, 0.9], [12, 0.9]], h: [0, 2, 4, 6, 8, 10, 12, 14].map((x) => [x, 0.35]) }),
					],
					fills: [[14, 1, 0.6], [15, 1, 0.8]],
				},
			},
		},
		drums_intense: {
			role: 'drums',
			meters: {
				'4/4': {
					items: [
						kit({ k: [[0, 1], [4, 1], [8, 1], [12, 1]], s: [[4, 1], [12, 1]], h: [...Array(16).keys()].map((x) => [x, x % 2 ? 0.2 : 0.4]), o: [[14, 0.4]] }),
						kit({ k: [[0, 1], [2, 0.8], [8, 1], [10, 0.8]], s: [[4, 1], [12, 1]], h: [...Array(16).keys()].map((x) => [x, x % 2 ? 0.2 : 0.4]) }),
						kit({ k: [[0, 1], [10, 1]], s: [[8, 1]], h: [...Array(16).keys()].map((x) => [x, x % 2 ? 0.25 : 0.45]) }),
					],
					fills: [[12, 1, 0.5], [13, 1, 0.65], [14, 1, 0.8], [15, 1, 0.95]],
				},
			},
		},

		// ---------------------------------------- RPG：タイトル（控えめ、和音を伸ばす）
		melody_title: {
			role: 'melody',
			meters: {
				'4/4': {
					items: [[[0, 8], [8, 4], [12, 4]], [[0, 4], [4, 4], [8, 8]], [[0, 6], [6, 2], [8, 8]], [[0, 12], [12, 2], [14, 2]]],
					ending: [[0, 16]],
				},
			},
		},
		arp_title: {
			role: 'arp',
			meters: {
				'4/4': { items: [{ step: 2, seq: [0, 1, 2, 3, 4, 3, 2, 1] }, { step: 2, seq: [0, 2, 3, 4, 3, 2, 1, 2] }, { step: 4, seq: [0, 1, 2, 3] }] },
			},
		},
		bass_title: {
			role: 'bass',
			meters: { '4/4': { items: [[[0, 16, 0]], [[0, 8, 0], [8, 8, 7]], [[0, 12, 0], [12, 4, 7]]] } },
		},
		drums_title: {
			role: 'drums',
			meters: {
				'4/4': {
					// 11 ティンパニ・7 クラッシュ・0 キック・8 ライド（ごく控えめ）
					items: [[[0, 11, 0.55], [8, 11, 0.35]], [[0, 0, 0.5], [8, 0, 0.35], [4, 8, 0.15], [12, 8, 0.15]], [[0, 11, 0.5]]],
					fills: [[12, 11, 0.35], [13, 11, 0.42], [14, 11, 0.5], [15, 11, 0.6]],
				},
			},
		},

		// ---------------------------------------- RPG：町・村（3/4 はワルツ、4/4 は跳ねる8分＝付点8分＋16分）
		melody_town: {
			role: 'melody',
			meters: {
				'3/4': {
					items: [[[0, 8], [8, 4]], [[0, 4], [4, 4], [8, 4]], [[0, 6], [6, 2], [8, 4]], [[0, 4], [4, 8]]],
					ending: [[0, 12]],
				},
				'4/4': {
					items: [
						[[0, 3], [3, 1], [4, 3], [7, 1], [8, 4], [12, 4]], [[0, 4], [4, 3], [7, 1], [8, 3], [11, 1], [12, 4]],
						[[0, 3], [3, 1], [4, 4], [8, 3], [11, 1], [12, 2], [14, 2]], [[0, 6], [6, 2], [8, 3], [11, 1], [12, 4]],
					],
					ending: [[0, 4], [4, 4], [8, 8]],
				},
			},
		},
		counter_town: {
			role: 'counter',
			meters: {
				'3/4': { items: [[[4, 4], [8, 4]], [[4, 8]], [[2, 2], [4, 4], [8, 4]]], ending: [[4, 8]] },
				'4/4': {
					items: [[[2, 4], [6, 2], [10, 6]], [[4, 3], [7, 1], [12, 4]], [[2, 6], [14, 2]], [[6, 4], [10, 2], [12, 4]]],
					ending: [[2, 6], [10, 6]],
				},
			},
		},
		chord_town: {
			role: 'chord',
			meters: {
				'3/4': { items: [{ hits: [[4, 3], [8, 3]] }, { hits: [[4, 2], [8, 2], [10, 2]] }, { step: 2, seq: [0, 2, 1, 2, 1, 2] }] },
				'4/4': {
					items: [
						{ hits: [[0, 3], [3, 1], [4, 3], [7, 1], [8, 3], [11, 1], [12, 3], [15, 1]] },
						{ hits: [[2, 2], [6, 2], [10, 2], [14, 2]] }, { hits: [[0, 3], [4, 3], [7, 1], [8, 3], [12, 3], [15, 1]] },
					],
				},
			},
		},
		bass_town: {
			role: 'bass',
			meters: {
				'3/4': { items: [[[0, 4, 0]], [[0, 3, 0], [8, 3, 7]], [[0, 4, 0], [8, 4, 12]]] },
				'4/4': {
					items: [
						[[0, 3, 0], [4, 3, 7], [8, 3, 0], [12, 3, 7]], [[0, 3, 0], [3, 1, 0], [4, 4, 7], [8, 3, 12], [11, 1, 12], [12, 4, 7]],
						[[0, 4, 0], [6, 2, 7], [8, 4, 12], [12, 4, 7]],
					],
				},
			},
		},
		drums_town: {
			role: 'drums',
			meters: {
				// 10 リム・12 シェイカー
				'3/4': {
					items: [
						[[0, 0, 0.6], [4, 2, 0.3], [8, 2, 0.3]], [[0, 0, 0.6], [4, 10, 0.3], [8, 10, 0.3], [10, 2, 0.2]],
						[[0, 0, 0.6], [4, 12, 0.3], [6, 12, 0.2], [8, 12, 0.3], [10, 12, 0.2]],
					],
					fills: [[6, 1, 0.35], [8, 1, 0.45], [10, 1, 0.55]],
				},
				'4/4': {
					items: [
						kit({ k: [[0, 0.65], [8, 0.55]], s: [[4, 0.4], [12, 0.4]], h: [0, 3, 4, 7, 8, 11, 12, 15].map((x) => [x, x % 4 ? 0.18 : 0.3]) }),
						[[0, 0, 0.65], [8, 0, 0.55], [4, 10, 0.35], [12, 10, 0.35], ...[0, 3, 4, 7, 8, 11, 12, 15].map((x) => [x, 12, x % 4 ? 0.18 : 0.28])],
					],
					fills: [[12, 1, 0.4], [14, 1, 0.5], [15, 1, 0.6]],
				},
			},
		},

		// ---------------------------------------- RPG：フィールド・冒険（16ビート、ストリングスの刻み）
		melody_field: {
			role: 'melody',
			meters: {
				'4/4': {
					items: [
						[[0, 6], [6, 2], [8, 4], [12, 2], [14, 2]], [[0, 2], [2, 2], [4, 4], [8, 6], [14, 2]],
						[[0, 4], [4, 2], [6, 2], [8, 2], [10, 2], [12, 4]], [[0, 3], [3, 3], [6, 2], [8, 8]],
					],
					ending: [[0, 4], [4, 4], [8, 8]],
				},
			},
		},
		chord_field: {
			role: 'chord',
			meters: {
				'4/4': {
					items: [
						{ hits: [0, 2, 4, 6, 8, 10, 12, 14].map((x) => [x, 2]) }, { hits: [...Array(16).keys()].map((x) => [x, 1]) },
						{ hits: [[0, 3], [3, 3], [6, 2], [8, 3], [11, 3], [14, 2]] },
					],
				},
			},
		},
		bass_field: {
			role: 'bass',
			meters: {
				'4/4': {
					items: [
						[[0, 2, 0], [2, 2, 0], [4, 2, 12], [6, 2, 0], [8, 2, 0], [10, 2, 0], [12, 2, 12], [14, 2, 7]],
						[[0, 3, 0], [3, 3, 0], [6, 2, 7], [8, 3, 0], [11, 3, 0], [14, 2, 7]],
						[[0, 2, 0], [2, 2, 7], [4, 2, 12], [6, 2, 7], [8, 2, 0], [10, 2, 7], [12, 2, 12], [14, 2, 7]],
					],
				},
			},
		},
		drums_field: {
			role: 'drums',
			meters: {
				'4/4': {
					items: [
						kit({ k: [[0, 1], [6, 0.6], [8, 0.9], [10, 0.5]], s: [[4, 0.85], [12, 0.85]], h: [...Array(16).keys()].map((x) => [x, x % 2 ? 0.18 : 0.35]) }),
						kit({ k: [[0, 1], [3, 0.6], [8, 0.9], [11, 0.6]], s: [[4, 0.85], [12, 0.85], [15, 0.4]], h: [...Array(16).keys()].map((x) => [x, x % 2 ? 0.18 : 0.35]) }),
					],
					// 6 ハイタム・5 ミッドタム・4 ロータム
					fills: [[8, 6, 0.6], [10, 6, 0.65], [12, 5, 0.7], [13, 5, 0.7], [14, 4, 0.8], [15, 4, 0.85]],
				},
			},
		},

		// ---------------------------------------- RPG：ダンジョン（低音の持続、まばらな打楽器。6/8 は2拍子の三連の感じ）
		melody_dungeon: {
			role: 'melody',
			meters: {
				'4/4': { items: [[[0, 8], [8, 8]], [[0, 6], [6, 2], [8, 8]], [[0, 4], [4, 4], [8, 4], [12, 4]], [[0, 12], [12, 4]]], ending: [[0, 16]] },
				'6/8': { items: [[[0, 6], [6, 6]], [[0, 4], [4, 2], [6, 6]], [[0, 2], [2, 2], [4, 2], [6, 6]], [[0, 6], [6, 4], [10, 2]]], ending: [[0, 12]] },
			},
		},
		counter_dungeon: {
			role: 'counter',
			meters: {
				'4/4': { items: [[[4, 4], [12, 4]], [[6, 6]], [[2, 6], [10, 6]]], ending: [[4, 12]] },
				'6/8': { items: [[[2, 4], [8, 4]], [[6, 6]], [[4, 2], [8, 4]]], ending: [[2, 10]] },
			},
		},
		pad_dungeon: {
			role: 'pad',
			meters: {
				'4/4': { items: [{ hits: [[0, 16]] }, { hits: [[0, 8], [8, 8]] }] },
				'6/8': { items: [{ hits: [[0, 12]] }, { hits: [[0, 6], [6, 6]] }] },
			},
		},
		pad_drone: {
			role: 'pad',
			meters: {
				'4/4': { drone: true, items: [{ hits: [[0, 16]] }] },
				'6/8': { drone: true, items: [{ hits: [[0, 12]] }] },
			},
		},
		bass_dungeon: {
			role: 'bass',
			meters: {
				'4/4': {
					items: [
						[[0, 4, 0], [4, 2, 0], [6, 2, 7], [8, 4, 0], [12, 4, 0]],
						[[0, 2, 0], [2, 2, 0], [4, 2, 12], [6, 2, 0], [8, 2, 0], [10, 2, 0], [12, 2, 12], [14, 2, 0]],
						[[0, 6, 0], [6, 2, 0], [8, 6, 0], [14, 2, 7]],
					],
				},
				'6/8': {
					items: [
						[[0, 4, 0], [4, 2, 0], [6, 4, 0], [10, 2, 7]], [[0, 6, 0], [6, 6, 7]],
						[[0, 2, 0], [2, 2, 12], [4, 2, 0], [6, 2, 0], [8, 2, 12], [10, 2, 7]],
					],
				},
			},
		},
		perc_dungeon: {
			role: 'perc',
			meters: {
				// 11 ティンパニ・0 キック・4 ロータム
				'4/4': { items: [[[0, 11, 0.4]], [[0, 0, 0.4], [10, 4, 0.25]], [[8, 4, 0.3]]], fills: [[12, 4, 0.3], [14, 4, 0.35]] },
				'6/8': { items: [[[0, 11, 0.4]], [[0, 0, 0.4], [9, 4, 0.25]], [[6, 4, 0.3]]], fills: [[8, 4, 0.3], [10, 4, 0.35]] },
			},
		},

		// ---------------------------------------- RPG：戦闘・ボス（疾走する8分ベース、16分の刻み。ボスは半音の動き）
		bass_battle: {
			role: 'bass',
			meters: {
				'4/4': {
					items: [
						[0, 2, 4, 6, 8, 10, 12, 14].map((x) => [x, 2, 0]),
						[0, 2, 4, 6, 8, 10, 12, 14].map((x, i) => [x, 2, i % 2 ? 12 : 0]),
						[[0, 2, 0], [2, 2, 0], [4, 2, 12], [6, 2, 0], [8, 2, 0], [10, 2, 0], [12, 2, 10], [14, 2, 12]],
					],
				},
			},
		},
		bass_boss: {
			role: 'bass',
			meters: {
				'4/4': {
					items: [
						[[0, 2, 0], [2, 2, 0], [4, 2, 1], [6, 2, 0], [8, 2, 0], [10, 2, 0], [12, 2, 1], [14, 2, 0]],
						[[0, 2, 0], [2, 2, 12], [4, 2, 0], [6, 2, 13], [8, 2, 0], [10, 2, 12], [12, 2, 11], [14, 2, 12]],
						[[0, 3, 0], [3, 3, 0], [6, 2, 1], [8, 3, 0], [11, 3, 0], [14, 2, 6]],
					],
				},
			},
		},
		perc_battle: {
			role: 'perc',
			meters: {
				// 11 ティンパニ・7 クラッシュ
				'4/4': {
					items: [[[0, 11, 0.5], [8, 11, 0.4]], [[0, 11, 0.5], [6, 11, 0.35], [8, 11, 0.45]], [[0, 7, 0.35], [0, 11, 0.5], [10, 11, 0.4]]],
					fills: [[12, 11, 0.4], [13, 11, 0.5], [14, 11, 0.6], [15, 11, 0.7]],
				},
			},
		},

		// ---------------------------------------- RPG：感動・悲しみ（長い音の歌うメロディ、8分の分散和音。持続する和音は pad_dungeon を使い回す）
		melody_sad: {
			role: 'melody',
			meters: {
				'4/4': { items: [[[0, 8], [8, 4], [12, 4]], [[0, 6], [6, 2], [8, 8]], [[0, 4], [4, 2], [6, 2], [8, 8]], [[0, 12], [12, 2], [14, 2]]], ending: [[0, 16]] },
				'6/8': { items: [[[0, 6], [6, 6]], [[0, 4], [4, 2], [6, 6]], [[0, 9], [9, 3]], [[0, 2], [2, 2], [4, 2], [6, 6]]], ending: [[0, 12]] },
			},
		},
		counter_sad: {
			role: 'counter',
			meters: {
				'4/4': { items: [[[4, 4], [8, 8]], [[8, 8]], [[2, 6], [10, 6]]], ending: [[4, 12]] },
				'6/8': { items: [[[6, 6]], [[3, 3], [6, 6]], [[2, 4], [8, 4]]], ending: [[3, 9]] },
			},
		},
		arp_sad: {
			role: 'arp',
			meters: {
				'4/4': { items: [{ step: 2, seq: [0, 1, 2, 3, 2, 1, 2, 1] }, { step: 2, seq: [0, 2, 3, 4, 3, 2, 1, 2] }, { step: 2, seq: [0, 1, 2, 1, 3, 1, 2, 1] }] },
				'6/8': { items: [{ step: 2, seq: [0, 1, 2, 3, 2, 1] }, { step: 2, seq: [0, 2, 3, 4, 3, 2] }, { step: 2, seq: [0, 1, 2, 1, 3, 1] }] },
			},
		},
		bass_sad: {
			role: 'bass',
			meters: {
				'4/4': { items: [[[0, 16, 0]], [[0, 8, 0], [8, 8, 7]], [[0, 12, 0], [12, 4, 7]]] },
				'6/8': { items: [[[0, 12, 0]], [[0, 6, 0], [6, 6, 7]], [[0, 9, 0], [9, 3, 12]]] },
			},
		},
		perc_sad: {
			role: 'perc',
			meters: {
				// ほぼ使わない：小節の頭にごく弱いティンパニがあるか無いか＋まとまりの最後に弱いティンパニ2つ（11 ティンパニ）
				'4/4': { items: [[], [[0, 11, 0.2]]], fills: [[8, 11, 0.18], [12, 11, 0.24]] },
				'6/8': { items: [[], [[0, 11, 0.2]]], fills: [[6, 11, 0.18], [9, 11, 0.24]] },
			},
		},

		// ---------------------------------------- RPG のジングル（spec_detail §8。form: 'short'）
		// phrases：小節の順に並べた型の候補（1つ選んで頭から使う）。melody は contour（線の形）・endOn も使える（composer.js の melody）
		// 勝利：6/8 の8分3つ（三連符の代わり）で和音を上がり、最後は I を長く
		melody_victory: {
			role: 'melody',
			meters: {
				'6/8': {
					contour: 'up',
					phrases: [
						[[[0, 2], [2, 2], [4, 2], [6, 6]], [[0, 2], [2, 2], [4, 2], [6, 6]], [[0, 2], [2, 2], [4, 2], [6, 6]], [[0, 12]]],
						[[[0, 2], [2, 2], [4, 2], [6, 4], [10, 2]], [[0, 2], [2, 2], [4, 2], [6, 4], [10, 2]], [[0, 6], [6, 2], [8, 2], [10, 2]], [[0, 12]]],
					],
				},
			},
		},
		chord_victory: {
			role: 'chord',
			meters: { '6/8': { phrases: [[{ hits: [[0, 2], [2, 2], [4, 2], [6, 6]] }, { hits: [[0, 2], [2, 2], [4, 2], [6, 6]] }, { hits: [[0, 6], [6, 6]] }, { hits: [[0, 12]] }]] } },
		},
		bass_victory: {
			role: 'bass',
			meters: { '6/8': { phrases: [[[[0, 6, 0], [6, 6, 0]], [[0, 6, 0], [6, 6, 0]], [[0, 6, 0], [6, 6, 7]], [[0, 12, 0]]]] } },
		},
		drums_victory: {
			role: 'drums',
			meters: {
				// 11 ティンパニ・1 スネア・7 クラッシュ
				'6/8': {
					phrases: [[
						[[0, 11, 0.6], [6, 11, 0.5]], [[0, 11, 0.6], [6, 11, 0.5]],
						[[0, 1, 0.4], [2, 1, 0.45], [4, 1, 0.5], [6, 1, 0.55], [8, 1, 0.6], [10, 1, 0.7]], [[0, 7, 0.5], [0, 11, 0.8]],
					]],
				},
			},
		},
		// レベルアップ：速く駆け上がり、高い音で開いたまま（最後の音も上へ）
		melody_levelup: {
			role: 'melody',
			meters: {
				'4/4': {
					contour: 'run', endOn: 'up',
					phrases: [
						[[[0, 1], [1, 1], [2, 1], [3, 1], [4, 1], [5, 1], [6, 1], [7, 1], [8, 2], [10, 2], [12, 2], [14, 2]], [[0, 8]]],
						[[[0, 2], [2, 2], [4, 2], [6, 2], [8, 1], [9, 1], [10, 1], [11, 1], [12, 1], [13, 1], [14, 1], [15, 1]], [[0, 8]]],
					],
				},
			},
		},
		arp_levelup: {
			role: 'arp',
			meters: { '4/4': { phrases: [[{ step: 1, seq: [0, 1, 2, 3, 4, 5, 6, 7] }, { hits: [[0, 8]] }], [{ step: 2, seq: [0, 1, 2, 3, 4, 5, 6, 7] }, { hits: [[0, 8]] }]] } },
		},
		bass_levelup: {
			role: 'bass',
			meters: { '4/4': { phrases: [[[[0, 8, 0], [8, 8, 0]], [[0, 8, 0]]]] } },
		},
		drums_levelup: {
			role: 'drums',
			meters: {
				// 0 キック・1 スネア・7 クラッシュ
				'4/4': { phrases: [[[[0, 0, 0.5], [8, 1, 0.4], [12, 1, 0.45], [14, 1, 0.5]], [[0, 7, 0.55], [0, 0, 0.6]]]] },
			},
		},
		// アイテム入手：短い上行フレーズで、I で短く終わる
		melody_item: {
			role: 'melody',
			meters: {
				'4/4': {
					contour: 'up',
					phrases: [
						[[[0, 2], [2, 2], [4, 2], [6, 2], [8, 8]], [[0, 4]]],
						[[[0, 1], [1, 1], [2, 2], [4, 4], [8, 8]], [[0, 4]]],
					],
				},
			},
		},
		chord_item: {
			role: 'chord',
			meters: { '4/4': { phrases: [[{ hits: [[0, 2], [8, 2]] }, { hits: [[0, 4]] }], [{ hits: [[0, 8], [8, 8]] }, { hits: [[0, 4]] }]] } },
		},
		bass_item: {
			role: 'bass',
			meters: { '4/4': { phrases: [[[[0, 4, 0], [8, 4, 0]], [[0, 4, 0]]]] } },
		},
		// ゲームオーバー：下がる（半音で落ちる）。ベースも下行。最後の数音はだんだん遅く（スタイルの ritard）
		melody_gameover: {
			role: 'melody',
			meters: {
				'4/4': {
					contour: 'fall', chromatic: true,
					phrases: [
						[[[0, 4], [4, 4], [8, 4], [12, 4]], [[0, 4], [4, 4], [8, 8]]],
						[[[0, 6], [6, 2], [8, 4], [12, 4]], [[0, 4], [4, 2], [6, 2], [8, 8]]],
					],
				},
			},
		},
		pad_gameover: {
			role: 'pad',
			meters: { '4/4': { phrases: [[{ hits: [[0, 8], [8, 8]] }]] } },
		},
		bass_gameover: {
			role: 'bass',
			meters: { '4/4': { walk: 'down', phrases: [[[[0, 8, 0], [8, 8, 0]]]] } },
		},
		perc_gameover: {
			role: 'perc',
			meters: { '4/4': { phrases: [[[], [[8, 11, 0.4]]]] } },  // 11 ティンパニ（最後の i で1つ）
		},
		// 宿屋：3/4 のゆったりした子守唄風。I で静かに
		melody_inn: {
			role: 'melody',
			meters: {
				'3/4': {
					phrases: [
						[[[0, 6], [6, 2], [8, 4]], [[0, 4], [4, 4], [8, 4]], [[0, 12]]],
						[[[0, 4], [4, 2], [6, 2], [8, 4]], [[0, 6], [6, 6]], [[0, 12]]],
					],
				},
			},
		},
		arp_inn: {
			role: 'arp',
			meters: { '3/4': { phrases: [[{ step: 2, seq: [0, 1, 2, 3, 2, 1] }, { step: 2, seq: [0, 1, 2, 3, 2, 1] }, { hits: [[0, 12]] }]] } },
		},
		bass_inn: {
			role: 'bass',
			meters: { '3/4': { phrases: [[[[0, 12, 0]], [[0, 6, 0], [6, 6, 0]], [[0, 12, 0]]]] } },
		},

		// ---------------------------------------- アクション：ステージ（毎拍のアクセント、オクターブのベース、テクノ系ドラム）
		melody_action: {
			role: 'melody',
			meters: {
				'4/4': {
					items: [
						[[0, 2], [2, 2], [4, 1], [5, 1], [6, 2], [8, 2], [10, 2], [12, 4]],
						[[0, 3], [3, 3], [6, 2], [8, 2], [10, 2], [12, 2], [14, 2]],
						[[0, 2], [2, 1], [3, 1], [4, 4], [8, 3], [11, 3], [14, 2]],
						[[0, 4], [4, 2], [6, 2], [8, 1], [9, 1], [10, 2], [12, 4]],
					],
					ending: [[0, 2], [2, 2], [4, 2], [6, 2], [8, 8]],
				},
			},
		},
		// 和音を拍の頭で短く（毎拍アクセント）。裏拍に軽い刻みを足す型も
		chord_action: {
			role: 'chord',
			meters: {
				'4/4': {
					items: [
						{ hits: [[0, 2], [4, 2], [8, 2], [12, 2]] },
						{ hits: [[0, 2], [4, 2], [6, 1], [8, 2], [12, 2], [14, 1]] },
						{ hits: [[0, 1], [2, 1], [4, 1], [6, 1], [8, 1], [10, 1], [12, 1], [14, 1]] },
						{ hits: [[0, 3], [4, 2], [7, 1], [8, 2], [12, 3]] },
					],
				},
			},
		},
		// オクターブのベース（根音と1オクターブ上を8分で交互に。最後に5度・短7度で上へ）
		bass_action: {
			role: 'bass',
			meters: {
				'4/4': {
					items: [
						[0, 2, 4, 6, 8, 10, 12, 14].map((x, i) => [x, 2, i % 2 ? 12 : 0]),
						[...Array(16).keys()].map((s) => [s, 1, s % 2 ? 12 : 0]),
						[[0, 2, 0], [2, 2, 12], [4, 2, 0], [6, 2, 12], [8, 2, 0], [10, 2, 12], [12, 2, 7], [14, 2, 10]],
						[[0, 3, 0], [3, 1, 12], [4, 2, 0], [6, 2, 12], [8, 3, 0], [11, 1, 12], [12, 2, 0], [14, 2, 12]],
					],
				},
			},
		},
		// 4つ打ちのキック＋2・4拍のクラップ（9）＋裏拍のオープンハイハット
		drums_action: {
			role: 'drums',
			meters: {
				'4/4': {
					items: [
						kit({ k: [[0, 1], [4, 1], [8, 1], [12, 1]], h: [...Array(16).keys()].map((x) => [x, x % 2 ? 0.2 : 0.35]), o: [[2, 0.35], [6, 0.35], [10, 0.35], [14, 0.35]] })
							.concat([[4, 9, 0.8], [12, 9, 0.8]]),
						kit({ k: [[0, 1], [4, 1], [8, 1], [12, 1]], s: [[4, 0.9], [12, 0.9]], h: [...Array(16).keys()].map((x) => [x, x % 2 ? 0.2 : 0.4]) }),
						kit({ k: [[0, 1], [4, 1], [8, 1], [11, 0.6], [12, 1]], s: [[4, 0.85], [12, 0.85]], o: [[2, 0.4], [6, 0.4], [10, 0.4], [14, 0.4]] })
							.concat([[12, 9, 0.6]]),
					],
					fills: [[8, 1, 0.6], [10, 1, 0.7], [12, 1, 0.8], [13, 1, 0.8], [14, 1, 0.9], [15, 1, 1]],
				},
			},
		},

		// ---------------------------------------- STG：ステージ（速い分散和音、16分のベース、フレーズ終わりの16分の駆け上がり）
		// ending の小節は endingContour: 'run'（音階で駆け上がる）、最後の音も上へ（endOn: 'up'）
		melody_stg: {
			role: 'melody',
			meters: {
				'4/4': {
					items: [
						[[0, 3], [3, 3], [6, 2], [8, 2], [10, 2], [12, 4]],
						[[0, 2], [2, 2], [4, 2], [6, 1], [7, 1], [8, 6], [14, 2]],
						[[0, 6], [6, 2], [8, 2], [10, 2], [12, 2], [14, 2]],
						[[0, 2], [2, 1], [3, 3], [6, 2], [8, 3], [11, 3], [14, 2]],
					],
					ending: [[0, 8], [8, 2], [10, 1], [11, 1], [12, 1], [13, 1], [14, 1], [15, 1]],
					endingContour: 'run', endOn: 'up',
				},
			},
		},
		arp_stg: {
			role: 'arp',
			meters: {
				'4/4': {
					items: [
						{ step: 1, seq: [0, 1, 2, 3] }, { step: 1, seq: [0, 1, 2, 3, 2, 1] },
						{ step: 1, seq: [3, 2, 1, 0] }, { step: 1, seq: [0, 2, 1, 3, 2, 4, 3, 1] },
					],
				},
			},
		},
		// 16分のベース（根音の連打に、オクターブ上・5度・短7度を混ぜる）
		bass_stg: {
			role: 'bass',
			meters: {
				'4/4': {
					items: [
						[...Array(16).keys()].map((s) => [s, 1, 0]),
						[...Array(16).keys()].map((s) => [s, 1, [0, 0, 12, 0][s % 4]]),
						[...Array(16).keys()].map((s) => [s, 1, s < 12 ? [0, 0, 12, 0][s % 4] : [7, 10, 12, 10][s - 12]]),
						[...Array(16).keys()].map((s) => [s, 1, [0, 12, 7, 12][s % 4]]),
					],
				},
			},
		},

		// ---------------------------------------- アクション/STG：ボス（キックの4つ打ち、まとまりの最後にタムのフィル）
		// fills は乱数で入らないことがあるため、4小節ごとに必ずフィルが入る小節の並び（phrases）で書く（fillEvery4）
		drums_actboss: {
			role: 'drums',
			meters: {
				'4/4': {
					phrases: fillEvery4([
						kit({ k: [[0, 1], [4, 1], [8, 1], [12, 1]], s: [[4, 0.9], [12, 0.9]], h: [...Array(16).keys()].map((x) => [x, x % 2 ? 0.22 : 0.42]) }),
						kit({ k: [[0, 1], [4, 1], [8, 1], [12, 1], [14, 0.6]], s: [[4, 0.9], [12, 0.9]], h: [...Array(16).keys()].map((x) => [x, x % 2 ? 0.22 : 0.42]), o: [[6, 0.35]] }),
						kit({ k: [[0, 1], [4, 1], [8, 1], [12, 1]], s: [[4, 0.9], [7, 0.4], [12, 0.9]], o: [[2, 0.4], [6, 0.4], [10, 0.4], [14, 0.4]] }),
					],
					// 6 ハイタム・5 ミッドタム・4 ロータム（キックの4つ打ちは残る）
					[[8, 6, 0.65], [9, 6, 0.6], [10, 6, 0.7], [11, 5, 0.65], [12, 5, 0.75], [13, 5, 0.7], [14, 4, 0.85], [15, 4, 0.9]]),
				},
			},
		},

		// ---------------------------------------- アクション/STG のジングル：ステージ開始（短い音を3つ刻んで、上の音で前へ進む合図）
		melody_start: {
			role: 'melody',
			meters: {
				'4/4': {
					contour: 'up', endOn: 'up',
					phrases: [
						[[[0, 2], [4, 2], [8, 2], [12, 4]], [[0, 8]]],
						[[[0, 1], [2, 1], [4, 2], [8, 1], [10, 1], [12, 4]], [[0, 8]]],
					],
				},
			},
		},
		chord_start: {
			role: 'chord',
			meters: { '4/4': { phrases: [[{ hits: [[0, 2], [4, 2], [8, 2], [12, 4]] }, { hits: [[0, 8]] }], [{ hits: [[0, 2], [8, 2], [12, 4]] }, { hits: [[0, 8]] }]] } },
		},
		bass_start: {
			role: 'bass',
			meters: { '4/4': { phrases: [[[[0, 2, 0], [4, 2, 0], [8, 2, 0], [12, 4, 12]], [[0, 8, 0]]]] } },
		},
		drums_start: {
			role: 'drums',
			meters: {
				// 0 キック・1 スネア・7 クラッシュ
				'4/4': { phrases: [[[[0, 0, 0.6], [4, 0, 0.6], [8, 0, 0.6], [12, 1, 0.55], [13, 1, 0.6], [14, 1, 0.7], [15, 1, 0.8]], [[0, 7, 0.6]]]] },
			},
		},

		// ---------------------------------------- パズル：通常（跳ねるリズム＝付点8分＋16分、短い音。長く聴いても疲れないよう音を詰めすぎない）
		melody_puzzle: {
			role: 'melody',
			meters: {
				'4/4': {
					items: [
						[[0, 2], [3, 1], [4, 2], [7, 1], [8, 2], [12, 2]], [[0, 2], [4, 2], [6, 1], [7, 1], [8, 2], [11, 1], [12, 3]],
						[[0, 3], [3, 1], [4, 2], [8, 2], [10, 1], [11, 1], [12, 2]], [[2, 1], [3, 1], [4, 2], [8, 2], [11, 1], [12, 2], [14, 1]],
					],
					ending: [[0, 2], [3, 1], [4, 2], [8, 6]],
				},
			},
		},
		counter_puzzle: {
			role: 'counter',
			meters: {
				'4/4': {
					items: [[[6, 2], [14, 2]], [[10, 1], [11, 1], [14, 2]], [[2, 2], [10, 2]], [[6, 1], [7, 1], [14, 2]]],
					ending: [[6, 2], [10, 4]],
				},
			},
		},
		chord_puzzle: {
			role: 'chord',
			meters: {
				// 裏拍で短く跳ねる（ピチカート）
				'4/4': {
					items: [
						{ hits: [[2, 1], [6, 1], [10, 1], [14, 1]] }, { hits: [[2, 1], [3, 1], [6, 1], [10, 1], [11, 1], [14, 1]] },
						{ hits: [[0, 1], [3, 1], [6, 1], [8, 1], [11, 1], [14, 1]] },
					],
				},
			},
		},
		bass_puzzle: {
			role: 'bass',
			meters: {
				'4/4': {
					items: [
						[[0, 2, 0], [4, 2, 7], [8, 2, 0], [12, 2, 7]], [[0, 2, 0], [3, 1, 0], [4, 2, 12], [8, 2, 7], [11, 1, 7], [12, 2, 12]],
						[[0, 3, 0], [4, 2, 7], [8, 3, 12], [12, 2, 7]],
					],
				},
			},
		},
		drums_puzzle: {
			role: 'drums',
			meters: {
				// 0 キック・10 リム・12 シェイカー。スネアとハイハットは使わない（耳に刺さらない）
				'4/4': {
					items: [
						[[0, 0, 0.5], [8, 0, 0.45], [4, 10, 0.3], [12, 10, 0.3], ...[0, 3, 4, 7, 8, 11, 12, 15].map((x) => [x, 12, x % 4 ? 0.14 : 0.22])],
						[[0, 0, 0.5], [6, 0, 0.3], [8, 0, 0.45], [4, 10, 0.3], [12, 10, 0.3], ...[2, 6, 10, 14].map((x) => [x, 12, 0.2])],
					],
					fills: [[12, 10, 0.25], [14, 10, 0.3], [15, 10, 0.35]],
				},
			},
		},

		// ---------------------------------------- パズル：考え中（同じ和音の上で、短い分散和音をくり返す。メロディはまばら）
		arp_think: {
			role: 'arp',
			meters: {
				'4/4': { items: [{ step: 2, seq: [0, 2, 1, 2, 0, 2, 1, 2] }, { step: 2, seq: [0, 1, 2, 1, 0, 1, 2, 3] }, { step: 2, seq: [0, 2, 3, 2, 1, 2, 3, 2] }] },
			},
		},
		melody_think: {
			role: 'melody',
			meters: {
				'4/4': {
					items: [[[0, 6], [8, 6]], [[0, 4], [6, 2], [8, 8]], [[4, 4], [8, 4], [12, 4]], [[0, 10], [12, 2]]],
					ending: [[0, 12]],
				},
			},
		},
		pad_think: {
			role: 'pad',
			meters: { '4/4': { items: [{ hits: [[0, 16]] }] } },
		},
		bass_think: {
			role: 'bass',
			meters: {
				'4/4': { items: [[[0, 6, 0], [8, 6, 0]], [[0, 4, 0], [6, 2, 0], [8, 6, 7]], [[0, 12, 0], [12, 4, 7]]] },
			},
		},
		perc_think: {
			role: 'perc',
			meters: {
				// 10 リム・12 シェイカー（ごく控えめ）
				'4/4': {
					items: [
						[...[2, 6, 10, 14].map((x) => [x, 12, 0.16]), [12, 10, 0.2]],
						[...[0, 2, 4, 6, 8, 10, 12, 14].map((x) => [x, 12, x % 4 ? 0.12 : 0.18]), [4, 10, 0.18], [12, 10, 0.18]],
					],
				},
			},
		},

		// ---------------------------------------- カジュアル：癒し系（分散和音が中心。メロディはゆったり、ドラムは控えめ）
		arp_relax: {
			role: 'arp',
			meters: {
				'3/4': { items: [{ step: 2, seq: [0, 1, 2, 3, 2, 1] }, { step: 2, seq: [0, 2, 3, 4, 3, 2] }, { step: 2, seq: [0, 2, 1, 3, 2, 1] }] },
				'4/4': {
					items: [{ step: 2, seq: [0, 1, 2, 3, 4, 3, 2, 1] }, { step: 2, seq: [0, 2, 3, 2, 4, 3, 2, 1] }, { step: 2, seq: [0, 1, 2, 3, 2, 3, 4, 3] }],
				},
			},
		},
		melody_relax: {
			role: 'melody',
			meters: {
				'3/4': {
					items: [[[0, 8], [8, 4]], [[0, 4], [4, 8]], [[0, 6], [6, 2], [8, 4]], [[0, 12]]],
					ending: [[0, 12]],
				},
				'4/4': {
					items: [[[0, 6], [6, 2], [8, 8]], [[0, 4], [4, 4], [8, 8]], [[0, 8], [8, 4], [12, 4]], [[0, 12], [12, 4]]],
					ending: [[0, 16]],
				},
			},
		},
		pad_relax: {
			role: 'pad',
			meters: { '3/4': { items: [{ hits: [[0, 12]] }] }, '4/4': { items: [{ hits: [[0, 16]] }] } },
		},
		bass_relax: {
			role: 'bass',
			meters: {
				'3/4': { items: [[[0, 12, 0]], [[0, 8, 0], [8, 4, 7]]] },
				'4/4': { items: [[[0, 16, 0]], [[0, 8, 0], [8, 8, 7]], [[0, 12, 0], [12, 4, 7]]] },
			},
		},
		drums_relax: {
			role: 'drums',
			meters: {
				// 0 キック・10 リム・12 シェイカー。ごく控えめ
				'3/4': {
					items: [[[0, 0, 0.35], [4, 12, 0.16], [8, 12, 0.16]], [[0, 0, 0.35], [4, 10, 0.18], [8, 12, 0.14], [10, 12, 0.1]]],
				},
				'4/4': {
					items: [
						[[0, 0, 0.35], [8, 0, 0.28], [4, 10, 0.18], [12, 10, 0.18], ...[2, 6, 10, 14].map((x) => [x, 12, 0.14])],
						[[0, 0, 0.35], [10, 0, 0.25], [12, 10, 0.18], ...[0, 4, 8, 12].map((x) => [x, 12, 0.12])],
					],
				},
			},
		},
	};
	// ドラムの小節の型ごとに、64小節（16ブロック）分の並びを作る。4小節目ごとにフィル（fills の最初のステップから先はキックだけ残す）
	function fillEvery4(items, fills) {
		const from = fills[0][0];
		return items.map((it) => {
			const fillBar = it.filter(([st, p]) => p === 0 || st < from).concat(fills);
			return [...Array(64).keys()].map((b) => (b % 4 === 3 ? fillBar : it));
		});
	}
	// { k キック, s スネア, h ハイハット, o オープンハイハット: [[ステップ, 強さ]] } → [[ステップ, キット番号, 強さ]]
	function kit(d) {
		const out = [];
		['k', 's', 'h', 'o'].forEach((name, no) => { for (const [st, v] of d[name] || []) out.push([st, no, v]); });
		return out;
	}

	// ------------------------------------------------------------ 場面スタイル
	// palettes の値は楽器ID、または { instrument, env }。mix は役割ごとの volume・pan・reverbSend（省略は既定値）
	// bright（任意）：「明るめ」の設定 { progressions, scales, bpmAdd, rangeUp（メロディを上げる半音）, palette }
	const STYLES = [
		{
			id: 'test_all', genre: 'test', label: '仮スタイル（全役割・4/4）',
			kind: 'loop', bpm: [110, 130], meters: ['4/4'], swing: 0,
			scales: ['major', 'mixolydian'],
			progressions: ['I V vi IV', 'vi IV I V', 'IV V iii vi', 'ii7 V7 Imaj7 vi'],
			form: 'standard',
			parts: [
				{ role: 'melody', patterns: 'melody_basic', range: [65, 86] },
				{ role: 'counter', patterns: 'counter_simple', optional: true },
				{ role: 'chord', patterns: 'chord_basic' },
				{ role: 'arp', patterns: 'arp_16th' },
				{ role: 'pad', patterns: 'pad_whole' },
				{ role: 'bass', patterns: 'bass_basic' },
				{ role: 'drums', patterns: 'drums_basic' },
				{ role: 'perc', patterns: 'perc_light' },
			],
			palettes: {
				chip: {
					melody: 'pulse25', counter: { instrument: 'triangle', env: 'long' }, chord: { instrument: 'square', env: 'short' },
					arp: { instrument: 'pulse12', env: 'short' }, pad: { instrument: 'pad', env: 'soft' }, bass: 'triangle',
					drums: 'kit_chip', perc: 'kit_chip',
				},
			},
			mix: { melody: { volume: 0.45 } },
			levels: null,
			bright: { progressions: ['I V vi IV', 'IV V I I', 'I IV V IV'], scales: ['major'], bpmAdd: 8, rangeUp: 3 },
		},
		// ---------------------------------------- 基本スタイル（前の雰囲気 calm / bright / intense を移したもの）
		{
			id: 'basic_calm', genre: 'basic', label: '基本：落ち着いた',
			kind: 'loop', bpm: [86, 100], meters: ['4/4'], swing: 0,
			scales: ['major'],
			progressions: ['I vi IV V', 'I V vi IV', 'IV V I I', 'vi IV I V', 'I IV vi V'],
			form: 'standard',
			parts: [
				{ role: 'melody', patterns: 'melody_calm', range: [60, 79] },
				{ role: 'chord', patterns: 'chord_calm', range: [48, 67] },
				{ role: 'bass', patterns: 'bass_calm', range: [36, 52] },
				{ role: 'drums', patterns: 'drums_calm' },
			],
			palettes: {
				chip: {
					melody: { instrument: 'bell', env: 'long' }, chord: { instrument: 'sine', env: 'normal' },
					bass: { instrument: 'triangle', env: 'long' }, drums: 'kit_chip',
				},
				chip_bright: {
					melody: { instrument: 'bell', env: 'long' }, chord: { instrument: 'triangle', env: 'normal' },
					bass: { instrument: 'triangle', env: 'long' }, drums: 'kit_chip',
				},
			},
			mix: { melody: { volume: 0.5 }, chord: { volume: 0.28, pan: -0.2 }, bass: { volume: 0.6 }, drums: { volume: 0.35, pan: 0.1 } },
			levels: null,
			bright: { progressions: ['I V vi IV', 'IV V I I', 'I IV V I', 'I vi IV V', 'IV I V I'], scales: ['major'], bpmAdd: 8, rangeUp: 3, palette: 'chip_bright' },
		},
		{
			id: 'basic_bright', genre: 'basic', label: '基本：明るい',
			kind: 'loop', bpm: [116, 160], meters: ['4/4'], swing: 0,
			scales: ['major'],
			progressions: ['I V vi IV', 'IV V I vi', 'I IV V V', 'vi IV V I', 'I vi IV V'],
			form: 'standard',
			parts: [
				{ role: 'melody', patterns: 'melody_bright', range: [60, 79] },
				{ role: 'chord', patterns: 'chord_bright', range: [48, 67] },
				{ role: 'bass', patterns: 'bass_bright', range: [36, 52] },
				{ role: 'drums', patterns: 'drums_bright' },
			],
			palettes: {
				chip: {
					melody: { instrument: 'square', env: 'normal' }, chord: { instrument: 'pulse25', env: 'short' },
					bass: { instrument: 'triangle', env: 'normal' }, drums: 'kit_chip',
				},
				chip_bright: {
					melody: { instrument: 'pulse25', env: 'normal' }, chord: { instrument: 'square', env: 'short' },
					bass: { instrument: 'triangle', env: 'normal' }, drums: 'kit_chip',
				},
			},
			mix: { melody: { volume: 0.4 }, chord: { volume: 0.25, pan: -0.25 }, bass: { volume: 0.7 }, drums: { volume: 0.55, pan: 0.1 } },
			levels: null,
			bright: { progressions: ['I V vi IV', 'IV V I vi', 'I IV V V', 'I IV I V', 'IV V iii vi'], scales: ['major'], bpmAdd: 8, rangeUp: 3, palette: 'chip_bright' },
		},
		{
			id: 'basic_intense', genre: 'basic', label: '基本：激しい',
			kind: 'loop', bpm: [150, 176], meters: ['4/4'], swing: 0,
			scales: ['minor'],
			progressions: ['i bVI bVII i', 'i iv bVII bVI', 'bVI bVII i i', 'i bVII bVI v', 'i bVI bIII bVII'],
			form: 'standard',
			parts: [
				{ role: 'melody', patterns: 'melody_intense', range: [60, 79] },
				{ role: 'chord', patterns: 'chord_intense', range: [48, 67] },
				{ role: 'bass', patterns: 'bass_intense', range: [36, 52] },
				{ role: 'drums', patterns: 'drums_intense' },
			],
			palettes: {
				chip: {
					melody: { instrument: 'pulse25', env: 'normal' }, chord: { instrument: 'pulse12', env: 'short' },
					bass: { instrument: 'saw', env: 'short' }, drums: 'kit_chip',
				},
				chip_bright: {
					melody: { instrument: 'square', env: 'normal' }, chord: { instrument: 'pulse25', env: 'short' },
					bass: { instrument: 'saw', env: 'short' }, drums: 'kit_chip',
				},
			},
			mix: { melody: { volume: 0.4 }, chord: { volume: 0.22, pan: -0.25 }, bass: { volume: 0.5 }, drums: { volume: 0.65, pan: 0.1 } },
			levels: null,
			bright: { progressions: ['I V vi IV', 'I vi IV V', 'I IV V V', 'IV V I I', 'I V IV V'], scales: ['major'], bpmAdd: 8, rangeUp: 3, palette: 'chip_bright' },
		},
		// ---------------------------------------- RPG（spec_detail §7）
		{
			id: 'rpg_title', genre: 'rpg', label: 'RPG：タイトル',
			kind: 'loop', bpm: [80, 100], meters: ['4/4'], swing: 0,
			scales: ['major'],
			progressions: ['I V vi IV', 'IV V iii vi', 'I vi IV V', 'vi IV I V', 'IV V I I'],
			form: 'standard',
			parts: [
				{ role: 'melody', patterns: 'melody_title', range: [62, 81] },
				{ role: 'counter', patterns: 'counter_simple', range: [55, 74], optional: true },
				{ role: 'pad', patterns: 'pad_whole', range: [48, 67] },
				{ role: 'arp', patterns: 'arp_title', range: [55, 79] },
				{ role: 'bass', patterns: 'bass_title', range: [36, 50] },
				{ role: 'drums', patterns: 'drums_title' },
			],
			palettes: {
				acoustic: { melody: 'brass', counter: 'strings', pad: 'strings', arp: 'harp', bass: 'strings', drums: 'kit_orchestral' },
				chip: {
					melody: { instrument: 'square', env: 'long' }, counter: { instrument: 'triangle', env: 'long' },
					pad: { instrument: 'pulse12', env: 'soft' }, arp: { instrument: 'triangle', env: 'short' },
					bass: { instrument: 'triangle', env: 'long' }, drums: 'kit_chip',
				},
			},
			mix: {
				melody: { volume: 0.42 }, counter: { volume: 0.24 }, pad: { volume: 0.2, reverbSend: 0.5 }, arp: { volume: 0.2 },
				bass: { volume: 0.42 }, drums: { volume: 0.3 },
			},
			levels: null,
			bright: { progressions: ['I V vi IV', 'IV V I I', 'I IV V I', 'I vi IV V'], scales: ['major'], bpmAdd: 6, rangeUp: 2 },
		},
		{
			id: 'rpg_town', genre: 'rpg', label: 'RPG：町・村',
			kind: 'loop', bpm: [90, 120], meters: ['3/4', '4/4'], swing: 0,  // 4/4 の跳ねは型のリズム（付点8分＋16分）で出す
			scales: ['major', 'lydian'],
			progressions: ['I IV V I', 'IV V iii vi', 'I vi IV V', 'I IV I V', 'I II IV I'],
			form: 'standard',
			parts: [
				{ role: 'melody', patterns: 'melody_town', range: [67, 88] },
				{ role: 'counter', patterns: 'counter_town', range: [55, 74], optional: true },
				{ role: 'chord', patterns: 'chord_town', range: [52, 69] },
				{ role: 'bass', patterns: 'bass_town', range: [36, 52] },
				{ role: 'drums', patterns: 'drums_town' },
			],
			palettes: {
				acoustic: { melody: 'flute', counter: 'harp', chord: 'guitar', bass: 'pizzicato', drums: 'kit_standard' },
				chip: {
					melody: { instrument: 'pulse25', env: 'normal' }, counter: { instrument: 'triangle', env: 'normal' },
					chord: { instrument: 'pulse12', env: 'short' }, bass: { instrument: 'triangle', env: 'normal' }, drums: 'kit_chip',
				},
			},
			mix: { melody: { volume: 0.42 }, counter: { volume: 0.26 }, chord: { volume: 0.24 }, bass: { volume: 0.5 }, drums: { volume: 0.3 } },
			levels: null,
			bright: { progressions: ['I IV V I', 'I vi IV V', 'I IV I V', 'IV V I I'], scales: ['major'], bpmAdd: 6, rangeUp: 2 },
		},
		{
			id: 'rpg_field', genre: 'rpg', label: 'RPG：フィールド・冒険',
			kind: 'loop', bpm: [110, 140], meters: ['4/4'], swing: 0,
			scales: ['major', 'mixolydian'],
			progressions: ['I bVII IV I', 'I IV bVII IV', 'I V bVII IV', 'vi IV V I', 'IV bVII I I'],
			form: 'standard',
			parts: [
				{ role: 'melody', patterns: 'melody_field', range: [62, 83] },
				{ role: 'counter', patterns: 'counter_simple', range: [55, 74], optional: true },
				{ role: 'chord', patterns: 'chord_field', range: [50, 67] },
				{ role: 'bass', patterns: 'bass_field', range: [36, 50] },
				{ role: 'drums', patterns: 'drums_field' },
			],
			palettes: {
				acoustic: { melody: 'brass', counter: 'clarinet', chord: 'strings', bass: 'pizzicato', drums: 'kit_standard' },
				chip: {
					melody: { instrument: 'square', env: 'normal' }, counter: { instrument: 'triangle', env: 'normal' },
					chord: { instrument: 'pulse25', env: 'short' }, bass: { instrument: 'triangle', env: 'normal' }, drums: 'kit_chip',
				},
			},
			mix: { melody: { volume: 0.42 }, counter: { volume: 0.26 }, chord: { volume: 0.22 }, bass: { volume: 0.55 }, drums: { volume: 0.45 } },
			levels: null,
			bright: { progressions: ['I IV V I', 'I V vi IV', 'IV V I I', 'I bVII IV I'], scales: ['major'], bpmAdd: 6, rangeUp: 2 },
		},
		{
			id: 'rpg_dungeon', genre: 'rpg', label: 'RPG：ダンジョン',
			kind: 'loop', bpm: [70, 100], meters: ['4/4', '6/8'], swing: 0,
			scales: ['minor', 'dorian', 'phrygian'],
			progressions: ['i bVII bVI bVII', 'i i bVI bVII', 'i bVI bVII i', 'i iv i bVII', 'i bII i i'],
			form: 'standard',
			parts: [
				{ role: 'melody', patterns: 'melody_dungeon', range: [60, 79] },
				{ role: 'counter', patterns: 'counter_dungeon', range: [55, 72], optional: true },
				{ role: 'pad', patterns: 'pad_dungeon', range: [48, 64] },
				{ role: 'pad', patterns: 'pad_drone', range: [36, 47] },
				{ role: 'bass', patterns: 'bass_dungeon', range: [33, 45] },
				{ role: 'perc', patterns: 'perc_dungeon' },
			],
			palettes: {
				acoustic: { melody: 'tubularbell', counter: 'clarinet', pad: 'synthpad', pad2: 'strings', bass: 'pianolike', perc: 'kit_orchestral' },
				chip: {
					melody: { instrument: 'pulse25', env: 'long' }, counter: { instrument: 'triangle', env: 'long' },
					pad: { instrument: 'pad', env: 'soft' }, pad2: { instrument: 'triangle', env: 'long' },
					bass: { instrument: 'triangle', env: 'normal' }, perc: 'kit_chip',
				},
			},
			mix: {
				melody: { volume: 0.4 }, counter: { volume: 0.22 }, pad: { volume: 0.2, reverbSend: 0.5 }, pad2: { volume: 0.22, reverbSend: 0.3 },
				bass: { volume: 0.45 }, perc: { volume: 0.35, pan: 0.15 },
			},
			levels: null,
			bright: { progressions: ['i bVII bVI bVII', 'i bVI bIII bVII', 'i iv bVII i'], scales: ['dorian'], bpmAdd: 6, rangeUp: 2 },
		},
		{
			id: 'rpg_battle', genre: 'rpg', label: 'RPG：戦闘',
			kind: 'loop', bpm: [140, 180], meters: ['4/4'], swing: 0,
			scales: ['minor'],
			progressions: ['i bVI bVII i', 'i bVI bVII v', 'i iv bVI bVII', 'i bII i bVII', 'i bVI iv V'],
			form: 'standard',
			parts: [
				{ role: 'melody', patterns: 'melody_intense', range: [62, 82] },
				{ role: 'counter', patterns: 'counter_simple', range: [55, 72], optional: true },
				{ role: 'chord', patterns: 'chord_intense', range: [50, 67] },
				{ role: 'bass', patterns: 'bass_battle', range: [33, 47] },
				{ role: 'drums', patterns: 'drums_intense' },
				{ role: 'perc', patterns: 'perc_battle' },
			],
			palettes: {
				acoustic: { melody: 'brass', counter: 'strings', chord: 'strings', bass: 'pianolike', drums: 'kit_standard', perc: 'kit_orchestral' },
				chip: {
					melody: { instrument: 'square', env: 'normal' }, counter: { instrument: 'pulse25', env: 'normal' },
					chord: { instrument: 'pulse12', env: 'short' }, bass: { instrument: 'saw', env: 'short' }, drums: 'kit_chip', perc: 'kit_chip',
				},
			},
			mix: {
				melody: { volume: 0.4 }, counter: { volume: 0.22 }, chord: { volume: 0.2 }, bass: { volume: 0.5 },
				drums: { volume: 0.55 }, perc: { volume: 0.35, pan: -0.2 },
			},
			levels: null,
			bright: { progressions: ['i bVI bVII i', 'bVI bVII i i', 'i bVII bVI bVII'], scales: ['dorian'], bpmAdd: 6, rangeUp: 2 },
		},
		// ボス：イントロ4小節（イントロは持続音・ベース→ティンパニの順に入り、ループ部分で全員）。ループ部分の途中で半音上へ転調
		{
			id: 'rpg_boss', genre: 'rpg', label: 'RPG：ボス',
			kind: 'introLoop', introBars: 4, bpm: [150, 180], meters: ['4/4'], swing: 0,
			scales: ['harmonicMinor', 'phrygian'],
			progressions: ['i bII i V', 'i bVI bII V', 'i iv bII i', 'i bVI iv V', 'i bII bVII i'],
			introProgressions: ['i i bII bII', 'i bII i V', 'i i i V'],
			modulate: [{ at: 0.5, semitones: 1 }],
			form: 'standard',
			parts: [
				{ role: 'melody', patterns: 'melody_intense', range: [62, 81], enter: 'loop' },
				{ role: 'counter', patterns: 'counter_simple', range: [55, 72], optional: true, enter: { loop: 4 } },
				{ role: 'chord', patterns: 'chord_intense', range: [50, 66], enter: 'loop' },
				{ role: 'pad', patterns: 'pad_whole', range: [48, 64] },
				{ role: 'bass', patterns: 'bass_boss', range: [33, 46] },
				{ role: 'drums', patterns: 'drums_intense', enter: 'loop' },
				{ role: 'perc', patterns: 'perc_battle', enter: 2 },
			],
			palettes: {
				acoustic: { melody: 'brass', counter: 'strings', chord: 'organ', pad: 'choir', bass: 'pianolike', drums: 'kit_standard', perc: 'kit_orchestral' },
				chip: {
					melody: { instrument: 'square', env: 'normal' }, counter: { instrument: 'pulse25', env: 'normal' },
					chord: { instrument: 'pulse12', env: 'short' }, pad: { instrument: 'square', env: 'soft' },
					bass: { instrument: 'saw', env: 'short' }, drums: 'kit_chip', perc: 'kit_chip',
				},
			},
			mix: {
				melody: { volume: 0.4 }, counter: { volume: 0.22 }, chord: { volume: 0.18 }, pad: { volume: 0.18, reverbSend: 0.45 },
				bass: { volume: 0.5 }, drums: { volume: 0.55 }, perc: { volume: 0.35, pan: -0.2 },
			},
			levels: null,
			bright: null,
		},
		// 感動・悲しみ：長調のまま、I 中心の進行と vi 中心の進行（平行短調）・iv（同主短調から借りる）で長調と短調を行き来する
		{
			id: 'rpg_sad', genre: 'rpg', label: 'RPG：感動・悲しみ',
			kind: 'loop', bpm: [60, 80], meters: ['4/4', '6/8'], swing: 0,
			scales: ['major'],
			progressions: ['IV V vi vi', 'IVmaj7 V7 iii7 vi', 'vi IV I V', 'I iii IV iv', 'IV V iii vi', 'vi ii V I'],
			form: 'standard',
			parts: [
				{ role: 'melody', patterns: 'melody_sad', range: [62, 81] },
				{ role: 'counter', patterns: 'counter_sad', range: [55, 72], optional: true },
				{ role: 'pad', patterns: 'pad_dungeon', range: [48, 67] },
				{ role: 'arp', patterns: 'arp_sad', range: [52, 76] },
				{ role: 'bass', patterns: 'bass_sad', range: [36, 50] },
				{ role: 'perc', patterns: 'perc_sad' },
			],
			palettes: {
				acoustic: { melody: 'pianolike', counter: 'strings', pad: 'strings', arp: 'pianolike', bass: 'strings', perc: 'kit_orchestral' },
				chip: {
					melody: { instrument: 'pulse25', env: 'long' }, counter: { instrument: 'triangle', env: 'long' },
					pad: { instrument: 'pulse12', env: 'soft' }, arp: { instrument: 'triangle', env: 'short' },
					bass: { instrument: 'triangle', env: 'long' }, perc: 'kit_chip',
				},
			},
			mix: {
				melody: { volume: 0.42 }, counter: { volume: 0.22 }, pad: { volume: 0.2, reverbSend: 0.5 }, arp: { volume: 0.22 },
				bass: { volume: 0.4 }, perc: { volume: 0.25 },
			},
			levels: null,
			bright: { progressions: ['I V vi IV', 'IVmaj7 V7 iii7 vi', 'IV V I I', 'I vi IV V'], scales: ['major'], bpmAdd: 6, rangeUp: 2 },
		},
		// ---------------------------------------- RPG のジングル（spec_detail §8）。ループせず、余韻と響きが消えるまで書き出す
		// beats は拍の数（6/8 は付点4分が1拍）。bpm は4分音符の速さ
		{
			id: 'jg_victory', genre: 'rpg', label: 'RPG：勝利（ジングル）',
			kind: 'jingle', form: 'short', beats: 8, bpm: [132, 152], meters: ['6/8'], swing: 0,
			scales: ['major'],
			progressions: ['bVI bVII I I', 'IV V I I', 'IV-V bVI-bVII I I'],
			parts: [
				{ role: 'melody', patterns: 'melody_victory', range: [60, 88] },
				{ role: 'chord', patterns: 'chord_victory', range: [52, 70] },
				{ role: 'bass', patterns: 'bass_victory', range: [36, 50] },
				{ role: 'drums', patterns: 'drums_victory' },
			],
			palettes: {
				acoustic: { melody: 'brass', chord: 'strings', bass: 'strings', drums: 'kit_orchestral' },
				chip: {
					melody: { instrument: 'square', env: 'normal' }, chord: { instrument: 'pulse25', env: 'short' },
					bass: { instrument: 'triangle', env: 'normal' }, drums: 'kit_chip',
				},
			},
			mix: { melody: { volume: 0.45 }, chord: { volume: 0.24 }, bass: { volume: 0.45 }, drums: { volume: 0.4 } },
			levels: null,
			bright: null,
		},
		{
			id: 'jg_levelup', genre: 'rpg', label: 'RPG：レベルアップ（ジングル）',
			kind: 'jingle', form: 'short', beats: 6, bpm: [140, 160], meters: ['4/4'], swing: 0,
			scales: ['major'],
			progressions: ['IV V', 'I I', 'ii-IV V'],
			parts: [
				{ role: 'melody', patterns: 'melody_levelup', range: [60, 89] },
				{ role: 'arp', patterns: 'arp_levelup', range: [55, 76] },
				{ role: 'bass', patterns: 'bass_levelup', range: [36, 50] },
				{ role: 'drums', patterns: 'drums_levelup' },
			],
			palettes: {
				acoustic: { melody: 'brass', arp: 'harp', bass: 'pizzicato', drums: 'kit_orchestral' },
				chip: {
					melody: { instrument: 'square', env: 'normal' }, arp: { instrument: 'pulse12', env: 'short' },
					bass: { instrument: 'triangle', env: 'normal' }, drums: 'kit_chip',
				},
			},
			mix: { melody: { volume: 0.42 }, arp: { volume: 0.2 }, bass: { volume: 0.45 }, drums: { volume: 0.4 } },
			levels: null,
			bright: null,
		},
		{
			id: 'jg_item', genre: 'rpg', label: 'RPG：アイテム入手（ジングル）',
			kind: 'jingle', form: 'short', beats: 6, bpm: [120, 140], meters: ['4/4'], swing: 0,
			scales: ['major'],
			progressions: ['I-IV I', 'I I'],
			parts: [
				{ role: 'melody', patterns: 'melody_item', range: [60, 86] },
				{ role: 'chord', patterns: 'chord_item', range: [52, 70] },
				{ role: 'bass', patterns: 'bass_item', range: [36, 50] },
			],
			palettes: {
				acoustic: { melody: 'harp', chord: 'pizzicato', bass: 'pizzicato' },
				chip: {
					melody: { instrument: 'pulse25', env: 'normal' }, chord: { instrument: 'triangle', env: 'short' },
					bass: { instrument: 'triangle', env: 'normal' },
				},
			},
			mix: { melody: { volume: 0.45 }, chord: { volume: 0.24 }, bass: { volume: 0.45 } },
			levels: null,
			bright: null,
		},
		{
			id: 'jg_gameover', genre: 'rpg', label: 'RPG：ゲームオーバー（ジングル）',
			kind: 'jingle', form: 'short', beats: 8, bpm: [88, 100], meters: ['4/4'], swing: 0,
			scales: ['harmonicMinor'],
			progressions: ['i-bVI V-i', 'i-bVI V7-i', 'i-iv V-i'],
			ritard: { notes: 3, stretch: 0.4 },
			parts: [
				{ role: 'melody', patterns: 'melody_gameover', range: [60, 79] },
				{ role: 'pad', patterns: 'pad_gameover', range: [48, 64] },
				{ role: 'bass', patterns: 'bass_gameover', range: [33, 52] },
				{ role: 'perc', patterns: 'perc_gameover' },
			],
			palettes: {
				acoustic: { melody: 'pianolike', pad: 'strings', bass: 'strings', perc: 'kit_orchestral' },
				chip: {
					melody: { instrument: 'triangle', env: 'long' }, pad: { instrument: 'pulse12', env: 'soft' },
					bass: { instrument: 'triangle', env: 'long' }, perc: 'kit_chip',
				},
			},
			mix: { melody: { volume: 0.45 }, pad: { volume: 0.2, reverbSend: 0.5 }, bass: { volume: 0.42 }, perc: { volume: 0.3 } },
			levels: null,
			bright: null,
		},
		{
			id: 'jg_inn', genre: 'rpg', label: 'RPG：宿屋（ジングル）',
			kind: 'jingle', form: 'short', beats: 9, bpm: [108, 120], meters: ['3/4'], swing: 0,
			scales: ['major'],
			progressions: ['I-IV I-V I', 'I IV-V I', 'I-vi IV-V I'],
			parts: [
				{ role: 'melody', patterns: 'melody_inn', range: [64, 81] },
				{ role: 'arp', patterns: 'arp_inn', range: [52, 72] },
				{ role: 'bass', patterns: 'bass_inn', range: [36, 50] },
			],
			palettes: {
				acoustic: { melody: 'flute', arp: 'harp', bass: 'pizzicato' },
				chip: {
					melody: { instrument: 'triangle', env: 'long' }, arp: { instrument: 'pulse12', env: 'short' },
					bass: { instrument: 'triangle', env: 'long' },
				},
			},
			mix: { melody: { volume: 0.4, reverbSend: 0.4 }, arp: { volume: 0.2, reverbSend: 0.45 }, bass: { volume: 0.4 } },
			levels: null,
			bright: null,
		},

		// ---------------------------------------- アクション
		// ステージ：短調で i–bVI–bVII–i（bVI→bVII→i と上へ解決）。bIII（平行長調の I）を中心にした進行で長調側へも行き来する
		{
			id: 'act_stage', genre: 'action', label: 'アクション：ステージ',
			kind: 'loop', bpm: [140, 170], meters: ['4/4'], swing: 0,
			scales: ['minor'],
			progressions: ['i bVI bVII i', 'bVI bVII i i', 'i bIII bVII i', 'bIII bVII bVI bVII', 'bVI bVII bIII bIII', 'i iv bVII bIII'],
			form: 'standard',
			parts: [
				{ role: 'melody', patterns: 'melody_action', range: [62, 82] },
				{ role: 'chord', patterns: 'chord_action', range: [52, 67] },
				{ role: 'bass', patterns: 'bass_action', range: [36, 47] },
				{ role: 'drums', patterns: 'drums_action' },
			],
			palettes: {
				// 生楽器風セット：歪んだギター風＝のこぎり波、シンセベース＝やわらかシンセ（ローパスののこぎり波2本）を短く
				acoustic: {
					melody: { instrument: 'saw', env: 'normal' }, chord: 'epiano',
					bass: { instrument: 'pad', env: 'short' }, drums: 'kit_electronic',
				},
				chip: {
					melody: { instrument: 'square', env: 'normal' }, chord: { instrument: 'pulse12', env: 'short' },
					bass: { instrument: 'square', env: 'short' }, drums: 'kit_chip',
				},
			},
			mix: { melody: { volume: 0.32 }, chord: { volume: 0.28 }, bass: { volume: 0.42 }, drums: { volume: 0.55 } },
			levels: null,
			bright: { progressions: ['bVI bVII i i', 'bIII bVII bVI bVII', 'bVI bVII bIII bIII'], scales: ['dorian'], bpmAdd: 6, rangeUp: 2 },
		},

		// ---------------------------------------- STG
		// ステージ：速い分散和音（arp）と16分のベース。まとまりの最後の小節でメロディが16分で駆け上がる
		{
			id: 'stg_stage', genre: 'stg', label: 'STG：ステージ',
			kind: 'loop', bpm: [150, 175], meters: ['4/4'], swing: 0,
			scales: ['minor', 'phrygian'],
			progressions: ['i bVI bVII i', 'i bVII bVI bVII', 'i iv bVII bIII', 'i bII bVII i', 'bVI bVII i i'],
			form: 'standard',
			parts: [
				{ role: 'melody', patterns: 'melody_stg', range: [62, 84] },
				{ role: 'arp', patterns: 'arp_stg', range: [55, 76] },
				{ role: 'bass', patterns: 'bass_stg', range: [40, 51] },
				{ role: 'drums', patterns: 'drums_intense' },
			],
			palettes: {
				// 生楽器風セット：FMブラス（brass）、FMベース＝ブラスを短く鳴らす。分散和音はエレピ（FM）
				acoustic: {
					melody: 'brass', arp: { instrument: 'epiano', env: 'short' },
					bass: { instrument: 'brass', env: 'short' }, drums: 'kit_electronic',
				},
				chip: {
					melody: { instrument: 'square', env: 'normal' }, arp: { instrument: 'pulse12', env: 'short' },
					bass: { instrument: 'triangle', env: 'short' }, drums: 'kit_chip',
				},
			},
			mix: { melody: { volume: 0.38 }, arp: { volume: 0.2 }, bass: { volume: 0.48 }, drums: { volume: 0.5 } },
			levels: null,
			bright: { progressions: ['i bVII bVI bVII', 'bVI bVII i i', 'i bIII bVII i'], scales: ['dorian'], bpmAdd: 5, rangeUp: 2 },
		},

		// ---------------------------------------- アクション/STG 共通
		// ボス：イントロ4小節（持続音・ベース → 分散和音・ドラム の順に入り、ループ部分で全員）。ループ部分の途中で半音上へ転調
		// ステージ曲より厚く：持続音（pad）と分散和音（arp）を足した6パート
		{
			id: 'act_boss', genre: 'action', label: 'アクション/STG：ボス',
			kind: 'introLoop', introBars: 4, bpm: [160, 190], meters: ['4/4'], swing: 0,
			scales: ['minor'],
			progressions: ['i bVI bVII i', 'i bVII bVI bVII', 'i iv bVI bVII', 'i bVI iv bVII', 'bVI bVII i i'],
			introProgressions: ['i i bVI bVII', 'i i i bVII', 'i bVI i bVII'],
			modulate: [{ at: 0.5, semitones: 1 }],
			form: 'standard',
			parts: [
				{ role: 'melody', patterns: 'melody_action', range: [62, 82], enter: 'loop' },
				{ role: 'chord', patterns: 'chord_action', range: [52, 67], enter: 'loop' },
				{ role: 'arp', patterns: 'arp_stg', range: [60, 79], enter: 2 },
				{ role: 'pad', patterns: 'pad_whole', range: [48, 64] },
				{ role: 'bass', patterns: 'bass_action', range: [36, 47] },
				{ role: 'drums', patterns: 'drums_actboss', enter: 2 },
			],
			palettes: {
				acoustic: {
					melody: { instrument: 'saw', env: 'normal' }, chord: 'epiano', arp: { instrument: 'epiano', env: 'short' },
					pad: 'synthpad', bass: { instrument: 'pad', env: 'short' }, drums: 'kit_electronic',
				},
				chip: {
					melody: { instrument: 'square', env: 'normal' }, chord: { instrument: 'pulse12', env: 'short' },
					arp: { instrument: 'pulse25', env: 'short' }, pad: { instrument: 'square', env: 'soft' },
					bass: { instrument: 'square', env: 'short' }, drums: 'kit_chip',
				},
			},
			mix: {
				melody: { volume: 0.32 }, chord: { volume: 0.22 }, arp: { volume: 0.16 }, pad: { volume: 0.16, reverbSend: 0.45 },
				bass: { volume: 0.42 }, drums: { volume: 0.55 },
			},
			levels: null,
			bright: null,
			alsoIn: ['stg'],
		},
		// ステージ開始（READY）：V–I。'I V' は V で止める
		{
			id: 'jg_start', genre: 'action', alsoIn: ['stg'], label: 'アクション/STG：ステージ開始（ジングル）',
			kind: 'jingle', form: 'short', beats: 6, bpm: [140, 160], meters: ['4/4'], swing: 0,
			scales: ['major'],
			progressions: ['V I', 'IV-V I', 'I V'],
			parts: [
				{ role: 'melody', patterns: 'melody_start', range: [60, 88] },
				{ role: 'chord', patterns: 'chord_start', range: [52, 70] },
				{ role: 'bass', patterns: 'bass_start', range: [36, 48] },
				{ role: 'drums', patterns: 'drums_start' },
			],
			palettes: {
				acoustic: {
					melody: { instrument: 'saw', env: 'normal' }, chord: { instrument: 'pad', env: 'short' },
					bass: { instrument: 'pad', env: 'short' }, drums: 'kit_electronic',
				},
				chip: {
					melody: { instrument: 'square', env: 'normal' }, chord: { instrument: 'pulse25', env: 'short' },
					bass: { instrument: 'triangle', env: 'normal' }, drums: 'kit_chip',
				},
			},
			mix: { melody: { volume: 0.4 }, chord: { volume: 0.24 }, bass: { volume: 0.45 }, drums: { volume: 0.45 } },
			levels: null,
			bright: null,
		},

		// ---------------------------------------- パズル（長くくり返し聴くので、高い音を使いすぎず、音量を低めにそろえる）
		{
			id: 'pzl_normal', genre: 'puzzle', label: 'パズル：通常',
			kind: 'loop', bpm: [100, 130], meters: ['4/4'], swing: 0,  // 跳ねは型のリズム（付点8分＋16分）で出す
			scales: ['major', 'majorPenta'],
			progressions: ['I vi IV V', 'I vi ii V7', 'Imaj7 vi IV V', 'I vi IV V7', 'IV V iii vi'],
			form: 'standard',
			parts: [
				{ role: 'melody', patterns: 'melody_puzzle', range: [64, 81] },
				{ role: 'counter', patterns: 'counter_puzzle', range: [57, 74], optional: true },
				{ role: 'chord', patterns: 'chord_puzzle', range: [55, 69] },
				{ role: 'bass', patterns: 'bass_puzzle', range: [40, 52] },
				{ role: 'drums', patterns: 'drums_puzzle' },
			],
			palettes: {
				acoustic: { melody: 'marimba', counter: 'vibraphone', chord: 'pizzicato', bass: 'pizzicato', drums: 'kit_standard' },
				chip: {
					melody: { instrument: 'pulse25', env: 'short' }, counter: { instrument: 'triangle', env: 'normal' },
					chord: { instrument: 'triangle', env: 'short' }, bass: { instrument: 'triangle', env: 'normal' }, drums: 'kit_chip',
				},
			},
			mix: { melody: { volume: 0.36 }, counter: { volume: 0.22 }, chord: { volume: 0.22 }, bass: { volume: 0.42 }, drums: { volume: 0.26 } },
			levels: null,
			bright: { progressions: ['I vi IV V', 'I IV V I', 'IV V I I'], scales: ['majorPenta'], bpmAdd: 6, rangeUp: 2 },
		},
		{
			id: 'pzl_think', genre: 'puzzle', label: 'パズル：考え中',
			kind: 'loop', bpm: [110, 130], meters: ['4/4'], swing: 0,
			scales: ['minor', 'dorian'],
			progressions: ['i i i i', 'i7 i7 i7 i7', 'i i iv i', 'i IV i IV', 'i i bVI bVI'],
			form: 'standard',
			parts: [
				{ role: 'arp', patterns: 'arp_think', range: [57, 72] },
				{ role: 'melody', patterns: 'melody_think', range: [62, 77], optional: true },
				{ role: 'pad', patterns: 'pad_think', range: [48, 64] },
				{ role: 'bass', patterns: 'bass_think', range: [36, 48] },
				{ role: 'perc', patterns: 'perc_think' },
			],
			palettes: {
				// 生楽器風セット：くり返し＝マリンバ、まばらなメロディ＝ビブラフォン、ベース＝ピチカート
				acoustic: { arp: 'marimba', melody: 'vibraphone', pad: 'synthpad', bass: 'pizzicato', perc: 'kit_standard' },
				// チップセット：弾くシンセ＝細い矩形波を短く
				chip: {
					arp: { instrument: 'pulse25', env: 'short' }, melody: { instrument: 'triangle', env: 'long' },
					pad: { instrument: 'pad', env: 'soft' }, bass: { instrument: 'triangle', env: 'normal' }, perc: 'kit_chip',
				},
			},
			mix: {
				arp: { volume: 0.3 }, melody: { volume: 0.3 }, pad: { volume: 0.16, reverbSend: 0.5 },
				bass: { volume: 0.42 }, perc: { volume: 0.24, pan: 0.15 },
			},
			levels: null,
			bright: { progressions: ['i IV i IV', 'i7 i7 IV IV', 'i i IV i'], scales: ['dorian'], bpmAdd: 5, rangeUp: 2 },
		},

		// ---------------------------------------- カジュアル（急げ版は独立したスタイルにしない。§12 の書き出し機能で作る）
		{
			id: 'cas_relax', genre: 'casual', label: 'カジュアル：癒し系',
			kind: 'loop', bpm: [60, 100], meters: ['4/4', '3/4'], swing: 0,
			scales: ['major'],
			progressions: ['Imaj7 IVmaj7 Imaj7 IVmaj7', 'Iadd9 vi7 IVmaj7 V', 'IVmaj7 iii7 vi7 Iadd9', 'Imaj7 iii7 IVmaj7 IVadd9', 'Iadd9 IVadd9 vi7 Vsus4'],
			form: 'standard',
			parts: [
				{ role: 'melody', patterns: 'melody_relax', range: [64, 79] },
				{ role: 'arp', patterns: 'arp_relax', range: [52, 67] },
				{ role: 'pad', patterns: 'pad_relax', range: [48, 64] },
				{ role: 'bass', patterns: 'bass_relax', range: [38, 50] },
				{ role: 'drums', patterns: 'drums_relax', optional: true },  // 「任意パートなし」でドラムなしにできる
			],
			palettes: {
				acoustic: { melody: 'harp', arp: 'guitar', pad: 'synthpad', bass: 'guitar', drums: 'kit_standard' },
				chip: {
					melody: { instrument: 'triangle', env: 'long' }, arp: { instrument: 'pulse25', env: 'normal' },
					pad: { instrument: 'pad', env: 'soft' }, bass: { instrument: 'triangle', env: 'long' }, drums: 'kit_chip',
				},
			},
			mix: {
				melody: { volume: 0.36 }, arp: { volume: 0.26, reverbSend: 0.35 }, pad: { volume: 0.16, reverbSend: 0.5 },
				bass: { volume: 0.4 }, drums: { volume: 0.22 },
			},
			levels: null,
			bright: { progressions: ['Iadd9 IVadd9 Iadd9 V', 'Imaj7 vi7 IVmaj7 V', 'IVmaj7 V Iadd9 Iadd9'], scales: ['major'], bpmAdd: 6, rangeUp: 2 },
		},
	];

	// ジャンルの音色で鳴らすジングル（spec_detail §8）：RPG のジングルと同じ曲の作り方で、音色セットだけをアクション用に替えたスタイルを足す
	// （画面はジャンルでスタイルを選ぶので、アクション・STG を選ぶとこちらが出る）。variantOf は元のスタイルID
	const ACT_JINGLES = [
		{
			id: 'jg_act_clear', variantOf: 'jg_victory', label: 'アクション/STG：ステージクリア（ジングル）',
			palettes: {
				acoustic: {
					melody: { instrument: 'saw', env: 'normal' }, chord: { instrument: 'pad', env: 'short' },
					bass: { instrument: 'pad', env: 'short' }, drums: 'kit_electronic',
				},
				chip: {
					melody: { instrument: 'square', env: 'normal' }, chord: { instrument: 'pulse25', env: 'short' },
					bass: { instrument: 'triangle', env: 'normal' }, drums: 'kit_chip',
				},
			},
		},
		{
			id: 'jg_act_item', variantOf: 'jg_item', label: 'アクション/STG：アイテム（ジングル）',
			palettes: {
				acoustic: { melody: { instrument: 'saw', env: 'short' }, chord: { instrument: 'pad', env: 'short' }, bass: { instrument: 'pad', env: 'short' } },
				chip: {
					melody: { instrument: 'square', env: 'short' }, chord: { instrument: 'pulse12', env: 'short' },
					bass: { instrument: 'square', env: 'short' },
				},
			},
		},
		{
			id: 'jg_act_gameover', variantOf: 'jg_gameover', label: 'アクション/STG：ゲームオーバー（ジングル）',
			palettes: {
				acoustic: { melody: { instrument: 'triangle', env: 'long' }, pad: 'synthpad', bass: { instrument: 'triangle', env: 'long' }, perc: 'kit_electronic' },
				chip: {
					melody: { instrument: 'square', env: 'long' }, pad: { instrument: 'pulse12', env: 'soft' },
					bass: { instrument: 'triangle', env: 'long' }, perc: 'kit_chip',
				},
			},
		},
	];
	for (const v of ACT_JINGLES) {
		const base = STYLES.find((s) => s.id === v.variantOf);
		STYLES.push(Object.assign({}, base, { genre: 'action', alsoIn: ['stg'] }, v));
	}

	// 役割ごとのミックスの既定値（送り量は spec_detail §11）
	const ROLE_MIX = {
		melody: { volume: 0.5, pan: 0, reverbSend: 0.3 },
		counter: { volume: 0.32, pan: -0.25, reverbSend: 0.3 },
		chord: { volume: 0.25, pan: 0.2, reverbSend: 0.4 },
		arp: { volume: 0.18, pan: -0.3, reverbSend: 0.3 },
		pad: { volume: 0.2, pan: 0, reverbSend: 0.4 },
		bass: { volume: 0.55, pan: 0, reverbSend: 0.05 },
		drums: { volume: 0.45, pan: 0.05, reverbSend: 0.1 },
		perc: { volume: 0.3, pan: 0.3, reverbSend: 0.1 },
	};
	const ROLES = Object.keys(ROLE_MIX);
	const FORMS = ['standard', 'through', 'short'];

	function getStyle(id) { return STYLES.find((s) => s.id === id) || null; }
	// ジャンルの表示名（無いジャンルは ID のまま出す）
	const GENRE_NAMES = { basic: '基本', rpg: 'RPG', action: 'アクション', stg: 'シューティング', puzzle: 'パズル', casual: 'カジュアル', horror: 'ホラー', mystery: '推理', test: '確認用' };
	// スタイルの一覧。genre を渡すとそのジャンルだけ（alsoIn にそのジャンルがあるものも。スタイルを足すと画面に自動で出る）
	function listStyles(genre) { return STYLES.filter((s) => !genre || s.genre === genre || (s.alsoIn || []).includes(genre)); }
	// ジャンルの一覧（STYLES に出てくる順）
	function listGenres() { return [...new Set(STYLES.map((s) => s.genre))]; }

	// 型を拍子つきで取り出す。無ければ例外（spec_detail §6：対応する拍子の型が無いときはエラー）
	function getPattern(name, meter, styleId) {
		const lib = PATTERN_LIB[name];
		if (!lib) throw new Error(`スタイル「${styleId}」：型「${name}」がありません`);
		const p = lib.meters[meter];
		if (!p) throw new Error(`スタイル「${styleId}」：型「${name}」に ${meter} の型がありません`);
		return p;
	}

	// スタイル定義のまちがいを文字の配列で返す（空ならOK）
	function checkStyleDef(def) {
		const errs = [];
		if (!def || typeof def !== 'object') return ['スタイル定義ではありません'];
		const id = def.id || '(id なし)';
		if (!def.id) errs.push('id がありません');
		if (!Array.isArray(def.meters) || !def.meters.length) errs.push(`${id}：meters がありません`);
		if (!Array.isArray(def.scales) || !def.scales.length) errs.push(`${id}：scales がありません`);
		if (!Array.isArray(def.progressions) || !def.progressions.length) errs.push(`${id}：progressions がありません`);
		if (def.form && !FORMS.includes(def.form)) errs.push(`${id}：form「${def.form}」は使えません（${FORMS.join(' / ')}）`);
		if (def.form === 'short' && !(def.beats > 0)) errs.push(`${id}：form が short のときは beats（拍の数）が要ります`);
		if (!Array.isArray(def.parts) || !def.parts.length) errs.push(`${id}：parts がありません`);
		else {
			if (def.parts.length > 8) errs.push(`${id}：parts は8つまでです`);
			for (const p of def.parts) {
				if (!ROLES.includes(p.role)) { errs.push(`${id}：役割「${p.role}」は使えません`); continue; }
				const lib = PATTERN_LIB[p.patterns];
				if (!lib) { errs.push(`${id}：型「${p.patterns}」がありません`); continue; }
				if (lib.role !== p.role) errs.push(`${id}：型「${p.patterns}」は ${lib.role} 用です（${p.role} に使っています）`);
				for (const m of def.meters || []) if (!lib.meters[m]) errs.push(`${id}：型「${p.patterns}」に ${m} の型がありません`);
				// enter（段階ごとに楽器を足す）：小節の数／'loop'／{ loop: 小節の数 }
				const e = p.enter;
				if (e !== undefined && e !== null && !(e === 'loop' || (typeof e === 'number' && e >= 0) || (typeof e === 'object' && Number(e.loop) >= 0))) {
					errs.push(`${id}：パート ${p.role} の enter「${JSON.stringify(e)}」は使えません（小節の数 / 'loop' / { loop: 小節の数 }）`);
				}
			}
		}
		if (def.kind === 'introLoop' && def.introBars !== undefined && !(def.introBars >= 0)) errs.push(`${id}：introBars は0以上の小節の数です`);
		if (def.modulate !== undefined) {
			if (!Array.isArray(def.modulate)) errs.push(`${id}：modulate は [{ at, semitones }] の配列です`);
			else for (const m of def.modulate) if (!(m && m.at >= 0 && m.at <= 1 && Number.isFinite(m.semitones))) errs.push(`${id}：modulate の値が違います（at は 0〜1、semitones は半音の数）`);
		}
		if (def.ritard !== undefined && !(def.ritard && Number(def.ritard.notes) >= 1 && Number(def.ritard.stretch) >= 0)) {
			errs.push(`${id}：ritard は { notes（1以上）, stretch（0以上） } です`);
		}
		if (!def.palettes || !Object.keys(def.palettes).length) errs.push(`${id}：palettes がありません`);
		return errs;
	}

	return {
		PATTERN_LIB, STYLES, ROLE_MIX, ROLES, FORMS, GENRE_NAMES, getStyle, listStyles, listGenres, getPattern, checkStyleDef,
	};
});
