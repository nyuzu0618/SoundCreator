#!/usr/bin/env node
// 画面用のサンプル音源を作る（spec_detail §18）。音源/ の OGG を base64 にして、音源/js/<音源ID>.js に1楽器ずつ書く。
// 使い方: node tools/build_samples.js [音源ID ...]
//   音源ID を省くと、cc0/ の全楽器と、対応表・奏法・ドラムで使う音源のすべて。音源/（OGG か manifest.json）を変えたら作り直す
// HTML を file:// で開くと fetch で音を読めないため、画面は <script> でこの .js を読む（samples.js の load → receive）
'use strict';
const fs = require('fs');
const path = require('path');
const S = require('../samples.js');

const ROOT = path.join(__dirname, '..', '音源');
const OUT = path.join(ROOT, 'js');
const DRUM_NUMBERS = 14;  // キットの番号 0〜13

// 対応表に出てくる音源ID（[この高さ以下, 音源ID] の並びと、音源ID だけの両方がある）
function mappedIds() {
	const ids = new Set();
	const add = (m) => { for (const id of Array.isArray(m) ? m.map((x) => x[1]) : [m]) if (id) ids.add(id); };
	Object.values(S.SAMPLE_MAP).forEach(add);
	Object.values(S.ARTIC_MAP).forEach((byArtic) => Object.values(byArtic).forEach(add));
	for (const kit of Object.keys(S.DRUM_MAP)) for (let n = 0; n < DRUM_NUMBERS; n++) add(S.resolveDrum(kit, n));
	return ids;
}

function build(info) {
	const ogg = {};
	for (const s of info.samples || info.pads.flatMap((p) => p.samples)) {
		if (ogg[s.file]) continue;
		const b = fs.readFileSync(path.join(ROOT, s.file));
		// Git LFS の中身を取っていないと、OGG の代わりに短い文字のファイルが入っている
		if (b.toString('latin1', 0, 4) !== 'OggS') throw new Error(s.file + ' が OGG ではありません（git lfs pull が要るかもしれません）');
		ogg[s.file] = b.toString('base64');
	}
	const text = '/* tools/build_samples.js が作ったファイル（手で直さない） */\n' +
		`BgmEngine.Samples.receive(${JSON.stringify(info.id)}, ${JSON.stringify(info)}, ${JSON.stringify(ogg)});\n`;
	fs.writeFileSync(path.join(OUT, info.id + '.js'), text);
	return { files: Object.keys(ogg).length, bytes: Buffer.byteLength(text) };
}

const all = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8')).instruments;
const mapped = mappedIds();
const args = process.argv.slice(2);
const ids = args.length ? args : [...new Set([...all.filter((x) => x.licenseGroup === 'cc0').map((x) => x.id), ...mapped])];

fs.mkdirSync(OUT, { recursive: true });
let files = 0, bytes = 0, bad = 0;
for (const id of ids) {
	try {
		const info = all.find((x) => x.id === id);
		if (!info) throw new Error('manifest.json にない音源ID です');
		const r = build(info);
		files += r.files; bytes += r.bytes;
	} catch (e) { bad++; console.error(`NG ${id}：${e.message}`); }
}
console.log(`音源/js/ に ${ids.length - bad} 楽器（音 ${files} 個、${(bytes / 1048576).toFixed(1)} MB）を書きました`);
if (bad) process.exitCode = 1;
