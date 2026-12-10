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

	// ============================================================ 場面スタイル定義（spec_detail §6）
	// 共通の作曲部（Composer.generate に style を渡したとき）が使う。上の MOODS・PRESETS は 02_08 で移す。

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
	};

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
	];

	// 役割ごとのミックスの既定値
	const ROLE_MIX = {
		melody: { volume: 0.5, pan: 0, reverbSend: 0 },
		counter: { volume: 0.32, pan: -0.25, reverbSend: 0 },
		chord: { volume: 0.25, pan: 0.2, reverbSend: 0 },
		arp: { volume: 0.18, pan: -0.3, reverbSend: 0 },
		pad: { volume: 0.2, pan: 0, reverbSend: 0 },
		bass: { volume: 0.55, pan: 0, reverbSend: 0 },
		drums: { volume: 0.45, pan: 0.05, reverbSend: 0 },
		perc: { volume: 0.3, pan: 0.3, reverbSend: 0 },
	};
	const ROLES = Object.keys(ROLE_MIX);
	const FORMS = ['standard', 'through', 'short'];

	function getStyle(id) { return STYLES.find((s) => s.id === id) || null; }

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
		MOODS, PRESETS, BRIGHT, BRIGHT_BPM_ADD,
		PATTERN_LIB, STYLES, ROLE_MIX, ROLES, FORMS, getStyle, getPattern, checkStyleDef,
	};
});
