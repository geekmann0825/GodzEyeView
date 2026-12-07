import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SITES,
  countByKind,
  createRng,
  generateDataCenter,
} from './generator.js';

const estate = generateDataCenter();
const ids = new Set(estate.nodes.map((node) => node.id));

test('the same seed builds the same estate; another seed differs', () => {
  assert.deepEqual(generateDataCenter(), estate);
  const other = generateDataCenter({ seed: 'another' });
  assert.notDeepEqual(other, estate);
  assert.equal(other.nodes.length > 0, true);
});

test('every parent and dependency names a node', () => {
  for (const node of estate.nodes) {
    if (node.parent) assert.ok(ids.has(node.parent), node.id);
    for (const dep of node.deps) {
      const inputs = typeof dep === 'string' ? [dep] : dep.anyOf;
      for (const input of inputs) assert.ok(ids.has(input), `${node.id}`);
      if (typeof dep !== 'string') {
        assert.ok(dep.need >= 1, node.id);
        assert.ok(dep.need <= dep.anyOf.length, node.id);
      }
    }
  }
});

test('every tier from the facility to SaaS is present', () => {
  const tiers = new Set(estate.nodes.map((node) => node.tier));
  assert.deepEqual([...tiers].sort(), [1, 2, 3, 4, 5, 6, 7, 8]);
});

test('a medium estate across three sites', () => {
  const counts = countByKind(estate.nodes);
  assert.equal(estate.sites.length, DEFAULT_SITES.length);
  assert.equal(counts.rack, 216);
  assert.equal(counts.vm + counts.appliance, 2100);
  assert.ok(counts.blade > 500);
  assert.ok(counts.disk > 1000);
  for (const kind of [
    'utility-feed',
    'generator',
    'ups',
    'pdu',
    'chiller',
    'core-router',
    'spine-switch',
    'leaf-switch',
    'cable',
    'chassis',
    'storage-array',
    'storage-tower',
    'esxi-host',
    'platform',
    'app',
    'framework',
    'foss',
    'saas',
    'service',
  ])
    assert.ok(counts[kind] > 0, kind);
});

test('physical nodes carry geometry and sit within the site', () => {
  for (const node of estate.nodes) {
    if (!node.pos) continue;
    assert.ok(node.size, node.id);
    assert.ok(Math.abs(node.pos.x) < 80 && Math.abs(node.pos.y) < 40, node.id);
  }
  for (const node of estate.nodes.filter((n) => n.kind === 'cable'))
    assert.ok(node.path.length >= 2, node.id);
});

test('the random helper is deterministic', () => {
  const a = createRng('x');
  const b = createRng('x');
  for (let i = 0; i < 20; i++) assert.equal(a.next(), b.next());
});
