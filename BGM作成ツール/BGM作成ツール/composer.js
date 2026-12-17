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
					const lb = labelOfBar(b), letter = lb[0], k = posOf(b);
					const varied = k === 3 && lb !== letter;
					const r = makeRng(hash('mel', ps[part.id], varied ? lb : letter, k));
					const isEnd = blockEnd(b) || b === bars - 1;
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
					const toNext = blockEnd(b) && rng() < 0.5;  // まとまりの終わりで次の和音へつなぐ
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
				const fill = withFill && blockEnd(b) && fills.length > 0;
				for (const [st, p, v] of picks[letterOfBar(b)]) if (!(fill && p !== 0 && st >= fills[0][0])) push(part.notes, b * spb + st, 1, p, v);
				if (fill) for (const [st, p, v] of fills) push(part.notes, b * spb + st, 1, p, v);
			}
		}

		const melodyPart = partList.find((p) => p.role === 'melody');
		for (const p of partList) if (p.role !== 'counter') makers[p.role](p);
		for (const p of partList) if (p.role === 'counter') makers.counter(p, melodyPart);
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
		if (keyChanges.length) gen.keyChanges = keyChanges;
		return {
			version: 2,
			name: params.name || def.label,
			kind: form === 'short' ? 'jingle' : (def.kind || 'loop'),
			bpm, meter, swing, bars,
			beats: beatsLen,
			introBars,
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
		METER_IDS, meterInfo, NOTE_NAMES, KEY_NAMES, TRACK_NAMES, RANGES,
		noteName, blockLabels, generate, generateStyle, regeneratePart, regenerateWithProgression,
		SCALES, SCALE_NAMES, parseChord, parseProgression, chordTones, ROLE_NAMES, ROLE_RANGE,
	};
});
