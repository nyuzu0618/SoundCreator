/*
 * check_licenses.js のテスト（開発用）。04d_02
 * 音源フォルダーの写しを一時フォルダーに作り、1か所ずつ壊して、その違反で失敗することを確かめる。
 * 検査は音声の中身を見ないので、写しの音声は空のファイルにする（本物の 音源/ は変えない）。
 *   node tools/test_licenses.js
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { inspect, DEFAULT_ROOT } = require('./check_licenses.js');

const AUDIO = /\.ogg$/i;

// 音声以外はそのまま、音声は空で写す（wav/ js/ は検査の対象外なので写さない）
function copyTree(from, to, top = true) {
	fs.mkdirSync(to, { recursive: true });
	for (const d of fs.readdirSync(from, { withFileTypes: true })) {
		if (top && (d.name === 'wav' || d.name === 'js')) continue;
		const a = path.join(from, d.name), b = path.join(to, d.name);
		if (d.isDirectory()) copyTree(a, b, false);
		else if (AUDIO.test(d.name)) fs.writeFileSync(b, '');
		else fs.copyFileSync(a, b);
	}
}

function run() {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bgm_license_'));
	const at = (f) => path.join(root, f);
	const read = (f) => fs.readFileSync(at(f), 'utf8');
	let ok = true;
	const report = (pass, name, detail) => { if (!pass) ok = false; console.log(`${pass ? 'OK' : 'NG'} ライセンス検査：${name}${detail ? '（' + detail + '）' : ''}`); };

	try {
		copyTree(DEFAULT_ROOT, root);
		// 本物の承認の状態に左右されないよう、写しの中だけ全部を承認済みにしてから壊す
		const approve = (text) => text.replace(/,(承認待ち|承認済み),[^,\r\n]*,[^,\r\n]*(?=\r?\n|$)/g, ',承認済み,テスト,2026-01-01');
		fs.writeFileSync(at('APPROVALS.csv'), approve(read('APPROVALS.csv')));
		const base = { credits: read('CREDITS.csv'), approvals: read('APPROVALS.csv'), manifest: read('manifest.json') };
		const r0 = inspect(root);
		report(r0.ok, '壊していない写しは合格', r0.errors[0] || r0.pending[0] || `音声 ${r0.files}件`);

		const inst = JSON.parse(base.manifest).instruments.find((x) => x.id === 'piano');
		const file = inst.samples[0].file;                       // 例：cc0/piano/….ogg
		const line = base.credits.split(/\r?\n/).find((l) => l.startsWith(file + ','));
		const editLine = (fn) => fs.writeFileSync(at('CREDITS.csv'), base.credits.replace(line, () => fn(line)));
		const evidence = /LICENSES\/VCSL\.txt/.exec(base.approvals)[0];

		// CC BY の楽器を1つ足した写し。author が空なら違反になる
		const addCcby = (author) => {
			const id = 'ccby_test', f = `ccby/${id}/a.ogg`;
			fs.mkdirSync(at(`ccby/${id}`), { recursive: true });
			fs.writeFileSync(at(f), '');
			const m = JSON.parse(base.manifest);
			m.instruments.push(Object.assign({}, inst, { id, displayName: 'テスト [CC BY]', licenseGroup: 'ccby', licenseLabel: 'CC BY', samples: [Object.assign({}, inst.samples[0], { file: f })] }));
			m.credits.push({ source: 'test/ccby' });
			fs.writeFileSync(at('manifest.json'), JSON.stringify(m));
			const add = (text, row) => text.replace(/\s*$/, '\n') + row + '\n';
			fs.writeFileSync(at('CREDITS.csv'), add(base.credits, `${f},テスト [CC BY],CC BY,CC-BY-4.0,https://creativecommons.org/licenses/by/4.0/,${author},Test,https://example.com/a,test/ccby,2026-01-01,なし,LIC-TEST`));
			fs.writeFileSync(at('APPROVALS.csv'), add(base.approvals, `LIC-TEST,test/ccby,CC BY,CC-BY-4.0,${evidence},2026-01-01,テスト,承認済み,テスト,2026-01-01`));
		};
		const reset = () => {
			fs.writeFileSync(at('CREDITS.csv'), base.credits);
			fs.writeFileSync(at('APPROVALS.csv'), base.approvals);
			fs.writeFileSync(at('manifest.json'), base.manifest);
			fs.rmSync(at('ccby'), { recursive: true, force: true });
			fs.rmSync(at('cc0/piano/unknown.ogg'), { force: true });
			fs.copyFileSync(path.join(DEFAULT_ROOT, evidence), at(evidence));
		};

		// 名前・壊し方・出るはずの違反。どれも --allow-pending でも失敗する
		const cases = [
			['記録の無い音', () => fs.writeFileSync(at('cc0/piano/unknown.ogg'), ''), /CREDITS\.csv に記録がない: cc0\/piano\/unknown\.ogg/],
			['CC-BY-NC-4.0', () => editLine((l) => l.replace(',CC0-1.0,', ',CC-BY-NC-4.0,')), /使えないライセンス \(CC-BY-NC-4\.0\)/],
			['CC BY の音が cc0/ にある', () => editLine((l) => l.replace(',CC0,CC0-1.0,', ',CC BY,CC-BY-4.0,')), /区分とフォルダーが合わない \(CC BY\)/],
			['CC BY の作者名が空', () => addCcby(''), /CC BY に必要な 作者 が空/],
			['ライセンス原文が無い', () => fs.rmSync(at(evidence)), /証拠ファイルがない: LICENSES\/VCSL\.txt/],
		];
		for (const [name, breakIt, want] of cases) {
			reset();
			breakIt();
			const r = inspect(root, true);
			const hit = r.errors.find((e) => want.test(e));
			report(!r.ok && !!hit, name + 'は失敗する', hit || `違反 ${r.errors.length}件：${r.errors[0] || 'なし'}`);
		}

		// 作者名のある CC BY は合格する（上の失敗が、作者名だけのせいだと確かめる）
		reset();
		addCcby('Test Author');
		const r1 = inspect(root);
		report(r1.ok, '記録のそろった CC BY は合格', r1.errors[0] || r1.pending[0]);

		// 承認待ち：付けなければ失敗、--allow-pending なら警告だけ
		reset();
		fs.writeFileSync(at('APPROVALS.csv'), base.approvals.replace(',承認済み,テスト,2026-01-01', ',承認待ち,,'));
		const p = inspect(root), q = inspect(root, true);
		report(!p.ok && p.pending.length === 1 && !p.errors.length, '承認待ちは失敗する', p.pending[0]);
		report(q.ok && q.pending.length === 1, '承認待ちは --allow-pending なら警告だけ', q.pending[0]);
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
	return ok;
}

if (require.main === module) process.exitCode = run() ? 0 : 1;

module.exports = { run };
