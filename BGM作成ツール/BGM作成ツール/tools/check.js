/*
 * 確認用スクリプト（開発用。配布には入れない）  spec_detail §16
 *   node tools/check.js song <曲データ.json> [--out 出力.wav]     … 曲データを書き出して調べる（kind ごとの基準。introLoop の --out は _intro / _loop の2つ）
 *   node tools/check.js hurry <曲データ.json> [倍率] [--out 出力.wav] … 急げ版（テンポ×倍率、既定 1.25）を書き出して調べる
 *   node tools/check.js style <スタイルID> <シード> [--out 出力.wav] … スタイル＋シードで作って調べる（16小節・調はシードで決まる）
 *   node tools/check.js wav <ファイル.wav> [--kind loop|jingle]   … WAV を直接調べる（既定は loop）
 *   node tools/check.js levels <a.wav> <b.wav> ...               … 強さレベル別：合計の最大音量
 *   node tools/check.js sfx <効果音データ.json> [--out 出力.wav]   … 効果音を書き出して調べる（NaN なし・最後が無音へ・最大音量が peak どおり・直前の間が無音）
 *   node tools/check.js importance <小.json> <中.json> ... [--out フォルダ] … 重要度の順に並べた効果音：上ほど長さ・RMS・最大音量が大きいか（--out で <name>.wav を書き出す）
 *   node tools/check.js all                                    … 下の TARGETS をまとめて調べる
 * 基準を外れたものがあれば終了コード 1。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const E = require('../engine.js');
const Sfx = require('../sfx.js');

const LIMIT_PEAK = 0.76;       // 最大音量の上限
const LIMIT_LEVELS_SUM = 1.0;  // 強さレベル別の合計の上限（未満）
const JINGLE_TAIL_MS = 10;     // ジングルの最後の何 ms を見るか
const JINGLE_END_MAX = 0.01;   // ジングルの最後のサンプルの上限
const SLOW_RENDER_MS = 30000;  // 書き出し時間の目安
const SFX_PEAK_LIMIT = 0.9;    // 効果音の最大音量の上限（重要度「特大」の目安）
const SFX_PEAK_TOL = 0.002;    // 効果音の最大音量と peak のずれの許容

// all で調べる対象
const TARGETS = [
	// 02_08：基本スタイル3つ × シード 101～103（前の雰囲気 calm / bright / intense を移したもの）
	...['basic_calm', 'basic_bright', 'basic_intense'].flatMap((id) => [101, 102, 103].map((seed) => ({ type: 'style', id, seed }))),
	{ type: 'test', file: './test_chords.js' },  // 02_03：音階と和音進行
	// 02_04：拍子とスウィング（sec＝ループの長さの秒数。BPM120・8小節）
	{ type: 'song', file: path.join(__dirname, 'samples', 'meter_3_4.json'), sec: 12 },
	{ type: 'song', file: path.join(__dirname, 'samples', 'meter_6_8.json'), sec: 12 },
	{ type: 'song', file: path.join(__dirname, 'samples', 'swing_4_4.json'), sec: 16 },
	// 02_05：共通の作曲部（仮スタイル test_all で 4・16・64 小節）と、そのテスト
	...[4, 16, 64].map((bars) => ({ type: 'def', style: 'test_all', seed: 101, bars })),
	{ type: 'test', file: './test_generate.js' },
	// 02_06：リバーブ（役割ごとの既定の送り量）。64小節・8パートは書き出し時間も見る。wet 0 なら送り量があっても前と同じ音
	...[4, 64].map((bars) => ({ type: 'reverb', style: 'test_all', seed: 101, bars })),
	{ type: 'reverb', file: path.join(__dirname, 'samples', 'meter_3_4.json') },
	{ type: 'reverb0', style: 'test_all', seed: 101, bars: 16 },
	// 02_07：曲の種類（ジングル・イントロ付きループ）と急げ版（ジングルは beats 6 拍＋余韻、イントロ付きループはイントロ2小節）
	{ type: 'song', file: path.join(__dirname, 'samples', 'jingle.json') },
	{ type: 'song', file: path.join(__dirname, 'samples', 'intro_loop.json') },
	{ type: 'hurry', file: path.join(__dirname, 'samples', 'intro_loop.json'), rate: 1.25 },
	{ type: 'hurry', file: path.join(__dirname, 'samples', 'swing_4_4.json'), rate: 1.5 },
	// 03_01：効果音エンジン（確認用の手作りデータ）と、今の画面の古い効果音9つ
	...['jump', 'coin', 'explosion', 'metal_hit', 'seq_fanfare', 'legacy_word'].map((n) => ({ type: 'sfx', file: path.join(__dirname, 'samples', `sfx_${n}.json`) })),
	{ type: 'sfxLegacy' },
	// 03_02：重要度（手作りの4つ。小 < 中 < 大 < 特大 で長さ・RMS・最大音量が大きくなる。直前の間・最大音量は重要度の既定値）
	// 03_03：おまかせ生成（全種類 × シード 101〜103 は種類ごとの既定の重要度。シード 101 は4つの重要度すべても）と、少し変える・変化版
	...Object.keys(Sfx.KINDS).flatMap((kind) => [101, 102, 103].map((seed) => ({ type: 'gen', kind, seed }))),
	...Object.keys(Sfx.KINDS).flatMap((kind) => Sfx.IMPORTANCES.map((importance) => ({ type: 'gen', kind, seed: 101, importance }))),
	...['jump', 'explosion', 'decide'].map((kind) => ({ type: 'var', kind, seed: 101 })),
	{ type: 'importance', name: '手作り', files: ['small', 'medium', 'large', 'huge'].map((n) => path.join(__dirname, 'samples', `sfx_importance_${n}.json`)) },
];

// ------------------------------------------------------------ 曲を作る
function songFromStyle(id, seed) {
	if (!E.getStyle(id)) throw new Error('スタイルIDが違います: ' + id + '（' + E.STYLES.map((x) => x.id).join(', ') + '）');
	return E.generate({ style: id, seed: Number(seed), bars: 16 });
}

// 送り量を消して、役割ごとの既定の送り量（Engine.REVERB_SENDS）でリバーブをかける
function withRoleSends(song, wet) {
	const s = JSON.parse(JSON.stringify(song));
	for (const p of s.parts) delete p.reverbSend;
	if (wet !== undefined) s.reverb = Object.assign({}, s.reverb, { wet });
	return s;
}

// wet 0 なら、送り量があっても送り量 0 の曲と1サンプルも違わないか
function checkReverbZero(name, song) {
	const dry = JSON.parse(JSON.stringify(song));
	for (const p of dry.parts) p.reverbSend = 0;
	const a = E.render(dry), b = E.render(withRoleSends(song, 0));
	const ok = Buffer.from(E.toWav(a.left, a.right)).equals(Buffer.from(E.toWav(b.left, b.right)));
	console.log(`${ok ? 'OK' : 'NG'} ${name}: リバーブ 0 なら送り量 0 と同じ音`);
	return ok;
}

function renderSong(song, rate) {
	const t0 = Date.now();
	const r = rate === undefined ? E.render(song) : E.renderHurry(song, rate);
	return { audio: { left: r.left, right: r.right, intro: r.intro, loop: r.loop }, ms: Date.now() - t0 };
}

// ------------------------------------------------------------ WAV を読む（16bit PCM）
function readWav(file) {
	const b = fs.readFileSync(file);
	if (b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WAVE') throw new Error(file + ': WAV ではありません');
	let o = 12, ch = 2, bits = 16, sr = E.SR, data = null;
	while (o + 8 <= b.length) {
		const id = b.toString('ascii', o, o + 4), size = b.readUInt32LE(o + 4);
		if (id === 'fmt ') { ch = b.readUInt16LE(o + 10); sr = b.readUInt32LE(o + 12); bits = b.readUInt16LE(o + 22); }
		else if (id === 'data') data = b.subarray(o + 8, o + 8 + size);
		o += 8 + size + (size & 1);
	}
	if (!data) throw new Error(file + ': data がありません');
	if (bits !== 16) throw new Error(file + ': 16bit 以外は未対応');
	const n = Math.floor(data.length / (2 * ch));
	const left = new Float32Array(n), right = new Float32Array(n);
	for (let i = 0; i < n; i++) {
		left[i] = data.readInt16LE(i * 2 * ch) / 32767;
		right[i] = ch > 1 ? data.readInt16LE(i * 2 * ch + 2) / 32767 : left[i];
	}
	return { left, right, sampleRate: sr };
}

// ------------------------------------------------------------ 調べる
function measure(a) {
	const L = a.left.length;
	let peak = 0, sum = 0, maxStep = 0, bad = 0;
	for (let i = 0; i < L; i++) {
		const l = a.left[i], r = a.right[i];
		if (!Number.isFinite(l) || !Number.isFinite(r)) { bad++; continue; }
		peak = Math.max(peak, Math.abs(l), Math.abs(r));
		sum += (l * l + r * r) / 2;
		if (i > 0) maxStep = Math.max(maxStep, Math.abs(l - a.left[i - 1]), Math.abs(r - a.right[i - 1]));
	}
	const seam = L ? Math.max(Math.abs(a.left[0] - a.left[L - 1]), Math.abs(a.right[0] - a.right[L - 1])) : 0;
	return { length: L, peak, rms: L ? Math.sqrt(sum / L) : 0, seam, maxStep, bad };
}

// kind: 'loop' | 'jingle' | 'introLoop'。戻り値は { m, errors }
function check(a, kind, opts) {
	opts = opts || {};
	const sr = a.sampleRate || E.SR;
	const m = measure(a);
	const errors = [];
	if (m.length === 0) errors.push('長さが 0');
	if (m.bad) errors.push(`数値でない値が ${m.bad} 個`);
	if (m.peak > LIMIT_PEAK) errors.push(`最大音量 ${m.peak.toFixed(3)} > ${LIMIT_PEAK}`);
	if (kind === 'loop' || kind === 'introLoop') {
		const loop = opts.loop ? measure(opts.loop) : m;
		if (loop.seam > loop.maxStep) errors.push(`つなぎ目の段差 ${loop.seam.toFixed(4)} > 曲中の最大 ${loop.maxStep.toFixed(4)}`);
	}
	if (kind === 'introLoop' && opts.introSamples !== undefined && opts.intro && opts.intro.left.length !== opts.introSamples) {
		errors.push(`イントロの長さ ${opts.intro.left.length} ≠ ${opts.introSamples} サンプル`);
	}
	if (kind === 'jingle') errors.push(...tailErrors(a, m.length, sr));
	if (opts.ms !== undefined && opts.ms > SLOW_RENDER_MS) console.log(`  ※書き出しに ${(opts.ms / 1000).toFixed(1)}秒（目安 ${SLOW_RENDER_MS / 1000}秒）`);
	return { m, errors };
}

// 最後の JINGLE_TAIL_MS が無音へ向かって小さくなっているか（ジングル・効果音）
function tailErrors(a, len, sr) {
	const errors = [];
	const n = Math.min(len, Math.round(sr * JINGLE_TAIL_MS / 1000));
	const seg = Math.max(1, Math.floor(n / 4)), start = len - n;
	let prev = Infinity;
	for (let k = 0; k < 4 && n > 0; k++) {
		let mx = 0;
		for (let i = start + k * seg; i < Math.min(len, start + (k + 1) * seg); i++) mx = Math.max(mx, Math.abs(a.left[i]), Math.abs(a.right[i]));
		if (mx > prev + 1e-4) { errors.push(`最後の ${JINGLE_TAIL_MS}ms が小さくなっていない`); break; }
		prev = mx;
	}
	const end = Math.max(Math.abs(a.left[len - 1] || 0), Math.abs(a.right[len - 1] || 0));
	if (end > JINGLE_END_MAX) errors.push(`最後のサンプル ${end.toFixed(4)} > ${JINGLE_END_MAX}`);
	return errors;
}

// ------------------------------------------------------------ 効果音  spec_detail §13
// 基準：NaN なし・最後が無音へ向かう・最大音量が peak どおり（上限 0.9）・頭の直前の間がぴったり無音・同じデータなら同じ音
function checkSfx(name, data, out) {
	const errs = Sfx.validate(data);
	if (errs.length) { console.log(`NG 効果音 ${name}: 効果音データのまちがい：${errs.join(' / ')}`); return false; }
	const d = Sfx.normalize(data);
	const t0 = Date.now();
	const a = Sfx.render(data);
	const ms = Date.now() - t0;
	const m = measure(a);
	const errors = [];
	if (m.length === 0) errors.push('長さが 0');
	if (m.bad) errors.push(`数値でない値が ${m.bad} 個`);
	if (Math.abs(m.peak - d.peak) > SFX_PEAK_TOL) errors.push(`最大音量 ${m.peak.toFixed(3)} ≠ 指定 ${d.peak}`);
	if (m.peak > SFX_PEAK_LIMIT + 1e-6) errors.push(`最大音量 ${m.peak.toFixed(3)} > ${SFX_PEAK_LIMIT}`);
	errors.push(...tailErrors(a, m.length, a.sampleRate || E.SR));
	const pre = Math.round(E.SR * d.preGap / 1000);
	let preBad = 0;
	for (let i = 0; i < Math.min(pre, m.length); i++) if (a.left[i] !== 0 || a.right[i] !== 0) preBad++;
	if (preBad) errors.push(`直前の間（${d.preGap}ms）に音が ${preBad} サンプル`);
	if (pre >= m.length) errors.push('直前の間のあとに音がない');
	const b = Sfx.render(JSON.parse(JSON.stringify(data)));
	if (!Buffer.from(E.toWav(a.left, a.right)).equals(Buffer.from(E.toWav(b.left, b.right)))) errors.push('同じデータで同じ音にならない');
	if (out) writeWav(out, a);
	console.log(`${errors.length ? 'NG' : 'OK'} 効果音 ${name}: ${(m.length / E.SR * 1000).toFixed(0)}ms（直前の間 ${d.preGap}ms）  層 ${d.layers.length}  ` +
		`重要度 ${d.importance}  最大音量 ${m.peak.toFixed(3)}（指定 ${d.peak}）  RMS ${m.rms.toFixed(3)}  NaN ${m.bad}  書き出し ${ms}ms`);
	for (const e of errors) console.log('   - ' + e);
	return errors.length === 0;
}

// 長さ（直前の間を除く ms）・層の数・直前の間が重要度の範囲に入っているか
function rangeErrors(d, ms) {
	const imp = Sfx.IMPORTANCE[d.importance], errors = [];
	if (ms < imp.length[0] || ms > imp.length[1]) errors.push(`長さ ${ms.toFixed(0)}ms が ${imp.label} の範囲 ${imp.length.join('〜')}ms の外`);
	if (d.layers.length < imp.layers[0] || d.layers.length > imp.layers[1]) errors.push(`層 ${d.layers.length} が ${imp.label} の範囲 ${imp.layers.join('〜')} の外`);
	if (d.preGap < imp.preGap[0] || d.preGap > imp.preGap[1]) errors.push(`直前の間 ${d.preGap}ms が ${imp.label} の範囲 ${imp.preGap.join('〜')}ms の外`);
	return errors;
}

// おまかせ生成：基準（checkSfx）と重要度の範囲。同じ種類・シード・重要度なら同じデータか
function checkGenerate(kind, seed, importance) {
	const name = `${kind} シード${seed}` + (importance ? ` ${importance}` : '');
	const d = Sfx.generate(kind, seed, importance);
	let ok = checkSfx(name, d);
	const errors = rangeErrors(Sfx.normalize(d), Sfx.soundMs(d));
	if (JSON.stringify(Sfx.generate(kind, seed, importance)) !== JSON.stringify(d)) errors.push('同じ種類・シードで同じデータにならない');
	if (importance && d.importance !== importance) errors.push(`重要度が ${d.importance}（${importance} のはず）`);
	for (const e of errors) console.log(`   - ${name}：${e}`);
	return ok && errors.length === 0;
}

// 少し変える・変化版：名前・数・もとと違うこと・基準
function checkVariations(kind, seed) {
	const base = Sfx.generate(kind, seed);
	const errors = [];
	const m = Sfx.mutate(base, seed + 1);
	if (Sfx.validate(m).length) errors.push('少し変えたデータにまちがい：' + Sfx.validate(m).join(' / '));
	if (JSON.stringify(m.layers) === JSON.stringify(base.layers)) errors.push('少し変えても同じ');
	const one = Sfx.variations(base, 1);
	if (one.length !== 1 || one[0].name !== base.name) errors.push('変化版1個の名前が ' + (one[0] && one[0].name));
	const list = Sfx.variations(base, 8);
	if (list.length !== 8) errors.push('変化版の数が ' + list.length);
	list.forEach((d, i) => { if (d.name !== `${base.name}_${i + 1}`) errors.push('変化版の名前が ' + d.name); });
	const pitch = (d) => { const l = Sfx.normalize(d).layers[0]; return l.type === 'seq' ? l.notes[0][0] : l.freq; };
	const f0 = pitch(base);
	for (const d of list.slice(1)) {
		const f = pitch(d);
		if (Math.abs(f / f0 - 1) > 0.031) errors.push(`${d.name} の高さのずれ ${((f / f0 - 1) * 100).toFixed(1)}%（±3% まで）`);
		const pk = Sfx.normalize(d).peak / Sfx.normalize(base).peak;
		if (Math.abs(pk - 1) > 0.101) errors.push(`${d.name} の音量のずれ ${((pk - 1) * 100).toFixed(1)}%（±10% まで）`);
	}
	if (new Set(list.map((d) => JSON.stringify(d.layers))).size !== 8) errors.push('同じ変化版がある');
	let ok = true;
	for (const d of [m, ...list]) {
		const a = Sfx.render(d), mm = measure(a);
		if (mm.bad || tailErrors(a, mm.length, E.SR).length) { ok = false; errors.push(d.name + ' が基準を外れた'); }
	}
	console.log(`${errors.length ? 'NG' : 'OK'} 変化版 ${kind} シード${seed}: 少し変える＋変化版8個（${list.map((d) => d.name).join(' ')}）`);
	for (const e of errors) console.log('   - ' + e);
	return ok && errors.length === 0;
}

function readSfxFile(file) { return { name: path.basename(file), data: JSON.parse(fs.readFileSync(file, 'utf8')) }; }

// 同じセットの中で、重要度が上の音ほど長さ・RMS・最大音量が大きいか（spec_detail §13）。
// あわせて、1つずつの基準（checkSfx）と、長さ（直前の間を除く）・層の数・直前の間が重要度の範囲に入っているかも見る。
// RMS は直前の間を除いた音の部分で測る。list は [{ name, data }]、outDir を渡すと <name>.wav を書き出す
function checkImportance(setName, list, outDir) {
	let ok = true;
	const rows = list.map(({ name, data }) => {
		const d = Sfx.normalize(data);
		ok = checkSfx(name, data, outDir ? path.join(outDir, d.name + '.wav') : null) && ok;
		const a = Sfx.render(data), pre = Math.round(E.SR * d.preGap / 1000);
		const body = measure({ left: a.left.subarray(pre), right: a.right.subarray(pre) });
		const errors = rangeErrors(d, body.length / E.SR * 1000);
		return { name, d, rank: Sfx.IMPORTANCES.indexOf(d.importance), length: a.left.length, rms: body.rms, peak: body.peak, errors };
	});
	const errors = [];
	for (const r of rows) for (const e of r.errors) errors.push(`${r.name}：${e}`);
	for (let i = 1; i < rows.length; i++) {
		const p = rows[i - 1], r = rows[i];
		if (r.rank <= p.rank) { errors.push(`${r.name} の重要度が ${p.name} より上ではない（重要度の順に並べる）`); continue; }
		for (const [key, label] of [['length', '長さ'], ['rms', 'RMS'], ['peak', '最大音量']]) {
			if (!(r[key] > p[key])) errors.push(`${r.name} の${label}が ${p.name} 以下`);
		}
	}
	console.log(`${errors.length ? 'NG' : 'OK'} 重要度の順 ${setName}: ` + rows.map((r) =>
		`${Sfx.IMPORTANCE[r.d.importance].label} ${(r.length / E.SR * 1000).toFixed(0)}ms/RMS ${r.rms.toFixed(3)}/最大 ${r.peak.toFixed(2)}`).join(' < '));
	for (const e of errors) console.log('   - ' + e);
	return ok && errors.length === 0;
}

function songKind(song) { return song.kind || 'loop'; }

function print(name, a, res, ms) {
	const m = res.m, sr = a.sampleRate || E.SR;
	console.log(`${res.errors.length ? 'NG' : 'OK'} ${name}: ${(m.length / sr).toFixed(2)}秒  最大音量 ${m.peak.toFixed(3)}  RMS ${m.rms.toFixed(3)}  ` +
		`つなぎ目の段差 ${m.seam.toFixed(4)}（曲中の最大 ${m.maxStep.toFixed(4)}）  NaN ${m.bad}` + (ms !== undefined ? `  書き出し ${ms}ms` : ''));
	for (const e of res.errors) console.log('   - ' + e);
	return res.errors.length === 0;
}

// rate を渡すと急げ版（E.renderHurry）で書き出す
function checkSong(name, song, out, rate) {
	const errs = E.validateSong(song);
	if (errs.length) { console.log(`NG ${name}: 曲データのまちがい：${errs.join(' / ')}`); return false; }
	const { audio, ms } = renderSong(song, rate);
	audio.sampleRate = E.SR;
	const kind = songKind(song);
	const opts = { ms };
	if (kind === 'introLoop' && audio.intro) {
		const n = E.normalizeSong(song);
		if (rate !== undefined) n.bpm = Math.min(300, Math.max(30, n.bpm * Math.min(E.Engine.HURRY_RATE.max, Math.max(E.Engine.HURRY_RATE.min, rate))));
		opts.intro = audio.intro; opts.loop = audio.loop;
		opts.introSamples = Math.round(n.introBars * E.stepsPerBar(n) * E.Engine.stepSamples(n));
	}
	if (out) {
		if (kind === 'introLoop' && audio.intro) {
			const base = out.replace(/\.wav$/i, '');
			writeWav(base + '_intro.wav', audio.intro);
			writeWav(base + '_loop.wav', audio.loop);
		}
		else writeWav(out, audio);
	}
	const ok = print(name, audio, check(audio, kind, opts), ms);
	if (opts.intro) console.log(`   イントロ ${opts.intro.left.length} サンプル（${opts.introSamples} のはず）・ループ ${(opts.loop.left.length / E.SR).toFixed(2)}秒`);
	return ok;
}

// ループの長さ（秒）が拍子・BPM・小節数に合っているか
function checkSeconds(name, song, sec) {
	const got = E.lengthSeconds(E.normalizeSong(song));
	const ok = Math.abs(got - sec) < 0.001;
	console.log(`${ok ? 'OK' : 'NG'} ${name}: 長さ ${got.toFixed(3)} 秒（${sec} 秒のはず）`);
	return ok;
}

function checkWav(file, kind) {
	const a = readWav(file);
	return print(path.basename(file), a, check(a, kind || 'loop'));
}

function checkLevels(files) {
	const list = files.map(readWav);
	const n = Math.max(...list.map((a) => a.left.length));
	let peak = 0;
	for (let i = 0; i < n; i++) {
		let l = 0, r = 0;
		for (const a of list) { l += a.left[i] || 0; r += a.right[i] || 0; }
		peak = Math.max(peak, Math.abs(l), Math.abs(r));
	}
	const ok = peak < LIMIT_LEVELS_SUM;
	console.log(`${ok ? 'OK' : 'NG'} 強さレベル ${files.length}本の合計: 最大音量 ${peak.toFixed(3)}（${LIMIT_LEVELS_SUM} 未満）`);
	return ok;
}

function writeWav(file, a) {
	fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
	fs.writeFileSync(file, E.toWav(a.left, a.right));
}

// ------------------------------------------------------------ コマンド
function main(argv) {
	const outAt = argv.indexOf('--out');
	const out = outAt >= 0 ? argv.splice(outAt, 2)[1] : null;
	const kindAt = argv.indexOf('--kind');
	const kind = kindAt >= 0 ? argv.splice(kindAt, 2)[1] : null;
	const [cmd, ...args] = argv;
	if (cmd === 'hurry') {
		const song = JSON.parse(fs.readFileSync(args[0], 'utf8'));
		const rate = args[1] === undefined ? E.Engine.HURRY_RATE.def : Number(args[1]);
		return checkSong(`急げ版×${rate} ${path.basename(args[0])}`, song, out, rate);
	}
	if (cmd === 'song') {
		const song = JSON.parse(fs.readFileSync(args[0], 'utf8'));
		return checkSong(path.basename(args[0]), song, out);
	}
	if (cmd === 'style') return checkSong(`${args[0]} シード${args[1]}`, songFromStyle(args[0], args[1]), out);
	if (cmd === 'importance') return checkImportance('指定の' + args.length + 'つ', args.map(readSfxFile), out);
	if (cmd === 'sfx') return checkSfx(path.basename(args[0]), JSON.parse(fs.readFileSync(args[0], 'utf8')), out);
	if (cmd === 'wav') return checkWav(args[0], kind);
	if (cmd === 'levels') return checkLevels(args);
	if (cmd === 'all') {
		let ok = true;
		for (const t of TARGETS) {
			if (t.type === 'style') ok = checkSong(`${t.id} シード${t.seed}`, songFromStyle(t.id, t.seed)) && ok;
			else if (t.type === 'song') {
				const song = JSON.parse(fs.readFileSync(t.file, 'utf8'));
				ok = checkSong(path.basename(t.file), song) && ok;
				if (t.sec !== undefined) ok = checkSeconds(path.basename(t.file), song, t.sec) && ok;
			}
			else if (t.type === 'hurry') {
				const song = JSON.parse(fs.readFileSync(t.file, 'utf8'));
				ok = checkSong(`急げ版×${t.rate} ${path.basename(t.file)}`, song, null, t.rate) && ok;
			}
			else if (t.type === 'sfx') ok = checkSfx(path.basename(t.file), JSON.parse(fs.readFileSync(t.file, 'utf8'))) && ok;
			else if (t.type === 'gen') ok = checkGenerate(t.kind, t.seed, t.importance) && ok;
			else if (t.type === 'var') ok = checkVariations(t.kind, t.seed) && ok;
			else if (t.type === 'importance') ok = checkImportance(t.name, t.files.map(readSfxFile)) && ok;
			else if (t.type === 'sfxLegacy') for (const se of Sfx.PRESETS) ok = checkSfx(se.file + '（古い形）', se) && ok;
			else if (t.type === 'wav') ok = checkWav(t.file, t.kind) && ok;
			else if (t.type === 'test') ok = require(t.file).run() && ok;
			else if (t.type === 'reverb') {
				const song = t.file ? JSON.parse(fs.readFileSync(t.file, 'utf8')) : E.generate({ style: t.style, seed: t.seed, key: 0, bars: t.bars });
				ok = checkSong('リバーブあり ' + (t.file ? path.basename(t.file) : `${t.style} シード${t.seed} ${t.bars}小節`), withRoleSends(song)) && ok;
			}
			else if (t.type === 'reverb0') ok = checkReverbZero(`${t.style} シード${t.seed} ${t.bars}小節`, E.generate({ style: t.style, seed: t.seed, key: 0, bars: t.bars })) && ok;
			else if (t.type === 'def') ok = checkSong(`${t.style} シード${t.seed} ${t.bars}小節`, E.generate({ style: t.style, seed: t.seed, key: 0, bars: t.bars })) && ok;
		}
		console.log(ok ? 'すべて OK' : 'NG があります');
		return ok;
	}
	console.log('使い方は tools/check.js の先頭のコメントを見てください');
	return false;
}

if (require.main === module) {
	let ok = false;
	try { ok = main(process.argv.slice(2)); }
	catch (e) { console.log('エラー: ' + e.message); }
	process.exitCode = ok ? 0 : 1;
}

module.exports = { readWav, measure, check, checkSfx, checkSong, checkWav, checkLevels, songFromStyle };
