// The layer rules, read in the product's files (index.js and src/): only
// index.js imports from SillyTavern (anything outside this extension's
// folder: an absolute path, a URL or a bare name counts as outside) and
// uses its toastr; only index.js and src/panel.mjs touch the page's
// document. Comments are left out of the search.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** The product's files, as paths relative to the root with forward slashes. */
function productFiles() {
    const src = readdirSync(join(ROOT, 'src')).filter(f => /\.m?js$/.test(f)).map(f => `src/${f}`);
    return ['index.js', ...src];
}

/** A file's code without its comments. */
function code(file) {
    return readFileSync(join(ROOT, file), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(^|\s)\/\/.*$/gm, '$1');
}

/** The files that break a rule: those not allowed whose code matches. */
function breaches(allowed, matches) {
    return productFiles().filter(f => !allowed.includes(f) && matches(f, code(f)));
}

const importsOutside = (file, text) => [...text.matchAll(/\bfrom\s+['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]/g)]
    .map(m => m[1] ?? m[2])
    .some(spec => !spec.startsWith('.') || relative(ROOT, resolve(ROOT, dirname(file), spec)).startsWith('..'));

test('only index.js imports from SillyTavern', () => {
    assert.deepEqual(breaches(['index.js'], importsOutside), []);
});

test('only index.js uses toastr', () => {
    assert.deepEqual(breaches(['index.js'], (_, text) => /\btoastr\b/.test(text)), []);
});

test('an import by absolute path, URL or bare name counts as outside', () => {
    for (const spec of ['/script.js', '/scripts/extensions.js', 'https://host/x.js', 'lodash', 'node:fs']) {
        assert.ok(importsOutside('src/a.mjs', `import { x } from '${spec}';`), spec);
        assert.ok(importsOutside('src/a.mjs', `const m = await import('${spec}');`), spec);
    }
    assert.ok(importsOutside('src/a.mjs', "import { x } from '../../script.js';"));
    assert.ok(!importsOutside('src/a.mjs', "import { x } from './b.mjs';"));
    assert.ok(!importsOutside('src/a.mjs', "import { x } from '../index.js';"));
});

test('only index.js and src/panel.mjs use the document', () => {
    assert.deepEqual(breaches(['index.js', 'src/panel.mjs'], (_, text) => /\bdocument\b/.test(text)), []);
});

test('the panel imports no provider: the view takes its texts from src/client.mjs', () => {
    assert.deepEqual(breaches([], (f, text) => f === 'src/panel.mjs' && /\bfrom\s+['"]\.\/provider\.mjs['"]/.test(text)), []);
});
