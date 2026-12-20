/*
 * BGM作成ツール サンプル音源（録音した生楽器の音）  spec_detail §18
 * 音源フォルダーの manifest.json の楽器を登録し、音の高さ・強さに合うサンプルを選んで、読む速さとループを合わせた声（voice）を作る。
 * 声は instruments.js の renderEnv にそのまま渡せる。ほかのファイルは使わない（BgmEngine.Samples にぶら下がる）。
 * Node では loadWav(ids) が 音源/wav/ の WAV を、使う音源ID の分だけ読む。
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

	const dbToGain = (db) => Math.pow(10, (db || 0) / 20);

	// 音源を1つ登録する。data は manifest.json の楽器の項目に、audio（ファイル名 → { L, R }。R はモノラルなら無し）を足したもの
	function register(id, data) {
		const zoneOf = (s, extraDb) => {
			const a = data.audio[s.file];
			if (!a || !a.L || !a.L.length) throw new Error('音源 ' + id + ' の音がありません: ' + s.file);
			const n = a.L.length;
			const loop = s.loop ? { startSample: Math.max(0, s.loop.startSample), endSample: Math.min(n, s.loop.endSample) } : null;
			return {
				file: s.file, rootNote: s.rootNote, tuneCents: s.tuneCents || 0,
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

	// zones から、強さに合うものを選ぶ。別テイク（take）が複数あれば種 seed で選ぶ（同じ種なら同じテイク）
	function pickByVelocity(zones, vel, seed) {
		if (!zones.length) return null;
		const v = toVelocity(vel);
		const far = (z) => (v < z.minVelocity ? z.minVelocity - v : v > z.maxVelocity ? v - z.maxVelocity : 0);
		const near = Math.min(...zones.map(far));  // ふつうは 0。すき間があれば一番近い強さ
		const hit = zones.filter((z) => far(z) === near).sort((a, b) => a.take - b.take);
		return hit[hit.length > 1 ? mix(seed >>> 0) % hit.length : 0];
	}

	// 音の高さ midi・強さ vel（0～1）・種 seed に合うサンプル。音源が無い、音域から3半音より外なら null（合成で鳴らす）
	function pickSample(id, midi, vel, seed) {
		const inst = instruments.get(id);
		if (!inst || !inst.zones.length || !Number.isFinite(midi)) return null;
		const [lo, hi] = inst.range;
		if (midi < lo - RANGE_MARGIN || midi > hi + RANGE_MARGIN) return null;
		const n = Math.round(Math.max(lo, Math.min(hi, midi)));
		return pickByVelocity(inst.zones.filter((z) => n >= z.minNote && n <= z.maxNote), vel, seed);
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

	// サンプル zone を高さ freq（Hz）で鳴らす声 { L, R }。L・R は renderEnv の voice と同じ形の関数で、左右を別々に読む。
	// モノラルのサンプルは R が null。音量（楽器 ＋ 音の gainDb）も掛けてある
	function voice(zone, freq) {
		const midi = 69 + 12 * Math.log2(freq / 440);
		const ratio = Math.pow(2, (midi - zone.rootNote + zone.tuneCents / 100) / 12);
		return { L: reader(zone.L, ratio, zone.loop, zone.gain), R: zone.R ? reader(zone.R, ratio, zone.loop, zone.gain) : null };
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
	// 音源ID の一覧 ids を読んで登録する（もう読んだものは読み直さない）。読めなかった [{ id, reason }] を返す。root は音源フォルダー（既定は このファイルの隣の 音源/）
	function loadWav(ids, root) {
		if (!nodeRequire) throw new Error('loadWav は Node.js 専用です');
		const fs = nodeRequire('fs'), path = nodeRequire('path');
		const dir = root || path.join(__dirname, '音源');
		const failed = [];
		for (const id of new Set(ids)) {
			if (isReady(id)) continue;
			try {
				if (!manifest || manifest.root !== dir) {
					const m = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
					manifest = { root: dir, map: new Map(m.instruments.map((x) => [x.id, x])) };
				}
				const info = manifest.map.get(id);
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

	return { SR, RANGE_MARGIN, register, unregister, isReady, getInstrument, toVelocity, pickSample, voice, loadWav };
});
