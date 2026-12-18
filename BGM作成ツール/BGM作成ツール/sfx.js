/*
 * BGM作成ツール 効果音（sfxr 型のエンジン）  spec_detail §13 ／ データの形は docs/効果音データ形式.md
 * BgmEngine.Sfx にぶら下がる。Instruments（波形・乱数・フィルター・金属音）を使う。
 */
(function (root, factory) {
	if (typeof module === 'object' && module.exports) module.exports = factory(require('./instruments.js'));
	else { root.BgmEngine = root.BgmEngine || {}; root.BgmEngine.Sfx = factory(root.BgmEngine.Instruments); }
})(typeof self !== 'undefined' ? self : this, function (Instruments) {
	'use strict';

	const { SR, makeRng, hash, oscPulse, oscSaw, makeSvf, makeMetal, METAL_FREQS } = Instruments;

	// ------------------------------------------------------------ 決まり
	const SOURCES = { square: '矩形波', saw: 'のこぎり波', triangle: '三角波', sine: 'サイン波', noise: 'ノイズ', metal: '金属音' };
	const LAYER_TYPES = { tone: 'ふつうの層', seq: '音の並び（高さ:長さ）' };
	const IMPORTANCES = ['small', 'medium', 'large', 'huge'];
	const MAX_LAYERS = 3;
	const MAX_PRE_GAP = 120;   // 直前の間の上限（ms）
	const MAX_LAYER_SEC = 5;   // 1つの層の長さの上限（余韻を除く）
	const MAX_NOTES = 64;      // 音の並びの音の数の上限
	const MIN_ATTACK_MS = 1;   // 立ち上がりの最小（プチノイズ防止）
	const MIN_DECAY_MS = 5;    // 消える長さの最小（最後を無音へ向かわせる）
	const NOTE_ATTACK_MS = 3;  // 音の並び：1音の立ち上がりの最小
	const END_FADE_MS = 5;     // 全体の最後を無音へ
	const FILTER_TAIL_MS = 30; // フィルターの共鳴の余韻ぶん
	const PEAK = { min: 0.05, max: 0.9, def: 0.55 };
	const SOURCE_GAIN = { square: 0.5, saw: 0.5, triangle: 1, sine: 1, noise: 0.6, metal: 1 };

	// 層のパラメータ（数値）：[項目, まとまり, 名前, 最小, 最大, 既定, 単位]
	const PARAMS = [
		['duty', '音のもと', '矩形波の太さ', 0.05, 0.95, 0.5, ''],
		['dutySweep', '音のもと', '太さの変化', -2, 2, 0, '/秒'],
		['attack', '音量の変化', '立ち上がり', 0, 2000, 0, 'ms'],
		['sustain', '音量の変化', '伸ばす長さ', 0, 3000, 80, 'ms'],
		['punch', '音量の変化', '頭の強調', 0, 1, 0, ''],
		['decay', '音量の変化', '消える長さ', 0, 3000, 120, 'ms'],
		['freq', '音の高さ', '開始の周波数', 20, 12000, 440, 'Hz'],
		['slide', '音の高さ', '滑り', -8, 8, 0, 'オクターブ/秒'],
		['deltaSlide', '音の高さ', '滑りの加速', -32, 32, 0, 'オクターブ/秒²'],
		['jumpAmount', '音の高さ', '跳ぶ量', 0.25, 4, 1, '倍'],
		['jumpTime', '音の高さ', '跳ぶ時刻', 0, 3000, 0, 'ms（0＝跳ばない）'],
		['vibDepth', '音の高さ', 'ビブラートの深さ', 0, 12, 0, '半音'],
		['vibSpeed', '音の高さ', 'ビブラートの速さ', 0, 40, 0, 'Hz'],
		['lpf', '音色', '高い音を削る（周波数）', 0, 22000, 0, 'Hz（0＝なし）'],
		['lpfSweep', '音色', '高い音を削る（動き）', -8, 8, 0, 'オクターブ/秒'],
		['lpfReso', '音色', '高い音を削る（共鳴）', 0, 1, 0, ''],
		['hpf', '音色', '低い音を削る（周波数）', 0, 20000, 0, 'Hz（0＝なし）'],
		['hpfSweep', '音色', '低い音を削る（動き）', -8, 8, 0, 'オクターブ/秒'],
		['phaserOffset', '音色', 'フェイザー（ずれ）', 0, 20, 0, 'ms（0＝なし）'],
		['phaserSweep', '音色', 'フェイザー（動き）', -20, 20, 0, 'ms/秒'],
		['bits', '音色', 'ビットの細かさ', 1, 16, 16, 'bit（16＝そのまま）'],
		['repeat', '時間', 'くり返しの間隔', 0, 2000, 0, 'ms（0＝なし）'],
		['echoDelay', '時間', 'やまびこの遅れ', 0, 500, 0, 'ms'],
		['echoAmount', '時間', 'やまびこの量', 0, 0.9, 0, ''],
		['delay', '時間', '層の開始の遅れ', 0, 2000, 0, 'ms'],
		['volume', '時間', '層の音量', 0, 1, 1, ''],
	];
	const DEFAULT_LAYER = { type: 'tone', wave: 'square', notes: [] };
	for (const [key, , , , , def] of PARAMS) DEFAULT_LAYER[key] = def;
	const DEFAULT_SFX = { version: 1, name: 'se_new', seed: 1, importance: 'medium', preGap: 0, peak: PEAK.def, loop: false, layers: [] };
	// ループする効果音（loop: true。ホラーのドローンなど）：最後の LOOP_FADE_MS を頭に重ねてつなぎ目をなくす。直前の間は 0
	const LOOP_FADE_MS = 500;

	// ------------------------------------------------------------ 重要度（メリハリ）spec_detail §13。値は仮説（研究の観察チェック表の結果で直す）
	// 鳴る回数が多い出来事ほど小さく短く、まれな出来事ほど大きく長く厚く。
	//   length：長さの範囲 ms（直前の間を除く）  layers：層の数の範囲  bass：低音の強さ 0〜1（0＝なし）
	//   tail：余韻（消える長さ・やまびこ）の範囲 ms  preGap：直前の間の範囲 ms と既定値  peak：最大音量（この値にそろえる）  slow：スロー版も書き出す
	const IMPORTANCE = {
		small: { label: '小', examples: 'カーソル・文字送り・足音・階段', length: [20, 80], layers: [1, 1], bass: 0, bassLabel: 'なし', tail: [0, 0], tailLabel: 'なし', preGap: [0, 0], preGapDef: 0, peak: 0.35, slow: false },
		medium: { label: '中', examples: '決定・通常攻撃・被ダメージ・呪文の詠唱・ミス', length: [80, 300], layers: [1, 2], bass: 0.25, bassLabel: '少し', tail: [0, 100], tailLabel: '短い', preGap: [0, 0], preGapDef: 0, peak: 0.55, slow: false },
		large: { label: '大', examples: '会心・痛恨・強い呪文の効果・アイテム入手', length: [300, 1000], layers: [2, 3], bass: 0.6, bassLabel: 'あり', tail: [100, 400], tailLabel: 'あり', preGap: [30, 80], preGapDef: 50, peak: 0.75, slow: false },
		huge: { label: '特大', examples: 'ボス撃破・全滅', length: [1000, 3000], layers: [3, 3], bass: 1, bassLabel: '強い', tail: [400, 1500], tailLabel: '長い＋スロー版', preGap: [60, 120], preGapDef: 90, peak: 0.9, slow: true },
	};

	// ------------------------------------------------------------ 道具
	function num(v, def) { const n = Number(v); return Number.isFinite(n) ? n : def; }
	function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
	function ms2s(ms) { return Math.round(SR * ms / 1000); }

	// 「880:60, 1320:110」または [[880, 60], [1320, 110]] → [[高さ Hz, 長さ ms], ...]
	function parseNotes(v) {
		let list = v;
		if (typeof v === 'string') {
			list = v.split(/[,、\s]+/).filter(Boolean).map((s) => {
				const m = s.match(/^([0-9.]+)[:：]([0-9.]+)$/);
				if (!m) throw new Error('音の並びの書き方がちがいます：' + s + '（例 880:60, 1320:110）');
				return [Number(m[1]), Number(m[2])];
			});
		}
		if (!Array.isArray(list)) return [];
		return list.filter((x) => Array.isArray(x) && x.length >= 2)
			.slice(0, MAX_NOTES)
			.map(([f, ms]) => [clamp(num(f, 440), 20, 12000), clamp(num(ms, 60), 5, 2000)]);
	}

	// ------------------------------------------------------------ 読み込み・まちがいの確認
	function normalizeLayer(l) {
		l = l || {};
		const o = { type: LAYER_TYPES[l.type] ? l.type : 'tone', wave: SOURCES[l.wave] ? l.wave : 'square' };
		for (const [key, , , min, max, def] of PARAMS) o[key] = clamp(num(l[key], def), min, max);
		o.bits = Math.round(o.bits);
		o.notes = o.type === 'seq' ? parseNotes(l.notes) : [];
		return o;
	}

	// 足りない項目に既定値を入れ、範囲外を丸めた新しいデータを返す（古い形はここで新しい形に変える）
	function normalize(data) {
		if (isLegacy(data)) data = fromLegacy(data);
		data = data || {};
		const layers = (Array.isArray(data.layers) ? data.layers : []).slice(0, MAX_LAYERS).map(normalizeLayer);
		if (!layers.length) layers.push(normalizeLayer({}));
		const importance = IMPORTANCES.includes(data.importance) ? data.importance : DEFAULT_SFX.importance;
		const imp = IMPORTANCE[importance];
		const inst = normalizeInst(data.inst, importance);  // 無ければ項目ごと付けない（前と同じデータ）
		return {
			version: 1,
			name: typeof data.name === 'string' && data.name ? data.name : DEFAULT_SFX.name,
			seed: Math.floor(num(data.seed, DEFAULT_SFX.seed)) >>> 0,
			importance,
			// 直前の間・最大音量は、書いていなければ重要度の既定値（最大音量は効果音ごとに正規化せず重要度の目安にそろえる）
			preGap: data.loop === true ? 0 : clamp(num(data.preGap, imp.preGapDef), 0, MAX_PRE_GAP),
			peak: clamp(num(data.peak, imp.peak), PEAK.min, PEAK.max),
			loop: data.loop === true,
			layers,
			...(inst ? { inst } : {}),
		};
	}

	// まちがいの一覧（空なら OK）
	function validate(data) {
		const e = [];
		if (!data || typeof data !== 'object') return ['効果音データがありません'];
		if (isLegacy(data)) return [];
		if (!Array.isArray(data.layers) || !data.layers.length) e.push('層（layers）が1つもありません');
		else {
			if (data.layers.length > MAX_LAYERS) e.push(`層は ${MAX_LAYERS} つまでです（${data.layers.length} つ）`);
			data.layers.forEach((l, i) => {
				const n = `層${i + 1}`;
				if (!l || typeof l !== 'object') { e.push(n + 'がありません'); return; }
				if (l.type !== undefined && !LAYER_TYPES[l.type]) e.push(`${n}：種類 ${l.type} はありません`);
				if (l.wave !== undefined && !SOURCES[l.wave]) e.push(`${n}：音のもと ${l.wave} はありません`);
				if (l.type === 'seq') {
					try { if (!parseNotes(l.notes).length) e.push(n + '：音の並びが空です'); }
					catch (err) { e.push(`${n}：${err.message}`); }
				}
				for (const [key, , label] of PARAMS) {
					if (l[key] !== undefined && !Number.isFinite(Number(l[key]))) e.push(`${n}：${label}（${key}）が数値ではありません`);
				}
			});
		}
		if (data.inst !== undefined) {  // 楽器の1音の層（04b_06）
			const v = data.inst;
			if (!v || typeof v !== 'object') e.push('楽器の層（inst）がオブジェクトではありません');
			else {
				if (v.instrument !== undefined && !isInstId(v.instrument)) e.push('楽器の層：楽器 ' + v.instrument + ' はありません（ドラムキットは使えません）');
				if (v.scale !== undefined && !INST_SCALES[v.scale]) e.push('楽器の層：音階 ' + v.scale + ' はありません（major / minor）');
				for (const key of INST_PARAMS.map((x) => x[0]).concat(['note'])) {
					if (v[key] !== undefined && !Number.isFinite(Number(v[key]))) e.push(`楽器の層：${key} が数値ではありません`);
				}
			}
		}
		if (data.loop !== undefined && typeof data.loop !== 'boolean') e.push('loop は true か false です');
		if (data.importance !== undefined && !IMPORTANCES.includes(data.importance)) e.push('重要度 ' + data.importance + ' はありません（' + IMPORTANCES.join(' / ') + '）');
		for (const key of ['seed', 'preGap', 'peak']) {
			if (data[key] !== undefined && !Number.isFinite(Number(data[key]))) e.push(key + ' が数値ではありません');
		}
		return e;
	}

	// ------------------------------------------------------------ 古い形（音の並び）  { file, wave, notes, volume, slide, noise }
	function isLegacy(d) { return !!d && typeof d === 'object' && !Array.isArray(d.layers) && d.notes !== undefined; }

	function fromLegacy(se) {
		const notes = parseNotes(se.notes);
		if (!notes.length) notes.push([440, 60]);
		const noise = clamp(num(se.noise, 0), 0, 1);
		const avgMs = notes.reduce((s, n) => s + n[1], 0) / notes.length;
		const ratio = num(se.slide, 1);
		const slide = ratio > 0 && ratio !== 1 ? clamp(Math.log2(ratio) / (avgMs / 1000), -8, 8) : 0;
		const base = { type: 'seq', slide, attack: NOTE_ATTACK_MS };
		const wave = se.wave === 'sine2' || !SOURCES[se.wave] ? 'sine' : se.wave;
		const layers = [Object.assign({}, base, { wave, notes, volume: 1 - noise })];
		if (se.wave === 'sine2' || !SOURCES[se.wave]) layers.push(Object.assign({}, base, { wave: 'sine', notes: notes.map(([f, ms]) => [f * 2, ms]), volume: 0.3 * (1 - noise) }));
		if (noise > 0) layers.push(Object.assign({}, base, { wave: 'noise', notes, volume: noise }));
		return { version: 1, name: se.file || 'se_new', seed: 777, importance: 'medium', preGap: 0, peak: clamp(num(se.volume, 0.5), PEAK.min, PEAK.max), layers };
	}

	// ------------------------------------------------------------ 楽器の1音の層（04b_06）
	// data.inst（省略できる。無ければ前と同じ音）：楽器（Instruments の楽器 ID。ドラムキットは不可）の1音を、ほかの層に重ねる。
	//   高さ：曲の調 key（0＝ド～11）・scale（major / minor）・degree（1～7 度）・octave（5 で ド5＝MIDI 72 の段）。note（MIDI）を書けばそちらを使う
	//   count：重ねる音の数 1～3（もと → 5度 → 3度）。書かなければ重要度で決まる（INST_COUNT。大きいほど多い）
	//   len（音を伸ばす ms）・vel（強さ）・volume（ほかの層との量の比）・delay（開始の遅れ ms）・stagger（音ごとにずらす ms）
	// 層の数の上限（MAX_LAYERS）には数えない
	const INST_SCALES = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10] };
	const INST_COUNT = { small: 1, medium: 1, large: 2, huge: 3 };
	const INST_STACK = [0, 4, 2];  // もとの度数から何度上を重ねるか（音階の段の数）：1度・5度・3度
	const INST_TAIL_SEC = 4;       // 余韻の上限（秒）
	// [項目, 最小, 最大, 既定, 整数にする]
	const INST_PARAMS = [['key', 0, 11, 0, true], ['degree', 1, 7, 1, true], ['octave', 2, 7, 5, true], ['count', 1, 3, null, true],
		['len', 20, 3000, 300, false], ['vel', 0.05, 1, 0.8, false], ['volume', 0, 1, 0.6, false], ['delay', 0, 2000, 0, false], ['stagger', 0, 500, 0, false]];
	const INST_DEFAULT_ID = 'tubularbell';
	function isInstId(id) { const def = Instruments.getInstrument(id); return !!def && def.category !== 'drum'; }
	function instIds() { return Instruments.INSTRUMENTS.filter((d) => d.category !== 'drum').map((d) => d.id); }

	function normalizeInst(v, importance) {
		if (!v || typeof v !== 'object') return null;
		const o = { instrument: isInstId(v.instrument) ? v.instrument : INST_DEFAULT_ID, scale: INST_SCALES[v.scale] ? v.scale : 'major' };
		for (const [key, min, max, def, int] of INST_PARAMS) {
			const x = clamp(num(v[key], def === null ? INST_COUNT[importance] : def), min, max);
			o[key] = int ? Math.round(x) : x;
		}
		if (v.note !== undefined && Number.isFinite(Number(v.note))) o.note = clamp(Math.round(Number(v.note)), 24, 108);
		return o;
	}

	// 鳴らす MIDI の並び（count 個）
	function instMidis(o) {
		const sc = INST_SCALES[o.scale];
		return INST_STACK.slice(0, o.count).map((step) => {
			if (o.note !== undefined) return o.note + sc[step];  // note をもと（1度）にした音階
			const k = o.degree - 1 + step;
			return 12 * (o.octave + 1) + o.key + sc[k % 7] + 12 * Math.floor(k / 7);
		});
	}

	// 楽器の層を描く（モノラル。最後の無音は切る）
	function renderInst(o) {
		const dur = ms2s(o.len), st = ms2s(o.delay), sg = ms2s(o.stagger);
		const midis = instMidis(o);
		const N = st + sg * (midis.length - 1) + dur + SR * INST_TAIL_SEC;
		const L = new Float32Array(N), R = new Float32Array(N);
		const out = { L, R, gain: o.volume, pan: 0 };
		midis.forEach((m, k) => Instruments.renderNote(out, st + k * sg, dur, m, o.vel, o.instrument, null));
		let end = N;
		while (end > 0 && Math.abs(L[end - 1]) < 1e-5) end--;
		return L.subarray(0, Math.max(1, end));
	}

	// ------------------------------------------------------------ 書き出し
	// 層を1つ描く（モノラル）。乱数（ノイズ）はシードと層の番号で決まる
	// 層の時間の割り付け（サンプル数）。total がその層の長さ（開始の遅れ・やまびこ・フィルターの余韻を含む）
	function layerPlan(l) {
		const atkS = Math.max(ms2s(MIN_ATTACK_MS), ms2s(l.attack));
		const susS = ms2s(l.sustain);
		const decS = Math.max(ms2s(MIN_DECAY_MS), ms2s(l.decay));
		const maxS = SR * MAX_LAYER_SEC;
		let segs = l.type === 'seq' ? l.notes.map(([f, ms]) => ({ f, len: ms2s(ms) })) : [{ f: l.freq, len: atkS + susS + decS }];
		let body = 0;
		segs = segs.filter((s) => { if (body >= maxS) return false; s.len = Math.min(s.len, maxS - body); body += s.len; return s.len > 0; });
		const echoD = ms2s(l.echoDelay);
		const echoOn = echoD > 0 && l.echoAmount > 0;
		const echoN = echoOn ? Math.min(12, Math.ceil(Math.log(0.001) / Math.log(l.echoAmount))) : 0;
		const filters = l.lpf > 0 || l.hpf > 0 || l.phaserOffset > 0 || l.phaserSweep !== 0;
		const start = ms2s(l.delay);
		const tail = filters ? ms2s(FILTER_TAIL_MS) : 0;
		return { atkS, susS, decS, segs, body, echoD, echoOn, echoN, filters, start, total: start + body + echoN * echoD + tail };
	}

	// 効果音の音の部分の長さ（ms。直前の間を除く）。render と同じ数え方
	function soundMs(data) {
		const d = normalize(data);
		const N = Math.max(1, ...d.layers.map((l) => layerPlan(l).total), d.inst ? renderInst(d.inst).length : 0);
		return (d.loop ? N - loopFadeS(N) : N) / SR * 1000;
	}

	function renderLayer(l, seed, index) {
		const rng = makeRng(hash(seed, 'sfx-layer', index));
		const seq = l.type === 'seq';
		const { atkS, susS, decS, segs, body, echoD, echoOn, filters, start, total } = layerPlan(l);
		const out = new Float32Array(total);

		const lpf = makeSvf(), hpf = makeSvf(), metal = l.wave === 'metal' ? makeMetal(METAL_FREQS) : null;
		const phBuf = new Float32Array(1024);
		const noteAtk = Math.max(ms2s(NOTE_ATTACK_MS), ms2s(l.attack));
		const repS = l.repeat / 1000, jumpS = l.jumpTime / 1000;
		const vibK = l.vibDepth / 12;
		const gain = SOURCE_GAIN[l.wave] * l.volume;
		let ph = 0, noiseIdx = -1, noiseVal = 0, pos = start, n = 0;

		const sample = (v, tg) => {
			if (l.lpf > 0) v = lpf.step(v, l.lpf * Math.pow(2, l.lpfSweep * tg), l.lpfReso).lp;
			if (l.hpf > 0) v = hpf.step(v, l.hpf * Math.pow(2, l.hpfSweep * tg), 0.3).hp;
			if (l.phaserOffset > 0 || l.phaserSweep !== 0) {
				const off = clamp(Math.round((l.phaserOffset + l.phaserSweep * tg) * SR / 1000), 1, 1023);
				phBuf[n & 1023] = v;
				v -= phBuf[(n - off + 1024) & 1023];
			}
			if (l.bits < 16) { const q = Math.pow(2, l.bits - 1); v = Math.round(v * q) / q; }
			n++;
			return v;
		};

		for (const s of segs) {
			for (let i = 0; i < s.len; i++, pos++) {
				const tg = (pos - start) / SR;
				// 音量の変化
				let e;
				if (seq) e = (1 - i / s.len) * Math.min(1, (i + 1) / noteAtk);
				else if (i < atkS) e = (i + 1) / atkS;
				else if (i < atkS + susS) e = 1 + l.punch * 2 * (1 - (i - atkS) / susS);
				else e = 1 - (i - atkS - susS) / decS;
				// 音の高さ（くり返しのたびに最初から）
				const tp = seq ? i / SR : (repS > 0 ? tg % repS : tg);
				let f = s.f * Math.pow(2, l.slide * tp + 0.5 * l.deltaSlide * tp * tp);
				if (jumpS > 0 && tp >= jumpS) f *= l.jumpAmount;
				if (vibK > 0 && l.vibSpeed > 0) f *= Math.pow(2, vibK * Math.sin(2 * Math.PI * l.vibSpeed * tg));
				f = clamp(f, 20, SR * 0.45);
				const dt = f / SR;
				// 音のもと
				let v;
				switch (l.wave) {
					case 'square': v = oscPulse(ph, dt, clamp(l.duty + l.dutySweep * tg, 0.05, 0.95)); break;
					case 'saw': v = oscSaw(ph, dt); break;
					case 'triangle': v = 4 * Math.abs(ph - 0.5) - 1; break;
					case 'sine': v = Math.sin(2 * Math.PI * ph); break;
					case 'noise': {
						const k = Math.floor(ph * 32);
						if (k !== noiseIdx) { noiseIdx = k; noiseVal = rng() * 2 - 1; }
						v = noiseVal; break;
					}
					case 'metal': v = metal(f / METAL_FREQS[0]); break;
					default: v = 0;
				}
				ph += dt; if (ph >= 1) ph -= 1;
				out[pos] = sample(v * e * gain, tg);
			}
		}
		// フィルターの余韻（入力は無音）
		for (; pos < start + body + (filters ? ms2s(FILTER_TAIL_MS) : 0) && pos < out.length; pos++) out[pos] = sample(0, (pos - start) / SR);
		// やまびこ（くり返し小さくなる）
		if (echoOn) for (let i = start + echoD; i < out.length; i++) out[i] += l.echoAmount * out[i - echoD];
		return out;
	}

	// 効果音データ → { left, right, sampleRate }。頭に直前の間（preGap）の無音を入れ、最大音量を data.peak にそろえる
	function render(data) {
		const d = normalize(data);
		const bufs = d.layers.map((l, i) => renderLayer(l, d.seed, i));
		if (d.inst) bufs.push(renderInst(d.inst));  // 楽器の1音の層（04b_06）
		const N = Math.max(1, ...bufs.map((b) => b.length));
		const mix = new Float32Array(N);
		for (const b of bufs) for (let i = 0; i < b.length; i++) mix[i] += b[i];
		const body = d.loop ? toLoop(mix) : mix;
		if (!d.loop) {
			const fade = Math.min(N, ms2s(END_FADE_MS));
			for (let i = 0; i < fade; i++) mix[N - fade + i] *= 1 - (i + 1) / fade;
		}
		const M = body.length;
		let mx = 0;
		for (let i = 0; i < M; i++) mx = Math.max(mx, Math.abs(body[i]));
		const g = mx > 0 ? d.peak / mx : 0;
		const pre = ms2s(d.preGap);
		const out = new Float32Array(pre + M);
		for (let i = 0; i < M; i++) out[pre + i] = body[i] * g;
		return { left: out, right: out, sampleRate: SR };
	}

	// ループ：長さ N の音の最後の W サンプルを頭に重ねる（頭は 0→1、重ねる側は 1→0）。長さは N - W。
	// out の最後 x[M-1] の次が out[0]≒x[M] になるので、つなぎ目はもとの音の隣どうしと同じ
	function loopFadeS(N) { return Math.min(ms2s(LOOP_FADE_MS), Math.floor(N / 3)); }
	function toLoop(x) {
		const N = x.length, W = loopFadeS(N), M = N - W;
		const out = x.slice(0, M);
		for (let i = 0; i < W; i++) { const t = i / W; out[i] = x[i] * t + x[M + i] * (1 - t); }
		return out;
	}

	// ------------------------------------------------------------ スロー版  spec_detail §13
	// 音の部分を rate 倍の速さで鳴らし（高さも下がる）、長めの余韻（暗めのやまびこの重なり）を足す。
	// 直前の間はそのままの長さ。最大音量は効果音の peak にそろえ、最後は無音へ向かわせる
	const SLOW_RATE = { min: 0.5, max: 0.8, def: 0.6 };
	const SLOW_TAIL_MS = 1500;                // 足す余韻の長さ
	const SLOW_COMBS = [97, 131, 173, 211];  // 余韻のやまびこの遅れ（ms）
	const SLOW_FEEDBACK = 0.55, SLOW_WET = 0.4, SLOW_DAMP = 0.35;
	function renderSlow(data, rate) {
		const d = normalize(data);
		const k = clamp(num(rate, SLOW_RATE.def), SLOW_RATE.min, SLOW_RATE.max);
		const src = render(d).left;
		const pre = ms2s(d.preGap);
		const body = src.subarray(pre);
		// 遅く読む（線形補間）
		const slowN = Math.max(1, Math.floor((body.length - 1) / k) + 1);
		const N = slowN + ms2s(SLOW_TAIL_MS);
		const dry = new Float32Array(N);
		for (let i = 0; i < slowN; i++) {
			const x = i * k, j = Math.floor(x), t = x - j;
			dry[i] = body[j] * (1 - t) + (j + 1 < body.length ? body[j + 1] : 0) * t;
		}
		// 余韻：高い音を少し削りながらくり返すやまびこを並べる
		const mix = new Float32Array(N);
		for (const ms of SLOW_COMBS) {
			const D = ms2s(ms), buf = new Float32Array(D);
			let lp = 0;
			for (let i = 0; i < N; i++) {
				const y = buf[i % D];
				lp += (1 - SLOW_DAMP) * (y - lp);
				buf[i % D] = dry[i] + lp * SLOW_FEEDBACK;
				mix[i] += y * SLOW_WET / SLOW_COMBS.length;
			}
		}
		for (let i = 0; i < N; i++) mix[i] += dry[i];
		// 余韻の後ろ半分で無音へ（曲線で小さく）
		const fadeS = Math.floor((N - slowN) / 2);
		for (let i = 0; i < fadeS; i++) { const g = 1 - (i + 1) / fadeS; mix[N - fadeS + i] *= g * g; }
		let mx = 0;
		for (let i = 0; i < N; i++) mx = Math.max(mx, Math.abs(mix[i]));
		const g = mx > 0 ? d.peak / mx : 0;
		const out = new Float32Array(pre + N);
		for (let i = 0; i < N; i++) out[pre + i] = mix[i] * g;
		return { left: out, right: out, sampleRate: SR };
	}

	// 書き出すファイルの一覧：[{ file, slow, render() }]。重要度「特大」は <名前>_slow.wav（スロー版）も。CLI・画面で同じものを使う
	function exportFiles(data, rate) {
		const d = normalize(data);
		const list = [{ file: d.name + '.wav', slow: false, render: () => render(d) }];
		if (IMPORTANCE[d.importance].slow && !d.loop) list.push({ file: d.name + '_slow.wav', slow: true, render: () => renderSlow(d, rate) });
		return list;
	}

	// ------------------------------------------------------------ おまかせ生成  spec_detail §13
	// 種類ごとに、シードからその種類らしい層を作る。考え方は sfxr を参考にした（コードは別に書いた）。
	// 作り方：① 重要度の範囲から長さ T・層の数・直前の間・余韻を決める → ② 種類の作り方（build）で中心の層を T に合わせて作る
	//        → ③ 層が足りなければ低音・重ねの層・頭のノイズを足す → ④ 余韻を足す → ⑤ 長さが T になるよう時間を伸び縮みさせる
	function makeR(seed) {
		const rng = makeRng(seed);
		return {
			f: (a, b) => a + (b - a) * rng(),
			i: (a, b) => a + Math.floor(rng() * (b - a + 1)) % (b - a + 1),
			pick: (arr) => arr[Math.floor(rng() * arr.length) % arr.length],
			chance: (p) => rng() < p,
		};
	}
	// T ms の間に o オクターブ動く → 1秒あたりのオクターブ
	function oct(o, ms) { return o / Math.max(0.001, ms / 1000); }

	// build(r, T) は層の配列を返す。bass: 真なら低音の層を足さない（すでに低い）
	const KINDS = {
		jump: { label: 'ジャンプ', importance: 'medium', build: (r, T) => [
			{ wave: 'square', duty: r.f(0.25, 0.5), dutySweep: oct(r.f(-0.2, 0.2), T), freq: r.f(250, 400), slide: oct(r.f(0.7, 1.2), T), sustain: 0.3 * T, decay: 0.7 * T }] },
		coin: { label: 'コイン・取得', importance: 'medium', build: (r, T) => [
			{ wave: 'square', duty: r.pick([0.25, 0.5]), freq: r.f(800, 1300), jumpAmount: r.pick([1.25, 1.335, 1.5]), jumpTime: r.f(0.25, 0.4) * T, sustain: 0.35 * T, punch: r.f(0.3, 0.6), decay: 0.65 * T }] },
		shot: { label: 'ショット', importance: 'medium', build: (r, T) => [
			{ wave: r.pick(['square', 'saw']), duty: r.f(0.2, 0.5), dutySweep: oct(r.f(0.1, 0.3), T), freq: r.f(900, 2000), slide: oct(-r.f(1.5, 3), T), sustain: 0.15 * T, punch: r.f(0, 0.4), decay: 0.85 * T, hpf: r.chance(0.5) ? r.f(100, 400) : 0 }] },
		explosion: { label: '爆発', importance: 'large', bass: true, build: (r, T) => [
			{ wave: 'noise', freq: r.f(300, 900), slide: oct(-r.f(0.8, 1.6), T), punch: r.f(0.5, 0.8), sustain: 0.15 * T, decay: 0.85 * T, lpf: r.f(2500, 6000), lpfSweep: oct(-r.f(0.5, 1.5), T) },
			{ wave: 'sine', freq: r.f(45, 80), slide: oct(-r.f(0.3, 0.8), T), sustain: 0.2 * T, decay: 0.8 * T, volume: r.f(0.6, 0.9) }] },
		powerup: { label: 'パワーアップ', importance: 'large', build: (r, T) => {
			const k = r.i(3, 6);
			return [{ wave: r.pick(['square', 'triangle']), duty: r.f(0.3, 0.5), freq: r.f(300, 600), slide: oct(r.f(1, 2), T / k), repeat: T / k, sustain: 0.6 * T, decay: 0.4 * T, vibDepth: r.chance(0.5) ? r.f(0.1, 0.4) : 0, vibSpeed: r.f(6, 12) }];
		} },
		hurt: { label: 'ダメージ', importance: 'medium', build: (r, T) => [
			{ wave: r.pick(['square', 'saw']), duty: r.f(0.3, 0.5), freq: r.f(200, 450), slide: oct(-r.f(0.8, 1.5), T), punch: r.f(0.3, 0.6), sustain: 0.15 * T, decay: 0.85 * T, lpf: r.f(2000, 5000) },
			{ wave: 'noise', freq: r.f(800, 2000), sustain: 0.05 * T, decay: 0.4 * T, volume: r.f(0.3, 0.6) }] },
		select: { label: '選択', importance: 'small', build: (r, T) => [
			{ wave: r.pick(['square', 'triangle']), duty: r.f(0.25, 0.5), freq: r.f(600, 1500), sustain: 0.3 * T, decay: 0.7 * T }] },
		decide: { label: '決定', importance: 'medium', build: (r, T) => {
			const f0 = r.f(600, 1000);
			return [{ type: 'seq', wave: 'square', duty: r.pick([0.25, 0.5]), notes: [[f0, 0.4 * T], [f0 * r.pick([1.335, 1.5, 2]), 0.6 * T]] }];
		} },
		cancel: { label: 'キャンセル', importance: 'small', build: (r, T) => {
			const f0 = r.f(500, 900);
			return [{ type: 'seq', wave: r.pick(['square', 'triangle']), duty: 0.5, notes: [[f0, 0.45 * T], [f0 / r.pick([1.335, 1.5]), 0.55 * T]] }];
		} },
		error: { label: 'エラー', importance: 'medium', build: (r, T) => {
			const f0 = r.f(140, 240);
			return [{ type: 'seq', wave: 'square', duty: r.f(0.3, 0.5), notes: [[f0, 0.45 * T], [f0, 0.55 * T]], lpf: r.f(1500, 3000) }];
		} },
		slash: { label: '斬撃', importance: 'medium', build: (r, T) => [
			{ wave: 'noise', freq: r.f(2000, 5000), punch: r.f(0.3, 0.7), sustain: 0.1 * T, decay: 0.9 * T, hpf: r.f(600, 1500), hpfSweep: oct(r.f(1, 2), T), lpf: r.f(6000, 10000) },
			{ wave: 'square', duty: 0.5, freq: r.f(1500, 2500), slide: oct(-r.f(1, 2), T), sustain: 0.05 * T, decay: 0.4 * T, volume: r.f(0.2, 0.4) }] },
		heartbeat: { label: '心拍', importance: 'medium', bass: true, build: (r, T) => {
			const f0 = r.f(45, 70);
			return [{ type: 'seq', wave: 'sine', notes: [[f0, 0.35 * T], [f0 * 0.95, 0.65 * T]], lpf: r.f(200, 400) }];
		} },
		footstep: { label: '足音', importance: 'small', build: (r, T) => [
			{ wave: 'noise', freq: r.f(300, 900), punch: r.f(0.4, 0.8), sustain: 0.05 * T, decay: 0.95 * T, lpf: r.f(700, 2000) }] },
		creak: { label: 'きしみ', importance: 'large', build: (r, T) => [
			{ wave: 'saw', freq: r.f(80, 160), slide: oct(r.f(-0.3, 0.3), T), vibDepth: r.f(1, 3), vibSpeed: r.f(5, 12), attack: 0.2 * T, sustain: 0.5 * T, decay: 0.3 * T, lpf: r.f(600, 1200), lpfReso: r.f(0.7, 0.9) }] },
		wind: { label: '風', importance: 'large', build: (r, T) => [
			{ wave: 'noise', freq: r.f(1000, 3000), vibDepth: r.f(2, 6), vibSpeed: r.f(0.5, 2), attack: 0.4 * T, sustain: 0.2 * T, decay: 0.4 * T, lpf: r.f(400, 1500), lpfReso: r.f(0.5, 0.8), lpfSweep: oct(r.f(-1, 1), T) }] },
		chain: { label: '連鎖', importance: 'medium', build: (r, T) => [
			{ wave: r.pick(['sine', 'triangle']), freq: r.f(500, 900), jumpAmount: r.pick([1.25, 1.335, 1.5]), jumpTime: 0.25 * T, punch: 0.5, sustain: 0.3 * T, decay: 0.7 * T }] },
	};

	// 時間を k 倍にする（高さ・フィルターなどの動きの合計は変えない）
	const TIME_KEYS = ['attack', 'sustain', 'decay', 'delay', 'echoDelay', 'repeat', 'jumpTime'];
	const RATE_KEYS = ['slide', 'lpfSweep', 'hpfSweep', 'dutySweep', 'phaserSweep'];
	function scaleTime(layers, k) {
		for (const l of layers) {
			for (const key of TIME_KEYS) if (l[key]) l[key] *= k;
			for (const key of RATE_KEYS) if (l[key]) l[key] /= k;
			if (l.deltaSlide) l.deltaSlide /= k * k;
			if (l.notes) l.notes = l.notes.map(([f, ms]) => [f, ms * k]);
		}
	}

	// 長さ（直前の間を除く）が targetMs に近くなるよう時間を伸び縮みさせる。層は normalize 済みのものに置き換わる
	function fitLength(data, targetMs) {
		for (let n = 0; n < 8; n++) {
			data.layers = normalize(data).layers;
			const cur = soundMs(data);
			if (Math.abs(cur - targetMs) <= targetMs * 0.02) break;
			scaleTime(data.layers, targetMs / cur);
		}
		data.layers = normalize(data).layers;
		return data;
	}

	function round3(v) { return Math.round(v * 1000) / 1000; }
	function tidy(layers) {
		return layers.map((l) => {
			const o = { type: l.type, wave: l.wave };
			for (const [key, , , , , def] of PARAMS) if (l[key] !== def) o[key] = round3(l[key]);
			if (l.type === 'seq') o.notes = l.notes.map(([f, ms]) => [round3(f), round3(ms)]);
			return o;
		});
	}

	// kind：KINDS の種類。importance を省くと種類ごとの既定。同じ種類・シード・重要度なら同じデータ
	function generate(kind, seed, importance) {
		const K = KINDS[kind];
		if (!K) throw new Error('効果音の種類がちがいます：' + kind + '（' + Object.keys(KINDS).join(', ') + '）');
		const imp = IMPORTANCES.includes(importance) ? importance : K.importance;
		const I = IMPORTANCE[imp];
		seed = Math.floor(num(seed, 1)) >>> 0;
		const r = makeR(hash(seed, 'sfx-gen', kind, imp));
		const T = I.length[0] + (I.length[1] - I.length[0]) * r.f(0.15, 0.85);
		const nLayers = r.i(I.layers[0], I.layers[1]);
		const layers = K.build(r, T).slice(0, nLayers);
		const main = layers[0];
		// 足りない層：低音（重要度に低音があり、種類がまだ低くないとき）→ 1オクターブ上の重ね → 頭のノイズ
		const fillers = [];
		if (!K.bass && I.bass > 0) fillers.push({ wave: 'sine', freq: r.f(45, 90), slide: oct(-r.f(0.2, 0.6), T), punch: 0.3, sustain: 0.25 * T, decay: 0.75 * T, volume: I.bass * r.f(0.6, 0.9) });
		const up = Object.assign({}, main, { wave: { square: 'triangle', saw: 'square', triangle: 'square', sine: 'triangle', noise: 'noise', metal: 'metal' }[main.wave], volume: r.f(0.2, 0.35), delay: r.f(0, 0.05) * T });
		if (up.notes) up.notes = up.notes.map(([f, ms]) => [f * 2, ms]); else up.freq = (up.freq || 440) * 2;
		fillers.push(up, { wave: 'noise', freq: r.f(2000, 6000), sustain: 0.02 * T, decay: 0.15 * T, hpf: 1500, volume: 0.3 });
		while (layers.length < nLayers) layers.push(fillers.shift());
		return finish('se_' + kind, seed, imp, layers, T, r);
	}

	// 仕上げ：1つ目の層に余韻（消える長さ。大・特大はやまびこも）を足し、直前の間を決め、長さを T にそろえる
	function finish(name, seed, imp, layers, T, r, echo) {
		const I = IMPORTANCE[imp], main = layers[0];
		const tail = I.tail[0] + (I.tail[1] - I.tail[0]) * r.f(0, 1);
		if (tail > 0 && main.type !== 'seq') main.decay = (main.decay || 0) + tail;
		if (tail > 0 && echo !== false && (imp === 'large' || imp === 'huge')) { main.echoDelay = clamp(tail / 3, 40, 250); main.echoAmount = r.f(0.15, 0.3); }
		const data = {
			version: 1, name, seed, importance: imp,
			preGap: Math.round(I.preGap[0] + (I.preGap[1] - I.preGap[0]) * r.f(0, 1)),
			layers,
		};
		fitLength(data, T);
		data.layers = tidy(data.layers);
		return data;
	}

	// ------------------------------------------------------------ セット生成（対になる音）  spec_detail §13
	// 同じシードから、対になる音をまとめて作る。対になる音は音量だけでなく素材（音のもと・高さ・フィルター・層）から変える。
	// material(r)：セットで共通の素材（同じシードなら同じ）。items：中身。build(r, T, m) は層の配列（1つ目が余韻を足す中心の層）
	// echo: false の中身は、やまびこを足さない（RMS が下がりすぎないように）
	const SETS = {
		hit: {
			label: '打撃',
			material: (r) => ({ knock: r.f(110, 180), noise: r.f(600, 1400), lpf: r.f(2500, 5000), wave: r.pick(['square', 'triangle']), metal: r.f(1800, 3200), jump: r.pick([1.5, 2]) }),
			items: [
				{ id: 'normal', label: '通常攻撃', importance: 'medium', build: (r, T, m) => [
					{ wave: 'noise', freq: m.noise, punch: 0.9, sustain: 0.05 * T, decay: 0.6 * T, lpf: m.lpf },
					{ wave: m.wave, duty: 0.5, freq: m.knock * 2, slide: oct(-1.5, T), punch: 0.8, sustain: 0.1 * T, decay: 0.7 * T, lpf: 2500, volume: 0.45 }] },
				// 会心：高い金属音＋上へ跳ねる音を足す
				{ id: 'critical', label: '会心', importance: 'large', echo: false, build: (r, T, m) => [
					{ wave: 'noise', freq: m.noise * 1.5, punch: 0.4, sustain: 0.1 * T, decay: 0.35 * T, lpf: m.lpf * 1.6 },
					{ wave: 'metal', freq: m.metal, punch: 0.3, sustain: 0.15 * T, decay: 0.5 * T, volume: 0.7 },
					{ wave: 'square', duty: 0.25, freq: m.knock * 4, jumpAmount: m.jump, jumpTime: 0.06 * T, slide: oct(0.3, T), sustain: 0.3 * T, decay: 0.3 * T, volume: 0.6 }] },
				// ミス：短い空振りのノイズ（低い音を削る周波数が上がっていく）
				{ id: 'miss', label: 'ミス', importance: 'small', build: (r, T) => [
					{ wave: 'noise', freq: r.f(3000, 6000), attack: 0.35 * T, sustain: 0.1 * T, decay: 0.55 * T, hpf: r.f(800, 1500), hpfSweep: oct(1.5, T), lpf: r.f(5000, 8000) }] },
			],
		},
		damage: {
			label: '被弾',
			material: (r) => ({ noise: r.f(1500, 3000), hi: r.f(700, 1100), lo: r.f(110, 170), wave: r.pick(['square', 'saw']) }),
			items: [
				// 敵へのダメージ：明るく鋭い（高いノイズ＋高い音）
				{ id: 'enemy', label: '敵へのダメージ', importance: 'medium', build: (r, T, m) => [
					{ wave: 'noise', freq: m.noise, punch: 0.8, sustain: 0.05 * T, decay: 0.5 * T, hpf: r.f(1200, 2000), lpf: 10000 },
					{ wave: 'square', duty: 0.25, freq: m.hi, slide: oct(-1, T), punch: 0.5, sustain: 0.1 * T, decay: 0.6 * T, volume: 0.6 }] },
				// 味方の被弾：低く鈍い（低い音＋高い音を削ったノイズ）
				{ id: 'ally', label: '味方の被弾', importance: 'medium', build: (r, T, m) => [
					{ wave: m.wave, duty: 0.5, freq: m.lo, slide: oct(-0.8, T), punch: 0.8, sustain: 0.1 * T, decay: 0.8 * T, lpf: r.f(600, 1000), volume: 0.7 },
					{ wave: 'noise', freq: r.f(300, 600), punch: 0.5, sustain: 0.05 * T, decay: 0.5 * T, lpf: r.f(500, 900), volume: 0.7 }] },
				// 痛恨：味方の被弾より低く、強い低音
				{ id: 'heavy', label: '痛恨', importance: 'large', echo: false, build: (r, T, m) => [
					{ wave: m.wave, duty: 0.5, freq: m.lo * 0.8, slide: oct(-1, T), punch: 0.5, sustain: 0.2 * T, decay: 0.8 * T, lpf: r.f(700, 1100) },
					{ wave: 'sine', freq: r.f(40, 60), slide: oct(-0.5, T), punch: 0.4, sustain: 0.45 * T, decay: 0.55 * T, volume: 1 },
					{ wave: 'noise', freq: r.f(400, 800), punch: 0.9, sustain: 0.05 * T, decay: 0.35 * T, lpf: r.f(800, 1500), volume: 0.8 }] },
			],
		},
		spell: {
			label: '呪文',
			material: (r) => ({ cast: r.f(350, 550), wave: r.pick(['square', 'sine']), root: r.f(500, 800) }),
			items: [
				// 詠唱：どの呪文も同じ短い上昇音（素材だけで作る）
				{ id: 'cast', label: '詠唱', importance: 'medium', build: (r, T, m) => [
					{ wave: 'triangle', freq: m.cast, slide: oct(1.2, T), vibDepth: 0.3, vibSpeed: 10, punch: 1, sustain: 0.1 * T, decay: 0.9 * T },
					{ wave: m.wave, duty: 0.35, freq: m.cast * 2, slide: oct(1.2, T), punch: 1, sustain: 0.1 * T, decay: 0.9 * T, volume: 0.25, delay: 0.05 * T }] },
				// 炎：低いノイズのゆらぎ
				{ id: 'fire', label: '炎', importance: 'large', build: (r, T) => [
					{ wave: 'noise', freq: r.f(250, 500), vibDepth: r.f(3, 6), vibSpeed: r.f(8, 15), attack: 0.1 * T, sustain: 0.5 * T, decay: 0.4 * T, lpf: r.f(1200, 2000), lpfReso: 0.4, lpfSweep: oct(-0.5, T) },
					{ wave: 'sine', freq: r.f(50, 80), vibDepth: 2, vibSpeed: r.f(5, 9), attack: 0.1 * T, sustain: 0.4 * T, decay: 0.5 * T, volume: 0.6 },
					{ wave: 'noise', freq: r.f(3000, 6000), vibDepth: 8, vibSpeed: r.f(20, 30), sustain: 0.4 * T, decay: 0.3 * T, hpf: 3000, volume: 0.25 }] },
				// 氷：高いベル＋きらめき（高い音の並び）
				{ id: 'ice', label: '氷', importance: 'large', build: (r, T, m) => {
					const ratios = [4, 5, 6, 4.5, 5.33, 6.75];
					const notes = [];
					for (let k = 0; k < 6; k++) notes.push([m.root * r.pick(ratios), 0.09 * T]);
					return [
						{ wave: 'sine', freq: m.root * 3, punch: 0.5, sustain: 0.05 * T, decay: 0.9 * T },
						{ type: 'seq', wave: 'triangle', notes, delay: 0.05 * T, volume: 0.5 },
						{ wave: 'metal', freq: m.root * 4, punch: 0.3, sustain: 0.02 * T, decay: 0.5 * T, volume: 0.3 }];
				} },
				// 雷：ノイズの打撃＋低音＋低いゴロゴロ
				{ id: 'thunder', label: '雷', importance: 'large', build: (r, T) => [
					{ wave: 'noise', freq: r.f(2000, 4000), punch: 1, sustain: 0.03 * T, decay: 0.6 * T, lpf: r.f(6000, 10000), lpfSweep: oct(-2, T) },
					{ wave: 'sine', freq: r.f(40, 55), slide: oct(-0.4, T), punch: 0.7, sustain: 0.2 * T, decay: 0.8 * T, volume: 1 },
					{ wave: 'noise', freq: r.f(150, 400), delay: 0.05 * T, sustain: 0.3 * T, decay: 0.6 * T, lpf: 600, bits: 6, volume: 0.6 }] },
				// 風：動くフィルターのノイズ
				{ id: 'wind', label: '風', importance: 'large', build: (r, T) => [
					{ wave: 'noise', freq: r.f(1500, 3000), attack: 0.3 * T, sustain: 0.3 * T, decay: 0.4 * T, lpf: r.f(500, 900), lpfReso: 0.75, lpfSweep: oct(r.f(1.5, 2.5), T) },
					{ wave: 'noise', freq: r.f(4000, 8000), attack: 0.4 * T, sustain: 0.2 * T, decay: 0.4 * T, hpf: r.f(2000, 3500), hpfSweep: oct(-1, T), volume: 0.35 }] },
				// 回復：上昇アルペジオ＋ベル
				{ id: 'heal', label: '回復', importance: 'large', echo: false, build: (r, T, m) => {
					const steps = [1, 1.26, 1.5, 2, 2.52, 3];
					return [
						{ type: 'seq', wave: 'triangle', notes: steps.map((k) => [m.root * k, 0.1 * T]) },
						{ wave: 'sine', freq: m.root * 4, delay: 0.5 * T, punch: 0.4, sustain: 0.05 * T, decay: 0.6 * T, volume: 0.6 }];
				} },
				// 補助：明るい短い上昇音（3回くり返す）
				{ id: 'buff', label: '補助', importance: 'large', len: [0.05, 0.3], build: (r, T, m) => [
					{ wave: 'square', duty: 0.25, freq: m.root * 0.8, slide: oct(1.5, T / 3), repeat: T / 3, sustain: 0.6 * T, decay: 0.4 * T },
					{ wave: 'triangle', freq: m.root * 1.6, slide: oct(1.5, T / 3), repeat: T / 3, sustain: 0.6 * T, decay: 0.4 * T, volume: 0.4 }] },
				// 失敗：しぼむ短い下降音
				{ id: 'fail', label: '失敗', importance: 'small', build: (r, T, m) => [
					{ wave: 'triangle', freq: m.cast * 0.7, slide: oct(-1.5, T), punch: 0.8, sustain: 0.15 * T, decay: 0.85 * T, lpf: 1500 }] },
			],
		},
		defeat: {
			label: '撃破',
			material: (r) => ({ noise: r.f(500, 1200), tone: r.f(300, 500), lpf: r.f(3000, 6000) }),
			items: [
				{ id: 'enemy', label: '雑魚の撃破', importance: 'medium', build: (r, T, m) => [
					{ wave: 'noise', freq: m.noise, punch: 0.9, sustain: 0.1 * T, decay: 0.8 * T, lpf: m.lpf, lpfSweep: oct(-1, T) },
					{ wave: 'square', duty: 0.5, freq: m.tone, slide: oct(-2, T), sustain: 0.2 * T, decay: 0.6 * T, volume: 0.5 }] },
				// ボス撃破：直前の間（重要度の既定）、強い打撃、強い低音、長い余韻
				{ id: 'boss', label: 'ボス撃破', importance: 'huge', build: (r, T, m) => [
					{ wave: 'noise', freq: m.noise * 0.7, punch: 1, sustain: 0.1 * T, decay: 0.9 * T, lpf: m.lpf, lpfSweep: oct(-1.5, T) },
					{ wave: 'sine', freq: r.f(38, 50), slide: oct(-0.6, T), punch: 0.8, sustain: 0.25 * T, decay: 0.75 * T, volume: 1 },
					{ wave: 'metal', freq: r.f(300, 600), punch: 0.6, sustain: 0.05 * T, decay: 0.8 * T, volume: 0.5 }] },
			],
		},
	};

	// setId：SETS のセット。中身の効果音データの配列を返す（名前は se_<セット>_<中身>）。同じセット・シードなら同じデータ
	function generateSet(setId, seed) {
		const S = SETS[setId];
		if (!S) throw new Error('セットがちがいます：' + setId + '（' + Object.keys(SETS).join(', ') + '）');
		seed = Math.floor(num(seed, 1)) >>> 0;
		const m = S.material(makeR(hash(seed, 'sfx-set', setId)));
		return S.items.map((it) => {
			const I = IMPORTANCE[it.importance];
			const r = makeR(hash(seed, 'sfx-set', setId, it.id));
			const [a, b] = it.len || [0.15, 0.85];
			const T = I.length[0] + (I.length[1] - I.length[0]) * r.f(a, b);
			return finish(`se_${setId}_${it.id}`, seed, it.importance, it.build(r, T, m), T, r, it.echo);
		});
	}

	// ------------------------------------------------------------ プリセット（ジャンル別）  spec_detail §13
	// PRESET_GROUPS：[{ id, genre, label, items: [{ id, label, data }] }]。data は効果音データ（name は se_<…>）。
	// 同じシードから作るので、毎回同じデータ。名前にゲームの固有名（呪文・モンスターなど）は使わない
	const PRESET_SEED = 101;
	const PRESET_GROUPS = [];

	// 層を作る関数から効果音データを作る（長さは重要度の範囲。len で範囲のどのあたりかを 0〜1 で）
	function makePreset(name, imp, tag, build, opts) {
		opts = opts || {};
		const I = IMPORTANCE[imp];
		const r = makeR(hash(PRESET_SEED, 'sfx-preset', tag));
		const [a, b] = opts.len || [0.15, 0.85];
		const T = I.length[0] + (I.length[1] - I.length[0]) * r.f(a, b);
		const d = finish(name, PRESET_SEED, imp, build(r, T), T, r, opts.echo);
		if (opts.peak !== undefined) d.peak = opts.peak;
		return d;
	}
	// セット生成の中身を、名前を変えてプリセットにする
	function fromSet(setId, itemId, name) {
		const d = generateSet(setId, PRESET_SEED).find((x) => x.name === `se_${setId}_${itemId}`);
		return Object.assign({}, d, { name });
	}
	function addGroup(id, genre, label, items) {
		PRESET_GROUPS.push({ id, genre, label, items: items.map(([itemId, itemLabel, data]) => ({ id: itemId, label: itemLabel, data })) });
	}

	// 王道RPG：戦闘（打撃・被弾・撃破のセット＋回避・斬撃）
	addGroup('rpg_battle', '王道RPG', '戦闘', [
		['attack', '通常攻撃', fromSet('hit', 'normal', 'se_rpg_attack')],
		['critical', '会心', fromSet('hit', 'critical', 'se_rpg_critical')],
		['heavy', '痛恨', fromSet('damage', 'heavy', 'se_rpg_heavy')],
		['miss', 'ミス', fromSet('hit', 'miss', 'se_rpg_miss')],
		['damage_enemy', '敵へのダメージ', fromSet('damage', 'enemy', 'se_rpg_damage_enemy')],
		['damage', '被弾', fromSet('damage', 'ally', 'se_rpg_damage')],
		['dodge', '回避', makePreset('se_rpg_dodge', 'medium', 'dodge', (r, T) => [
			{ wave: 'noise', freq: r.f(3000, 6000), attack: 0.3 * T, sustain: 0.15 * T, decay: 0.55 * T, hpf: r.f(1000, 1800), hpfSweep: oct(1.2, T), lpf: r.f(6000, 9000) },
			{ wave: 'triangle', freq: r.f(500, 800), slide: oct(1.5, T), sustain: 0.2 * T, decay: 0.6 * T, volume: 0.35 }])],
		// 斬撃：ノイズ＋低い音を削るフィルターを動かす（おまかせ生成の斬撃と同じ作り）
		['slash', '斬撃', Object.assign(generate('slash', PRESET_SEED), { name: 'se_rpg_slash' })],
		['defeat', '雑魚撃破', fromSet('defeat', 'enemy', 'se_rpg_defeat')],
		['defeat_boss', 'ボス撃破', fromSet('defeat', 'boss', 'se_rpg_defeat_boss')],
	]);
	// 王道RPG：呪文（呪文セット。詠唱はどの効果でも同じ音）
	addGroup('rpg_spell', '王道RPG', '呪文', [['cast', '詠唱'], ['fire', '炎'], ['ice', '氷'], ['thunder', '雷'], ['wind', '風'], ['heal', '回復'], ['buff', '補助'], ['fail', '失敗']]
		.map(([id, label]) => [id, label, fromSet('spell', id, 'se_rpg_spell_' + id)]));
	// 王道RPG：移動（短い音の並び＋ノイズ。エンカウントは上下に揺れる音）
	addGroup('rpg_move', '王道RPG', '移動', [
		['door', '扉', makePreset('se_rpg_door', 'medium', 'door', (r, T) => {
			const f = r.f(150, 250);
			return [
				{ wave: 'noise', freq: r.f(300, 600), punch: 0.7, sustain: 0.05 * T, decay: 0.5 * T, lpf: r.f(800, 1400) },
				{ type: 'seq', wave: 'square', duty: 0.5, notes: [[f, 0.4 * T], [f * 0.84, 0.6 * T]], lpf: 1200, volume: 0.5 }];
		})],
		['chest', '宝箱', makePreset('se_rpg_chest', 'medium', 'chest', (r, T) => {
			const f = r.f(500, 700);
			return [
				{ type: 'seq', wave: 'square', duty: 0.25, notes: [[f, 0.3 * T], [f * 1.26, 0.3 * T], [f * 1.5, 0.4 * T]] },
				{ wave: 'noise', freq: r.f(1000, 2000), punch: 0.6, sustain: 0.05 * T, decay: 0.4 * T, lpf: 3000, volume: 0.5 }];
		})],
		['stairs', '階段', makePreset('se_rpg_stairs', 'small', 'stairs', (r, T) => {
			const f = r.f(500, 800);
			return [{ type: 'seq', wave: 'triangle', notes: [1, 0.89, 0.79, 0.7].map((k) => [f * k, 0.25 * T]) }];
		}, { len: [0.6, 0.95] })],
		['warp', 'ワープ', makePreset('se_rpg_warp', 'large', 'warp', (r, T) => {
			const f = r.f(300, 500);
			return [
				{ wave: 'square', duty: 0.3, freq: f, slide: oct(2, T / 4), repeat: T / 4, vibDepth: 0.5, vibSpeed: 12, sustain: 0.6 * T, decay: 0.4 * T },
				{ wave: 'triangle', freq: f * 1.5, slide: oct(2, T / 4), repeat: T / 4, delay: T / 8, sustain: 0.6 * T, decay: 0.4 * T, volume: 0.5 },
				{ wave: 'noise', freq: 4000, hpf: 2000, hpfSweep: oct(1, T), attack: 0.3 * T, sustain: 0.3 * T, decay: 0.4 * T, volume: 0.25 }];
		})],
		['escape', '逃走', makePreset('se_rpg_escape', 'medium', 'escape', (r, T) => {
			const f = r.f(700, 1000);
			return [
				{ type: 'seq', wave: 'square', duty: 0.25, notes: [1, 0.84, 0.71, 0.6].map((k) => [f * k, 0.25 * T]) },
				{ wave: 'noise', freq: r.f(2000, 4000), hpf: 1500, hpfSweep: oct(1, T), attack: 0.2 * T, sustain: 0.2 * T, decay: 0.6 * T, volume: 0.4 }];
		})],
		['encounter', 'エンカウント', makePreset('se_rpg_encounter', 'large', 'encounter', (r, T) => {
			const f = r.f(300, 500), depth = r.f(5, 8), speed = r.f(10, 16);
			return [
				{ wave: 'square', duty: 0.5, freq: f, slide: oct(1, T), vibDepth: depth, vibSpeed: speed, sustain: 0.6 * T, decay: 0.4 * T },
				{ wave: 'saw', freq: f / 2, slide: oct(1, T), vibDepth: depth, vibSpeed: speed, sustain: 0.6 * T, decay: 0.4 * T, lpf: 2000, volume: 0.4 }];
		})],
	]);
	// 王道RPG：メニュー（共通 UI と同じ考え方。文字送りは最も小さく短く）
	addGroup('rpg_menu', '王道RPG', 'メニュー', [
		['cursor', 'カーソル', makePreset('se_rpg_cursor', 'small', 'cursor', (r, T) => [
			{ wave: 'square', duty: 0.5, freq: r.f(900, 1300), sustain: 0.3 * T, decay: 0.7 * T }], { len: [0.3, 0.6] })],
		['decide', '決定', makePreset('se_rpg_decide', 'medium', 'decide', (r, T) => {
			const f = r.f(700, 1000);
			return [{ type: 'seq', wave: 'square', duty: 0.25, notes: [[f, 0.4 * T], [f * 1.5, 0.6 * T]] }];
		}, { len: [0.05, 0.3] })],
		['cancel', 'キャンセル', makePreset('se_rpg_cancel', 'small', 'cancel', (r, T) => {
			const f = r.f(600, 900);
			return [{ type: 'seq', wave: 'triangle', notes: [[f, 0.45 * T], [f / 1.335, 0.55 * T]] }];
		}, { len: [0.6, 0.95] })],
		['text', '文字送り', makePreset('se_rpg_text', 'small', 'text', (r, T) => [
			{ wave: 'square', duty: 0.25, freq: r.f(1500, 2200), sustain: 0.2 * T, decay: 0.8 * T }], { len: [0, 0.1], peak: 0.25 })],
		['buzzer', 'できない（ブッブー）', makePreset('se_rpg_buzzer', 'medium', 'buzzer', (r, T) => {
			const f = r.f(110, 160);
			return [
				{ type: 'seq', wave: 'square', duty: 0.5, notes: [[f, 0.5 * T], [f, 0.5 * T]], lpf: 1500 },
				{ type: 'seq', wave: 'saw', notes: [[f * 1.01, 0.5 * T], [f * 1.01, 0.5 * T]], lpf: 1000, volume: 0.4 }];
		}, { len: [0.5, 0.85] })],
	]);

	// 共通 UI（短い矩形波やサイン波。キャンセルは下へ、決定は上へ。エラーは低い音を2回）
	addGroup('ui', '共通', 'UI', [
		['decide', '決定', makePreset('se_ui_decide', 'medium', 'ui-decide', (r, T) => {
			const f = r.f(800, 1100);
			return [{ type: 'seq', wave: 'square', duty: 0.5, notes: [[f, 0.35 * T], [f * 2, 0.65 * T]], lpf: 5000 }];
		}, { len: [0, 0.15] })],
		['cancel', 'キャンセル', makePreset('se_ui_cancel', 'small', 'ui-cancel', (r, T) => {
			const f = r.f(700, 1000);
			return [{ type: 'seq', wave: 'square', duty: 0.5, notes: [[f, 0.45 * T], [f / 1.5, 0.55 * T]], lpf: 3500 }];
		}, { len: [0.6, 0.95] })],
		['cursor', 'カーソル', makePreset('se_ui_cursor', 'small', 'ui-cursor', (r, T) => [
			{ wave: 'triangle', freq: r.f(1000, 1400), punch: 0.3, sustain: 0.3 * T, decay: 0.7 * T }], { len: [0.2, 0.5] })],
		['error', 'エラー', makePreset('se_ui_error', 'medium', 'ui-error', (r, T) => {
			const f = r.f(150, 220);
			return [
				{ type: 'seq', wave: 'square', duty: 0.5, notes: [[f, 0.5 * T], [f, 0.5 * T]], lpf: 1800 },
				{ type: 'seq', wave: 'triangle', notes: [[f / 2, 0.5 * T], [f / 2, 0.5 * T]], volume: 0.5 }];
		}, { len: [0.35, 0.6] })],
		['pause', 'ポーズ', makePreset('se_ui_pause', 'medium', 'ui-pause', (r, T) => {
			const f = r.f(700, 900);
			return [{ type: 'seq', wave: 'square', duty: 0.25, notes: [[f * 2, 0.25 * T], [f, 0.25 * T], [f * 2, 0.5 * T]], lpf: 6000 }];
		}, { len: [0.3, 0.5] })],
		['text', '文字送り', makePreset('se_ui_text', 'small', 'ui-text', (r, T) => [
			{ wave: 'triangle', freq: r.f(800, 1100), sustain: 0.3 * T, decay: 0.7 * T }], { len: [0, 0.1], peak: 0.25 })],
	]);
	// 今の9つの効果音（se_type など。ファイル名はそのまま）を新しい方式で近い音に作り直したもの。
	// もとは倍音つきサイン波（sine2）なので、サイン波＋三角波の重ねで近づける。高さ・長さはもとの音の並びに合わせる
	function legacyLike(name, imp, notes, opts) {
		const total = notes.reduce((s, n) => s + n[1], 0);
		const I = IMPORTANCE[imp];
		const a = (total - I.length[0]) / (I.length[1] - I.length[0]);
		return makePreset(name, imp, 'legacy-' + name, (r, T) => {
			const k = T / total, ns = notes.map(([f, ms]) => [f, ms * k]);
			const main = ns.length > 1 ? { type: 'seq', wave: 'sine', notes: ns }
				: { wave: 'sine', freq: ns[0][0], punch: 0.3, sustain: 0.25 * T, decay: 0.75 * T };
			const layers = [Object.assign(main, opts.main)];
			if (opts.extra) layers.push(opts.extra(T));
			if (I.layers[1] > 1) layers.push(Object.assign({}, main, { wave: 'triangle', volume: 0.25 }, main.notes ? { notes: ns.map(([f, ms]) => [f * 2, ms]) } : { freq: main.freq * 2 }));
			return layers.slice(0, I.layers[1]);
		}, { len: [clamp(a - 0.03, 0, 1), clamp(a + 0.03, 0, 1)], peak: opts.peak, echo: opts.echo });
	}
	addGroup('ui_legacy', '共通', 'UI（今の9つ）', [
		['type', '正しく打った', legacyLike('se_type', 'small', [[1400, 35]], { peak: 0.3 })],
		['miss', 'ミス', legacyLike('se_miss', 'medium', [[160, 140]], {
			main: { wave: 'square', duty: 0.5, slide: oct(-0.32, 140), lpf: 1500 },
			extra: (T) => ({ wave: 'noise', freq: 800, punch: 0.5, sustain: 0.1 * T, decay: 0.6 * T, lpf: 1200, volume: 0.3 }) })],
		['word', '1単語打ち終えた', legacyLike('se_word', 'medium', [[880, 60], [1320, 110]], {})],
		['cursor', 'カーソル移動', legacyLike('se_cursor', 'small', [[660, 45]], {})],
		['decide', '決定', legacyLike('se_decide', 'medium', [[990, 60], [1480, 100]], {})],
		['start', 'スタート', legacyLike('se_start', 'large', [[523, 90], [659, 90], [784, 90], [1046, 200]], {})],
		['finish', 'ゲーム終了', legacyLike('se_finish', 'large', [[1046, 120], [784, 120], [659, 120], [523, 300]], {})],
		['levelup', 'レベルアップ', legacyLike('se_levelup', 'large', [[784, 80], [988, 80], [1318, 180]], {})],
		['combo', 'コンボレベルアップ', legacyLike('se_combo', 'medium', [[880, 60], [1175, 60], [1760, 140]], {})],
	]);

	// アクション/STG（ジャンプ・コインは表の作り方。よく鳴るショット・コイン・着地は小さく短く）
	addGroup('action', 'アクション/STG', 'アクション/STG', [
		['jump', 'ジャンプ', makePreset('se_act_jump', 'medium', 'act-jump', (r, T) => [
			{ wave: 'square', duty: r.f(0.3, 0.5), dutySweep: oct(-0.15, T), freq: r.f(280, 320), slide: oct(1, T), sustain: 0.3 * T, decay: 0.7 * T }], { len: [0.1, 0.45] })],
		['coin', 'コイン', makePreset('se_act_coin', 'small', 'act-coin', (r, T) => [
			{ wave: 'square', duty: 0.5, freq: r.f(900, 1100), jumpAmount: 1.335, jumpTime: 0.3 * T, punch: 0.5, sustain: 0.4 * T, decay: 0.6 * T }], { len: [0.75, 1] })],
		['shot', 'ショット', makePreset('se_act_shot', 'small', 'act-shot', (r, T) => [
			{ wave: 'square', duty: 0.3, dutySweep: oct(0.2, T), freq: r.f(1400, 1800), slide: oct(-2.5, T), punch: 0.3, sustain: 0.15 * T, decay: 0.85 * T, hpf: 200 }], { len: [0.6, 0.95] })],
		['laser', 'レーザー', makePreset('se_act_laser', 'medium', 'act-laser', (r, T) => {
			const f = r.f(2500, 3500);
			return [
				{ wave: 'saw', freq: f, slide: oct(-3, T), sustain: 0.2 * T, decay: 0.8 * T, lpf: 9000 },
				{ wave: 'square', duty: 0.15, freq: f * 1.01, slide: oct(-3, T), phaserOffset: 2, phaserSweep: 6, sustain: 0.2 * T, decay: 0.8 * T, volume: 0.4 }];
		}, { len: [0.3, 0.6] })],
		['explosion', '爆発', makePreset('se_act_explosion', 'large', 'act-explosion', (r, T) => [
			{ wave: 'noise', freq: r.f(500, 800), slide: oct(-1.2, T), punch: 0.7, sustain: 0.15 * T, decay: 0.85 * T, lpf: r.f(3500, 5000), lpfSweep: oct(-1.2, T) },
			{ wave: 'sine', freq: r.f(50, 70), slide: oct(-0.6, T), punch: 0.4, sustain: 0.2 * T, decay: 0.8 * T, volume: 0.85 },
			{ wave: 'square', duty: 0.5, freq: r.f(40, 55), vibDepth: 1, vibSpeed: 9, sustain: 0.1 * T, decay: 0.6 * T, lpf: 300, volume: 0.35 }], { len: [0.5, 0.8] })],
		['powerup', 'パワーアップ', makePreset('se_act_powerup', 'large', 'act-powerup', (r, T) => {
			const f = r.f(300, 400), n = 5;
			return [
				{ wave: 'square', duty: 0.4, freq: f, slide: oct(1.5, T / n), repeat: T / n, sustain: 0.7 * T, decay: 0.3 * T },
				{ wave: 'triangle', freq: f * 2, slide: oct(1.5, T / n), repeat: T / n, sustain: 0.7 * T, decay: 0.3 * T, volume: 0.3 }];
		}, { len: [0.3, 0.5] })],
		['oneup', '1UP', makePreset('se_act_oneup', 'large', 'act-oneup', (r, T) => {
			const f = r.f(500, 600), ns = [1, 1.26, 1.5, 2, 2.52, 3].map((k) => [f * k, T / 6]);
			return [
				{ type: 'seq', wave: 'square', duty: 0.25, notes: ns },
				{ type: 'seq', wave: 'triangle', notes: ns.map(([x, ms]) => [x / 2, ms]), volume: 0.4 }];
		}, { len: [0.2, 0.4] })],
		['charge', 'チャージ', makePreset('se_act_charge', 'large', 'act-charge', (r, T) => {
			const f = r.f(180, 240);
			return [
				{ wave: 'saw', freq: f, slide: oct(2, T), vibDepth: 0.4, vibSpeed: 22, attack: 0.3 * T, sustain: 0.6 * T, decay: 0.1 * T, lpf: 4000 },
				{ wave: 'square', duty: 0.2, dutySweep: oct(0.5, T), freq: f * 1.5, slide: oct(2, T), vibDepth: 0.4, vibSpeed: 22, attack: 0.3 * T, sustain: 0.6 * T, decay: 0.1 * T, volume: 0.3 }];
		}, { len: [0.6, 0.9], echo: false })],
		['warp', 'ワープ', makePreset('se_act_warp', 'large', 'act-warp', (r, T) => {
			const f = r.f(350, 450);
			return [
				{ wave: 'square', duty: 0.5, freq: f, slide: oct(1.5, T), vibDepth: 3, vibSpeed: 18, phaserOffset: 3, phaserSweep: 8, sustain: 0.6 * T, decay: 0.4 * T },
				{ wave: 'triangle', freq: f * 2, slide: oct(-1, T), vibDepth: 3, vibSpeed: 18, sustain: 0.6 * T, decay: 0.4 * T, volume: 0.4 }];
		}, { len: [0.4, 0.7] })],
		['damage', '被弾', makePreset('se_act_damage', 'medium', 'act-damage', (r, T) => [
			{ wave: 'square', duty: 0.5, freq: r.f(350, 450), slide: oct(-1.5, T), punch: 0.5, sustain: 0.15 * T, decay: 0.85 * T, lpf: 4000 },
			{ wave: 'noise', freq: 1500, sustain: 0.05 * T, decay: 0.4 * T, volume: 0.5 }], { len: [0.3, 0.6] })],
		['land', '着地', makePreset('se_act_land', 'small', 'act-land', (r, T) => [
			{ wave: 'noise', freq: r.f(300, 500), punch: 0.8, sustain: 0.05 * T, decay: 0.95 * T, lpf: r.f(700, 1000) }], { len: [0.4, 0.8] })],
	]);

	// 段ごとに音階（長音階）で高くした変化版：<名前>_1 〜 _count。連鎖など
	const STEP_RATIOS = [1, 9 / 8, 5 / 4, 4 / 3, 3 / 2, 5 / 3, 15 / 8, 2];
	function scaleSteps(data, count) {
		const n = clamp(Math.round(num(count, 8)), 1, STEP_RATIOS.length);
		const base = normalize(data);
		return STEP_RATIOS.slice(0, n).map((k, i) => {
			const d = JSON.parse(JSON.stringify(base));
			for (const l of d.layers) {
				if (l.type === 'seq') l.notes = l.notes.map(([f, ms]) => [f * k, ms]);
				else l.freq *= k;
			}
			d.layers = tidy(normalize(d).layers);
			d.name = `${base.name}_${i + 1}`;
			return d;
		});
	}

	// パズル（「ポン」という短い音。連鎖は1〜8段を音階で高くする）
	const chainBase = makePreset('se_puzzle_chain', 'medium', 'pz-chain', (r, T) => {
		const f = r.f(500, 560);
		return [
			{ wave: 'sine', freq: f, jumpAmount: 1.5, jumpTime: 0.2 * T, punch: 0.5, sustain: 0.25 * T, decay: 0.75 * T },
			{ wave: 'triangle', freq: f * 2, jumpAmount: 1.5, jumpTime: 0.2 * T, sustain: 0.1 * T, decay: 0.5 * T, volume: 0.3 }];
	}, { len: [0.3, 0.5] });
	addGroup('puzzle', 'パズル', 'パズル', [
		['place', '置く', makePreset('se_puzzle_place', 'small', 'pz-place', (r, T) => [
			{ wave: 'sine', freq: r.f(350, 450), slide: oct(-0.3, T), punch: 0.6, sustain: 0.15 * T, decay: 0.85 * T, lpf: 2500 }], { len: [0.5, 0.8] })],
		['match', 'そろう', makePreset('se_puzzle_match', 'medium', 'pz-match', (r, T) => {
			const f = r.f(600, 750);
			return [
				{ type: 'seq', wave: 'sine', notes: [[f, 0.4 * T], [f * 1.5, 0.6 * T]] },
				{ type: 'seq', wave: 'triangle', notes: [[f * 2, 0.4 * T], [f * 3, 0.6 * T]], volume: 0.25 }];
		}, { len: [0.2, 0.4] })],
		['clear', '消える', makePreset('se_puzzle_clear', 'medium', 'pz-clear', (r, T) => [
			{ wave: 'square', duty: 0.25, freq: r.f(900, 1200), slide: oct(1, T), punch: 0.4, sustain: 0.2 * T, decay: 0.8 * T, lpf: 6000 },
			{ wave: 'noise', freq: 6000, hpf: 3000, hpfSweep: oct(1, T), sustain: 0.1 * T, decay: 0.7 * T, volume: 0.35 }], { len: [0.4, 0.7] })],
		...scaleSteps(chainBase, 8).map((d, i) => [`chain_${i + 1}`, `連鎖${i + 1}`, d]),
		['warning', '残り時間の警告', makePreset('se_puzzle_warning', 'medium', 'pz-warning', (r, T) => {
			const f = r.f(1000, 1200);
			return [{ type: 'seq', wave: 'square', duty: 0.5, notes: [[f, 0.25 * T], [f * 0.75, 0.25 * T], [f, 0.25 * T], [f * 0.75, 0.25 * T]], lpf: 5000 }];
		}, { len: [0.75, 0.95] })],
	]);

	// ホラー（高い音は削る。きしみ＝低いのこぎり波の高さを揺らして共鳴。風・囁き＝ノイズを動くフィルターで）
	// ドローン：ループする低い音。音の高さ・ゆらぎはループの長さ（LOOP_FADE_MS を除く）でちょうど整数回まわる値にする
	function makeDrone(name, loopMs) {
		const r = makeR(hash(PRESET_SEED, 'sfx-preset', 'hr-drone'));
		const cyc = (hz) => Math.max(1, Math.round(hz * loopMs / 1000)) * 1000 / loopMs; // loopMs に整数回入る周波数
		// f は偶数回まわる値（f×1.5 も整数回になるように）
		const f = cyc(r.f(50, 60) / 2) * 2, lfo = cyc(0.4), sus = loopMs + LOOP_FADE_MS;
		const data = {
			version: 1, name, seed: PRESET_SEED, importance: 'medium', preGap: 0, peak: 0.4, loop: true,
			layers: [
				{ wave: 'saw', freq: f, vibDepth: 0.3, vibSpeed: lfo, sustain: sus, decay: 10, lpf: 350, lpfReso: 0.5 },
				{ wave: 'sine', freq: f * 1.5, vibDepth: 0.2, vibSpeed: lfo * 2, sustain: sus, decay: 10, lpf: 1500, volume: 0.5 }],
		};
		// 立ち上がり・消える長さ・フィルターの余韻のぶん伸ばす長さを詰めて、ループの長さを loopMs ちょうどにする
		const extra = soundMs(data) - loopMs;
		for (const l of data.layers) l.sustain -= extra;
		data.layers = tidy(normalize(data).layers);
		return data;
	}
	addGroup('horror', 'ホラー', 'ホラー', [
		['heartbeat', '心拍', makePreset('se_horror_heartbeat', 'medium', 'hr-heart', (r, T) => {
			const f = r.f(50, 60);
			return [
				{ type: 'seq', wave: 'sine', notes: [[f, 0.4 * T], [f * 0.94, 0.6 * T]], lpf: 250 },
				{ type: 'seq', wave: 'triangle', notes: [[f * 2, 0.4 * T], [f * 1.88, 0.6 * T]], lpf: 300, volume: 0.3 }];
		}, { len: [0.75, 0.95], echo: false })],
		['footstep', '足音', makePreset('se_horror_footstep', 'small', 'hr-step', (r, T) => [
			{ wave: 'noise', freq: r.f(250, 500), punch: 0.8, sustain: 0.05 * T, decay: 0.95 * T, lpf: r.f(500, 900), lpfReso: 0.3 }], { len: [0.6, 0.9] })],
		['creak', '扉のきしみ', makePreset('se_horror_creak', 'large', 'hr-creak', (r, T) => {
			const f = r.f(90, 140);
			return [
				{ wave: 'saw', freq: f, slide: oct(r.f(-0.4, 0.4), T), vibDepth: r.f(1.5, 3), vibSpeed: r.f(6, 11), attack: 0.2 * T, sustain: 0.5 * T, decay: 0.3 * T, lpf: r.f(700, 1100), lpfReso: 0.85 },
				{ wave: 'noise', freq: 800, attack: 0.2 * T, sustain: 0.5 * T, decay: 0.3 * T, lpf: 600, volume: 0.25 }];
		}, { len: [0.5, 0.8] })],
		['wind', '風', makePreset('se_horror_wind', 'large', 'hr-wind', (r, T) => [
			{ wave: 'noise', freq: r.f(1500, 3000), attack: 0.4 * T, sustain: 0.2 * T, decay: 0.4 * T, lpf: r.f(500, 900), lpfReso: 0.7, lpfSweep: oct(1, T) },
			{ wave: 'noise', freq: r.f(1500, 3000), attack: 0.3 * T, sustain: 0.3 * T, decay: 0.4 * T, lpf: r.f(1200, 1800), lpfReso: 0.6, lpfSweep: oct(-1, T), volume: 0.5 }], { len: [0.8, 1] })],
		['whisper', '囁き', makePreset('se_horror_whisper', 'medium', 'hr-whisper', (r, T) => [
			{ wave: 'noise', freq: r.f(3000, 6000), vibDepth: 4, vibSpeed: r.f(6, 10), attack: 0.3 * T, sustain: 0.3 * T, decay: 0.4 * T, hpf: 1500, lpf: r.f(3000, 4500), lpfReso: 0.6, lpfSweep: oct(r.f(-0.8, 0.8), T) }], { len: [0.7, 0.95] })],
		['metal', '金属音', makePreset('se_horror_metal', 'large', 'hr-metal', (r, T) => [
			{ wave: 'metal', freq: r.f(300, 500), punch: 0.6, sustain: 0.05 * T, decay: 0.95 * T, lpf: 3500 },
			{ wave: 'sine', freq: r.f(80, 120), sustain: 0.1 * T, decay: 0.6 * T, volume: 0.4 }], { len: [0.6, 0.9] })],
		['drone', 'ドローン（ループ）', makeDrone('se_horror_drone', 2400)],
	]);

	// 名前（se_…）でプリセットを探す。なければ null
	function getPreset(name) {
		for (const g of PRESET_GROUPS) for (const it of g.items) if (it.data.name === name) return it;
		return null;
	}

	// ------------------------------------------------------------ 少し変える・変化版
	// 層の値を少しずつずらしたデータを返す（amount 1 で ±5〜10% くらい）。もとのデータは変えない
	function mutate(data, seed, amount) {
		const d = normalize(data);
		const a = num(amount, 1);
		const r = makeR(hash(num(seed, 1), 'sfx-mutate'));
		const jit = (v, p) => v * (1 + (r.f(-1, 1)) * p * a);
		for (const l of d.layers) {
			const fk = jit(1, 0.05);
			if (l.type === 'seq') l.notes = l.notes.map(([f, ms]) => [f * fk, jit(ms, 0.05)]);
			else l.freq *= fk;
			for (const key of ['attack', 'sustain', 'decay', 'jumpTime', 'repeat', 'echoDelay']) l[key] = jit(l[key], 0.1);
			for (const key of ['slide', 'deltaSlide', 'lpfSweep', 'hpfSweep', 'dutySweep', 'vibDepth', 'vibSpeed', 'punch', 'echoAmount']) l[key] = jit(l[key], 0.1);
			if (l.lpf > 0) l.lpf = jit(l.lpf, 0.1);
			if (l.hpf > 0) l.hpf = jit(l.hpf, 0.1);
			l.duty = jit(l.duty, 0.08);
			l.volume = jit(l.volume, 0.08);
		}
		const out = normalize(d);
		out.layers = tidy(out.layers);
		return Object.assign({}, data, { layers: out.layers });
	}

	// count 個（1〜8）の変化版。1個目はもとのまま。2個目以降は高さ ±3%・音量 ±10%・フィルターなどを少しずつずらす（amount で量を変える。既定 1）
	// 名前は1個なら そのまま、複数なら <名前>_1 〜 _N
	function variations(data, count, amount) {
		const n = clamp(Math.round(num(count, 1)), 1, 8);
		const a = clamp(num(amount, 1), 0, 3);
		const base = normalize(data);
		const list = [];
		for (let k = 0; k < n; k++) {
			const d = JSON.parse(JSON.stringify(base));
			if (k > 0) {
				const r = makeR(hash(base.seed, 'sfx-var', k));
				const pk = 1 + r.f(-0.03, 0.03) * a;
				d.peak = clamp(base.peak * (1 + r.f(-0.1, 0.1) * a), PEAK.min, PEAK.max);
				d.seed = (base.seed + k) >>> 0;
				for (const l of d.layers) {
					if (l.type !== 'seq') l.freq *= pk;
					else l.notes = l.notes.map(([f, ms]) => [f * pk, ms]);
					if (l.lpf > 0) l.lpf *= 1 + r.f(-0.05, 0.05) * a;
					if (l.hpf > 0) l.hpf *= 1 + r.f(-0.05, 0.05) * a;
					l.duty *= 1 + r.f(-0.03, 0.03) * a;
					l.decay *= 1 + r.f(-0.05, 0.05) * a;
				}
				d.layers = tidy(normalize(d).layers);
			}
			else d.layers = tidy(d.layers);
			d.name = n === 1 ? base.name : `${base.name}_${k + 1}`;
			list.push(d);
		}
		return list;
	}

	// ------------------------------------------------------------ 古い効果音（今の画面が使う。03_06〜03_09 で新しいプリセットと画面に置き換える）
	const LEGACY_WAVES = { sine2: '倍音つきサイン波（ゲームの仮の音と同じ）', sine: 'サイン波', square: '矩形波', triangle: '三角波', saw: 'のこぎり波' };
	const LEGACY_PRESETS = [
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

	return {
		WAVES: LEGACY_WAVES, PRESETS: LEGACY_PRESETS,
		SOURCES, LAYER_TYPES, IMPORTANCES, IMPORTANCE, PARAMS, DEFAULT_LAYER, DEFAULT_SFX, MAX_LAYERS, MAX_PRE_GAP, PEAK,
		parseNotes, normalize, validate, isLegacy, fromLegacy, render, soundMs, SLOW_RATE, renderSlow, exportFiles,
		KINDS, generate, mutate, variations, scaleSteps, SETS, generateSet, PRESET_SEED, PRESET_GROUPS, getPreset, LOOP_FADE_MS,
		INST_SCALES, INST_COUNT, INST_PARAMS, instIds, instMidis,
	};
});
