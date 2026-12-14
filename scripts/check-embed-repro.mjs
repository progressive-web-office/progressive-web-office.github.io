// SPDX-License-Identifier: AGPL-3.0-or-later
// EMBED-031: compare everything the native assembler consumes, using a scratch checkout.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const scratch = mkdtempSync(join(tmpdir(), 'pwo-embed-repro-'));
const git = args => execFileSync('git', args, {cwd:root,encoding:'utf8'}).trimEnd();

function snapshot() {
  const dist = join(scratch, 'dist');
  const files = ['embed.js','embed-manifest.json'];
  function walk(dir) {
    for (const entry of readdirSync(join(dist,dir),{withFileTypes:true})) {
      const file = join(dir,entry.name);
      if (entry.isDirectory()) walk(file);
      else files.push(file);
    }
  }
  walk('assets');
  return new Map(files.sort().map(file=>[file,createHash('sha256').update(readFileSync(join(dist,file))).digest('hex')]));
}

try {
  for (const file of git(['ls-files','-z']).split('\0').filter(Boolean)) {
    const target = join(scratch,file);
    mkdirSync(dirname(target),{recursive:true});
    copyFileSync(join(root,file),target);
  }
  symlinkSync(join(root,'node_modules'),join(scratch,'node_modules'),'junction');
  const env = {...process.env, GITHUB_SHA:git(['rev-parse','HEAD']), SOURCE_DATE_EPOCH:'946684800'};
  const build = () => execFileSync(process.execPath,[join(root,'node_modules/vite/bin/vite.js'),'build'],{cwd:scratch,env,stdio:'inherit'});
  build();
  const first = snapshot();
  build();
  const second = snapshot();
  assert.equal(first.get('embed.js'),second.get('embed.js'),'embed.js differs between builds');
  assert.deepEqual([...first],[...second],'embedding distribution differs between builds');
  assert.ok([...second.keys()].some(file=>file.endsWith('.js') && readFileSync(join(scratch,'dist',file),'utf8').includes('2000-01-01T00:00:00.000Z')), 'configured UTC date missing');
  console.log(`Matched ${second.size} files by name and SHA-256.`);
} finally {
  rmSync(scratch,{recursive:true,force:true});
}
