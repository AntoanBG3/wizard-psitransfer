import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import Icon from '../src/common/Icon.js';
import icons from '../src/common/icons.js';

// An unknown name only fails once the icon is drawn, which can be deep in a page.
test('every icon the pages name exists, and no others are shipped', () => {
  const src = new URL('../src/', import.meta.url);
  const text = fs.readdirSync(src, { recursive: true })
    .filter(file => file.endsWith('.vue'))
    .map(file => fs.readFileSync(new URL(file, src), 'utf8')).join('\n');
  const used = new Set();
  for (const [, name] of text.matchAll(/^ *icon[.\w-]*\([^\n]*?(?<!:)\bname="([^"]+)"/gm)) used.add(name);
  for (const [, names] of text.matchAll(/^ *icon[.\w-]*\([^\n]*?:name="[^"]*\? '([^"]+)'"/gm)) {
    names.split("' : '").forEach(name => used.add(name));
  }
  for (const [, name] of text.matchAll(/'(regular\/[\w-]+)'/g)) used.add(name);
  assert.deepEqual(Object.keys(icons).sort(), [...used].sort());
});

test('Icon handles unknown names, titles and non-positive scales', () => {
  assert.equal(Icon({ name: 'does-not-exist' }), null);
  assert.equal(Icon({ name: 'toString' }), null);
  const decorative = Icon({ name: 'key' });
  assert.equal(decorative.props['aria-hidden'], 'true');
  assert.equal(decorative.props.role, null);
  const titled = Icon({ name: 'key', title: 'Password protected' });
  assert.equal(titled.props['aria-hidden'], null);
  assert.equal(titled.props.role, 'img');
  const negative = Icon({ name: 'key', scale: -2 });
  assert.equal(negative.props.height, 16);
  assert.equal(negative.props.style, null);
});
