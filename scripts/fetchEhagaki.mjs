// Puts eHagaki's published Web Component (MIT, https://github.com/Lokuyow/ehagaki)
// into public/ehagaki/, so that the site serves it itself. It is pinned to a
// commit of the gh-pages branch, which git verifies: the component can ask for
// signatures, so it must not change without a change here.
import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPOSITORY = 'https://github.com/Lokuyow/ehagaki';
const COMMIT = '9574c463125f2ee314669bb67197d39c66d04f14';

const NOTICE = `eHagaki Web Component
${REPOSITORY}/tree/${COMMIT}/web-component

MIT License

Copyright (c) 2025 Lokuyow

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

Licenses of the packages inside it:
https://github.com/Lokuyow/ehagaki/blob/main/THIRD_PARTY_LICENSES.md
`;

const target = fileURLToPath(new URL('../public/ehagaki', import.meta.url));
const stamp = join(target, 'COMMIT');

if (existsSync(stamp) && readFileSync(stamp, 'utf8') === COMMIT) {
  process.exit(0);
}

console.log(`Fetching the eHagaki Web Component (${COMMIT.slice(0, 7)})...`);
const work = mkdtempSync(join(tmpdir(), 'ehagaki-'));
const git = (...args) =>
  execFileSync('git', ['-C', work, ...args], {
    stdio: ['ignore', 'ignore', 'inherit'],
  });

try {
  git('init', '-q');
  git('remote', 'add', 'origin', REPOSITORY);
  // The Lite build under host-owned/ is not used.
  git(
    'sparse-checkout',
    'set',
    '--no-cone',
    '/web-component/',
    '!/web-component/host-owned/'
  );
  git('fetch', '-q', '--depth', '1', '--filter=blob:none', 'origin', COMMIT);
  git('-c', 'advice.detachedHead=false', 'checkout', '-q', COMMIT);

  rmSync(target, { recursive: true, force: true });
  cpSync(join(work, 'web-component'), target, { recursive: true });
  writeFileSync(join(target, 'LICENSE.txt'), NOTICE);
  writeFileSync(stamp, COMMIT); // Last: marks a complete copy.
} finally {
  rmSync(work, { recursive: true, force: true });
}
