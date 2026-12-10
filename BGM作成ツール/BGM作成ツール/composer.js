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

	const STEPS_PER_BAR = 16;

	const NOTE_NAMES = ['ド', 'ド#', 'レ', 'レ#', 'ミ', 'ファ', 'ファ#', 'ソ', 'ソ#', 'ラ', 'ラ#', 'シ'];
	const KEY_NAMES = ['C（ハ）', 'C#', 'D（ニ）', 'D#', 'E（ホ）', 'F（ヘ）', 'F#', 'G（ト）', 'G#', 'A（イ）', 'A#', 'B（ロ）'];
	const TRACK_NAMES = { melody: 'メロディ', bass: 'ベース', chord: '和音', drums: 'ドラム' };
	const KINDS = ['melody', 'bass', 'chord', 'drums'];
	// ピアノロールに出す音の範囲（MIDI番号）
	const RANGES = { melody: [53, 89], chord: [41, 77], bass: [24, 60], drums: [0, 3] };

	function noteName(m) { return NOTE_NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1); }

	// ------------------------------------------------------------ おまかせ生成
	const MAJOR = [0, 2, 4, 5, 7, 9, 11];
	const MINOR = [0, 2, 3, 5, 7, 8, 10];

	function blockLabels(blocks) {
		const table = {
			1: ['A'], 2: ['A', 'A2'], 3: ['A', 'A2', 'B'], 4: ['A', 'A2', 'B', 'A3'],
			5: ['A', 'A2', 'B', 'B2', 'A3'], 6: ['A', 'A2', 'B', 'B2', 'A', 'A3'],
			7: ['A', 'A2', 'B', 'A3', 'A', 'B', 'A3'], 8: ['A', 'A2', 'B', 'A3', 'A', 'A2', 'B', 'A3'],
		};
		return table[blocks] || table[4];
	}

	function melodyBase(key) { return 60 + (key > 5 ? key - 12 : key); }

	// おまかせ生成。params = { mood, bpm, key, bars, seed, partSeeds, name, bright }
	// bright（明るめ）が false のときは、これまでと同じ曲になる
	function generate(params) {
		const { MOODS, BRIGHT } = getStyles();
		const mood = MOODS[params.mood] || MOODS.bright;
		const bright = !!params.bright;
		const brightSet = bright ? (BRIGHT[params.mood] || BRIGHT.bright) : null;
		const scale = mood.minor && !bright ? MINOR : MAJOR;
		const progs = bright ? brightSet.progs : mood.progs;
		const degLo = bright ? 2 : 0, degHi = bright ? 13 : 11;  // 明るめはメロディを少し高く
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

		// ベース・和音・ドラムは、雰囲気ごとの型からAの部分・Bの部分でそれぞれ選ぶ
		// 型の音符 [ステップ, 長さ, 根音からの半音の数]
		const BASS = {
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
		}[params.mood] || [[[0, 4, 0], [4, 4, 0], [8, 4, 0], [12, 4, 0]]];
		const brng = makeRng(hash('bass', ps.bass));
		const bassFor = { A: pick(brng, BASS), B: pick(brng, BASS) };
		for (let b = 0; b < bars; b++) {
			const letter = labels[Math.floor(b / 4)][0];
			const root = deg2midi(melBase - 24, chordOf[b]);
			const toNext = b % 4 === 3 && brng() < 0.5;  // まとまりの終わりで次の和音へつなぐ
			for (const [st, len, semi] of bassFor[letter]) {
				const p = toNext && st >= 12 ? root + (st === 12 ? 7 : 5) : root + semi;
				tracks.bass.notes.push({ s: b * 16 + st, l: len, p, v: st % 4 === 0 ? 1 : 0.8 });
			}
		}

		// 和音。t: 和音の何番目の音か（0 根音, 1 3度, 2 5度, 3 1オクターブ上）。'all' は3つ同時
		const CHORD = {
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
		}[params.mood] || [{ hits: [[0, 4], [4, 4], [8, 4], [12, 4]] }];
		const crng = makeRng(hash('chord', ps.chord));
		const chordFor = { A: pick(crng, CHORD), B: pick(crng, CHORD) };
		for (let b = 0; b < bars; b++) {
			const letter = labels[Math.floor(b / 4)][0];
			const c = chordOf[b];
			const tones = [deg2midi(melBase - 12, c), deg2midi(melBase - 12, c + 2), deg2midi(melBase - 12, c + 4), deg2midi(melBase - 12, c + 7)];
			const pat = chordFor[letter];
			if (pat.seq) {
				for (let i = 0; i * pat.step < 16; i++) {
					tracks.chord.notes.push({ s: b * 16 + i * pat.step, l: pat.step, p: tones[pat.seq[i % pat.seq.length]], v: i % 2 === 0 ? 1 : 0.75 });
				}
			}
			else {
				for (const [st, len] of pat.hits) for (let k = 0; k < 3; k++) tracks.chord.notes.push({ s: b * 16 + st, l: len, p: tones[k], v: 0.85 });
			}
		}

		// ドラム。k キック, s スネア, h ハイハット, o オープンハイハット（ステップと強さ）
		const DRUMS = {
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
		}[params.mood] || [{ k: [[0, 1], [8, 1]], s: [[4, 1], [12, 1]] }];
		const drng = makeRng(hash('drums', ps.drums));
		const drumFor = { A: pick(drng, DRUMS), B: pick(drng, DRUMS) };
		const fills = { calm: [], bright: [[14, 0.6], [15, 0.8]], intense: [[12, 0.5], [13, 0.65], [14, 0.8], [15, 0.95]] }[params.mood] || [];
		const withFill = drng() < 0.8;
		for (let b = 0; b < bars; b++) {
			const letter = labels[Math.floor(b / 4)][0];
			const pat = drumFor[letter];
			const add = (st, p, v) => tracks.drums.notes.push({ s: b * 16 + st, l: 1, p, v });
			const fill = withFill && b % 4 === 3 && fills.length > 0;
			for (const [st, v] of pat.k || []) add(st, 0, v);
			for (const [st, v] of pat.s || []) if (!(fill && st >= fills[0][0])) add(st, 1, v);
			for (const [st, v] of pat.h || []) add(st, 2, v);
			for (const [st, v] of pat.o || []) if (!fill) add(st, 3, v);
			if (fill) for (const [st, v] of fills) add(st, 1, v);
			// 明るめ：落ち着いた曲は4分音符のハイハットでリズムを軽く、他はオープンハイハットで華やかに
			if (bright) {
				if (params.mood === 'calm') for (const st of [0, 4, 8, 12]) add(st, 2, 0.22);
				else if (!(pat.o || []).length && !fill && b % 2 === 1) add(14, 3, 0.35);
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
				const rhythm = isEnd && !varied ? mood.ending : pick(r, mood.rhythms);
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
					else if (st % 4 === 0) {
						const sorted = chordDegs.slice().sort((x, y) => Math.abs(x - prevDeg) - Math.abs(y - prevDeg));
						deg = sorted[Math.min(sorted.length - 1, r() < 0.7 ? 0 : 1)];
					}
					else {
						deg = prevDeg + pick(r, [-2, -1, -1, 1, 1, 2]);
					}
					deg = Math.max(degLo, Math.min(degHi, deg));
					tracks.melody.notes.push({ s: b * 16 + st, l: len, p: deg2midi(melBase, deg), v: st % 4 === 0 ? 1 : 0.85 });
					prevDeg = deg;
				});
			}
		});

		// 曲データ v2 の形で返す（docs/曲データ形式.md）。作曲の中身は 4/4 のまま
		return {
			version: 2,
			name: params.name || (mood.label + 'の曲'),
			kind: 'loop',
			bpm: params.bpm,
			meter: '4/4',
			swing: 0,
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

	// 1つのパートだけ作り直す（他のパートと音色の設定はそのまま）。partId はパートの id
	function regeneratePart(song, partId, newSeed) {
		const g = song.gen || { mood: 'bright', key: 0, seed: 1, partSeeds: {} };
		const partSeeds = Object.assign({}, g.partSeeds, { [partId]: newSeed >>> 0 });
		const fresh = generate({ mood: g.mood, bpm: song.bpm, key: g.key, bars: song.bars, seed: g.seed, partSeeds, bright: !!g.bright });
		const tr = song.parts.find((t) => t.id === partId);
		const nt = tr && fresh.parts.find((t) => t.role === tr.role);
		if (tr && nt) tr.notes = nt.notes;
		song.gen = Object.assign({}, g, { partSeeds });
		return song;
	}

	return {
		STEPS_PER_BAR, NOTE_NAMES, KEY_NAMES, TRACK_NAMES, KINDS, RANGES, MAJOR, MINOR,
		noteName, blockLabels, melodyBase, generate, regeneratePart,
	};
});
