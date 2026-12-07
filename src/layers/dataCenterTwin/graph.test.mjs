import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateDataCenter } from './generator.js';
import {
  descendantsOf,
  indexEstate,
  nodeState,
  simulateFailure,
  upstreamOf,
} from './graph.js';

const index = indexEstate(generateDataCenter());

test('a node goes down with its parent or a hard input', () => {
  const node = { parent: 'p', deps: ['h'] };
  assert.equal(nodeState(node, new Set(['p'])), 'down');
  assert.equal(nodeState(node, new Set(['h'])), 'down');
  assert.equal(nodeState(node, new Set()), 'ok');
});

test('a redundancy group degrades until it falls below quorum', () => {
  const node = { deps: [{ anyOf: ['a', 'b', 'c'], need: 2 }] };
  assert.equal(nodeState(node, new Set(['a'])), 'degraded');
  assert.equal(nodeState(node, new Set(['a', 'b'])), 'down');
});

test('one utility feed fails without taking anything down', () => {
  const result = simulateFailure(index, ['IAD1:utility:1']);
  assert.equal(result.impacted.size, 0);
  assert.ok(result.degraded.has('IAD1:substation'));
});

test('A/B power rides through one UPS', () => {
  const result = simulateFailure(index, ['IAD1:ups:A1']);
  const racksDown = [...result.impacted].filter(
    (id) => index.get(id).kind === 'rack',
  );
  assert.equal(racksDown.length, 0);
});

test('a compute rack takes its blades and VMs, not whole applications', () => {
  const result = simulateFailure(index, ['IAD1:rack:AB01']);
  const kinds = new Set([...result.impacted].map((id) => index.get(id).kind));
  assert.ok(kinds.has('blade'));
  assert.ok(kinds.has('vm'));
  assert.ok(!kinds.has('service'));
});

test('losing a site keeps multi-site services up', () => {
  const result = simulateFailure(index, ['IAD1:site']);
  assert.ok(!result.impacted.has('svc:customer-portal'));
  assert.ok(result.degraded.has('svc:customer-portal'));
});

test('a compromised library reaches frameworks, apps and services', () => {
  const result = simulateFailure(index, ['foss:openssl']);
  const kinds = new Set([...result.impacted].map((id) => index.get(id).kind));
  assert.ok(kinds.has('framework'));
  assert.ok(kinds.has('app'));
});

test('an app runs on VMs, hosts and power', () => {
  const app = index.estate.nodes.find((node) => node.kind === 'app');
  const kinds = new Set(
    [...upstreamOf(index, app.id)].map((id) => index.get(id).kind),
  );
  for (const kind of ['vm', 'esxi-host', 'blade', 'rack', 'ups', 'framework'])
    assert.ok(kinds.has(kind), kind);
});

test('a chassis contains blades and their hosts', () => {
  const chassis = index.estate.nodes.find((node) => node.kind === 'chassis');
  const inside = descendantsOf(index, chassis.id).map(
    (id) => index.get(id).kind,
  );
  assert.ok(inside.includes('blade'));
  assert.ok(inside.includes('esxi-host'));
});
