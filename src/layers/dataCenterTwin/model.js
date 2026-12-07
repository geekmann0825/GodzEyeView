/**
 * Data Center Twin: shared constants for the synthetic data center layer.
 *
 * Everything this layer shows is generated (see generator.js). Nothing here
 * describes a real facility, operator or customer.
 */

export const DATA_CENTER_TWIN_LAYER_ID = 'datacenter-twin';
export const DATA_CENTER_TWIN_PICK_PREFIX = 'dct:';

const tier = (number, key, label, color) =>
  Object.freeze({ tier: number, key, label, color });

/**
 * The stack, bottom to top. `tier` on every node is one of these numbers.
 * Tiers 1-4 are physical and drawn at true scale inside the building;
 * tiers 5-7 float above it as holographic floors; tier 8 and the global
 * business services sit in an orbital ring high over the Atlantic.
 */
export const TIERS = Object.freeze([
  tier(1, 'facility', 'Power & cooling', '#ffb84d'),
  tier(2, 'network', 'Network & cabling', '#38e8ff'),
  tier(3, 'space', 'Halls, gondolas & racks', '#7d8cff'),
  tier(4, 'hardware', 'Chassis, blades & storage', '#5dffa8'),
  tier(5, 'virtual', 'ESXi, VMs & appliances', '#c77dff'),
  tier(6, 'platform', 'Middleware & platforms', '#ff6fb5'),
  tier(7, 'app', 'Apps & frameworks', '#ffe066'),
  tier(8, 'supply', 'FOSS & SaaS', '#ff8a5c'),
]);

export const TIER_BY_NUMBER = Object.freeze(
  Object.fromEntries(TIERS.map((entry) => [entry.tier, entry])),
);

/** Height of each logical floor above the site's ground, metres. */
export const FLOOR_HEIGHT_M = Object.freeze({ 5: 28, 6: 46, 7: 64 });

/** The global ring: centre, altitude and radii (metres). */
export const GLOBAL_RING = Object.freeze({
  lon: -28,
  lat: 34,
  altitudeM: 900_000,
  radiusM: Object.freeze({
    service: 700_000,
    framework: 1_250_000,
    foss: 1_800_000,
    saas: 2_300_000,
  }),
});

/** Status colours shared by the blast-radius view. */
export const STATUS_COLORS = Object.freeze({
  failed: '#ff2d55',
  impacted: '#ff9f0a',
  degraded: '#ffd60a',
  dim: Object.freeze([0.55, 0.6, 0.7, 0.16]),
});
