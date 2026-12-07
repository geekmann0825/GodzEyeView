/**
 * Where the twin's nodes are drawn.
 *
 * Physical nodes keep their true-scale local metres (generator.js) on a
 * site's ground. Logical nodes float above the building on three "exploded"
 * floors, spread wider than the building so a VM sits over the rack it runs
 * in. Global nodes (services, frameworks, FOSS, SaaS) sit in rings high
 * over the Atlantic. Pure apart from geodesy maths.
 */
import { FLOOR_HEIGHT_M, GLOBAL_RING } from './model.js';
import { LAYOUT } from './generator.js';

/** How much wider than the building the logical floors are. */
export const FLOOR_SPREAD = 3;
/** Margin round the floors, metres. */
const FLOOR_MARGIN_M = 6;
const EARTH_RADIUS_M = 6_371_000;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const toRad = (deg) => (deg * Math.PI) / 180;
const toDeg = (rad) => (rad * 180) / Math.PI;

/** Metres in a degree of latitude and longitude at `latDeg`. */
export function metresPerDegree(latDeg) {
  const phi = toRad(latDeg);
  return {
    lat: 111_132.954 - 559.822 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi),
    lon: 111_412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi),
  };
}

/**
 * A site's local frame: x east, y north, z up from `groundM` (metres above
 * the ellipsoid).
 */
export function createSiteFrame(site, groundM) {
  const scale = metresPerDegree(site.lat);
  const lonLat = (x, y) => ({
    lon: site.lon + x / scale.lon,
    lat: site.lat + y / scale.lat,
  });
  return {
    site,
    groundM,
    /** Geodetic position of a local point. */
    at(x, y, z = 0) {
      const { lon, lat } = lonLat(x, y);
      return { lon, lat, height: groundM + z };
    },
    /** Footprint of a box centred on (x, y), as a geodetic rectangle. */
    rect(x, y, w, d) {
      const sw = lonLat(x - w / 2, y - d / 2);
      const ne = lonLat(x + w / 2, y + d / 2);
      return { west: sw.lon, south: sw.lat, east: ne.lon, north: ne.lat };
    },
  };
}

/** The point `distanceM` from (lon, lat) along `bearingRad`, on a sphere. */
export function destination(lon, lat, bearingRad, distanceM) {
  const delta = distanceM / EARTH_RADIUS_M;
  const phi1 = toRad(lat);
  const lambda1 = toRad(lon);
  const phi2 = Math.asin(
    Math.sin(phi1) * Math.cos(delta) +
      Math.cos(phi1) * Math.sin(delta) * Math.cos(bearingRad),
  );
  const lambda2 =
    lambda1 +
    Math.atan2(
      Math.sin(bearingRad) * Math.sin(delta) * Math.cos(phi1),
      Math.cos(delta) - Math.sin(phi1) * Math.sin(phi2),
    );
  return { lon: ((toDeg(lambda2) + 540) % 360) - 180, lat: toDeg(phi2) };
}

/**
 * Points along the great circle from `a` to `b` (each {lon, lat, height}),
 * the height eased between the ends and lifted by `liftM` mid-way, so a
 * long link arcs over the Earth instead of cutting through it.
 */
export function arcBetween(a, b, { samples = 48, liftM = 0 } = {}) {
  const p1 = toRad(a.lat);
  const l1 = toRad(a.lon);
  const p2 = toRad(b.lat);
  const l2 = toRad(b.lon);
  const v1 = [
    Math.cos(p1) * Math.cos(l1),
    Math.cos(p1) * Math.sin(l1),
    Math.sin(p1),
  ];
  const v2 = [
    Math.cos(p2) * Math.cos(l2),
    Math.cos(p2) * Math.sin(l2),
    Math.sin(p2),
  ];
  const dot = Math.min(
    1,
    Math.max(-1, v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2]),
  );
  const omega = Math.acos(dot);
  const out = [];
  for (let i = 0; i <= samples; i++) {
    const f = i / samples;
    let v;
    if (omega < 1e-9) v = v1;
    else {
      const s1 = Math.sin((1 - f) * omega) / Math.sin(omega);
      const s2 = Math.sin(f * omega) / Math.sin(omega);
      v = [
        s1 * v1[0] + s2 * v2[0],
        s1 * v1[1] + s2 * v2[1],
        s1 * v1[2] + s2 * v2[2],
      ];
    }
    const lat = toDeg(Math.atan2(v[2], Math.hypot(v[0], v[1])));
    const lon = toDeg(Math.atan2(v[1], v[0]));
    const ease = f * f * (3 - 2 * f);
    const height =
      (a.height ?? 0) +
      ((b.height ?? 0) - (a.height ?? 0)) * ease +
      liftM * Math.sin(Math.PI * f);
    out.push({ lon, lat, height });
  }
  return out;
}

/** The logical floors' extent in local metres (centred on the site). */
export function floorExtent() {
  return {
    w: LAYOUT.building.w * FLOOR_SPREAD + FLOOR_MARGIN_M * 2,
    d: LAYOUT.building.d * FLOOR_SPREAD + FLOOR_MARGIN_M * 2,
  };
}

/** The rack a physical node is in, walking up its parents. */
function rackOf(index, node) {
  let current = node;
  while (current && current.kind !== 'rack')
    current = index.get(current.parent);
  return current;
}

/**
 * Local positions for every logical node of each site, and geodetic ones
 * for the global nodes.
 * @param {ReturnType<import('./graph.js').indexEstate>} index
 * @returns {{local: Map<string, {site: string, x: number, y: number,
 *   z: number}>, global: Map<string, {lon: number, lat: number,
 *   height: number}>}}
 */
export function layoutLogical(index) {
  const local = new Map();
  const global = new Map();
  const nodes = index.estate.nodes;
  const extent = floorExtent();

  // Floor 5: hosts over their rack (and bare-metal blades as their slot),
  // VMs spiralling round their host.
  const bladeSpot = (blade) => {
    const chassis = index.get(blade.parent);
    const rack = rackOf(index, blade);
    const slot = (chassis.pos.z > 0.5 ? 8 : 0) + blade.props.slot - 1;
    return {
      site: blade.site,
      x: rack.pos.x * FLOOR_SPREAD + ((slot % 4) - 1.5) * 0.55,
      y: rack.pos.y * FLOOR_SPREAD + (Math.floor(slot / 4) - 1.5) * 0.55,
      z: FLOOR_HEIGHT_M[5],
    };
  };
  const vmsPerHost = new Map();
  for (const node of nodes) {
    if (node.kind === 'blade') local.set(node.id, bladeSpot(node));
    if (node.kind === 'esxi-host')
      local.set(node.id, { ...bladeSpot(index.get(node.parent)) });
  }
  for (const node of nodes) {
    if (node.kind !== 'vm' && node.kind !== 'appliance') continue;
    const host = local.get(node.parent);
    const k = (vmsPerHost.get(node.parent) ?? 0) + 1;
    vmsPerHost.set(node.parent, k);
    const r = 0.11 * Math.sqrt(k) + 0.12;
    const a = k * GOLDEN_ANGLE;
    local.set(node.id, {
      site: node.site,
      x: host.x + Math.cos(a) * r,
      y: host.y + Math.sin(a) * r,
      z: FLOOR_HEIGHT_M[5] + 0.35,
    });
  }

  // Floors 6 and 7: a tidy grid per site, by kind, so the fan of links
  // down to the floor below reads as a schematic.
  const grid = (list, z, inset) => {
    const columns = Math.ceil(Math.sqrt(list.length * (extent.w / extent.d)));
    const rows = Math.ceil(list.length / columns);
    const w = extent.w - inset * 2;
    const d = extent.d - inset * 2;
    list.forEach((node, i) => {
      const c = i % columns;
      const r = Math.floor(i / columns);
      local.set(node.id, {
        site: node.site,
        x: -w / 2 + (columns > 1 ? (c * w) / (columns - 1) : w / 2),
        y: d / 2 - (rows > 1 ? (r * d) / (rows - 1) : d / 2),
        z,
      });
    });
  };
  const bySite = (kind) => {
    const map = new Map();
    for (const node of nodes)
      if (node.kind === kind) {
        if (!map.has(node.site)) map.set(node.site, []);
        map.get(node.site).push(node);
      }
    return map;
  };
  for (const list of bySite('platform').values()) {
    list.sort((a, b) => a.props.type.localeCompare(b.props.type));
    grid(list, FLOOR_HEIGHT_M[6], 14);
  }
  for (const list of bySite('app').values()) grid(list, FLOOR_HEIGHT_M[7], 22);
  for (const list of [
    ...bySite('cluster').values(),
    ...bySite('datastore').values(),
  ])
    list.forEach((node, i) =>
      local.set(node.id, {
        site: node.site,
        x: -extent.w / 2 + 3,
        y: extent.d / 2 - 4 - i * 4 - (node.kind === 'datastore' ? 12 : 0),
        z: FLOOR_HEIGHT_M[5],
      }),
    );

  // The global rings.
  const ring = (kind, radiusM, phase = 0) => {
    const list = nodes.filter((node) => node.kind === kind);
    list.forEach((node, i) => {
      const bearing = phase + (i / list.length) * Math.PI * 2;
      const at = destination(
        GLOBAL_RING.lon,
        GLOBAL_RING.lat,
        bearing,
        radiusM,
      );
      global.set(node.id, { ...at, height: GLOBAL_RING.altitudeM });
    });
  };
  ring('service', GLOBAL_RING.radiusM.service);
  ring('framework', GLOBAL_RING.radiusM.framework, 0.2);
  ring('foss', GLOBAL_RING.radiusM.foss, 0.1);
  ring('saas', GLOBAL_RING.radiusM.saas, 0.3);
  return { local, global };
}
