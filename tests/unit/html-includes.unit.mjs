import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expandIncludes } from '../../vite-plugins/html-includes.js';

function tmpRoot(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'includes-'));
  for (const [name, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), body);
  }
  return root;
}

test('replaces the include line with the file, byte for byte', () => {
  const root = tmpRoot({ 'p/a.html': '  <div id="a">\n  </div>\n' });
  const html = '<body>\n  <!-- @include p/a.html -->\n</body>\n';
  assert.equal(expandIncludes(html, root), '<body>\n  <div id="a">\n  </div>\n</body>\n');
});

test('expands includes inside partials', () => {
  const root = tmpRoot({ 'p/outer.html': '<x>\n<!-- @include p/inner.html -->\n</x>\n', 'p/inner.html': '<y></y>\n' });
  assert.equal(expandIncludes('<!-- @include p/outer.html -->\n', root), '<x>\n<y></y>\n</x>\n');
});

test('a missing partial fails loudly', () => {
  assert.throws(() => expandIncludes('<!-- @include nope.html -->\n', tmpRoot({})), /not found: nope.html/);
});

test('an include cycle fails loudly', () => {
  const root = tmpRoot({ 'a.html': '<!-- @include b.html -->\n', 'b.html': '<!-- @include a.html -->\n' });
  assert.throws(() => expandIncludes('<!-- @include a.html -->\n', root), /cycle/);
});

test('index.html expands with no include left', () => {
  const root = path.resolve(import.meta.dirname, '../..');
  const html = expandIncludes(fs.readFileSync(path.join(root, 'index.html'), 'utf8'), root);
  assert.ok(!html.includes('@include'));
  for (const id of ['view-studio', 'view-course-creator', 'authModal', 'fcTechEditorModal']) {
    assert.ok(html.includes(`id="${id}"`), id);
  }
});
