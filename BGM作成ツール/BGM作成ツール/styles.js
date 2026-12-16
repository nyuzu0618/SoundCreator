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
	};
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
	];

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
	// スタイルの一覧。genre を渡すとそのジャンルだけ（スタイルを足すと画面に自動で出る）
	function listStyles(genre) { return STYLES.filter((s) => !genre || s.genre === genre); }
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
			}
		}
		if (!def.palettes || !Object.keys(def.palettes).length) errs.push(`${id}：palettes がありません`);
		return errs;
	}

	return {
		PATTERN_LIB, STYLES, ROLE_MIX, ROLES, FORMS, GENRE_NAMES, getStyle, listStyles, listGenres, getPattern, checkStyleDef,
	};
});
