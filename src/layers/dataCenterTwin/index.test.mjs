// The Data Center Twin draws its synthetic estate through the draw port,
// opens racks and traces dependencies on click, and simulates failures
// from the card.
//
// Run with: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDataCenterTwinLayer } from './index.js';
import { bindFakeDraw } from '../../testSupport/fakeDrawPort.mjs';

function fakeOverlayHost() {
  const entries = new Map();
  return {
    entries,
    setEntries: (source, list) => entries.set(source, list),
    clearSource: (source) => entries.delete(source),
    setVisible: () => {},
  };
}

function fakePicking() {
  const owners = new Map();
  return {
    owners,
    registerPickOwner: (id, fn) => owners.set(id, fn),
    unregisterPickOwner: (id) => owners.delete(id),
    resolvePickId: (hit) => (hit?.id == null ? null : String(hit.id)),
    isOwnedByOtherLayer: () => false,
    clickCard: (click) => click.card ?? null,
  };
}

function setup() {
  const viewer = {};
  const { draw } = bindFakeDraw(viewer);
  const overlayHost = fakeOverlayHost();
  const picking = fakePicking();
  let handler = null;
  const layer = createDataCenterTwinLayer({
    overlayHost,
    picking,
    input: () => ({
      onClick: (fn) => {
        handler = fn;
        return () => (handler = null);
      },
    }),
    sampleGround: async () => [61, null, 30],
  });
  layer.init(viewer);
  const click = (id, extra = {}) =>
    handler({ topHit: id ? { set: 'x', id } : null, ...extra });
  return { draw, overlayHost, picking, layer, click, viewer };
}

const card = (overlayHost) =>
  overlayHost.entries.get('datacenter-twin:card')?.[0] ?? null;

test('enabling draws every tier, with nothing hidden', async () => {
  const { draw, layer, overlayHost } = setup();
  layer.enable({}, { visibilityOrigin: 'share-restore' });
  const items = (suffix) => draw.set(`datacenter-twin:${suffix}`).items;
  const ids = [...items('structure').keys()];
  assert.ok(ids.includes('dct:IAD1:rack:AB01'));
  assert.ok(ids.includes('dct:FRA1:gen:1'));
  assert.equal(items('floors').size, 9);
  assert.ok(items('cables').size > 500);
  assert.ok(items('points').has('dct:saas:Okta'));
  assert.ok(items('points').has('dct:SIN1:vm:1'));
  assert.ok(items('links').size > 100);
  for (const record of draw.sets.values()) assert.equal(record.show, true);
  assert.ok(overlayHost.entries.get('datacenter-twin:labels').length >= 10);
  assert.ok(layer.getStats().count > 6000);
  assert.ok(layer.getAnalystRecords(50).length === 50);
});

test('the ground sampler re-seats sites it can measure', async () => {
  const { draw, layer } = setup();
  layer.enable({}, {});
  await new Promise((resolve) => setTimeout(resolve, 0));
  const rack = draw
    .set('datacenter-twin:structure')
    .items.get('dct:IAD1:rack:AB01');
  assert.equal(rack.geometry.height, 61);
});

test('clicking a rack traces it and opens it up', () => {
  const { draw, layer, click, overlayHost } = setup();
  layer.enable({}, {});
  click('dct:IAD1:rack:AB01');
  const drill = draw.set('datacenter-twin:drill').items;
  assert.ok(drill.has('dct:IAD1:chassis:AB01-1'));
  assert.ok(drill.has('dct:IAD1:blade:AB01-2-8'));
  const shown = card(overlayHost);
  assert.equal(shown.title, 'IAD1 rack AB01');
  assert.ok(shown.details.some((line) => line.startsWith('If it fails')));
  assert.ok(draw.set('datacenter-twin:highlight').items.size > 0);
  // Upstream power lights up; unrelated racks dim.
  const structure = draw.set('datacenter-twin:structure').items;
  assert.notDeepEqual(
    structure.get('dct:IAD1:ups:A2').fill,
    structure.get('dct:IAD1:rack:BD09').fill,
  );
});

test('the card simulates the failure and clears it again', () => {
  const { draw, layer, click, overlayHost } = setup();
  layer.enable({}, {});
  click('dct:IAD1:ups:A1');
  click(null, { card: { sourceId: 'datacenter-twin:card' } });
  assert.ok(
    card(overlayHost).details.some((line) =>
      line.startsWith('Failure simulated'),
    ),
  );
  const pdu = draw
    .set('datacenter-twin:structure')
    .items.get('dct:IAD1:pdu:AAA');
  assert.equal(pdu.fill[0], 1, 'the PDU behind the UPS turns red-orange');
  click(null, { card: { sourceId: 'datacenter-twin:card' } });
  assert.ok(
    card(overlayHost).details.some((line) => line.startsWith('If it fails')),
  );
  click(null);
  assert.equal(card(overlayHost), null);
  assert.equal(draw.set('datacenter-twin:drill').items.size, 0);
});

test('disable hides and destroy releases everything', () => {
  const { draw, layer, picking } = setup();
  layer.enable({}, {});
  assert.ok(picking.owners.has('datacenter-twin'));
  layer.disable();
  for (const record of draw.sets.values()) assert.equal(record.show, false);
  assert.deepEqual(layer.getAnalystRecords(), []);
  layer.destroy();
  for (const record of draw.sets.values()) assert.equal(record.disposed, true);
  assert.ok(!picking.owners.has('datacenter-twin'));
});
