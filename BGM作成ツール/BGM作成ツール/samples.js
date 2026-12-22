/*
 * BGM作成ツール サンプル音源（録音した生楽器の音）  spec_detail §18
 * 音源フォルダーの manifest.json の楽器を登録し、音の高さ・強さに合うサンプルを選んで、読む速さとループを合わせた声（voice）を作る。
 * 声は instruments.js の renderEnv にそのまま渡せる。ほかのファイルは使わない（BgmEngine.Samples にぶら下がる）。
 * 使う音源ID の分だけ読む。Node では loadWav(ids) が 音源/wav/ の WAV を、画面では load(ids) が 音源/js/ の .js（tools/build_samples.js で作る）を読む。
 */
(function (root, factory) {
	if (typeof module === 'object' && module.exports) module.exports = factory(require);
	else { root.BgmEngine = root.BgmEngine || {}; root.BgmEngine.Samples = factory(null); }
})(typeof self !== 'undefined' ? self : this, function (nodeRequire) {
	'use strict';

	const SR = 44100;
	const RANGE_MARGIN = 3;                      // 音域の外を、端のサンプルで鳴らしてよい幅（半音）
	const END_FADE = Math.round(0.005 * SR);     // サンプルの終わりで「プツッ」と言わないための短いフェード（サンプル数）

	const instruments = new Map();  // 音源ID → SampleInstrument

	// 合成の楽器ID → 音源ID（spec_detail §18 の対応表）。配列は [この高さ以下, 音源ID] の並び。ここに無い楽器は合成のまま
	const SAMPLE_MAP = {
		pianolike: 'piano', piano2: 'piano', marimba: 'marimba', marimba2: 'marimba',
		vibraphone: 'vibraphone', glockenspiel: 'glockenspiel', harp: 'harp', timpani: 'timpani',
		tubularbell: [[78, 'tubular_bells'], [Infinity, 'tubular_bells_high']],
		guitar: 'guitar_nylon',
		strings: [[52, 'cellos'], [59, 'violas'], [Infinity, 'violins']], violin: 'violins', cello: 'cellos',
		pizzicato: [[35, 'contrabass_pizz'], [54, 'cellos_pizz'], [Infinity, 'violins_pizz']],
		acousticbass: 'contrabass_pizz', electricbass: 'bass',
		brass: [[55, 'trombone'], [Infinity, 'trumpet']],
		horn: [[63, 'horn'], [Infinity, 'trumpet']],  // ホルンは C4～D5 の録音が無い
		trombone: 'trombone', tuba: 'tuba',
		flute: 'flute', clarinet: 'clarinet', oboe: 'oboe', bassoon: 'bassoon', ocarina: 'ocarina', recorder: 'recorder',
		sax: 'tenor_sax', organ: 'pipe_organ',
	};
	// ドラムキット → 番号ごとの音源ID（spec_detail §18）。その音源の、同じ drumNumber の音を使う。ここに無いキットは合成のまま
	const DRUM_MAP = {
		kit_standard: (n) => (n === 9 ? 'percussion' : n === 11 ? 'timpani' : 'drums'),
		kit_orchestral: (n) => (n === 0 || n === 7 || n === 8 || n === 9 ? 'percussion' : n === 11 ? 'timpani' : 'drums'),
	};
	const PAD_NOTE = 60;  // 高さの無い音（ドラム）の rootNote。この高さで鳴らすと録音のままの速さ
	// 奏法（params.artic）で録音された音源（spec_detail §18）。形は SAMPLE_MAP と同じで、null の高さとここに無い組は、ふつうの音源に今の奏法の計算をかける
	const BOWED = {
		staccato: [[54, 'cellos_spiccato'], [Infinity, 'violins_spiccato']],
		tremolo: [[54, 'cellos_tremolo'], [Infinity, 'violins_tremolo']],
		pizz: SAMPLE_MAP.pizzicato,
	};
	const ARTIC_MAP = {
		strings: BOWED, violin: BOWED, cello: BOWED,
		brass: { staccato: [[55, null], [Infinity, 'trumpet_short']] },
		horn: { staccato: [[63, 'horn_short'], [Infinity, null]] },
	};

	const dbToGain = (db) => Math.pow(10, (db || 0) / 20);

	// 音源を1つ登録する。data は manifest.json の楽器の項目に、audio（ファイル名 → { L, R }。R はモノラルなら無し）を足したもの
	function register(id, data) {
		const zoneOf = (s, extraDb) => {
			const a = data.audio[s.file];
			if (!a || !a.L || !a.L.length) throw new Error('音源 ' + id + ' の音がありません: ' + s.file);
			const n = a.L.length;
			const loop = s.loop ? { startSample: Math.max(0, s.loop.startSample), endSample: Math.min(n, s.loop.endSample) } : null;
			return {
				file: s.file, rootNote: s.rootNote === undefined ? PAD_NOTE : s.rootNote, tuneCents: s.tuneCents || 0,
				minNote: s.minNote, maxNote: s.maxNote,
				minVelocity: s.minVelocity === undefined ? 1 : s.minVelocity, maxVelocity: s.maxVelocity === undefined ? 127 : s.maxVelocity,
				take: s.take || 1, gainDb: s.gainDb || 0,
				loop: loop && loop.endSample - loop.startSample > 1 ? loop : null,
				gain: dbToGain((data.gainDb || 0) + (extraDb || 0) + (s.gainDb || 0)),  // 楽器 ＋（ドラムの番号）＋ 音の音量
				L: a.L, R: a.R || null,
			};
		};
		const inst = {
			id, displayName: data.displayName, licenseGroup: data.licenseGroup, kind: data.kind, articulation: data.articulation,
			gainDb: data.gainDb || 0, release: data.release,
			zones: (data.samples || []).map((s) => zoneOf(s)),
			pads: (data.pads || []).map((p) => Object.assign({}, p, { samples: p.samples.map((s) => zoneOf(s, p.gainDb)) })),
		};
		inst.range = data.range ? data.range.slice() : inst.zones.length ? [Math.min(...inst.zones.map((z) => z.minNote)), Math.max(...inst.zones.map((z) => z.maxNote))] : null;
		instruments.set(id, inst);
	}
	function unregister(id) { instruments.delete(id); }
	// ids に無い音源の波形を手放す（曲を替えても、使わない波形がたまらないように）
	function keepOnly(ids) {
		const keep = new Set(ids);
		for (const id of [...instruments.keys()]) if (!keep.has(id)) unregister(id);
	}
	function isReady(id) { return instruments.has(id); }
	function getInstrument(id) { return instruments.get(id) || null; }

	// 種をよく混ぜる（hash の下の桁はかたよるので、そのまま割った余りを使わない）
	function mix(x) {
		x = Math.imul(x ^ (x >>> 15), 0x85ebca6b);
		x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
		return (x ^ (x >>> 16)) >>> 0;
	}
	// 強さ 0～1 を MIDI の 1～127 に直す
	function toVelocity(vel) { return Math.max(1, Math.min(127, Math.round((Number.isFinite(vel) ? vel : 1) * 127))); }

	// zones から、強さに合うものを選ぶ。別テイク（take）が複数あれば種 seed で選ぶ（同じ種なら同じテイク）。
	// avoid（file）があれば、ほかのテイクがあるかぎりそれを選ばない（同じ音が続かないように）
	function pickByVelocity(zones, vel, seed, avoid) {
		if (!zones.length) return null;
		const v = toVelocity(vel);
		const far = (z) => (v < z.minVelocity ? z.minVelocity - v : v > z.maxVelocity ? v - z.maxVelocity : 0);
		const near = Math.min(...zones.map(far));  // ふつうは 0。すき間があれば一番近い強さ
		let hit = zones.filter((z) => far(z) === near).sort((a, b) => a.take - b.take);
		if (avoid && hit.length > 1) hit = hit.filter((z) => z.file !== avoid);
		return hit[hit.length > 1 ? mix(seed >>> 0) % hit.length : 0];
	}

	// 音の高さ midi・強さ vel（0～1）・種 seed に合うサンプル。音源が無い、音域から3半音より外なら null（合成で鳴らす）
	function pickSample(id, midi, vel, seed, avoid) {
		const inst = instruments.get(id);
		if (!inst || !inst.zones.length || !Number.isFinite(midi)) return null;
		const [lo, hi] = inst.range;
		if (midi < lo - RANGE_MARGIN || midi > hi + RANGE_MARGIN) return null;
		const n = Math.round(Math.max(lo, Math.min(hi, midi)));
		return pickByVelocity(inst.zones.filter((z) => n >= z.minNote && n <= z.maxNote), vel, seed, avoid);
	}

	const own = (o, k) => (Object.prototype.hasOwnProperty.call(o, k) ? o[k] : null);
	const byNote = (m, midi) => (Array.isArray(m) ? m.find(([hi]) => midi <= hi)[1] : m);
	// 楽器 instId の高さ midi を奏法 artic で鳴らす音源ID。sampleId（パートの指定）→ 奏法の表 → 対応表の順。対応が無ければ null（合成のまま）
	function resolve(instId, midi, artic, sampleId) {
		if (sampleId) return sampleId;
		const a = artic && own(ARTIC_MAP, instId);
		return (a && byNote(own(a, artic), midi)) || byNote(own(SAMPLE_MAP, instId), midi);
	}
	// 1音に使うサンプルを探す。{ id, zone } か、合成で鳴らす理由 { id, zone: null, reason } を返す
	//   reason：noMap（対応する音源が無い楽器）／notReady（読み込んでいない・読めない）／range（音域の外）
	function find(instId, midi, vel, seed, artic, sampleId) {
		const id = resolve(instId, midi, artic, sampleId);
		if (!id) return { id: null, zone: null, reason: 'noMap' };
		if (!isReady(id)) return { id, zone: null, reason: 'notReady' };
		const zone = pickSample(id, midi, vel, seed);
		return zone ? { id, zone } : { id, zone: null, reason: 'range' };
	}
	// キット kitId の番号 index の音源ID。合成のままのキットは null
	function resolveDrum(kitId, index) { return Object.prototype.hasOwnProperty.call(DRUM_MAP, kitId) ? DRUM_MAP[kitId](index) : null; }
	// ドラムの1打に使うサンプルを探す。戻り値は find と同じ形に、midi（鳴らす高さ）と choke（同じ名前の音どうしは、新しい音が前の音を止める）を足したもの。
	// midi は高さのある音源（ティンパニ）で鳴らす高さ
	function findDrum(kitId, index, vel, seed, avoid, midi) {
		const id = resolveDrum(kitId, index);
		if (!id) return { id: null, zone: null, reason: 'noMap' };
		if (!isReady(id)) return { id, zone: null, reason: 'notReady' };
		const pad = instruments.get(id).pads.find((p) => p.drumNumber === index);
		const zone = pad ? pickByVelocity(pad.samples, vel, seed, avoid) : pickSample(id, midi, vel, seed, avoid);
		return zone ? { id, zone, midi: pad ? PAD_NOTE : midi, choke: (pad && pad.chokeGroup) || null } : { id, zone: null, reason: 'range' };
	}
	// パートをサンプルで鳴らすか（パートの sound が曲の sound より先）
	function usesSample(song, part) { return (part.sound || song.sound) === 'sample'; }
	// 曲を鳴らすのに読み込む音源ID の一覧（使う高さ・ドラムの番号の分だけ）
	function neededFor(song) {
		const ids = new Set();
		for (const part of song.parts || []) {
			if (!usesSample(song, part)) continue;
			const kit = /^kit_/.test(part.instrument);
			for (const n of part.notes || []) {
				const id = kit ? resolveDrum(part.instrument, n.p) : resolve(part.instrument, n.p, part.params && part.params.artic, part.sampleId);
				if (id) ids.add(id);
			}
		}
		return [...ids];
	}

	// 1チャンネル分を、読む速さ ratio で読む関数を作る（1回呼ぶごとに1サンプル進む）。間の値は4点で補間する。
	// ループは startSample～endSample（endSample は含まない）。継ぎ目をまたぐ補間も、ループの中の値で行う
	function reader(x, ratio, loop, gain) {
		const end = loop ? loop.endSample : x.length, start = loop ? loop.startSample : 0, len = end - start;
		const fadeFrom = x.length - END_FADE;
		let pos = 0, looped = false;
		const at = (k) => {
			if (loop) {
				if (k >= end) k = start + (k - start) % len;
				else if (looped && k < start) k += len;
			}
			return k >= 0 && k < x.length ? x[k] : 0;
		};
		return () => {
			if (!loop && pos >= end) return 0;
			const i = Math.floor(pos), f = pos - i;
			const b0 = at(i - 1), b1 = at(i), b2 = at(i + 1), b3 = at(i + 2);
			const c = 0.5 * (b2 - b0), d = b0 - 2.5 * b1 + 2 * b2 - 0.5 * b3, e = 0.5 * (b3 - b0) + 1.5 * (b1 - b2);
			let y = (((e * f + d) * f + c) * f + b1) * gain;
			if (!loop && pos > fadeFrom) y *= (end - pos) / END_FADE;
			pos += ratio;
			if (loop && pos >= end) { pos = start + (pos - start) % len; looped = true; }
			return y;
		};
	}

	function speedOf(zone, midi) { return Math.pow(2, (midi - zone.rootNote + zone.tuneCents / 100) / 12); }  // 読む速さ（1＝録音のまま）
	// サンプル zone を高さ freq（Hz）で鳴らす声 { L, R }。L・R は renderEnv の voice と同じ形の関数で、左右を別々に読む。
	// モノラルのサンプルは R が null。音量（楽器 ＋ 音の gainDb）も掛けてある
	function voice(zone, freq) {
		const ratio = speedOf(zone, 69 + 12 * Math.log2(freq / 440));
		return { L: reader(zone.L, ratio, zone.loop, zone.gain), R: zone.R ? reader(zone.R, ratio, zone.loop, zone.gain) : null };
	}

	// ------------------------------------------------------------ 画面：音源/js/ の <音源ID>.js を <script> で読む（file:// では fetch が使えない）
	const JS_DIR = '音源/js/';
	const received = new Map();  // 音源ID → { info, ogg }。.js が receive で置き、波形にしたら消す
	const loading = new Map();   // 音源ID → 読み込み中の Promise（同じ音源を二重に読まない）
	let noOgg = false;           // このブラウザは OGG を波形にできない
	const NO_OGG = 'このブラウザは OGG の音を読めません（Edge か Chrome を使ってください）';

	// 音源/js/<音源ID>.js が呼ぶ。info は manifest.json の楽器の項目、ogg は ファイル名 → OGG の base64
	function receive(id, info, ogg) { received.set(id, { info, ogg }); }

	function loadScript(id) {
		return new Promise((resolve, reject) => {
			const el = document.createElement('script');
			el.charset = 'utf-8';
			el.src = JS_DIR + id + '.js';
			el.onload = () => { el.remove(); resolve(); };
			el.onerror = () => { el.remove(); reject(new Error(`${JS_DIR}${id}.js を読めません（node tools/build_samples.js で作れます）`)); };
			document.head.appendChild(el);
		});
	}
	// OGG（base64）を { L, R } に。速さは ctx の 44.1kHz にそろう。R はモノラルなら無し
	async function decodeOgg(ctx, base64) {
		const text = atob(base64), bytes = new Uint8Array(text.length);
		for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
		const b = await new Promise((resolve, reject) => {
			const p = ctx.decodeAudioData(bytes.buffer, resolve, reject);  // 古いブラウザは Promise を返さない
			if (p && p.catch) p.catch(reject);
		});
		return b.numberOfChannels > 1 ? { L: b.getChannelData(0), R: b.getChannelData(1) } : { L: b.getChannelData(0) };
	}
	async function loadOne(id) {
		if (!/^\w+$/.test(id)) throw new Error(`音源ID「${id}」が正しくありません`);
		if (noOgg) throw new Error(NO_OGG);
		try {
			await loadScript(id);
			const got = received.get(id);
			if (!got) throw new Error(`${JS_DIR}${id}.js の中身が正しくありません（node tools/build_samples.js で作り直せます）`);
			const Ctx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
			if (!Ctx) { noOgg = true; throw new Error(NO_OGG); }
			const ctx = new Ctx(1, 1, SR);
			const audio = {};
			await Promise.all(Object.entries(got.ogg).map(async ([file, base64]) => {
				try { audio[file] = await decodeOgg(ctx, base64); }
				catch (e) {
					noOgg = !document.createElement('audio').canPlayType('audio/ogg; codecs="vorbis"');
					throw new Error(noOgg ? NO_OGG : file + ' を波形にできません');
				}
			}));
			register(id, Object.assign({}, got.info, { audio }));
		} finally { received.delete(id); }
	}
	// 音源ID の一覧 ids を読んで登録する（もう読んだものは読み直さない）。読めなかった [{ id, reason }] を返す（loadWav と同じ形）。
	// onProgress(終わった数, 全部の数) は、1つ読み始めるごとに呼ぶ
	async function load(ids, onProgress) {
		if (typeof document === 'undefined') throw new Error('load は画面専用です（Node.js では loadWav）');
		const todo = [...new Set(ids)].filter((id) => !isReady(id));
		const failed = [];
		for (let i = 0; i < todo.length; i++) {
			const id = todo[i];
			if (onProgress) onProgress(i, todo.length);
			if (!loading.has(id)) loading.set(id, loadOne(id).finally(() => loading.delete(id)));
			try { await loading.get(id); }
			catch (e) { failed.push({ id, reason: e.message }); }
		}
		return failed;
	}

	// ------------------------------------------------------------ Node：音源/wav/ の WAV を読む
	// WAV（16bit）を { L, R } に。R はモノラルなら無し
	function decodeWav(b, name) {
		const bad = (why) => { throw new Error(name + ': ' + why); };
		if (b.toString('latin1', 0, 4) !== 'RIFF' || b.toString('latin1', 8, 12) !== 'WAVE') bad('WAV ではありません');
		let ch = 0, o = 12, data = null;
		while (o + 8 <= b.length && !data) {
			const id = b.toString('latin1', o, o + 4), size = b.readUInt32LE(o + 4);
			if (id === 'fmt ') {
				ch = b.readUInt16LE(o + 10);
				if (b.readUInt32LE(o + 12) !== SR || b.readUInt16LE(o + 22) !== 16) bad('44.1kHz・16bit ではありません');
			} else if (id === 'data') data = b.subarray(o + 8, o + 8 + size);
			o += 8 + size + (size & 1);
		}
		if (!data || !ch) bad('中身を読めません');
		const n = Math.floor(data.length / (2 * ch)), L = new Float32Array(n), R = ch > 1 ? new Float32Array(n) : null;
		for (let i = 0; i < n; i++) {
			L[i] = data.readInt16LE(i * 2 * ch) / 32768;
			if (R) R[i] = data.readInt16LE(i * 2 * ch + 2) / 32768;
		}
		return R ? { L, R } : { L };
	}

	let manifest = null;  // { root, map }
	// manifest.json の、音源ID id の項目（無ければ undefined）
	function manifestInfo(id, root) {
		const fs = nodeRequire('fs'), path = nodeRequire('path'), dir = root || path.join(__dirname, '音源');
		if (!manifest || manifest.root !== dir) {
			const m = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
			manifest = { root: dir, map: new Map(m.instruments.map((x) => [x.id, x])) };
		}
		return manifest.map.get(id);
	}
	// 音源ID の一覧 ids を読んで登録する（もう読んだものは読み直さない）。読めなかった [{ id, reason }] を返す。root は音源フォルダー（既定は このファイルの隣の 音源/）
	function loadWav(ids, root) {
		if (!nodeRequire) throw new Error('loadWav は Node.js 専用です');
		const fs = nodeRequire('fs'), path = nodeRequire('path');
		const dir = root || path.join(__dirname, '音源');
		const failed = [];
		for (const id of new Set(ids)) {
			if (isReady(id)) continue;
			try {
				const info = manifestInfo(id, dir);
				if (!info) throw new Error('manifest.json にない音源ID です');
				const audio = {};
				for (const s of info.samples || info.pads.flatMap((p) => p.samples)) {
					if (audio[s.file]) continue;
					const f = path.join(dir, 'wav', s.file.replace(/\.ogg$/i, '.wav'));
					audio[s.file] = decodeWav(fs.readFileSync(f), f);
				}
				register(id, Object.assign({}, info, { audio }));
			} catch (e) { failed.push({ id, reason: e.message }); }
		}
		return failed;
	}

	return { SR, RANGE_MARGIN, SAMPLE_MAP, ARTIC_MAP, DRUM_MAP, resolve, find, resolveDrum, findDrum, speedOf, usesSample, neededFor, register, unregister, keepOnly, isReady, getInstrument, toVelocity, pickSample, voice, receive, load, loadWav, manifestInfo };
});
