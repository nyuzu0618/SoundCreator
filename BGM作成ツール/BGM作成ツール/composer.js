/*
 * BGM作成ツール 作曲部（音階・和音進行・各パートの生成）
 * BgmEngine.Composer にぶら下がる。Instruments（乱数）を使い、Styles（場面スタイル定義）は生成のときに読む。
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
	// 役割の表示名
	const ROLE_NAMES = { melody: 'メロディ', counter: '対旋律', chord: '和音', arp: 'アルペジオ', pad: 'パッド', bass: 'ベース', drums: 'ドラム', perc: '打楽器' };
	const TRACK_NAMES = ROLE_NAMES;
	// ピアノロールに出す音の範囲（MIDI番号）
	const RANGES = { melody: [53, 89], counter: [48, 84], chord: [41, 77], arp: [48, 96], pad: [36, 84], bass: [24, 60], drums: [0, 3], perc: [0, 3] };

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
		// 不協和な音程（ホラーなど）。大文字・小文字で変わらない
		'm2': { upper: [0, 1], lower: [0, 1] },          // 短2度
		'tt': { upper: [0, 6], lower: [0, 6] },          // 三全音
		'M7': { upper: [0, 11], lower: [0, 11] },        // 長7度（2音だけ。和音の maj7 とは別）
		'cl': { upper: [0, 1, 2], lower: [0, 1, 2] },    // クラスター（半音で3つ積む）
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

	// ------------------------------------------------------------ ブロック（4小節）の並び方（spec_detail §6）。最初の文字が同じブロックは同じ進行・同じメロディ（2・3 は最後の小節だけ変える）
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

	// ============================================================ 共通の生成器（場面スタイル定義から作る。spec_detail §6）
	// 役割ごとの音の範囲（MIDI番号）。スタイルのパートに range があればそちら
	const ROLE_RANGE = { melody: [60, 84], counter: [55, 76], chord: [48, 72], arp: [60, 84], pad: [48, 72], bass: [28, 52] };
	const clampNum = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
	const pcOf = (m) => ((m % 12) + 12) % 12;

	// 進行の文字を1小節ずらす（候補が足りないときの「変形」）
	function rotateProgression(text) {
		const t = String(text).match(/[^\s|]+/g) || [];
		return t.length > 1 ? t.slice(1).concat(t[0]).join(' ') : t.join(' ');
	}

	// おまかせ生成（共通の生成器の入り口）。style が無ければ basic_bright
	function generate(params) {
		return generateStyle(Object.assign({}, params, { style: (params && params.style) || 'basic_bright' }));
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
		// イントロ（スタイルの kind が introLoop のとき。bars に含む）。既定は def.introBars（無ければ4）、params.introBars で上書き
		// イントロは文字「I」のまとまりとして作る（進行は def.introProgressions、無ければ通常の候補から）
		let introBars = 0;
		if (form !== 'short' && def.kind === 'introLoop') {
			introBars = params.introBars !== undefined && params.introBars !== null
				? clampNum(Math.round(Number(params.introBars) || 0), 0, bars - 1)
				: clampNum(def.introBars === undefined ? 4 : def.introBars, 0, Math.max(0, bars - 4));
		}
		const loopBars = bars - introBars;
		const labels = blockLabels(form, Math.ceil(loopBars / 4));
		const letters = [];
		for (const lb of labels) if (!letters.includes(lb[0])) letters.push(lb[0]);
		if (introBars) letters.push('I');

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
				if (l === 'I' && introBars) continue;
				const rest = cands.filter((c) => !used.includes(c));
				// 候補が足りなければ B（無ければ A）の進行を1小節ずらして使う
				const t = rest.length ? pick(prng, rest) : rotateProgression(progText[letters[1]] || progText[letters[0]]);
				used.push(t);
				progText[l] = t;
			}
			if (introBars) progText.I = pick(prng, def.introProgressions || cands);
		}
		const progBars = {};
		for (const l of letters) {
			const r = parseProgression(progText[l]);
			if (!r.ok) throw new Error(`和音進行「${progText[l]}」：${r.message}`);
			progBars[l] = r.bars;
		}
		// 小節ごとの和音（1〜2個）。進行が4小節より長ければ、同じ文字のブロックが出るたびに続きを使う
		const barChords = [];
		for (let b = 0; b < introBars; b++) barChords.push(progBars.I[b % progBars.I.length]);
		const seen = {};
		labels.forEach((lb, bi) => {
			const l = lb[0];
			const occ = seen[l] || 0;
			seen[l] = occ + 1;
			for (let k = 0; k < 4 && bi * 4 + k < loopBars; k++) {
				const pb = progBars[l];
				barChords.push(pb[(occ * 4 + k) % pb.length]);
			}
		});
		const chordAt = (b, st) => { const cs = barChords[b]; return cs.length > 1 && st >= spb / 2 ? cs[1] : cs[0]; };
		const chordPcs = (c) => c.tones.map((t) => pcOf(key + c.root + t));
		const labelOfBar = (b) => (b < introBars ? 'I' : labels[Math.floor((b - introBars) / 4)]);
		const letterOfBar = (b) => labelOfBar(b)[0];
		// まとまり（4小節）の中の位置 0〜3。イントロとループ部分はそれぞれ頭から数える
		const posOf = (b) => (b < introBars ? b : b - introBars) % 4;
		const blockEnd = (b) => posOf(b) === 3 || b === introBars - 1;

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
		// 小節ごとの型を返す関数。phrases（小節の順に並べた型の候補。ジングル用）があれば1つ選び、小節の順に使う（足りなければ最後をくり返す）
		// 無ければ A・B… の文字ごとに items から1つ
		const pickBars = (rng, pat) => {
			if (pat.phrases) { const ph = pick(rng, pat.phrases); return (b) => ph[Math.min(b, ph.length - 1)]; }
			const o = pickByLetter(rng, pat.items);
			return (b) => o[letterOfBar(b)];
		};
		// list（低い順）の中で x より上で一番近い音／下で一番近い音。範囲の端まで来たら端の音のまま（オクターブで折り返すと線が切れるため）
		const above = (list, x) => { const m = list.find((y) => y > x); return m !== undefined ? m : list[list.length - 1]; };
		const below = (list, x) => { for (let i = list.length - 1; i >= 0; i--) if (list[i] < x) return list[i]; return list[0]; };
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
				// ジングル用：phrases（小節ごとのリズムの並び）、contour（線の形。文字か小節ごとの配列）、endOn（'up' なら最後の音も上へ）
				//   contour：'up' 和音の音で上がる（小節の頭は前の小節の頭より上から）／'run' 音階で駆け上がる（拍の頭は和音の音）
				//            'fall' 下がる（強拍は和音の音、ほかは音階の下の音。chromatic: true なら半音下）
				const pat = part.pat;
				const phrase = pat.phrases ? pick(makeRng(hash('melPhrase', ps[part.id])), pat.phrases) : null;
				const contourAt = (b) => (Array.isArray(pat.contour) ? pat.contour[Math.min(b, pat.contour.length - 1)] : pat.contour) || null;
				let barHead = part.range[0] + 2;
				for (let b = 0; b < bars; b++) {
					const lb = labelOfBar(b), letter = lb[0], k = posOf(b);
					const varied = k === 3 && lb !== letter;
					const r = makeRng(hash('mel', ps[part.id], varied ? lb : letter, k));
					const isEnd = blockEnd(b) || b === bars - 1;
					const rhythm = phrase ? phrase[Math.min(b, phrase.length - 1)]
						: isEnd && !varied && pat.ending ? pat.ending : pick(r, pat.items);
					if (k === 0) prev = nearest(pool, mid + 2 * (letters.indexOf(letter) % 3))[0];
					// endingContour：まとまりの最後の小節（ending）にだけ contour を使う（items のとき）。線は範囲の下から始める
					const endCt = !phrase && rhythm === pat.ending ? pat.endingContour || null : null;
					const ct = phrase ? contourAt(b) : endCt;
					if (endCt) barHead = part.range[0] - 1;
					rhythm.forEach(([st, len], ni) => {
						const c = chordAt(b, st);
						const tones = pitchesIn(part.range, chordPcs(c));
						const last = isEnd && ni === rhythm.length - 1;
						let p;
						if (last && pat.endOn === 'up') p = above(tones, prev);
						else if (last) p = nearest(pitchesIn(part.range, [pcOf(key + c.root)]), prev)[0];
						else if (ct === 'up' || ct === 'run') {
							if (ni === 0) { p = above(tones, barHead); barHead = p; }
							else p = ct === 'up' || st % beat === 0 ? above(tones, prev) : above(pool, prev);
						}
						else if (ct === 'fall') {
							if (b === 0 && ni === 0) p = below(tones, part.range[1]);
							else if (M.strong.includes(st)) p = below(tones, prev);
							else p = pat.chromatic && prev - 1 >= part.range[0] ? prev - 1 : below(pool, prev);
						}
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
					const rhythm = blockEnd(b) && lb === letter && part.pat.ending ? part.pat.ending : picks[letter];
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
				const picks = pickBars(rng, part.pat);
				for (let b = 0; b < bars; b++) {
					const it = picks(b);
					// drone：主音の持続音。true なら主音＋5度、配列なら主音からの半音（例 [0, 6]）。型の1つ（item）の drone が優先
					const dr = it.drone !== undefined ? it.drone : part.pat.drone;
					for (const [st, len] of it.hits) {
						let tones;
						if (dr) { const t = part.range[0] + pcOf(key - part.range[0]); tones = (Array.isArray(dr) ? dr : [0, 7]).map((x) => t + x); }
						else tones = voicing(chordAt(b, st), part.range);
						for (const p of tones) push(part.notes, b * spb + st, len, p, 0.8);
					}
				}
			},
			bass(part) {
				const rng = makeRng(hash('bass', ps[part.id]));
				const picks = pickBars(rng, part.pat);
				// walk: 'down' なら根音を前の根音以下のオクターブに置く（下行するベース。範囲の上から始める）
				const walkDown = part.pat.walk === 'down';
				let walkPrev = part.range[1];
				for (let b = 0; b < bars; b++) {
					// まとまりの終わりで次の和音へつなぐ（phrases の型は書いたとおりに鳴らす）
					const toNext = blockEnd(b) && rng() < 0.5 && !part.pat.phrases;
					for (const [st, len, semi] of picks(b)) {
						const c = chordAt(b, st);
						let root = part.range[0] + pcOf(key + c.root - part.range[0]);
						if (walkDown) {
							while (root + 12 <= Math.min(walkPrev, part.range[1])) root += 12;
							walkPrev = root;
						}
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
			const picks = pickBars(rng, part.pat);
			for (let b = 0; b < bars; b++) {
				const pat = picks(b);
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
			const picks = pickBars(rng, part.pat);
			const fills = part.pat.fills || [];
			const withFill = rng() < 0.8;
			for (let b = 0; b < bars; b++) {
				const fill = withFill && blockEnd(b) && fills.length > 0;
				for (const [st, p, v] of picks(b)) if (!(fill && p !== 0 && st >= fills[0][0])) push(part.notes, b * spb + st, 1, p, v);
				if (fill) for (const [st, p, v] of fills) push(part.notes, b * spb + st, 1, p, v);
			}
		}

		const melodyPart = partList.find((p) => p.role === 'melody');
		for (const p of partList) if (p.role !== 'counter') makers[p.role](p);
		for (const p of partList) if (p.role === 'counter') makers.counter(p, melodyPart);
		// 音をつなぐ：型に tie があれば、同じ音が切れ目なく続くところを1つの長い音にする（まとまり＝4小節を越えない）
		const blockOfStep = (s) => { const b = Math.floor(s / spb); return b < introBars ? -1 : Math.floor((b - introBars) / 4); };
		for (const p of partList) {
			if (!p.pat.tie) continue;
			p.notes.sort((a, b) => a.s - b.s || a.p - b.p);
			const out = [], open = {};
			for (const n of p.notes) {
				const o = open[n.p];
				if (o && o.s + o.l === n.s && blockOfStep(o.s) === blockOfStep(n.s)) o.l += n.l;
				else { out.push(n); open[n.p] = n; }
			}
			p.notes = out;
		}
		// 休みの小節：def.rests = { chance（まとまりごとに休みを入れる割合 0〜1）, at（まとまりの中の位置 0〜3 の候補）, min（曲全体での最小の数） }
		// 選んだ小節は全パートの音を消す（前から伸びている音はその小節の頭で切る）。最初の小節は休みにしない。ループ部分だけ
		const restBars = [];
		if (form !== 'short' && def.rests) {
			const rr = R('rests');
			const at = (def.rests.at && def.rests.at.length ? def.rests.at : [3]).map((x) => clampNum(Math.round(x), 0, 3));
			const chance = clampNum(Number(def.rests.chance) || 0, 0, 1);
			const nb = Math.ceil(loopBars / 4);
			const add = (bi) => { const b = introBars + bi * 4 + pick(rr, at); if (b > 0 && b < bars && !restBars.includes(b)) restBars.push(b); };
			for (let bi = 0; bi < nb; bi++) if (rr() < chance) add(bi);
			const min = clampNum(Math.round(Number(def.rests.min) || 0), 0, nb);
			for (let tries = 0; restBars.length < min && tries < nb * 8; tries++) add(Math.floor(rr() * nb));
			restBars.sort((a, b) => a - b);
			for (const p of partList) {
				const kept = [];
				for (const n of p.notes) {
					let ok = true;
					for (const rb of restBars) {
						const rs = rb * spb, re = rs + spb;
						if (n.s >= rs && n.s < re) { ok = false; break; }
						if (n.s < rs && n.s + n.l > rs) n.l = rs - n.s;
					}
					if (ok) kept.push(n);
				}
				p.notes = kept;
			}
		}
		// 段階ごとに楽器を足す：パートの enter（小節の数／'loop' ループ部分の頭／{ loop: n } ループ部分の頭から n 小節後）より前の音を消す
		for (const p of partList) {
			const e = p.def.enter;
			if (e === undefined || e === null) continue;
			const eb = e === 'loop' ? introBars : typeof e === 'object' ? introBars + (Math.round(Number(e.loop)) || 0) : Math.round(Number(e)) || 0;
			const from = clampNum(eb, 0, bars - 1) * spb;
			if (from > 0) p.notes = p.notes.filter((n) => n.s >= from);
		}
		// 転調：def.modulate = [{ at（ループ部分の中の位置 0〜1。4小節単位に丸める）, semitones }]。その小節から後の音を上げる（打楽器は除く）
		const keyChanges = [];
		for (const m of def.modulate || []) {
			const mb = introBars + Math.round(loopBars * clampNum(Number(m.at) || 0, 0, 1) / 4) * 4;
			const semi = Math.round(Number(m.semitones) || 0);
			if (mb <= introBars || mb >= bars || !semi) continue;
			keyChanges.push({ bar: mb, semitones: semi });
			for (const p of partList) {
				if (p.role === 'drums' || p.role === 'perc') continue;
				for (const n of p.notes) if (n.s >= mb * spb) n.p += semi;
			}
		}
		for (const p of partList) p.notes.sort((a, b) => a.s - b.s || a.p - b.p);
		// 強弱（04c_02）：def.dynamics（無ければ既定）の表だけを読んで、音符の強さ v を拍・フレーズ・役割で変える。パートごとに独立（他のパートの音は見ない）
		// expression（0〜1。既定 0.5）：v × (1 + (係数 − 1) × expression)。0 なら v に触らない（今までと同じ）
		const expression = params.expression === undefined || params.expression === null ? 0.5 : clampNum(Number(params.expression) || 0, 0, 1);
		if (expression > 0) {
			const dyn = def.dynamics || Styles.DEFAULT_DYNAMICS;
			const beatArr = dyn.beat[meter] || [1];
			const phraseArr = dyn.phrase;
			const depthAll = Math.max(0, Number(dyn.depth) || 0);
			const mixF = (pat, d) => 1 - Math.min(1, Math.max(0, (d || 0) * depthAll)) * (1 - pat);
			// 和音が変わるステップ（小節の頭で前の小節の最後の和音と違う／小節の途中で2つ目の和音に変わる）
			const changeSteps = [];
			const chordKey = (c) => c.root + ':' + c.tones.join(',');
			for (let b = 0; b < bars && b < barChords.length; b++) {
				const cs = barChords[b];
				const prevC = b > 0 ? barChords[b - 1][barChords[b - 1].length - 1] : null;
				if (!prevC || chordKey(prevC) !== chordKey(cs[0])) changeSteps.push(b * spb);
				if (cs.length > 1 && chordKey(cs[0]) !== chordKey(cs[1])) changeSteps.push(b * spb + spb / 2);
			}
			// まとまり（イントロは1つ、ループ部分は4小節ごと）の番号
			const blockOf = (s) => { const b = Math.floor(s / spb); return b < introBars ? -1 : Math.floor((b - introBars) / 4); };
			for (const p of partList) {
				const rd = (dyn.roles || {})[p.role] || {};
				const notes = p.notes;
				const acc = rd.accents || [];
				const head = new Set(), peak = new Set(), change = new Set();
				if (acc.includes('head') || acc.includes('peak')) {
					const first = {}, top = {};
					for (const n of notes) {
						const k = blockOf(n.s);
						if (!first[k] || n.s < first[k].s) first[k] = n;
						if (!top[k] || n.p > top[k].p) top[k] = n;
					}
					for (const k of Object.keys(first)) { head.add(first[k]); peak.add(top[k]); }
				}
				if (acc.includes('change')) {
					for (const cs of changeSteps) {
						const n = notes.find((x) => x.s >= cs && x.s < cs + beat);
						if (n) change.add(n);
					}
				}
				for (const n of notes) {
					const b = Math.floor(n.s / spb), st = n.s % spb, bi = Math.floor(st / beat), onBeat = st % beat === 0;
					let m = (rd.base === undefined ? 1 : rd.base) * (dyn.level === undefined ? 1 : dyn.level);
					m *= mixF(beatArr[bi % beatArr.length] * (onBeat ? 1 : (dyn.off === undefined ? 1 : dyn.off)), rd.beat);
					m *= mixF(phraseArr[posOf(b) % phraseArr.length], rd.phrase);
					if (acc.length) {
						const hit = (acc.includes('head') && head.has(n)) || (acc.includes('peak') && peak.has(n)) || (acc.includes('change') && change.has(n)) || (acc.includes('beat') && onBeat);
						if (!hit) m *= rd.plain === undefined ? 1 : rd.plain;
					}
					if (rd.kit) {
						const ki = Math.max(0, n.p);
						const w = (onBeat ? rd.kit : rd.kitOff || rd.kit)[ki];
						if (w !== undefined) m *= w;
					}
					// まとまりの最後の小節の後半：終わりに向かって強くなる（フィル）
					if (rd.ramp && blockEnd(b) && st >= spb / 2) m *= 1 - rd.ramp * (1 - (st - spb / 2) / (spb / 2));
					m = clampNum(m, 0.15, 1);
					n.v = Math.round(clampNum((n.v === undefined ? 1 : n.v) * (1 + (m - 1) * expression), 0, 1) * 1000) / 1000;
				}
			}
		}
		// 強さの変化（クレッシェンド・デクレッシェンド。04c_03）：def.cresc = [{ from, to（小節）, a, b（from での倍率 → to での倍率）, parts（id か役割。無ければ全パート）,
		//   base: 'loop'（from・to をループ部分の頭から数える）, every: n（n 小節ごとにくり返す）, to: 'intro'（イントロの終わりまで）}]。曲データの cresc に入る。倍率は expression で効きを決める（0 なら変化なし）
		const cresc = [];
		if (expression > 0) {
			for (const c of def.cresc || []) {
				const base = c.base === 'loop' ? introBars : 0;
				const from = Number(c.from) || 0, to = c.to === 'intro' ? introBars : Number(c.to);
				if (!(to > from)) continue;
				const ea = 1 + ((c.a === undefined ? 1 : c.a) - 1) * expression, eb = 1 + ((c.b === undefined ? 1 : c.b) - 1) * expression;
				const every = c.every > 0 ? c.every : 0;
				for (let k = 0; ; k++) {
					const off = every ? k * every : 0;
					if (base + from + off >= bars) break;
					const e = { from: base + from + off, to: Math.min(bars, base + to + off), a: Math.round(ea * 1000) / 1000, b: Math.round(eb * 1000) / 1000 };
					if (c.parts) e.parts = c.parts.slice();
					if (e.to > e.from) cresc.push(e);
					if (!every) break;
				}
			}
		}
		// だんだん遅く（ジングルのみ）：def.ritard = { notes（メロディの最後の何音から）, stretch（最後でどれだけ伸ばすか。0.5 なら 1.5倍） }
		// テンポは変えず、その位置から後の音の開始位置と長さを少しずつ伸ばす（全パート同じように）。拍の数もそのぶん増やす
		let beatsBase = null;
		if (form === 'short' && def.ritard && melodyPart && melodyPart.notes.length) {
			const mn = melodyPart.notes;
			const n = clampNum(Math.round(Number(def.ritard.notes) || 4), 1, mn.length);
			const X = mn[mn.length - n].s, T = total;
			const k = clampNum(Number(def.ritard.stretch) || 0.5, 0, 2);
			if (T > X) {
				const warp = (t) => (t <= X ? t : X + (t - X) * (1 + k * Math.min(1, (t - X) / (T - X))));
				for (const p of partList) {
					for (const nt of p.notes) {
						const e = warp(nt.s + nt.l);
						nt.s = Math.round(warp(nt.s));
						nt.l = Math.max(1, Math.round(e) - nt.s);
					}
				}
				beatsBase = beatsLen;
				beatsLen = Math.ceil(warp(T) / beat);
				bars = Math.max(1, Math.ceil(beatsLen * beat / spb));
			}
		}

		// 4. 音色セットとミックス
		const parts = partList.map((p) => {
			const pal = palette[p.id] || palette[p.role];
			const kit = p.role === 'drums' || p.role === 'perc';
			const instrument = (pal && typeof pal === 'object' ? pal.instrument : pal) || (kit ? 'kit_chip' : 'square');
			const env = (pal && typeof pal === 'object' && pal.env) || 'normal';
			const mix = Object.assign({}, Styles.ROLE_MIX[p.role], def.mix && def.mix[p.role], def.mix && def.mix[p.id]);
			const sampleId = pal && typeof pal === 'object' && pal.sampleId ? { sampleId: pal.sampleId } : null;  // 音源ID の指定（04d_08）。無いパートには書かない
			return {
				id: p.id, role: p.role, name: ROLE_NAMES[p.role] + (p.id === p.role ? '' : p.id.slice(p.role.length)),
				instrument, ...sampleId, params: kit ? {} : Object.assign({ env }, def.moves && def.moves[p.role]),  // moves：音程の動き（04c_05）。効きは expression 倍
				volume: mix.volume, pan: mix.pan, reverbSend: mix.reverbSend || 0, level: 1,
				mute: false, solo: false, notes: p.notes,
			};
		});

		// 5. 曲データ v2
		const gen = { style: def.id, key, scale: scaleId, seed, partSeeds: ps, palette: paletteName, progressionsUsed: progText };
		if (bright) gen.bright = true;
		if (params.progression) gen.progression = params.progression;
		if (params.optional === false) gen.optional = false;
		if (keyChanges.length) gen.keyChanges = keyChanges;
		if (restBars.length) gen.restBars = restBars;  // 休みの小節（0から）
		if (beatsBase !== null) gen.beatsBase = beatsBase;  // だんだん遅くする前の拍の数（作り直しのときに使う）
		return {
			version: 2,
			name: params.name || def.label,
			kind: form === 'short' ? 'jingle' : (def.kind || 'loop'),
			bpm, meter, swing, bars,
			beats: beatsLen,
			introBars,
			master: 0.9,
			expression,
			cresc,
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
			bars: song.bars, beats: g.beatsBase || song.beats, name: song.name, expression: song.expression,
			introBars: song.kind === 'introLoop' ? song.introBars : undefined,  // イントロ付きのスタイルのときだけ使う
		}, extra);
	}

	// 1つのパートだけ作り直す（他のパートと音色の設定はそのまま）。partId はパートの id
	function regeneratePart(song, partId, newSeed) {
		if (!song.gen || !song.gen.style) throw new Error('この曲は作り直しに対応していません（スタイルで作った曲だけ）');
		const g = song.gen;
		const partSeeds = Object.assign({}, g.partSeeds, { [partId]: newSeed >>> 0 });
		const fresh = generateStyle(paramsFromSong(song, { partSeeds }));
		const tr = song.parts.find((t) => t.id === partId);
		const nt = tr && fresh.parts.find((t) => t.id === partId);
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
		const keep = ['name', 'instrument', 'sampleId', 'params', 'volume', 'pan', 'reverbSend', 'level', 'mute', 'solo'];
		// パートの並びと有無は今の曲のまま。スタイルに無いパート（人が足したもの）はそのまま残す
		fresh.parts = song.parts.map((old) => {
			const p = fresh.parts.find((t) => t.id === old.id);
			if (!p) return JSON.parse(JSON.stringify(old));
			for (const k of keep) if (old[k] !== undefined) p[k] = JSON.parse(JSON.stringify(old[k]));
			if (old.instrument !== undefined && !old.sampleId) delete p.sampleId;  // 楽器と音源は組で残す
			return p;
		});
		for (const k of ['name', 'master', 'reverb', 'introBars', 'expression']) if (song[k] !== undefined) fresh[k] = JSON.parse(JSON.stringify(song[k]));
		return { ok: true, song: fresh };
	}

	return {
		METER_IDS, meterInfo, NOTE_NAMES, KEY_NAMES, TRACK_NAMES, RANGES,
		noteName, blockLabels, generate, generateStyle, regeneratePart, regenerateWithProgression,
		SCALES, SCALE_NAMES, parseChord, parseProgression, chordTones, ROLE_NAMES, ROLE_RANGE,
	};
});
