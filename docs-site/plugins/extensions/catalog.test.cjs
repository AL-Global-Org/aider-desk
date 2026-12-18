const assert = require('node:assert/strict');
const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const load = require('jiti')(__filename);
const { scanRepository } = load('./catalog.ts');
const { filterCatalog, readmeUrl, Source } = load('../../src/components/extensions/catalog.ts');

const community = 'https://github.com/example/extensions';
const fixture = `
  throw new Error('Extension code must never execute');
  const metadata = { name: 'Example', version: '2', supportedOS: [OS.Linux], capabilities: ['tools'] };
  export default class Example { static metadata = metadata; }
`;

const setup = (t) => {
  const directory = mkdtempSync(join(__dirname, 'fixture-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
};

test('indexes community files and folders without importing code or requiring a manifest', (t) => {
  const directory = setup(t);
  assert.deepEqual(scanRepository(directory, community, Source.Community), []);
  writeFileSync(join(directory, 'single.js'), fixture);
  mkdirSync(join(directory, 'folder'));
  writeFileSync(join(directory, 'folder/index.ts'), fixture);
  writeFileSync(join(directory, 'folder/README.md'), '# Example');
  const items = scanRepository(directory, community, Source.Community);
  assert.equal(items.length, 2);
  const folder = items.find((item) => item.id === 'folder');
  assert.equal(folder.installTarget, `${community}/tree/main/folder`);
  assert.equal(folder.path, '/extensions/community/example/extensions/folder');
  assert.equal(folder.readme, '# Example');
  assert.equal(folder.installs, undefined);
  assert.deepEqual(folder.platforms, ['linux']);
  const single = items.find((item) => item.id === 'single');
  assert.equal(single.sourceUrl, `${community}/blob/main/single.js`);
  assert.equal(single.installTarget, 'https://raw.githubusercontent.com/example/extensions/main/single.js');
});

test('uses official IDs and only merges counts from the matching repository', (t) => {
  const directory = setup(t);
  mkdirSync(join(directory, 'official'));
  writeFileSync(join(directory, 'official/example.ts'), fixture);
  writeFileSync(join(directory, 'extensions.json'), JSON.stringify({ extensions: [{ id: 'example', installCount: 7 }] }));
  const [official] = scanRepository(
    join(directory, 'official'),
    'https://github.com/example/app/tree/main/packages/extensions/extensions/',
    Source.Official,
  );
  assert.equal(official.installs, 7);
  assert.equal(official.installTarget, 'example');
  assert.equal(official.sourceUrl, 'https://github.com/example/app/blob/main/packages/extensions/extensions/example.ts');
  const [other] = scanRepository(join(directory, 'official'), community, Source.Community);
  assert.notEqual(other.path, official.path);
  assert.equal(other.installs, undefined);
});

test('rejects unsafe command targets and duplicate routes', (t) => {
  const directory = setup(t);
  writeFileSync(join(directory, 'unsafe;name.ts'), fixture);
  assert.throws(() => scanRepository(directory, community, Source.Community), /Invalid or duplicate/);
  const duplicate = setup(t);
  writeFileSync(join(duplicate, 'same.js'), fixture);
  writeFileSync(join(duplicate, 'same.ts'), fixture);
  assert.throws(() => scanRepository(duplicate, community, Source.Community), /Invalid or duplicate/);
});

test('combines URL filters and sorts without mutating the catalog', () => {
  const first = {
    name: 'Beta',
    author: 'Ada',
    source: Source.Official,
    capabilities: ['tools'],
    platforms: ['linux'],
    installs: 5,
    updated: 1,
  };
  const second = { ...first, name: 'Alpha', source: Source.Community, platforms: [], installs: undefined, updated: 9 };
  const listings = [first, second];
  const results = (query) => filterCatalog(listings, new URLSearchParams(query)).results;
  assert.deepEqual(results('q=ADA+tools&source=official&capability=tools&platform=linux'), [first]);
  assert.deepEqual(results('platform=windows'), [second]);
  assert.deepEqual(results('capability=providers'), []);
  assert.deepEqual(results('sort=name'), [second, first]);
  assert.deepEqual(results('sort=updated'), [second, first]);
  assert.deepEqual(results(''), [first, second]);
  assert.deepEqual(listings, [first, second]);
});

test('resolves README paths against GitHub and blocks unsafe links and third-party embeds', () => {
  const transform = readmeUrl({
    sourceUrl: `${community}/tree/main/example`,
    rawUrl: 'https://raw.githubusercontent.com/example/extensions/main/example',
  });
  assert.equal(transform('./help.md', 'href'), `${community}/blob/main/example/help.md`);
  assert.equal(transform('img/demo.png', 'src'), 'https://raw.githubusercontent.com/example/extensions/main/example/img/demo.png');
  assert.equal(transform('javascript:alert(1)', 'href'), undefined);
  assert.equal(transform('https://untrusted.example/tracker', 'src'), undefined);
});
