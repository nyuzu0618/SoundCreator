/*
 * BGM作成ツール 作曲部（音階・和音進行・各パートの生成）
 * BgmEngine.Composer にぶら下がる。Instruments（乱数）を使い、Styles（雰囲気）は生成のときに読む。
 */
(function (root, factory) {
	if (typeof module === 'object' && module.exports) module.exports = factory(require('./instruments.js'), function () { return require('./styles.js'); });
	else { root.BgmEngine = root.BgmEngine || {}; root.BgmEngine.Composer = factory(root.BgmEngine.Instruments, function () { return root.BgmEngine.Styles; }); }
})(typeof self !== 'undefined' ? self : this, function (Instruments, getStyles) {
	'use strict';

	const { makeRng, pick, hash } = Instruments;

	// ------------------------------------------------------------ 拍子（spec_detail §5）。1ステップ＝16分音符
	//   stepsPerBar 1小節のステップ数、stepsPerBeat 拍の区切り、beatsPerBar 拍の数、strong 強拍（先頭が最も強い）
	const METER_INFO = {
		'4/4': { stepsPerBar: 16, stepsPerBeat: 4, beatsPerBar: 4, strong: [0, 8] },
		'3/4': { stepsPerBar: 12, stepsPerBeat: 4, beatsPerBar: 3, strong: [0] },
		'6/8': { stepsPerBar: 12, stepsPerBeat: 6, beatsPerBar: 2, strong: [0, 6] },  // 8分音符＝2ステップ
	};
	const METER_IDS = Object.keys(METER_INFO);
	// 拍子の情報（コピー）。知らない拍子は null
	function meterInfo(meter) {
		const m = METER_INFO[meter];
		return m ? { meter, stepsPerBar: m.stepsPerBar, stepsPerBeat: m.stepsPerBeat, beatsPerBar: m.beatsPerBar, strong: m.strong.slice() } : null;
	}

	const NOTE_NAMES = ['ド', 'ド#', 'レ', 'レ#', 'ミ', 'ファ', 'ファ#', 'ソ', 'ソ#', 'ラ', 'ラ#', 'シ'];
	const KEY_NAMES = ['C（ハ）', 'C#', 'D（ニ）', 'D#', 'E（ホ）', 'F（ヘ）', 'F#', 'G（ト）', 'G#', 'A（イ）', 'A#', 'B（ロ）'];
	const TRACK_NAMES = { melody: 'メロディ', bass: 'ベース', chord: '和音', drums: 'ドラム' };
	const KINDS = ['melody', 'bass', 'chord', 'drums'];
	// ピアノロールに出す音の範囲（MIDI番号）
	const RANGES = { melody: [53, 89], chord: [41, 77], bass: [24, 60], drums: [0, 3] };

	function noteName(m) { return NOTE_NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1); }

	// ------------------------------------------------------------ 音階と和音進行（spec_detail §4）
	// 音階ID → 主音からの半音
	const SCALES = {
		major: [0, 2, 4, 5, 7, 9, 11],
		minor: [0, 2, 3, 5, 7, 8, 10],
		dorian: [0, 2, 3, 5, 7, 9, 10],
		phrygian: [0, 1, 3, 5, 7, 8, 10],
		lydian: [0, 2, 4, 6, 7, 9, 11],
		mixolydian: [0, 2, 4, 5, 7, 9, 10],
		locrian: [0, 1, 3, 5, 6, 8, 10],
		harmonicMinor: [0, 2, 3, 5, 7, 8, 11],
		majorPenta: [0, 2, 4, 7, 9],
		minorPenta: [0, 3, 5, 7, 10],
		wholeTone: [0, 2, 4, 6, 8, 10],
		chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
	};
	const SCALE_NAMES = {
		major: '長調（イオニアン）', minor: '短調（エオリアン）', dorian: 'ドリアン', phrygian: 'フリジアン',
		lydian: 'リディアン', mixolydian: 'ミクソリディアン', locrian: 'ロクリアン', harmonicMinor: '和声的短音階',
		majorPenta: '長調ペンタトニック', minorPenta: '短調ペンタトニック', wholeTone: '全音音階', chromatic: '半音階',
	};

	// ローマ数字（長い順に照らす）→ 長調の音階での半音
	const NUMERALS = [['VII', 11], ['VI', 9], ['IV', 5], ['V', 7], ['III', 4], ['II', 2], ['I', 0]];
	// 後ろに付ける種類 → 和音の音（和音の根音からの半音）。upper は大文字のとき、lower は小文字のとき
	const SUFFIXES = {
		'': { upper: [0, 4, 7], lower: [0, 3, 7] },
		'7': { upper: [0, 4, 7, 10], lower: [0, 3, 7, 10] },
		'maj7': { upper: [0, 4, 7, 11], lower: [0, 3, 7, 11] },
		'm7': { upper: [0, 3, 7, 10], lower: [0, 3, 7, 10] },
		'dim': { upper: [0, 3, 6], lower: [0, 3, 6] },
		'°': { upper: [0, 3, 6], lower: [0, 3, 6] },
		'aug': { upper: [0, 4, 8], lower: [0, 4, 8] },
		'+': { upper: [0, 4, 8], lower: [0, 4, 8] },
		'sus2': { upper: [0, 2, 7], lower: [0, 2, 7] },
		'sus4': { upper: [0, 5, 7], lower: [0, 5, 7] },
		'add9': { upper: [0, 4, 7, 14], lower: [0, 3, 7, 14] },
		'6': { upper: [0, 4, 7, 9], lower: [0, 3, 7, 9] },
	};

	// 和音1つを読む。pos は元の文字列での位置（0から）。読めないときは { error: { pos, reason } }
	function parseChord(text, pos) {
		let i = 0, shift = 0;
		if (text[i] === 'b' || text[i] === '♭') { shift = -1; i++; }
		else if (text[i] === '#' || text[i] === '♯') { shift = 1; i++; }
		const rest = text.slice(i);
		const found = NUMERALS.find(([n]) => rest.startsWith(n) || rest.startsWith(n.toLowerCase()));
		if (!found) return { error: { pos: pos + i, reason: `「${text}」の度数（I〜VII のローマ数字）が読めません` } };
		const num = rest.startsWith(found[0]) ? found[0] : found[0].toLowerCase();
		const upper = num === found[0];
		i += num.length;
		const suffix = text.slice(i);
		const q = SUFFIXES[suffix];
		if (!q) return { error: { pos: pos + i, reason: `「${text}」の後ろの「${suffix}」は和音の種類として読めません` } };
		return { root: (found[1] + shift + 12) % 12, tones: (upper ? q.upper : q.lower).slice(), text };
	}

	// 和音進行を読む。空白（と |）で区切った1つが1小節、- で1小節に2つまで。
	// 読めたら { ok: true, bars: [[{ root, tones, text }, ...], ...] }
	//   root＝主音からの半音、tones＝和音の音（和音の根音からの半音）、text＝元の文字
	// 読めないときは { ok: false, pos（0から）, reason, message }
	function parseProgression(text) {
		const src = String(text == null ? '' : text);
		const fail = (pos, reason) => ({ ok: false, pos, reason, message: `${pos + 1}文字目：${reason}` });
		const bars = [];
		const re = /[^\s|]+/g;
		let m;
		while ((m = re.exec(src))) {
			const parts = m[0].split('-');
			if (parts.length > 2) return fail(m.index, `「${m[0]}」：1小節に入れられる和音は2つまでです`);
			const bar = [];
			let pos = m.index;
			for (const p of parts) {
				if (!p) return fail(bar.length ? pos - 1 : pos, `「${m[0]}」：- の前後に和音がありません`);
				const c = parseChord(p, pos);
				if (c.error) return fail(c.error.pos, c.error.reason);
				bar.push(c);
				pos += p.length + 1;
			}
			bars.push(bar);
		}
		if (!bars.length) return fail(0, '和音がありません');
		return { ok: true, bars };
	}

	// 和音の音を MIDI 番号で返す。key＝調（0=C〜11=B）、octave＝主音を置くオクターブ（4 なら C4=60 の段）
	function chordTones(chord, key, octave) {
		const base = (octave + 1) * 12 + (key || 0) + chord.root;
		return chord.tones.map((t) => base + t);
	}

	// ------------------------------------------------------------ おまかせ生成
	const MAJOR = [0, 2, 4, 5, 7, 9, 11];
	const MINOR = [0, 2, 3, 5, 7, 8, 10];

	// ブロック（4小節）の並び方（spec_detail §6）。最初の文字が同じブロックは同じ進行・同じメロディ（2・3 は最後の小節だけ変える）
	const STANDARD_LABELS = {
		1: ['A'], 2: ['A', 'A2'], 3: ['A', 'A2', 'B'], 4: ['A', 'A2', 'B', 'A3'],
		5: ['A', 'A2', 'B', 'B2', 'A3'], 6: ['A', 'A2', 'B', 'B2', 'A', 'A3'],
		7: ['A', 'A2', 'B', 'A3', 'A', 'B', 'A3'], 8: ['A', 'A2', 'B', 'A3', 'A', 'A2', 'B', 'A3'],
		9: ['A', 'A2', 'B', 'A3', 'C', 'C2', 'A', 'B', 'A3'],
		10: ['A', 'A2', 'B', 'A3', 'C', 'C2', 'A', 'A2', 'B', 'A3'],
		11: ['A', 'A2', 'B', 'A3', 'C', 'C2', 'B', 'A3', 'A', 'B', 'A3'],
		12: ['A', 'A2', 'B', 'A3', 'C', 'C2', 'A', 'A2', 'B', 'A3', 'B', 'A3'],
		13: ['A', 'A2', 'B', 'A3', 'C', 'C2', 'B', 'A3', 'A', 'A2', 'B', 'B2', 'A3'],
		14: ['A', 'A2', 'B', 'A3', 'C', 'C2', 'B', 'A3', 'A', 'A2', 'C', 'C2', 'B', 'A3'],
		15: ['A', 'A2', 'B', 'A3', 'C', 'C2', 'B', 'A3', 'A', 'A2', 'B', 'A3', 'C', 'B', 'A3'],
		16: ['A', 'A2', 'B', 'A3', 'C', 'C2', 'B', 'A3', 'A', 'A2', 'B', 'A3', 'C', 'C2', 'B', 'A3'],
	};
	// blockLabels(form, ブロック数)。前の呼び方 blockLabels(ブロック数) は standard
	//   standard：上の表（16ブロック＝64小節まで）、through：A B C D …、short：すべて A（ジングル）
	function blockLabels(form, blocks) {
		if (typeof form === 'number') { blocks = form; form = 'standard'; }
		if (form === 'through') return Array.from({ length: blocks }, (_, i) => String.fromCharCode(65 + (i % 26)));
		if (form === 'short') return Array.from({ length: Math.max(1, blocks) }, () => 'A');
		return STANDARD_LABELS[blocks] || STANDARD_LABELS[4];
	}

	function melodyBase(key) { return 60 + (key > 5 ? key - 12 : key); }

	// ------------------------------------------------------------ 作曲の型（拍子ごと）
	// PATTERNS[拍子][種類][雰囲気]。default は雰囲気が無いとき。
	//   bass  の音符 [ステップ, 長さ, 根音からの半音の数]
	//   chord { step, seq }（分散和音）または { hits: [[ステップ, 長さ]] }（3つ同時）
	//   drums k キック, s スネア, h ハイハット, o オープンハイハット（[ステップ, 強さ]）
	//   fills まとまりの最後の小節のフィル（スネア [ステップ, 強さ]）
	//   rhythms / ending  メロディのリズム（[ステップ, 長さ]）。無ければ雰囲気（styles.js）のものを使う
	// 3/4・6/8 の型はまだ無い（02_05 以降）。無い拍子は 4/4 の型を小節の長さに切って使う（仮）
	const PATTERNS = {
		'4/4': {
			bass: {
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
				default: [[[0, 4, 0], [4, 4, 0], [8, 4, 0], [12, 4, 0]]],
			},
			chord: {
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
				default: [{ hits: [[0, 4], [4, 4], [8, 4], [12, 4]] }],
			},
			drums: {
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
				default: [{ k: [[0, 1], [8, 1]], s: [[4, 1], [12, 1]] }],
			},
			fills: { calm: [], bright: [[14, 0.6], [15, 0.8]], intense: [[12, 0.5], [13, 0.65], [14, 0.8], [15, 0.95]], default: [] },
		},
	};

	// 拍子 M（meterInfo）と雰囲気に合う型を返す。その拍子の型が無ければ 4/4 の型を小節の長さに切る（仮）
	function patternsFor(M, moodId, mood) {
		const own = PATTERNS[M.meter];
		const src = own || PATTERNS['4/4'];
		const get = (kind) => (src[kind][moodId] || src[kind].default);
		const p = {
			bass: get('bass'), chord: get('chord'), drums: get('drums'), fills: get('fills'),
			rhythms: (own && own.rhythms && own.rhythms[moodId]) || mood.rhythms,
			ending: (own && own.ending && own.ending[moodId]) || mood.ending,
		};
		if (own) return p;
		const spb = M.stepsPerBar, from = METER_INFO['4/4'].stepsPerBar;
		const cut = (notes) => notes.filter((n) => n[0] < spb).map((n) => [n[0], Math.min(n[1], spb - n[0])].concat(n.slice(2)));
		const cutHits = (hits) => (hits || []).filter((h) => h[0] < spb);
		const rhythm = (r) => { const c = cut(r); return c.length ? c : [[0, spb]]; };
		return {
			bass: p.bass.map(cut),
			chord: p.chord.map((c) => (c.seq ? c : { hits: cut(c.hits) })),
			drums: p.drums.map((d) => ({ k: cutHits(d.k), s: cutHits(d.s), h: cutHits(d.h), o: cutHits(d.o) })),
			fills: p.fills.map(([st, v]) => [st - from + spb, v]),  // 小節の終わりにそろえる
			rhythms: p.rhythms.map(rhythm),
			ending: rhythm(p.ending),
		};
	}

	// おまかせ生成。params = { mood, bpm, key, bars, seed, partSeeds, name, bright, meter, swing }（meter の既定は 4/4、swing は 0）
	// bright（明るめ）が false のときは、これまでと同じ曲になる
	// 共通の生成器の入り口。style があれば場面スタイル定義から作る（spec_detail §6）。
	// mood だけのときは前の雰囲気（calm / bright / intense）で作る（02_08 でスタイルに移す）
	function generate(params) {
		if (params && params.style) return generateStyle(params);
		return generateMood(params);
	}

	function generateMood(params) {
		const { MOODS, BRIGHT } = getStyles();
		const mood = MOODS[params.mood] || MOODS.bright;
		const bright = !!params.bright;
		const brightSet = bright ? (BRIGHT[params.mood] || BRIGHT.bright) : null;
		const scale = mood.minor && !bright ? MINOR : MAJOR;
		const progs = bright ? brightSet.progs : mood.progs;
		const degLo = bright ? 2 : 0, degHi = bright ? 13 : 11;  // 明るめはメロディを少し高く
		const M = meterInfo(params.meter) || meterInfo('4/4');
		const spb = M.stepsPerBar, beat = M.stepsPerBeat;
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

		// ベース・和音・ドラム・メロディのリズムは、拍子と雰囲気ごとの型からAの部分・Bの部分でそれぞれ選ぶ
		const pt = patternsFor(M, params.mood, mood);
		const BASS = pt.bass;
		const brng = makeRng(hash('bass', ps.bass));
		const bassFor = { A: pick(brng, BASS), B: pick(brng, BASS) };
		for (let b = 0; b < bars; b++) {
			const letter = labels[Math.floor(b / 4)][0];
			const root = deg2midi(melBase - 24, chordOf[b]);
			const toNext = b % 4 === 3 && brng() < 0.5;  // まとまりの終わりで次の和音へつなぐ
			for (const [st, len, semi] of bassFor[letter]) {
				const p = toNext && st >= spb - 4 ? root + (st === spb - 4 ? 7 : 5) : root + semi;
				tracks.bass.notes.push({ s: b * spb + st, l: len, p, v: st % beat === 0 ? 1 : 0.8 });
			}
		}

		// 和音。seq の数字は和音の何番目の音か（0 根音, 1 3度, 2 5度, 3 1オクターブ上）。hits は3つ同時
		const CHORD = pt.chord;
		const crng = makeRng(hash('chord', ps.chord));
		const chordFor = { A: pick(crng, CHORD), B: pick(crng, CHORD) };
		for (let b = 0; b < bars; b++) {
			const letter = labels[Math.floor(b / 4)][0];
			const c = chordOf[b];
			const tones = [deg2midi(melBase - 12, c), deg2midi(melBase - 12, c + 2), deg2midi(melBase - 12, c + 4), deg2midi(melBase - 12, c + 7)];
			const pat = chordFor[letter];
			if (pat.seq) {
				for (let i = 0; i * pat.step < spb; i++) {
					tracks.chord.notes.push({ s: b * spb + i * pat.step, l: pat.step, p: tones[pat.seq[i % pat.seq.length]], v: i % 2 === 0 ? 1 : 0.75 });
				}
			}
			else {
				for (const [st, len] of pat.hits) for (let k = 0; k < 3; k++) tracks.chord.notes.push({ s: b * spb + st, l: len, p: tones[k], v: 0.85 });
			}
		}

		// ドラム
		const DRUMS = pt.drums;
		const drng = makeRng(hash('drums', ps.drums));
		const drumFor = { A: pick(drng, DRUMS), B: pick(drng, DRUMS) };
		const fills = pt.fills;
		const withFill = drng() < 0.8;
		for (let b = 0; b < bars; b++) {
			const letter = labels[Math.floor(b / 4)][0];
			const pat = drumFor[letter];
			const add = (st, p, v) => tracks.drums.notes.push({ s: b * spb + st, l: 1, p, v });
			const fill = withFill && b % 4 === 3 && fills.length > 0;
			for (const [st, v] of pat.k || []) add(st, 0, v);
			for (const [st, v] of pat.s || []) if (!(fill && st >= fills[0][0])) add(st, 1, v);
			for (const [st, v] of pat.h || []) add(st, 2, v);
			for (const [st, v] of pat.o || []) if (!fill) add(st, 3, v);
			if (fill) for (const [st, v] of fills) add(st, 1, v);
			// 明るめ：落ち着いた曲は拍ごとのハイハットでリズムを軽く、他はオープンハイハットで華やかに
			if (bright) {
				if (params.mood === 'calm') for (let st = 0; st < spb; st += beat) add(st, 2, 0.22);
				else if (!(pat.o || []).length && !fill && b % 2 === 1) add(spb - 2, 3, 0.35);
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
				const rhythm = isEnd && !varied ? pt.ending : pick(r, pt.rhythms);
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
					else if (st % beat === 0) {
						const sorted = chordDegs.slice().sort((x, y) => Math.abs(x - prevDeg) - Math.abs(y - prevDeg));
						deg = sorted[Math.min(sorted.length - 1, r() < 0.7 ? 0 : 1)];
					}
					else {
						deg = prevDeg + pick(r, [-2, -1, -1, 1, 1, 2]);
					}
					deg = Math.max(degLo, Math.min(degHi, deg));
					tracks.melody.notes.push({ s: b * spb + st, l: len, p: deg2midi(melBase, deg), v: st % beat === 0 ? 1 : 0.85 });
					prevDeg = deg;
				});
			}
		});

		// 曲データ v2 の形で返す（docs/曲データ形式.md）
		return {
			version: 2,
			name: params.name || (mood.label + 'の曲'),
			kind: 'loop',
			bpm: params.bpm,
			meter: M.meter,
			swing: M.meter === '6/8' ? 0 : Math.max(0, Math.min(0.5, Number(params.swing) || 0)),
			bars,
			beats: null,
			introBars: 0,
			master: 0.9,
			reverb: { size: 0.5, damp: 0.5, wet: 0.25 },
			gen: Object.assign({ mood: params.mood, key: params.key, seed, partSeeds: ps }, bright ? { bright: true } : {}),
			parts: KINDS.map((k) => toPart(tracks[k])),
		};
	}
	// 生成中の形 → v2 のパート。ドラムは kit_chip、それ以外は音色名がそのまま楽器ID（音の長さは params.env）
	function toPart(t) {
		const drums = t.kind === 'drums';
		return {
			id: t.kind, role: t.kind, name: t.name,
			instrument: drums ? 'kit_chip' : t.wave,
			params: drums ? {} : { env: t.env },
			volume: t.volume, pan: t.pan, reverbSend: 0, level: 1,
			mute: false, solo: false, notes: t.notes,
		};
	}

	// ============================================================ 共通の生成器（場面スタイル定義から作る。spec_detail §6）
	const ROLE_NAMES = { melody: 'メロディ', counter: '対旋律', chord: '和音', arp: 'アルペジオ', pad: 'パッド', bass: 'ベース', drums: 'ドラム', perc: '打楽器' };
	// 役割ごとの音の範囲（MIDI番号）。スタイルのパートに range があればそちら
	const ROLE_RANGE = { melody: [60, 84], counter: [55, 76], chord: [48, 72], arp: [60, 84], pad: [48, 72], bass: [28, 52] };
	const clampNum = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
	const pcOf = (m) => ((m % 12) + 12) % 12;

	// 進行の文字を1小節ずらす（候補が足りないときの「変形」）
	function rotateProgression(text) {
		const t = String(text).match(/[^\s|]+/g) || [];
		return t.length > 1 ? t.slice(1).concat(t[0]).join(' ') : t.join(' ');
	}

	// params = { style（ID か定義そのもの）, seed, key, scale, bpm, meter, swing, bars, beats, palette, bright,
	//            progression（進行の文字。無ければスタイルの候補から選ぶ）, partSeeds, optional（false で任意パートを外す）, name }
	// 指定の無い条件（調・音階・テンポ・拍子）はシードで決める
	function generateStyle(params) {
		const Styles = getStyles();
		const def = typeof params.style === 'object' ? params.style : Styles.getStyle(params.style);
		if (!def) throw new Error('スタイルがありません: ' + params.style);
		const defErrs = Styles.checkStyleDef(def);
		if (defErrs.length) throw new Error(defErrs.join(' / '));
		const seed = params.seed >>> 0;
		const R = (name) => makeRng(hash('style', name, seed));
		const bright = !!params.bright && !!def.bright;
		const BR = bright ? def.bright : {};

		// 1. 生成条件
		const meter = params.meter || pick(R('meter'), def.meters);
		const M = meterInfo(meter);
		if (!M) throw new Error(`拍子「${meter}」は使えません`);
		const spb = M.stepsPerBar, beat = M.stepsPerBeat;
		const scaleId = params.scale || pick(R('scale'), BR.scales || def.scales);
		const scale = SCALES[scaleId];
		if (!scale) throw new Error(`音階「${scaleId}」はありません`);
		const key = params.key === undefined || params.key === null ? Math.floor(R('key')() * 12) : pcOf(Math.round(params.key));
		const bpmR = Array.isArray(def.bpm) ? def.bpm : [def.bpm || 120, def.bpm || 120];
		const bpm = params.bpm || Math.round(bpmR[0] + R('bpm')() * (bpmR[1] - bpmR[0])) + (BR.bpmAdd || 0);
		const swingIn = params.swing !== undefined ? params.swing : def.swing;
		const swing = meter === '6/8' ? 0 : clampNum(Number(swingIn) || 0, 0, 0.5);
		const form = def.form || 'standard';
		let bars, beatsLen = null;
		if (form === 'short') {
			beatsLen = params.beats || def.beats;
			bars = Math.max(1, Math.ceil(beatsLen * beat / spb));
		}
		else bars = clampNum(Math.round((params.bars || 16) / 4) * 4, 4, 64);
		const total = form === 'short' ? beatsLen * beat : bars * spb;
		const labels = blockLabels(form, Math.ceil(bars / 4));
		const letters = [];
		for (const lb of labels) if (!letters.includes(lb[0])) letters.push(lb[0]);

		// 2. 和音進行（ブロックの文字ごと）
		const progText = {};
		if (params.progression) {
			for (const l of letters) progText[l] = params.progression;
		}
		else {
			const cands = BR.progressions || def.progressions;
			const prng = R('prog');
			const used = [];
			for (const l of letters) {
				const rest = cands.filter((c) => !used.includes(c));
				// 候補が足りなければ B（無ければ A）の進行を1小節ずらして使う
				const t = rest.length ? pick(prng, rest) : rotateProgression(progText[letters[1]] || progText[letters[0]]);
				used.push(t);
				progText[l] = t;
			}
		}
		const progBars = {};
		for (const l of letters) {
			const r = parseProgression(progText[l]);
			if (!r.ok) throw new Error(`和音進行「${progText[l]}」：${r.message}`);
			progBars[l] = r.bars;
		}
		// 小節ごとの和音（1〜2個）。進行が4小節より長ければ、同じ文字のブロックが出るたびに続きを使う
		const barChords = [];
		const seen = {};
		labels.forEach((lb, bi) => {
			const l = lb[0];
			const occ = seen[l] || 0;
			seen[l] = occ + 1;
			for (let k = 0; k < 4 && bi * 4 + k < bars; k++) {
				const pb = progBars[l];
				barChords.push(pb[(occ * 4 + k) % pb.length]);
			}
		});
		const chordAt = (b, st) => { const cs = barChords[b]; return cs.length > 1 && st >= spb / 2 ? cs[1] : cs[0]; };
		const chordPcs = (c) => c.tones.map((t) => pcOf(key + c.root + t));
		const letterOfBar = (b) => labels[Math.floor(b / 4)][0];
		const labelOfBar = (b) => labels[Math.floor(b / 4)];

		// 3. パート（役割と型から作る。パートごとに別の乱数）
		const paletteName = (BR.palette && def.palettes[BR.palette]) ? BR.palette
			: (params.palette && def.palettes[params.palette]) ? params.palette : Object.keys(def.palettes)[0];
		const palette = def.palettes[paletteName];
		const ps = Object.assign({}, params.partSeeds || {});
		const partList = [];
		const roleCount = {};
		def.parts.forEach((pd, i) => {
			if (pd.optional && params.optional === false) return;
			roleCount[pd.role] = (roleCount[pd.role] || 0) + 1;
			const id = roleCount[pd.role] > 1 ? pd.role + roleCount[pd.role] : pd.role;
			if (ps[id] === undefined) ps[id] = (seed + 1 + i) >>> 0;
			const range = (pd.range || ROLE_RANGE[pd.role] || [48, 72]).slice();
			if (pd.role === 'melody' && BR.rangeUp) { range[0] += BR.rangeUp; range[1] += BR.rangeUp; }
			partList.push({ id, def: pd, role: pd.role, range, pat: Styles.getPattern(pd.patterns, meter, def.id), notes: [] });
		});

		const push = (notes, s, l, p, v) => { if (s < total) notes.push({ s, l: Math.min(l, total - s), p, v }); };
		// A・B… の文字ごとに型を1つ選ぶ
		const pickByLetter = (rng, items) => { const o = {}; for (const l of letters) o[l] = pick(rng, items); return o; };
		// 範囲内で pcs（音名の集合）に入る音
		const pitchesIn = (range, pcs) => { const a = []; for (let m = range[0]; m <= range[1]; m++) if (pcs.includes(pcOf(m))) a.push(m); return a; };
		const nearest = (list, m) => list.slice().sort((x, y) => Math.abs(x - m) - Math.abs(y - m));
		// 和音を範囲の下の方に積む
		const voicing = (c, range) => {
			let t = chordTones(c, key, 3);
			while (t[0] < range[0]) t = t.map((x) => x + 12);
			while (t[0] > range[0] + 11) t = t.map((x) => x - 12);
			return t;
		};
		const ext = (t, i) => (i < t.length ? t[i] : t[i % t.length] + 12 * Math.floor(i / t.length));

		const makers = {
			melody(part) {
				const pool = pitchesIn(part.range, scale.map((x) => pcOf(key + x)));
				const mid = pool[Math.floor(pool.length / 2)];
				let prev = mid;
				for (let b = 0; b < bars; b++) {
					const lb = labelOfBar(b), letter = lb[0], k = b % 4;
					const varied = k === 3 && lb !== letter;
					const r = makeRng(hash('mel', ps[part.id], varied ? lb : letter, k));
					const isEnd = k === 3 || b === bars - 1;
					const rhythm = isEnd && !varied && part.pat.ending ? part.pat.ending : pick(r, part.pat.items);
					if (k === 0) prev = nearest(pool, mid + 2 * (letters.indexOf(letter) % 3))[0];
					rhythm.forEach(([st, len], ni) => {
						const c = chordAt(b, st);
						let p;
						if (isEnd && ni === rhythm.length - 1) p = nearest(pitchesIn(part.range, [pcOf(key + c.root)]), prev)[0];
						else if (st % beat === 0) {
							const cand = nearest(pitchesIn(part.range, chordPcs(c)), prev);
							p = cand[Math.min(cand.length - 1, r() < 0.7 ? 0 : 1)];
						}
						else {
							const i = pool.indexOf(nearest(pool, prev)[0]) + pick(r, [-2, -1, -1, 1, 1, 2]);
							p = pool[clampNum(i, 0, pool.length - 1)];
						}
						if (p === undefined) p = prev;
						push(part.notes, b * spb + st, len, p, st % beat === 0 ? 1 : 0.85);
						prev = p;
					});
				}
			},
			// 対旋律：メロディが伸ばしているところで動く。メロディと同じ時刻に出ない・同時に同じ音を鳴らさない
			counter(part, melody) {
				const rng = makeRng(hash('counter', ps[part.id]));
				const picks = pickByLetter(rng, part.pat.items);
				const mel = melody ? melody.notes : [];
				const onsets = new Set(mel.map((n) => n.s));
				let prev = Math.round((part.range[0] + part.range[1]) / 2);
				for (let b = 0; b < bars; b++) {
					const lb = labelOfBar(b), letter = lb[0];
					const rhythm = b % 4 === 3 && lb === letter && part.pat.ending ? part.pat.ending : picks[letter];
					for (const [st, len] of rhythm) {
						const s = b * spb + st;
						if (onsets.has(s)) continue;
						const busy = mel.filter((n) => n.s < s + len && n.s + n.l > s).map((n) => n.p);
						const cand = nearest(pitchesIn(part.range, chordPcs(chordAt(b, st))).filter((m) => !busy.includes(m)), prev);
						if (!cand.length) continue;
						const p = cand[Math.min(cand.length - 1, rng() < 0.7 ? 0 : 1)];
						push(part.notes, s, len, p, 0.8);
						prev = p;
					}
				}
			},
			chord(part) { strum(part, 0.85, 0.75); },
			arp(part) { strum(part, 0.9, 0.7); },
			pad(part) {
				const rng = makeRng(hash('pad', ps[part.id]));
				const picks = pickByLetter(rng, part.pat.items);
				for (let b = 0; b < bars; b++) {
					for (const [st, len] of picks[letterOfBar(b)].hits) {
						let tones;
						if (part.pat.drone) { const t = part.range[0] + pcOf(key - part.range[0]); tones = [t, t + 7]; }
						else tones = voicing(chordAt(b, st), part.range);
						for (const p of tones) push(part.notes, b * spb + st, len, p, 0.8);
					}
				}
			},
			bass(part) {
				const rng = makeRng(hash('bass', ps[part.id]));
				const picks = pickByLetter(rng, part.pat.items);
				for (let b = 0; b < bars; b++) {
					const toNext = b % 4 === 3 && rng() < 0.5;  // まとまりの終わりで次の和音へつなぐ
					for (const [st, len, semi] of picks[letterOfBar(b)]) {
						const c = chordAt(b, st);
						const root = part.range[0] + pcOf(key + c.root - part.range[0]);
						const p = toNext && st >= spb - 4 ? root + (st === spb - 4 ? 7 : 5) : root + semi;
						push(part.notes, b * spb + st, len, p, st % beat === 0 ? 1 : 0.8);
					}
				}
			},
			drums(part) { hits(part); },
			perc(part) { hits(part); },
		};
		// 和音・アルペジオ：seq（分散）または hits（同時）
		function strum(part, v1, v2) {
			const rng = makeRng(hash(part.role, ps[part.id]));
			const picks = pickByLetter(rng, part.pat.items);
			for (let b = 0; b < bars; b++) {
				const pat = picks[letterOfBar(b)];
				if (pat.seq) {
					for (let i = 0; i * pat.step < spb; i++) {
						const t = voicing(chordAt(b, i * pat.step), part.range);
						push(part.notes, b * spb + i * pat.step, pat.step, ext(t, pat.seq[i % pat.seq.length]), i % 2 === 0 ? v1 : v2);
					}
				}
				else {
					for (const [st, len] of pat.hits) for (const p of voicing(chordAt(b, st), part.range)) push(part.notes, b * spb + st, len, p, v1);
				}
			}
		}
		// ドラム・打楽器：[ステップ, キット番号, 強さ]。まとまりの最後の小節はフィル
		function hits(part) {
			const rng = makeRng(hash(part.role, ps[part.id]));
			const picks = pickByLetter(rng, part.pat.items);
			const fills = part.pat.fills || [];
			const withFill = rng() < 0.8;
			for (let b = 0; b < bars; b++) {
				const fill = withFill && b % 4 === 3 && fills.length > 0;
				for (const [st, p, v] of picks[letterOfBar(b)]) if (!(fill && p !== 0 && st >= fills[0][0])) push(part.notes, b * spb + st, 1, p, v);
				if (fill) for (const [st, p, v] of fills) push(part.notes, b * spb + st, 1, p, v);
			}
		}

		const melodyPart = partList.find((p) => p.role === 'melody');
		for (const p of partList) if (p.role !== 'counter') makers[p.role](p);
		for (const p of partList) if (p.role === 'counter') makers.counter(p, melodyPart);
		for (const p of partList) p.notes.sort((a, b) => a.s - b.s || a.p - b.p);

		// 4. 音色セットとミックス
		const parts = partList.map((p) => {
			const pal = palette[p.id] || palette[p.role];
			const kit = p.role === 'drums' || p.role === 'perc';
			const instrument = (pal && typeof pal === 'object' ? pal.instrument : pal) || (kit ? 'kit_chip' : 'square');
			const env = (pal && typeof pal === 'object' && pal.env) || 'normal';
			const mix = Object.assign({}, Styles.ROLE_MIX[p.role], def.mix && def.mix[p.role], def.mix && def.mix[p.id]);
			return {
				id: p.id, role: p.role, name: ROLE_NAMES[p.role] + (p.id === p.role ? '' : p.id.slice(p.role.length)),
				instrument, params: kit ? {} : { env },
				volume: mix.volume, pan: mix.pan, reverbSend: mix.reverbSend || 0, level: 1,
				mute: false, solo: false, notes: p.notes,
			};
		});

		// 5. 曲データ v2
		const gen = { style: def.id, key, scale: scaleId, seed, partSeeds: ps, palette: paletteName, progressionsUsed: progText };
		if (bright) gen.bright = true;
		if (params.progression) gen.progression = params.progression;
		if (params.optional === false) gen.optional = false;
		return {
			version: 2,
			name: params.name || def.label,
			kind: form === 'short' ? 'jingle' : (def.kind || 'loop'),
			bpm, meter, swing, bars,
			beats: beatsLen,
			introBars: 0,
			master: 0.9,
			reverb: { size: 0.5, damp: 0.5, wet: 0.25 },
			gen,
			parts,
		};
	}

	// スタイルで作った曲の生成条件を、作り直し用の params に戻す
	function paramsFromSong(song, extra) {
		const g = song.gen;
		return Object.assign({
			style: g.style, key: g.key, scale: g.scale, seed: g.seed, partSeeds: g.partSeeds, palette: g.palette, bright: !!g.bright,
			progression: g.progression, optional: g.optional, bpm: song.bpm, meter: song.meter, swing: song.swing,
			bars: song.bars, beats: song.beats, name: song.name,
		}, extra);
	}

	// 1つのパートだけ作り直す（他のパートと音色の設定はそのまま）。partId はパートの id
	function regeneratePart(song, partId, newSeed) {
		if (song.gen && song.gen.style) {
			const g = song.gen;
			const partSeeds = Object.assign({}, g.partSeeds, { [partId]: newSeed >>> 0 });
			const fresh = generateStyle(paramsFromSong(song, { partSeeds }));
			const tr = song.parts.find((t) => t.id === partId);
			const nt = tr && fresh.parts.find((t) => t.id === partId);
			if (tr && nt) tr.notes = nt.notes;
			song.gen = Object.assign({}, g, { partSeeds });
			return song;
		}
		const g = song.gen || { mood: 'bright', key: 0, seed: 1, partSeeds: {} };
		const partSeeds = Object.assign({}, g.partSeeds, { [partId]: newSeed >>> 0 });
		const fresh = generateMood({ mood: g.mood, bpm: song.bpm, key: g.key, bars: song.bars, seed: g.seed, partSeeds, bright: !!g.bright, meter: song.meter, swing: song.swing });
		const tr = song.parts.find((t) => t.id === partId);
		const nt = tr && fresh.parts.find((t) => t.role === tr.role);
		if (tr && nt) tr.notes = nt.notes;
		song.gen = Object.assign({}, g, { partSeeds });
		return song;
	}

	// 和音進行を文字で書き換えて、同じシードのまま全パートを作り直す（音色・音量などのミックス設定は残す）。
	// 戻り値 { ok: true, song（新しい曲データ） } または { ok: false, pos, reason, message }（元の曲は変えない）
	function regenerateWithProgression(song, text) {
		const r = parseProgression(text);
		if (!r.ok) return r;
		if (!song.gen || !song.gen.style) {
			const reason = 'この曲は和音進行の書き換えに対応していません（スタイルで作った曲だけ）';
			return { ok: false, pos: 0, reason, message: reason };
		}
		const fresh = generateStyle(paramsFromSong(song, { progression: String(text).trim() }));
		const keep = ['name', 'instrument', 'params', 'volume', 'pan', 'reverbSend', 'level', 'mute', 'solo'];
		// パートの並びと有無は今の曲のまま。スタイルに無いパート（人が足したもの）はそのまま残す
		fresh.parts = song.parts.map((old) => {
			const p = fresh.parts.find((t) => t.id === old.id);
			if (!p) return JSON.parse(JSON.stringify(old));
			for (const k of keep) if (old[k] !== undefined) p[k] = JSON.parse(JSON.stringify(old[k]));
			return p;
		});
		for (const k of ['name', 'master', 'reverb', 'introBars']) if (song[k] !== undefined) fresh[k] = JSON.parse(JSON.stringify(song[k]));
		return { ok: true, song: fresh };
	}

	return {
		METER_IDS, meterInfo, PATTERNS, patternsFor, NOTE_NAMES, KEY_NAMES, TRACK_NAMES, KINDS, RANGES, MAJOR, MINOR,
		noteName, blockLabels, melodyBase, generate, generateMood, generateStyle, regeneratePart, regenerateWithProgression,
		SCALES, SCALE_NAMES, parseChord, parseProgression, chordTones, ROLE_NAMES, ROLE_RANGE,
	};
});
