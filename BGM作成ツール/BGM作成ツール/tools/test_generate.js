/*
 * 共通の作曲部の確認（開発用。配布には入れない）  spec_detail §6
 *   node tools/test_generate.js   … すべて通れば終了コード 0
 * check.js all からも呼ばれる。
 */
'use strict';
const E = require('../engine.js');
const C = E.Composer;
const S = E.Styles;

const STYLE = 'test_all';

function run() {
	let ok = true, count = 0;
	const t = (name, cond, detail) => {
		count++;
		if (!cond) { ok = false; console.log(`  NG: ${name}${detail ? '（' + detail + '）' : ''}`); }
	};
	const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
	const gen = (o) => E.generate(Object.assign({ style: STYLE, seed: 101, key: 0, bars: 16 }, o));

	// スタイル定義
	t('仮スタイルの定義にまちがいが無い', S.checkStyleDef(S.getStyle(STYLE)).length === 0, S.checkStyleDef(S.getStyle(STYLE)).join(' / '));
	t('仮スタイルは全役割を使う', S.ROLES.every((r) => S.getStyle(STYLE).parts.some((p) => p.role === r)));
	t('対応しない拍子はエラー', (() => { try { gen({ meter: '3/4' }); return false; } catch (e) { return /3\/4/.test(e.message); } })());

	// 4・16・64 小節
	for (const bars of [4, 16, 64]) {
		const s = gen({ bars });
		t(`${bars}小節：小節数`, s.bars === bars);
		t(`${bars}小節：曲データが正しい`, E.validateSong(s).length === 0, E.validateSong(s).join(' / '));
		t(`${bars}小節：全役割に音がある`, S.ROLES.every((r) => s.parts.some((p) => p.role === r && p.notes.length > 0)),
			s.parts.map((p) => p.id + ':' + p.notes.length).join(' '));
		t(`${bars}小節：音符が曲の中に収まる`, s.parts.every((p) => p.notes.every((n) => n.s >= 0 && n.s + n.l <= bars * 16)));
	}

	// ブロックの並び方
	t('standard 16ブロック', same(C.blockLabels('standard', 16), ['A', 'A2', 'B', 'A3', 'C', 'C2', 'B', 'A3', 'A', 'A2', 'B', 'A3', 'C', 'C2', 'B', 'A3']));
	t('standard 12ブロック', same(C.blockLabels('standard', 12), ['A', 'A2', 'B', 'A3', 'C', 'C2', 'A', 'A2', 'B', 'A3', 'B', 'A3']));
	t('standard 8ブロック（前と同じ）', same(C.blockLabels(8), ['A', 'A2', 'B', 'A3', 'A', 'A2', 'B', 'A3']));
	t('through', same(C.blockLabels('through', 4), ['A', 'B', 'C', 'D']));
	t('short', C.blockLabels('short', 1).length === 1);
	for (let n = 1; n <= 16; n++) t(`standard ${n}ブロックの数`, C.blockLabels('standard', n).length === n);

	// 同じ条件で2回 → 一致
	const a = gen({}), b = gen({});
	t('同じ条件で2回生成すると一致', same(a, b));
	t('シードが違えば変わる', !same(a.parts, gen({ seed: 102 }).parts));

	// 対旋律：メロディと同じ時刻に出ない・同時に同じ音を鳴らさない
	for (const s of [a, gen({ bars: 64, seed: 5 })]) {
		const mel = s.parts.find((p) => p.role === 'melody').notes;
		const cnt = s.parts.find((p) => p.role === 'counter').notes;
		const atSame = cnt.filter((c) => mel.some((m) => m.s === c.s));
		const unison = cnt.filter((c) => mel.some((m) => m.p === c.p && m.s < c.s + c.l && m.s + m.l > c.s));
		t(`対旋律がメロディと同じ時刻に出ない（シード${s.gen.seed}）`, atSame.length === 0, atSame.length + '個');
		t(`対旋律がメロディと同時に同じ音を鳴らさない（シード${s.gen.seed}）`, unison.length === 0, unison.length + '個');
	}

	// regeneratePart：そのパートだけ変わる
	const r = JSON.parse(JSON.stringify(a));
	r.parts.find((p) => p.id === 'chord').volume = 0.77;  // ミックス設定を変えておく
	C.regeneratePart(r, 'bass', 999);
	t('regeneratePart：ベースが変わる', !same(r.parts.find((p) => p.id === 'bass').notes, a.parts.find((p) => p.id === 'bass').notes));
	t('regeneratePart：他のパートは変わらない', r.parts.filter((p) => p.id !== 'bass').every((p) => same(p.notes, a.parts.find((q) => q.id === p.id).notes)));
	t('regeneratePart：ミックス設定が残る', r.parts.find((p) => p.id === 'chord').volume === 0.77);
	t('regeneratePart：partSeeds が更新される', r.gen.partSeeds.bass === 999);
	const r2 = JSON.parse(JSON.stringify(a));
	C.regeneratePart(r2, 'melody', 31);
	t('regeneratePart：メロディだけ変わる', r2.parts.filter((p) => p.id !== 'melody').every((p) => same(p.notes, a.parts.find((q) => q.id === p.id).notes)));

	// 進行：gen.progression があればそれ
	const pg = gen({ progression: 'I IV V-iii vi' });
	t('進行の指定が使われる', pg.gen.progression === 'I IV V-iii vi' && Object.values(pg.gen.progressionsUsed).every((x) => x === 'I IV V-iii vi'));
	t('進行の指定なし：候補から選ぶ', Object.values(a.gen.progressionsUsed).every((x) => S.getStyle(STYLE).progressions.includes(x)));
	t('進行の指定なし：A と B は別の進行', a.gen.progressionsUsed.A !== a.gen.progressionsUsed.B);
	// ベースの最初の音は進行の最初の和音の根音（調C・I なら C）
	t('進行に合わせてベースが鳴る', pg.parts.find((p) => p.id === 'bass').notes[0].p % 12 === 0);

	// regenerateWithProgression
	const w = JSON.parse(JSON.stringify(a));
	w.parts.find((p) => p.id === 'melody').volume = 0.31;
	w.parts.find((p) => p.id === 'melody').instrument = 'bell';
	const res = C.regenerateWithProgression(w, 'vi IV I V');
	t('regenerateWithProgression：読める進行で作り直せる', res.ok && res.song.gen.progression === 'vi IV I V');
	if (res.ok) {
		const m = res.song.parts.find((p) => p.id === 'melody');
		t('regenerateWithProgression：ミックス設定が残る', m.volume === 0.31 && m.instrument === 'bell');
		t('regenerateWithProgression：同じシード', res.song.gen.seed === a.gen.seed && same(res.song.gen.partSeeds, a.gen.partSeeds));
		t('regenerateWithProgression：音が変わる', !same(res.song.parts.find((p) => p.id === 'chord').notes, a.parts.find((p) => p.id === 'chord').notes));
		t('regenerateWithProgression：曲データが正しい', E.validateSong(res.song).length === 0);
	}
	const bad = C.regenerateWithProgression(w, 'I IV X V');
	t('regenerateWithProgression：読めない文字は位置と理由', !bad.ok && bad.pos === 5 && !!bad.reason);
	t('regenerateWithProgression：前の雰囲気の曲は対象外', !C.regenerateWithProgression(E.generate({ mood: 'calm', bpm: 120, key: 0, bars: 8, seed: 1 }), 'I IV V I').ok);

	// 明るめ（スタイルの任意設定）
	const br = gen({ bright: true });
	t('明るめ：gen に記録', br.gen.bright === true);
	t('明るめ：明るめの進行・音階から選ぶ', Object.values(br.gen.progressionsUsed).every((x) => S.getStyle(STYLE).bright.progressions.includes(x)) && br.gen.scale === 'major');
	const melRange = (song) => { const n = song.parts.find((p) => p.id === 'melody').notes.map((x) => x.p); return [Math.min(...n), Math.max(...n)]; };
	const [lo0, hi0] = melRange(a), [lo1, hi1] = melRange(br);
	t('メロディは範囲 65〜86 の中', lo0 >= 65 && hi0 <= 86, lo0 + '〜' + hi0);
	t('明るめ：メロディの範囲が3半音上がる（68〜89）', lo1 >= 68 && hi1 <= 89, lo1 + '〜' + hi1);
	t('明るめ：テンポが上がる', br.bpm === a.bpm + 8, a.bpm + ' → ' + br.bpm);

	console.log(`test_generate：${count} 件中 ${ok ? 'すべて OK' : 'NG があります'}`);
	return ok;
}


if (require.main === module) {
	let ok = false;
	try { ok = run(); }
	catch (e) { console.log('エラー: ' + e.stack); }
	process.exitCode = ok ? 0 : 1;
}

module.exports = { run };
