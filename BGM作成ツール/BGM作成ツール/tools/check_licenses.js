#!/usr/bin/env node
// 音源ライセンスの自動検査。違反が1件でもあれば終了コード1で止まる。
// 使い方: node tools/check_licenses.js [サンプル集のフォルダー] [--allow-pending]（フォルダーの既定は ../音源）
//   node tools/check.js license [--allow-pending] でも同じ検査をする
//   --allow-pending … 承認待ちを警告にとどめる(手元での開発専用。公開用ビルドでは使わない)
'use strict';
const { readFileSync, readdirSync, existsSync } = require('fs');
const { join, relative, sep } = require('path');

const DEFAULT_ROOT = join(__dirname, '..', '音源');

// 区分ごとの決まり(LICENSE_POLICY.md 1章)
const GROUPS = {
  cc0: { label: 'CC0', licenses: ['CC0-1.0'] },
  pd: { label: 'PD', licenses: ['Public-Domain'] },
  original: { label: '自作', licenses: ['Original'] },
  ccby: { label: 'CC BY', licenses: ['CC-BY-4.0', 'CC-BY-3.0'] },
};

const GENERATED = /^(wav|js)(\/|$)/;  // cc0/ などの OGG から作った同じ音（WAV・画面用の JS）は調べない

function parseCsv(path) {
  const text = readFileSync(path, 'utf8').replace(/^\uFEFF/, '');
  const rows = [[]];
  let cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { rows.at(-1).push(cell); cell = ''; }
    else if (c === '\n') { rows.at(-1).push(cell.replace(/\r$/, '')); cell = ''; rows.push([]); }
    else cell += c;
  }
  if (cell || rows.at(-1).length) rows.at(-1).push(cell);
  const [head, ...body] = rows.filter((r) => r.length > 1);
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()])));
}

// 検査する。結果は { ok, errors, pending, files, instruments }（表示はしない）
function inspect(root = DEFAULT_ROOT, allowPending = false) {
  const errors = [], pending = new Set();
  const err = (m) => errors.push(m);

  const manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'));
  const credits = new Map();
  for (const r of parseCsv(join(root, 'CREDITS.csv'))) {
    if (credits.has(r['ファイル'])) err(`CREDITS.csv に重複: ${r['ファイル']}`);
    credits.set(r['ファイル'], r);
  }
  const approvals = new Map(parseCsv(join(root, 'APPROVALS.csv')).map((r) => [`${r['確認チケット']}|${r['配布元']}`, r]));

  const onDisk = readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((d) => d.isFile() && !GENERATED.test(relative(root, d.parentPath ?? d.path).split(sep).join('/')) && /\.(ogg|wav|flac|mp3|m4a|aac|opus|webm|aiff?)$/i.test(d.name))
    .map((d) => relative(root, join(d.parentPath ?? d.path, d.name)).split(sep).join('/'));

  const used = new Map();
  for (const inst of manifest.instruments) {
    const g = GROUPS[inst.licenseGroup];
    if (!g) { err(`${inst.id}: 区分が不正 (${inst.licenseGroup})`); continue; }
    if (inst.licenseLabel !== g.label) err(`${inst.id}: 表示ラベルが区分と違う`);
    if (!inst.displayName?.endsWith(`[${g.label}]`)) err(`${inst.id}: 表示名に [${g.label}] がない`);
    if ((inst.licenseGroup === 'ccby') !== inst.id.startsWith('ccby_')) err(`${inst.id}: id の ccby_ と区分が合わない`);
    const samples = inst.type === 'drumkit' ? inst.pads.flatMap((p) => p.samples) : inst.samples;
    for (const s of samples) used.set(s.file, inst);
  }

  for (const f of onDisk) {
    if (!credits.has(f)) err(`CREDITS.csv に記録がない: ${f}`);
    if (!used.has(f)) err(`manifest.json にない音声: ${f}`);
  }
  const disk = new Set(onDisk);
  for (const f of used.keys()) if (!disk.has(f)) err(`音声ファイルがない: ${f}`);

  for (const [f, r] of credits) {
    if (!disk.has(f)) err(`CREDITS.csv にあるが音声がない: ${f}`);
    const group = f.split('/')[0], g = GROUPS[group];
    if (!g) { err(`区分フォルダーの外にある: ${f}`); continue; }
    if (r['区分'] !== g.label) err(`${f}: 区分とフォルダーが合わない (${r['区分']})`);
    if (!g.licenses.includes(r['ライセンス'])) err(`${f}: 使えないライセンス (${r['ライセンス']})`);
    if (used.has(f) && used.get(f).licenseGroup !== group) err(`${f}: manifest.json の区分と合わない`);
    for (const k of ['配布元', '取得日', '加工内容', '確認チケット']) if (!r[k]) err(`${f}: ${k} が空`);
    if (group !== 'original' && !/^https:\/\//.test(r['入手元URL'])) err(`${f}: 入手元URL がない`);
    if (group === 'ccby') for (const k of ['作者', 'クレジット表記', 'ライセンスURL']) if (!r[k]) err(`${f}: CC BY に必要な ${k} が空`);

    const a = approvals.get(`${r['確認チケット']}|${r['配布元']}`);
    if (!a) err(`${f}: 確認チケット ${r['確認チケット']} の記録が APPROVALS.csv にない`);
    else {
      for (const ev of a['証拠'].split(';').map((x) => x.trim()).filter(Boolean)) if (!existsSync(join(root, ev))) err(`証拠ファイルがない: ${ev}`);
      if (group !== 'original' && !a['証拠']) err(`${a['確認チケット']} ${a['配布元']}: 証拠(ライセンス原文)が空`);
      if (a['ライセンス'] !== r['ライセンス']) err(`${f}: 承認されたライセンスと違う`);
      if (a['状態'] !== '承認済み' || !a['承認者'] || !/^\d{4}-\d{2}-\d{2}$/.test(a['承認日'])) pending.add(`${a['確認チケット']} ${a['配布元']}`);
    }
  }

  const credited = new Set((manifest.credits ?? []).map((c) => c.source));
  for (const s of new Set([...credits.values()].filter((r) => r['区分'] !== '自作').map((r) => r['配布元']))) if (!credited.has(s)) err(`クレジット画面用の情報がない: ${s}`);

  const list = [...new Set(errors)];
  return { ok: !list.length && (allowPending || !pending.size), errors: list, pending: [...pending], files: onDisk.length, instruments: manifest.instruments.length };
}

// 検査して結果を表示する。合格なら true
function checkLicenses(root = DEFAULT_ROOT, allowPending = false) {
  const r = inspect(root, allowPending);
  const list = (t, a) => { console.log(`${t} ${a.length}件`); a.slice(0, 30).forEach((m) => console.log(`  - ${m}`)); if (a.length > 30) console.log(`  … ほか${a.length - 30}件`); };
  console.log(`検査: 音声 ${r.files}件 / 楽器 ${r.instruments}件`);
  if (r.errors.length) list('違反', r.errors);
  if (r.pending.length) list(allowPending ? '警告(承認待ち)' : '承認待ち', r.pending);
  console.log(`${r.ok ? 'OK' : 'NG'} 音源ライセンス: ${r.ok ? '合格' : '不合格'}`);
  return r.ok;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  process.exitCode = checkLicenses(args.find((a) => !a.startsWith('--')), args.includes('--allow-pending')) ? 0 : 1;
}

module.exports = { inspect, checkLicenses, DEFAULT_ROOT };
