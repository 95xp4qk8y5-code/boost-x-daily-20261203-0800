import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { emitValidatedPosts, parsePostUrl, validateManifestBytes } from './main.ts';

const REPO_DIR = dirname(fileURLToPath(import.meta.url));

test('repo POSTS.json passes validation and emits byte-identical output', () => {
  const outDir = mkdtempSync(join(tmpdir(), 'boost-x-test-'));
  try {
    const result = emitValidatedPosts(REPO_DIR, outDir);
    assert.equal(result.handle, 'wzlmmm');
    assert.equal(result.posts.length, 4);
    const src = readFileSync(join(REPO_DIR, 'POSTS.json'));
    const dst = readFileSync(join(outDir, 'POSTS.json'));
    assert.equal(Buffer.compare(src, dst), 0);
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
});

test('parsePostUrl rejects malformed, query-bearing, trailing-slash, or @makefunai URLs', () => {
  assert.throws(() => parsePostUrl('http://x.com/wzlmmm/status/2128401527417287073', 0));
  assert.throws(() => parsePostUrl('https://x.com/wzlmmm/status/2128401527417287073?s=20', 0));
  assert.throws(() => parsePostUrl('https://x.com/wzlmmm/status/2128401527417287073/', 0));
  assert.throws(() => parsePostUrl('https://x.com:443/wzlmmm/status/2128401527417287073', 0));
  assert.throws(() => parsePostUrl('https://x.com/makefunai/status/2128392855664337310', 0));
  assert.throws(() => parsePostUrl('https://example.com/wzlmmm/status/2128401527417287073', 0));
});

test('validateManifestBytes rejects mixed handles, duplicates, over-limit counts, and BOM', () => {
  assert.throws(() =>
    validateManifestBytes(
      Buffer.from(
        JSON.stringify({
          posts: [
            'https://x.com/wzlmmm/status/2128401527417287073',
            'https://x.com/otheruser/status/2128401897853988972',
          ],
        }),
      ),
    ),
  );
  assert.throws(() =>
    validateManifestBytes(
      Buffer.from(
        JSON.stringify({
          posts: [
            'https://x.com/wzlmmm/status/2128401527417287073',
            'https://twitter.com/wzlmmm/status/2128401527417287073',
          ],
        }),
      ),
    ),
  );
  assert.throws(() =>
    validateManifestBytes(
      Buffer.from(
        JSON.stringify({
          posts: [
            'https://x.com/wzlmmm/status/2128401527417287073',
            'https://x.com/wzlmmm/status/2128401897853988972',
            'https://x.com/wzlmmm/status/2128402222308524227',
            'https://x.com/wzlmmm/status/2128402619697697066',
            'https://x.com/wzlmmm/status/2128402999999999999',
          ],
        }),
      ),
    ),
  );
  const bomBytes = Buffer.concat([
    Buffer.from([0xef, 0xbb, 0xbf]),
    Buffer.from('{"posts":["https://x.com/wzlmmm/status/2128401527417287073"]}'),
  ]);
  assert.throws(() => validateManifestBytes(bomBytes));
});
