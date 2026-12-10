/*
 * 音階と和音進行の確認（開発用。配布には入れない）  spec_detail §4
 *   node tools/test_chords.js   … すべて通れば終了コード 0
 * check.js all からも呼ばれる。
 */
'use strict';
const C = require('../composer.js');

const PC = { C: 0, 'C#': 1, Db: 1, D: 2, Eb: 3, E: 4, F: 5, 'F#': 6, G: 7, Ab: 8, A: 9, Bb: 10, B: 11 };

function run() {
	let ok = true, count = 0;
	const t = (name, cond, detail) => {
		count++;
		if (!cond) { ok = false; console.log(`  NG: ${name}${detail ? '（' + detail + '）' : ''}`); }
	};
	const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

	// 音階の表（12種類）
	const scales = {
		major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], dorian: [0, 2, 3, 5, 7, 9, 10],
		phrygian: [0, 1, 3, 5, 7, 8, 10], lydian: [0, 2, 4, 6, 7, 9, 11], mixolydian: [0, 2, 4, 5, 7, 9, 10],
		locrian: [0, 1, 3, 5, 6, 8, 10], harmonicMinor: [0, 2, 3, 5, 7, 8, 11], majorPenta: [0, 2, 4, 7, 9],
		minorPenta: [0, 3, 5, 7, 10], wholeTone: [0, 2, 4, 6, 8, 10], chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
	};
	t('音階は12種類', Object.keys(C.SCALES).length === 12, Object.keys(C.SCALES).length + '種類');
	for (const id in scales) {
		t(`音階 ${id}`, eq(C.SCALES[id], scales[id]), JSON.stringify(C.SCALES[id]));
		t(`音階の名前 ${id}`, typeof C.SCALE_NAMES[id] === 'string');
	}

	// spec_detail §4 の例（調 C）。音名で比べる
	const one = (text) => { const r = C.parseProgression(text); return r.ok ? r.bars[0][0] : null; };
	const examples = [
		['bVI', ['Ab', 'C', 'Eb']], ['V7', ['G', 'B', 'D', 'F']], ['ii7', ['D', 'F', 'A', 'C']],
		['Isus4', ['C', 'F', 'G']], ['vii°', ['B', 'D', 'F']],
	];
	for (const [text, names] of examples) {
		const c = one(text);
		if (!c) { t(`例 ${text} が読める`, false); continue; }
		const midi = C.chordTones(c, 0, 4);
		const pcs = midi.map((m) => m % 12);
		t(`例 ${text}`, eq(pcs, names.map((n) => PC[n])), midi.map(C.noteName).join(' '));
		t(`例 ${text} の元の文字`, c.text === text);
	}
	// 主音からの半音と MIDI 番号
	t('bVI の主音からの半音は 8', one('bVI') && one('bVI').root === 8);
	t('#IV の主音からの半音は 6', one('#IV') && one('#IV').root === 6);
	t('bVII の主音からの半音は 10', one('bVII') && one('bVII').root === 10);
	t('I（調C・オクターブ4）は 60 64 67', eq(C.chordTones(one('I'), 0, 4), [60, 64, 67]));
	t('vi（調D・オクターブ3）は 59 62 66', eq(C.chordTones(one('vi'), 2, 3), [59, 62, 66]));
	t('大文字7はドミナント7', eq(one('I7').tones, [0, 4, 7, 10]));
	t('小文字7は m7', eq(one('i7').tones, [0, 3, 7, 10]));
	t('maj7', eq(one('IVmaj7').tones, [0, 4, 7, 11]));
	t('dim と ° は同じ', eq(one('viidim').tones, one('vii°').tones));
	t('aug と + は同じ', eq(one('IIIaug').tones, one('III+').tones) && eq(one('III+').tones, [0, 4, 8]));
	t('sus2', eq(one('Vsus2').tones, [0, 2, 7]));
	t('add9', eq(one('Iadd9').tones, [0, 4, 7, 14]));
	t('6', eq(one('IV6').tones, [0, 4, 7, 9]));

	// IV V-iii vi：3小節、2小節目に和音2つ
	const p = C.parseProgression('IV V-iii vi');
	t('IV V-iii vi が読める', p.ok, p.message);
	if (p.ok) {
		t('IV V-iii vi は3小節', p.bars.length === 3, p.bars.length + '小節');
		t('2小節目は和音2つ（V と iii）', p.bars[1].length === 2 && p.bars[1][0].text === 'V' && p.bars[1][1].text === 'iii');
		t('iii は短3和音', eq(p.bars[1][1].tones, [0, 3, 7]) && p.bars[1][1].root === 4);
	}

	// | は無視
	const a = C.parseProgression('i bVI | bVII i');
	const b = C.parseProgression('i bVI bVII i');
	t('| を無視する', a.ok && b.ok && eq(a.bars, b.bars), a.message);
	const c2 = C.parseProgression('|I|IV|');
	t('| だけで区切っても読める', c2.ok && c2.bars.length === 2, c2.message);

	// 読めない文字のエラー（位置は 0 から）
	const err = (text, pos) => {
		const r = C.parseProgression(text);
		t(`「${text}」はエラー（位置 ${pos}）`, !r.ok && r.pos === pos && typeof r.reason === 'string' && r.reason.length > 0,
			r.ok ? '読めてしまった' : `位置 ${r.pos}：${r.reason}`);
	};
	err('I IV X V', 5);       // 度数が読めない
	err('I Vx', 3);           // 種類が読めない
	err('I IV-V-vi', 2);      // 1小節に3つ
	err('I IV-', 4);          // - の後ろが空
	err('Vi', 1);             // 大文字と小文字が混ざっている（V の後ろの i）
	err('', 0);               // 和音が無い
	err('ii7 V7 Imaj9', 8);   // maj9 は無い

	console.log(`test_chords：${count} 件中 ${ok ? 'すべて OK' : 'NG があります'}`);
	return ok;
}

if (require.main === module) {
	let ok = false;
	try { ok = run(); }
	catch (e) { console.log('エラー: ' + e.message); }
	process.exitCode = ok ? 0 : 1;
}

module.exports = { run };
