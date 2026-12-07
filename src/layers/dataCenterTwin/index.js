/**
 * Data Center Twin: a synthetic data center estate drawn as an ultra-modern
 * 3D schematic, from the utility feeds to the SaaS it depends on.
 *
 * - Tiers 1-4 (power, cooling, network, halls, racks, gear) at true scale
 *   on each site's ground.
 * - Tiers 5-7 (ESXi and VMs, platforms, apps) on holographic floors above
 *   the building, linked down to what they run on.
 * - Global services, frameworks, FOSS and SaaS in rings over the Atlantic,
 *   linked by arcs to every site.
 *
 * Click anything: its card shows what it runs on and what would fail with
 * it; everything it depends on lights up. Click the card to simulate the
 * failure: what goes down turns red, what loses redundancy turns amber.
 * Racks open up to show their chassis, blades, shelves and disks.
 *
 * Everything shown is generated (generator.js); nothing is fetched.
 */
import { fromDegrees } from '../../geo/ellipsoid.js';
import { cameraOf, drawOf } from '../../render/rendererOf.js';
import { inputFor } from '../../input/dispatcher.js';
import { heightsOf } from '../../queries/heights.js';
import { analystRecordLimit } from '../../data/analystRecordLimit.js';
import { ambientLabelEntry } from '../../data/ambientLabelOverlay.js';
import {
  SELECTED_CARD_SOURCE_OPTIONS,
  selectedCard,
} from '../../overlays/worldOverlayTokens.js';
import { announceNavigationAuthority } from '../../navigationPolicy.js';
import { msg, t } from '../../i18n/index.js';
import { generateDataCenter, LAYOUT } from './generator.js';
import {
  directInputs,
  indexEstate,
  simulateFailure,
  summarizeImpact,
  upstreamOf,
} from './graph.js';
import {
  arcBetween,
  createSiteFrame,
  floorExtent,
  FLOOR_SPREAD,
  layoutLogical,
} from './layout.js';
import {
  DATA_CENTER_TWIN_LAYER_ID,
  DATA_CENTER_TWIN_PICK_PREFIX,
  FLOOR_HEIGHT_M,
  GLOBAL_RING,
  STATUS_COLORS,
  TIER_BY_NUMBER,
  TIERS,
} from './model.js';
export * from './model.js';
export { generateDataCenter } from './generator.js';

const LABEL_SOURCE_ID = `${DATA_CENTER_TWIN_LAYER_ID}:labels`;
const CARD_SOURCE_ID = `${DATA_CENTER_TWIN_LAYER_ID}:card`;
const MAX_CARD_PROPS = 7;
const MAX_HIGHLIGHT_EDGES = 1600;
/** Turning the layer on by hand or by voice flies to the first site. */
const FLYING_ENABLE_ORIGINS = new Set(['user', 'voice']);

/** English kept for t() at render time (docs/I18N.md). */
export const TIER_LABELS = Object.freeze({
  1: msg('Power & cooling'),
  2: msg('Network & cabling'),
  3: msg('Halls, gondolas & racks'),
  4: msg('Chassis, blades & storage'),
  5: msg('ESXi, VMs & appliances'),
  6: msg('Middleware & platforms'),
  7: msg('Apps & frameworks'),
  8: msg('FOSS & SaaS'),
});
const LAYER_NAME = msg('Data Center Twin');

/** Rack fill colours by role. */
const RACK_COLORS = Object.freeze({
  compute: '#5dffa8',
  storage: '#2ee6c8',
  'storage-tower': '#36b3ff',
  network: '#38e8ff',
  backup: '#b48cff',
  colo: '#53607a',
  reserved: [0.5, 0.6, 0.8, 0.08],
});

/** Point styles for logical and global nodes. */
const POINT_STYLE = Object.freeze({
  'esxi-host': { size: 6, color: '#e2c6ff' },
  blade: { size: 5, color: '#5dffa8' },
  vm: { size: 3, color: TIER_BY_NUMBER[5].color },
  appliance: { size: 5, color: '#ff7df0' },
  cluster: { size: 10, color: '#c77dff' },
  datastore: { size: 10, color: '#2ee6c8' },
  platform: { size: 11, color: TIER_BY_NUMBER[6].color },
  app: { size: 14, color: TIER_BY_NUMBER[7].color },
  service: { size: 16, color: '#fff4b0' },
  framework: { size: 12, color: '#ffe066' },
  foss: { size: 8, color: TIER_BY_NUMBER[8].color },
  saas: { size: 13, color: '#ff5c8a' },
});

const pickId = (nodeId) => `${DATA_CENTER_TWIN_PICK_PREFIX}${nodeId}`;

/** A colour with its alpha replaced. */
function withAlpha(color, alpha) {
  if (Array.isArray(color)) return [color[0], color[1], color[2], alpha];
  const hex = String(color).replace('#', '');
  const v = (i) => parseInt(hex.slice(i, i + 2), 16) / 255;
  return [v(0), v(2), v(4), alpha];
}

/**
 * @param {{overlayHost: object, picking: object, pointer?: object,
 *   input?: Function, estate?: object, sampleGround?: Function}} options
 */
export function createDataCenterTwinLayer({
  overlayHost,
  picking,
  pointer = null,
  input = (viewer) => inputFor(viewer),
  estate: suppliedEstate = null,
  sampleGround = defaultGroundSampler,
} = {}) {
  if (!overlayHost)
    throw new TypeError('Data Center Twin needs an overlay host');
  let viewer = null;
  let enabled = false;
  let estate = null;
  let index = null;
  let layout = null;
  let frames = new Map();
  let sets = null;
  let clickOff = null;
  let groundGeneration = 0;
  /** { id, failing: boolean } */
  let selection = null;
  /** The current selection's sets: upstream (trace) or the failure result. */
  let focus = null;

  const ensureEstate = () => {
    if (estate) return;
    estate = suppliedEstate ?? generateDataCenter();
    index = indexEstate(estate);
    layout = layoutLogical(index);
    frames = new Map(
      estate.sites.map((site) => [
        site.code,
        createSiteFrame(site, site.groundM),
      ]),
    );
  };

  // ---------------------------------------------------------- positions

  /** Where a node is drawn, geodetic, or null. */
  function positionOf(nodeId, seen = 0) {
    const node = index.get(nodeId);
    if (!node || seen > 12) return null;
    const global = layout.global.get(nodeId);
    if (global) return global;
    const frame = node.site ? frames.get(node.site) : null;
    const logical = layout.local.get(nodeId);
    if (logical && frame) return frame.at(logical.x, logical.y, logical.z);
    if (node.pos && frame)
      return frame.at(node.pos.x, node.pos.y, node.pos.z + (node.size?.h ?? 0));
    if (node.path && frame) {
      const mid = node.path[Math.floor(node.path.length / 2)];
      return frame.at(mid.x, mid.y, mid.z);
    }
    if (node.kind === 'wan-link') {
      const a = frames.get(node.props.from);
      const b = frames.get(node.props.to);
      if (a && b)
        return arcBetween(a.at(0, 0, 40), b.at(0, 0, 40), {
          samples: 2,
          liftM: 400_000,
        })[1];
    }
    const next = node.parent ?? directInputs(node)[0];
    return next ? positionOf(next, seen + 1) : null;
  }
  const ecefOf = (p) => fromDegrees(p.lon, p.lat, p.height ?? 0);

  // ---------------------------------------------------------- status

  /** 'selected' | 'upstream' | 'failed' | 'impacted' | 'degraded' | 'dim' | null */
  function statusOf(nodeId) {
    if (!selection) return null;
    if (nodeId === selection.id) return 'selected';
    if (selection.failing) {
      if (focus.failed.has(nodeId)) return 'failed';
      if (focus.impacted.has(nodeId)) return 'impacted';
      if (focus.degraded.has(nodeId)) return 'degraded';
      return 'dim';
    }
    return focus.upstream.has(nodeId) || focus.downstream.has(nodeId)
      ? 'upstream'
      : 'dim';
  }
  function colorFor(nodeId, base, alpha = 1) {
    switch (statusOf(nodeId)) {
      case 'selected':
        return [1, 1, 1, 1];
      case 'failed':
        return withAlpha(STATUS_COLORS.failed, 1);
      case 'impacted':
        return withAlpha(STATUS_COLORS.impacted, 0.95);
      case 'degraded':
        return withAlpha(STATUS_COLORS.degraded, 0.95);
      case 'dim':
        return STATUS_COLORS.dim;
      default:
        return withAlpha(
          base,
          Array.isArray(base) ? (base[3] ?? alpha) : alpha,
        );
    }
  }

  // ---------------------------------------------------------- items

  function box(node, frame, fill, outline, extra = {}) {
    const { pos, size } = node;
    return {
      id: pickId(node.id),
      geometry: {
        kind: 'rectangle',
        rect: frame.rect(pos.x, pos.y, size.w, size.d),
        height: frame.groundM + pos.z,
      },
      extrudeHeight: frame.groundM + pos.z + size.h,
      height: 'absolute',
      fill,
      outline,
      outlineWidth: 1,
      meta: node.id,
      ...extra,
    };
  }

  function structureItems() {
    const items = [];
    for (const site of estate.sites) {
      const frame = frames.get(site.code);
      const b = LAYOUT.building;
      // A dark slab under the campus hides where the ground model and the
      // site's height disagree by a few metres.
      items.push({
        id: `dct-slab:${site.code}`,
        geometry: {
          kind: 'rectangle',
          rect: frame.rect(4, -1, 100, 50),
          height: frame.groundM - 8,
        },
        extrudeHeight: frame.groundM + 0.12,
        height: 'absolute',
        fill: [0.02, 0.05, 0.1, 0.92],
        outline: withAlpha('#38e8ff', 0.6),
        pickable: false,
      });
      const siteNode = index.get(`${site.code}:site`);
      items.push(
        box(
          { ...siteNode, pos: { x: b.x, y: b.y, z: 0.12 }, size: b },
          frame,
          colorFor(siteNode.id, [0.22, 0.9, 1, 0.04]),
          withAlpha('#38e8ff', 0.55),
          { lit: false },
        ),
      );
    }
    for (const node of estate.nodes) {
      if (!node.pos || !node.size || node.kind === 'site') continue;
      const frame = frames.get(node.site);
      if (!frame) continue;
      // Gear inside a rack is drawn by the rack (and the drill-down).
      const parent = index.get(node.parent);
      if (parent?.kind === 'rack') continue;
      if (node.kind === 'hall')
        items.push({
          ...box(
            {
              ...node,
              pos: { ...node.pos, z: 0.14 },
              size: { ...node.size, h: 0.02 },
            },
            frame,
            colorFor(node.id, TIER_BY_NUMBER[3].color, 0.16),
            withAlpha(TIER_BY_NUMBER[3].color, 0.8),
          ),
          lit: false,
        });
      else if (node.kind === 'gondola')
        items.push(
          box(
            {
              ...node,
              pos: { ...node.pos, z: 0.16 },
              size: { ...node.size, h: 0.03 },
            },
            frame,
            colorFor(node.id, '#38e8ff', 0.25),
            null,
            { lit: false },
          ),
        );
      else if (node.kind === 'room')
        items.push(
          box(
            node,
            frame,
            colorFor(node.id, '#38e8ff', 0.08),
            withAlpha('#38e8ff', 0.7),
            {
              lit: false,
            },
          ),
        );
      else {
        const base =
          node.kind === 'rack'
            ? RACK_COLORS[node.props.role]
            : TIER_BY_NUMBER[node.tier].color;
        items.push(
          box(
            node,
            frame,
            colorFor(node.id, base, 0.82),
            withAlpha('#ffffff', 0.25),
          ),
        );
      }
    }
    return items;
  }

  function floorItems() {
    const items = [];
    const { w, d } = floorExtent();
    for (const site of estate.sites) {
      const frame = frames.get(site.code);
      for (const tier of [5, 6, 7]) {
        const color = TIER_BY_NUMBER[tier].color;
        items.push({
          id: `dct-floor:${site.code}:${tier}`,
          geometry: {
            kind: 'rectangle',
            rect: frame.rect(0, 0, w, d),
            height: frame.groundM + FLOOR_HEIGHT_M[tier],
          },
          height: 'absolute',
          fill: withAlpha(color, selection ? 0.025 : 0.06),
          outline: withAlpha(color, 0.75),
          lit: false,
          pickable: false,
        });
      }
    }
    return items;
  }

  function cableItems() {
    const items = [];
    for (const node of estate.nodes) {
      if (!node.path) continue;
      const frame = frames.get(node.site);
      if (!frame) continue;
      const medium =
        node.props.medium ?? (node.kind === 'utility-feed' ? 'power' : 'fiber');
      const base = medium === 'power' ? '#ffb84d' : '#38e8ff';
      const status = statusOf(node.id);
      items.push({
        id: pickId(node.id),
        positions: node.path.map((p) => ecefOf(frame.at(p.x, p.y, p.z))),
        widthPx: status && status !== 'dim' ? 3 : 1.6,
        mode: '3d',
        style: {
          kind: 'glow',
          color: colorFor(node.id, base, 0.85),
          power: 0.25,
        },
        meta: node.id,
      });
    }
    // Inter-site links arc high over the planet.
    for (const node of estate.nodes) {
      if (node.kind !== 'wan-link') continue;
      const a = frames.get(node.props.from);
      const b = frames.get(node.props.to);
      if (!a || !b) continue;
      items.push({
        id: pickId(node.id),
        positions: arcBetween(a.at(0, 0, 40), b.at(0, 0, 40), {
          samples: 96,
          liftM: 450_000,
        }).map(ecefOf),
        widthPx: 3,
        mode: '3d',
        style: {
          kind: 'glow',
          color: colorFor(node.id, '#38e8ff', 0.9),
          power: 0.3,
        },
        meta: node.id,
      });
    }
    return items;
  }

  function pointItems() {
    const items = [];
    for (const [id, spot] of layout.local) {
      const node = index.get(id);
      const style = POINT_STYLE[node.kind];
      if (!style) continue;
      const frame = frames.get(spot.site);
      const status = statusOf(id);
      items.push({
        id: pickId(id),
        pos: frame.at(spot.x, spot.y, spot.z),
        height: 'absolute',
        pixelSize: status === 'selected' ? style.size + 6 : style.size,
        color: colorFor(id, style.color),
        outlineColor: [0, 0, 0, status === 'dim' ? 0.2 : 0.75],
        outlineWidth: style.size > 8 ? 2 : 1,
        scaleByDistance: { near: 60, nearValue: 1.4, far: 4000, farValue: 0.6 },
        meta: id,
      });
    }
    for (const [id, pos] of layout.global) {
      const node = index.get(id);
      const style = POINT_STYLE[node.kind];
      const status = statusOf(id);
      items.push({
        id: pickId(id),
        pos,
        height: 'absolute',
        pixelSize: status === 'selected' ? style.size + 6 : style.size,
        color: colorFor(id, node.props.advisory ? '#ff2d55' : style.color),
        outlineColor: node.props.advisory
          ? [1, 0.2, 0.3, 0.9]
          : [0, 0, 0, 0.75],
        outlineWidth: 2,
        meta: id,
      });
    }
    return items;
  }

  /** Static schematic links: risers, platform fans, app links, uplinks. */
  function linkItems() {
    const items = [];
    const alpha = selection ? 0.05 : 0.22;
    const line = (id, positions, color, widthPx = 1) =>
      items.push({
        id,
        positions: positions.map(ecefOf),
        widthPx,
        mode: '3d',
        style: { kind: 'solid', color: withAlpha(color, alpha) },
        pickable: false,
      });
    // Risers: each compute and storage rack's light column to its spot on
    // the virtual floor.
    for (const node of estate.nodes) {
      if (
        node.kind !== 'rack' ||
        !['compute', 'storage', 'storage-tower'].includes(node.props.role)
      )
        continue;
      const frame = frames.get(node.site);
      line(
        `dct-riser:${node.id}`,
        [
          frame.at(node.pos.x, node.pos.y, LAYOUT.rack.h),
          frame.at(
            node.pos.x * FLOOR_SPREAD,
            node.pos.y * FLOOR_SPREAD,
            FLOOR_HEIGHT_M[5],
          ),
        ],
        RACK_COLORS[node.props.role],
        1.5,
      );
    }
    for (const node of estate.nodes) {
      if (node.kind !== 'platform' && node.kind !== 'app') continue;
      const from = positionOf(node.id);
      for (const inputId of directInputs(node)) {
        const input = index.get(inputId);
        if (!input) continue;
        if (
          node.kind === 'app' &&
          !['platform', 'framework', 'saas'].includes(input.kind)
        )
          continue;
        const to = positionOf(inputId);
        if (!to) continue;
        const color = TIER_BY_NUMBER[node.tier].color;
        if (input.site)
          line(`dct-link:${node.id}>${inputId}`, [from, to], color);
        else
          line(
            `dct-link:${node.id}>${inputId}`,
            arcBetween(from, to, { samples: 64, liftM: 150_000 }),
            color,
          );
      }
    }
    // Services to their site instances; frameworks to their libraries.
    for (const node of estate.nodes) {
      if (node.kind !== 'service' && node.kind !== 'framework') continue;
      const from = positionOf(node.id);
      for (const inputId of directInputs(node)) {
        const to = positionOf(inputId);
        if (!to) continue;
        line(
          `dct-link:${node.id}>${inputId}`,
          node.kind === 'service'
            ? arcBetween(from, to, { samples: 64, liftM: 150_000 })
            : [from, to],
          node.kind === 'service' ? '#fff4b0' : '#ff8a5c',
          node.kind === 'service' ? 1.5 : 1,
        );
      }
    }
    return items;
  }

  /** The selection's own links, bright, between everything lit. */
  function highlightItems() {
    if (!selection) return [];
    const lit = new Set([selection.id]);
    const color = selection.failing ? STATUS_COLORS.failed : '#ffffff';
    const sources = selection.failing
      ? [...focus.failed, ...focus.impacted, ...focus.degraded]
      : [...focus.upstream, ...focus.downstream];
    for (const id of sources) lit.add(id);
    const items = [];
    for (const id of lit) {
      const node = index.get(id);
      if (!node || node.kind === 'cable' || node.kind === 'disk') continue;
      const from = positionOf(id);
      if (!from) continue;
      for (const inputId of directInputs(node)) {
        if (!lit.has(inputId) || items.length >= MAX_HIGHLIGHT_EDGES) continue;
        const input = index.get(inputId);
        if (input.kind === 'cable') continue;
        const to = positionOf(inputId);
        if (!to) continue;
        const far = !node.site || !input.site || node.site !== input.site;
        items.push({
          id: `dct-hl:${id}>${inputId}`,
          positions: (far
            ? arcBetween(from, to, { samples: 64, liftM: 150_000 })
            : [from, to]
          ).map(ecefOf),
          widthPx: 2,
          mode: '3d',
          style: {
            kind: 'glow',
            color: withAlpha(
              selection.failing && focus.degraded.has(id)
                ? STATUS_COLORS.degraded
                : color,
              0.9,
            ),
            power: 0.3,
          },
          pickable: false,
        });
      }
    }
    return items;
  }

  /** A rack opened up: its gear exploded above it, clickable. */
  function drillItems() {
    if (!selection) return [];
    let rack = index.get(selection.id);
    while (rack && rack.kind !== 'rack') rack = index.get(rack.parent);
    if (!rack) return [];
    const frame = frames.get(rack.site);
    const items = [];
    const x0 = rack.pos.x;
    const y0 = rack.pos.y;
    let z = LAYOUT.rack.h + 1.2;
    const piece = (node, dx, dy, w, d, h, base) => {
      items.push(
        box(
          { ...node, pos: { x: x0 + dx, y: y0 + dy, z }, size: { w, d, h } },
          frame,
          colorFor(node.id, base, 0.92),
          withAlpha('#ffffff', 0.35),
        ),
      );
    };
    for (const childId of index.childrenOf(rack.id)) {
      const child = index.get(childId);
      if (child.kind === 'cable') continue;
      const inner = index.childrenOf(child.id).map((id) => index.get(id));
      if (child.kind === 'chassis') {
        piece(child, 0, 0, 1.6, 1.1, 0.08, '#5dffa8');
        z += 0.12;
        inner.forEach((blade, i) =>
          piece(
            blade,
            (i - 3.5) * 0.19,
            0,
            0.14,
            1.0,
            0.9,
            blade.props.role === 'spare' ? '#53607a' : '#5dffa8',
          ),
        );
        z += 1.2;
      } else if (
        child.kind === 'storage-array' ||
        child.kind === 'storage-tower'
      ) {
        piece(
          child,
          0,
          0,
          1.6,
          1.1,
          0.08,
          child.kind === 'storage-array' ? '#2ee6c8' : '#36b3ff',
        );
        z += 0.14;
        for (const shelf of inner) {
          piece(shelf, 0, 0, 1.6, 1.1, 0.05, '#2ee6c8');
          z += 0.07;
          const disks = index.childrenOf(shelf.id).map((id) => index.get(id));
          const columns = disks.length > 12 ? 12 : 6;
          disks.forEach((disk, i) =>
            piece(
              disk,
              ((i % columns) - (columns - 1) / 2) * 0.125,
              (Math.floor(i / columns) - 0.5) * 0.5,
              0.1,
              0.4,
              0.22,
              disk.props.health === 'ok' ? '#9af7ff' : '#ff2d55',
            ),
          );
          z += 0.38;
        }
      } else {
        piece(child, 0, 0, 0.9, 1.0, 0.25, TIER_BY_NUMBER[child.tier].color);
        z += 0.4;
      }
    }
    return items;
  }

  function labelEntries() {
    const entries = [];
    for (const site of estate.sites) {
      const frame = frames.get(site.code);
      entries.push(
        ambientLabelEntry({
          id: `site:${site.code}`,
          position: ecefOf(frame.at(0, 0, FLOOR_HEIGHT_M[7] + 6)),
          title: `${site.code} · ${site.name}`,
          accent: '#38e8ff',
          priority: 100,
          gapPx: 8,
        }),
      );
      const { w, d } = floorExtent();
      for (const tier of [5, 6, 7])
        entries.push(
          ambientLabelEntry({
            id: `floor:${site.code}:${tier}`,
            position: ecefOf(frame.at(-w / 2, d / 2, FLOOR_HEIGHT_M[tier])),
            title: `L${tier} · ${t(TIER_LABELS[tier])}`,
            accent: TIER_BY_NUMBER[tier].color,
            priority: 60 - tier,
            gapPx: 6,
          }),
        );
    }
    entries.push(
      ambientLabelEntry({
        id: 'ring',
        position: ecefOf({
          lon: GLOBAL_RING.lon,
          lat: GLOBAL_RING.lat,
          height: GLOBAL_RING.altitudeM,
        }),
        title: `L7-8 · ${t(TIER_LABELS[7])} · ${t(TIER_LABELS[8])}`,
        accent: TIER_BY_NUMBER[8].color,
        priority: 90,
        gapPx: 8,
      }),
    );
    return entries;
  }

  // ---------------------------------------------------------- card

  function publishCard() {
    if (!selection) {
      overlayHost.setEntries(CARD_SOURCE_ID, [], SELECTED_CARD_SOURCE_OPTIONS);
      return;
    }
    const node = index.get(selection.id);
    const position = positionOf(node.id);
    const details = [
      `L${node.tier} · ${t(TIER_LABELS[node.tier])} · ${node.kind}`,
    ];
    for (const [key, value] of Object.entries(node.props).slice(
      0,
      MAX_CARD_PROPS,
    ))
      if (value !== null && value !== undefined && value !== '')
        details.push(`${key}: ${value}`);
    const result = selection.failing
      ? focus
      : simulateFailure(index, [node.id]);
    if (!selection.failing)
      details.push(
        t('Runs on {count} components', { count: focus.upstream.size }),
      );
    const counts = {
      down: result.impacted.size,
      degraded: result.degraded.size,
    };
    details.push(
      selection.failing
        ? t('Failure simulated: {down} down, {degraded} degraded', counts)
        : t('If it fails: {down} down, {degraded} degraded', counts),
    );
    const top = summarizeImpact(index, result, 4);
    if (top.length)
      details.push(top.map(([kind, n]) => `${kind} ${n}`).join(' · '));
    details.push(
      selection.failing
        ? t('Tap this card again to clear')
        : t('Tap this card to simulate its failure'),
    );
    const card = selectedCard({
      id: `dct-card:${node.id}`,
      title: node.name,
      details,
      accent: selection.failing
        ? STATUS_COLORS.failed
        : TIER_BY_NUMBER[node.tier].color,
      position: position ? ecefOf(position) : null,
      interactive: true,
    });
    overlayHost.setEntries(
      CARD_SOURCE_ID,
      [card],
      SELECTED_CARD_SOURCE_OPTIONS,
    );
    overlayHost.setVisible(CARD_SOURCE_ID, true);
  }

  // ---------------------------------------------------------- render

  function renderAll() {
    if (!sets || !estate) return;
    sets.structure.set(structureItems());
    sets.floors.set(floorItems());
    sets.cables.set(cableItems());
    sets.links.set(linkItems());
    sets.points.set(pointItems());
    sets.highlight.set(highlightItems());
    sets.drill.set(drillItems());
    if (enabled) {
      overlayHost.setEntries(LABEL_SOURCE_ID, labelEntries(), {
        cohortLimit: 32,
        collisionCapacity: 32,
        moving: false,
      });
      publishCard();
    }
  }

  function select(nodeId) {
    if (!nodeId) {
      selection = null;
      focus = null;
    } else {
      selection = { id: nodeId, failing: false };
      const downstream = simulateFailure(index, [nodeId]);
      focus = {
        upstream: upstreamOf(index, nodeId),
        downstream: new Set([...downstream.impacted]),
      };
    }
    renderAll();
  }

  function toggleFailure() {
    if (!selection) return;
    if (selection.failing) {
      select(selection.id);
      return;
    }
    selection = { id: selection.id, failing: true };
    focus = simulateFailure(index, [selection.id]);
    renderAll();
  }

  // ---------------------------------------------------------- clicks

  function installClicks() {
    if (clickOff || !viewer || !picking) return;
    picking.registerPickOwner(
      DATA_CENTER_TWIN_LAYER_ID,
      (id) =>
        typeof id === 'string' && id.startsWith(DATA_CENTER_TWIN_PICK_PREFIX),
    );
    let clicks = null;
    try {
      clicks = input(viewer) ?? null;
    } catch {
      clicks = null;
    }
    if (!clicks) return;
    clickOff = clicks.onClick((click) => {
      if (!enabled) return;
      if (pointer && !pointer.isPointerFree()) return;
      const cardHit = picking.clickCard?.(click);
      if (cardHit) {
        if (cardHit.sourceId === CARD_SOURCE_ID) toggleFailure();
        return;
      }
      const hit = click.topHit;
      const id = hit ? picking.resolvePickId(hit) : null;
      if (id && id.startsWith(DATA_CENTER_TWIN_PICK_PREFIX)) {
        const nodeId = id.slice(DATA_CENTER_TWIN_PICK_PREFIX.length);
        if (index.get(nodeId)) select(nodeId === selection?.id ? null : nodeId);
        return;
      }
      if (id && picking.isOwnedByOtherLayer(DATA_CENTER_TWIN_LAYER_ID, id))
        return;
      if (selection) select(null);
    });
  }

  function removeClicks() {
    clickOff?.();
    clickOff = null;
    picking?.unregisterPickOwner?.(DATA_CENTER_TWIN_LAYER_ID);
  }

  // ---------------------------------------------------------- ground

  /** Sit each site on the terrain where it can be sampled. */
  async function settleGround() {
    const generation = ++groundGeneration;
    let heights = null;
    try {
      heights = await sampleGround(viewer, estate.sites);
    } catch {
      heights = null;
    }
    if (generation !== groundGeneration || !Array.isArray(heights)) return;
    let changed = false;
    estate.sites.forEach((site, i) => {
      const h = heights[i];
      if (
        !Number.isFinite(h) ||
        Math.abs(h - frames.get(site.code).groundM) < 0.5
      )
        return;
      frames.set(site.code, createSiteFrame(site, h));
      changed = true;
    });
    if (changed) renderAll();
  }

  function flyToFirstSite() {
    const site = estate.sites[0];
    const frame = frames.get(site.code);
    if (!frame) return;
    try {
      announceNavigationAuthority('datacenter-twin-focus');
      const camera = cameraOf(viewer);
      camera.cancelFlight();
      camera.flyTo(frame.at(-10, -150, 120), {
        orientation: { heading: 0.12, pitch: -0.42, roll: 0 },
        durationS: 3.5,
      });
    } catch {
      // A renderer without a camera just shows the layer.
    }
  }

  // ---------------------------------------------------------- layer

  return {
    id: DATA_CENTER_TWIN_LAYER_ID,
    name: 'Data Center Twin',
    icon: '▦',
    source: 'Synthetic (GodzEyeView generator)',
    updateInterval: 0,

    init(nextViewer) {
      viewer = nextViewer;
      const draw = drawOf(viewer);
      const make = (kind, name, options = {}) =>
        draw[kind]({
          id: `${DATA_CENTER_TWIN_LAYER_ID}:${name}`,
          show: false,
          ...options,
        });
      sets = {
        structure: make('shapes', 'structure'),
        floors: make('shapes', 'floors', {
          pickable: false,
          blend: 'translucent',
        }),
        drill: make('shapes', 'drill'),
        cables: make('lines', 'cables'),
        links: make('lines', 'links', {
          pickable: false,
          blend: 'translucent',
        }),
        highlight: make('lines', 'highlight', {
          pickable: false,
          blend: 'additive',
        }),
        points: make('points', 'points'),
      };
      overlayHost.setVisible(LABEL_SOURCE_ID, false);
      overlayHost.setVisible(CARD_SOURCE_ID, false);
    },

    enable(_viewer, { visibilityOrigin = null } = {}) {
      ensureEstate();
      enabled = true;
      for (const set of Object.values(sets ?? {})) set.show = true;
      overlayHost.setVisible(LABEL_SOURCE_ID, true);
      overlayHost.setVisible(CARD_SOURCE_ID, true);
      installClicks();
      renderAll();
      settleGround();
      if (FLYING_ENABLE_ORIGINS.has(visibilityOrigin)) flyToFirstSite();
      return true;
    },

    disable() {
      enabled = false;
      groundGeneration++;
      selection = null;
      focus = null;
      for (const set of Object.values(sets ?? {})) set.show = false;
      removeClicks();
      overlayHost.clearSource(LABEL_SOURCE_ID);
      overlayHost.clearSource(CARD_SOURCE_ID);
      overlayHost.setVisible(LABEL_SOURCE_ID, false);
      overlayHost.setVisible(CARD_SOURCE_ID, false);
      return true;
    },

    async update() {
      return true;
    },

    destroy() {
      enabled = false;
      groundGeneration++;
      removeClicks();
      overlayHost.clearSource(LABEL_SOURCE_ID);
      overlayHost.clearSource(CARD_SOURCE_ID);
      for (const set of Object.values(sets ?? {})) set.dispose();
      sets = null;
      viewer = null;
      selection = null;
      focus = null;
    },

    /** Select a node by id (voice, tests); null clears. */
    select(nodeId) {
      ensureEstate();
      select(nodeId && index.get(nodeId) ? nodeId : null);
    },

    /** Fail the selected node, or clear the simulation. */
    toggleFailure,

    /** The generated estate (read-only use). */
    getEstate() {
      ensureEstate();
      return estate;
    },

    getAnalystRecords(maxCount = 2000) {
      if (!enabled || !estate) return [];
      const limit = analystRecordLimit(maxCount, { fallback: 2000, min: 1 });
      const out = [];
      for (const node of estate.nodes) {
        if (out.length >= limit) break;
        if (node.kind === 'cable' || node.kind === 'disk') continue;
        const at = positionOf(node.id);
        if (!at) continue;
        out.push({
          id: node.id,
          name: node.name,
          kind: node.kind,
          tier: node.tier,
          site: node.site,
          lat: at.lat,
          lon: at.lon,
        });
      }
      return out;
    },

    getStats() {
      return {
        count: estate ? estate.nodes.length : 0,
        lastUpdate: null,
        error: null,
        statusMessage: estate
          ? t('Synthetic estate: {nodes} nodes across {sites} sites', {
              nodes: estate.nodes.length,
              sites: estate.sites.length,
            })
          : t(LAYER_NAME),
      };
    },
  };
}

/** Terrain heights under each site's origin, or null where unknown. */
async function defaultGroundSampler(viewer, sites) {
  if (!viewer) return null;
  return heightsOf(viewer).batch(
    sites.map((site) => ({ lon: site.lon, lat: site.lat })),
    { against: 'terrain', ellipsoidMisses: true },
  );
}

/** Tier metadata for panels and docs. */
export const DATA_CENTER_TWIN_TIERS = TIERS;
