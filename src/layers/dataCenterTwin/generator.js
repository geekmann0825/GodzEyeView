/**
 * Synthetic data center generator.
 *
 * Builds a whole fictional estate, from utility feeds to SaaS, as one flat
 * list of nodes. The same seed always builds the same estate.
 *
 * A node:
 *   { id, kind, tier, name, site, parent, deps, props, pos?, size?, path? }
 * - `tier` is 1-8 (model.js TIERS).
 * - `site` is a site code, or null for global nodes (services, frameworks,
 *   FOSS, SaaS, inter-site links).
 * - `parent` is the containing node (rack in gondola, blade in chassis, VM on
 *   host). A node fails when its parent fails.
 * - `deps` are what the node needs to run: an id (a hard dependency), or
 *   `{ anyOf: [ids], need: n }` (redundancy: at least `n` must survive).
 * - `pos`/`size` are local metres from the site's origin (x east, y north,
 *   z up from the ground) for physical things drawn at true scale; `path`
 *   is a cable's route in the same frame.
 *
 * Every name, model, address and advisory here is invented. Open-source and
 * SaaS product names are used only as what a typical estate depends on.
 * Pure: no imports, no I/O, no clock.
 */

export const DEFAULT_SEED = 'godzeyeview';

/** Three sites in well-known data center metros. Facilities are fictional. */
export const DEFAULT_SITES = Object.freeze([
  Object.freeze({
    code: 'IAD1',
    name: 'Ashburn',
    region: 'US East',
    lon: -77.4872,
    lat: 39.0153,
    groundM: 55,
  }),
  Object.freeze({
    code: 'FRA1',
    name: 'Frankfurt',
    region: 'EU Central',
    lon: 8.6291,
    lat: 50.1169,
    groundM: 150,
  }),
  Object.freeze({
    code: 'SIN1',
    name: 'Singapore',
    region: 'APAC',
    lon: 103.7051,
    lat: 1.3292,
    groundM: 23,
  }),
]);

// ---------------------------------------------------------------- random

/** A string seed folded to 32 bits (FNV-1a). */
function hashSeed(seed) {
  let h = 0x811c9dc5;
  for (const ch of String(seed)) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** A small deterministic generator (mulberry32) with helpers. */
export function createRng(seed) {
  let a = hashSeed(seed) || 1;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min, max) => min + Math.floor(next() * (max - min + 1));
  const pick = (list) => list[Math.floor(next() * list.length)];
  const chance = (p) => next() < p;
  const shuffle = (list) => {
    const out = list.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(next() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  };
  const sample = (list, count) => shuffle(list).slice(0, count);
  return { next, int, pick, chance, shuffle, sample };
}

// ---------------------------------------------------------------- catalog

const pad = (n, width = 2) => String(n).padStart(width, '0');

/** Physical layout, metres. */
export const LAYOUT = Object.freeze({
  building: Object.freeze({ x: 0, y: 0, w: 36, d: 24, h: 7 }),
  halls: Object.freeze([
    Object.freeze({ key: 'A', x: -8, y: 0, w: 12, d: 18, h: 4.5 }),
    Object.freeze({ key: 'B', x: 8, y: 0, w: 12, d: 18, h: 4.5 }),
  ]),
  mmr: Object.freeze({ x: 0, y: 0, w: 3, d: 6, h: 3.2 }),
  rack: Object.freeze({ w: 0.6, d: 1.2, h: 2.2, pitch: 0.8 }),
  rowYs: Object.freeze([-5.4, -1.8, 1.8, 5.4]),
  racksPerRow: 9,
  powerTrayZ: 2.75,
  fiberTrayZ: 3.15,
});

/** Rack roles by row (gondola), left to right; R = reserved floor space. */
const ROW_PLANS = Object.freeze([
  'NSSTTBRRN', // network, storage arrays, storage towers, backup
  'CCCCCCRRR', // compute
  'KKKKKKRRR', // colocation cages
  'KKKKKKRRR',
]);
const RACK_ROLE = Object.freeze({
  N: 'network',
  S: 'storage',
  T: 'storage-tower',
  B: 'backup',
  C: 'compute',
  K: 'colo',
  R: 'reserved',
});

const OS = [
  'Ubuntu 22.04 LTS',
  'Ubuntu 24.04 LTS',
  'RHEL 9.4',
  'RHEL 8.10',
  'Windows Server 2022',
  'Windows Server 2019',
  'Debian 12',
  'Rocky Linux 9',
];
const TEAMS = [
  'Platform',
  'Payments',
  'Commerce',
  'Data',
  'Identity',
  'Growth',
  'Ops',
  'Finance IT',
  'Mobile',
  'Security',
];
const GENERAL_ROLES = [
  'web',
  'batch',
  'ci-runner',
  'jump',
  'file',
  'vdi',
  'legacy',
  'etl',
  'test',
  'dev',
];

/** Global FOSS libraries; `flag` marks a synthetic advisory. */
const FOSS = [
  ['log4j-core', '2.17.2', 'Apache-2.0'],
  ['openssl', '3.0.13', 'Apache-2.0', true],
  ['jackson-databind', '2.17.1', 'Apache-2.0'],
  ['netty', '4.1.110', 'Apache-2.0'],
  ['spring-security', '6.3.0', 'Apache-2.0'],
  ['hibernate-orm', '6.5.2', 'LGPL-2.1'],
  ['lodash', '4.17.21', 'MIT'],
  ['express', '4.19.2', 'MIT'],
  ['react', '18.3.1', 'MIT'],
  ['axios', '1.6.8', 'MIT', true],
  ['requests', '2.32.3', 'Apache-2.0'],
  ['sqlalchemy', '2.0.30', 'MIT'],
  ['pydantic', '2.7.4', 'MIT'],
  ['numpy', '1.26.4', 'BSD-3-Clause'],
  ['Newtonsoft.Json', '13.0.3', 'MIT'],
  ['Serilog', '3.1.1', 'Apache-2.0'],
  ['nokogiri', '1.16.5', 'MIT', true],
  ['puma', '6.4.2', 'BSD-3-Clause'],
  ['gin-gonic', '1.10.0', 'MIT'],
  ['grpc-go', '1.64.0', 'Apache-2.0'],
  ['zlib', '1.3.1', 'Zlib'],
  ['libxml2', '2.12.7', 'MIT', true],
  ['protobuf', '27.1', 'BSD-3-Clause'],
  ['symfony/http-foundation', '7.1.1', 'MIT'],
];

/** Frameworks and the FOSS each pulls in. */
const FRAMEWORKS = [
  [
    'Spring Boot 3.3',
    ['log4j-core', 'jackson-databind', 'spring-security', 'hibernate-orm'],
  ],
  ['Quarkus 3.11', ['netty', 'jackson-databind', 'hibernate-orm']],
  ['ASP.NET Core 8', ['Newtonsoft.Json', 'Serilog', 'zlib']],
  ['Django 5.0', ['requests', 'sqlalchemy', 'openssl']],
  ['FastAPI 0.111', ['pydantic', 'requests', 'numpy', 'openssl']],
  ['Express 4.19', ['express', 'lodash', 'axios', 'openssl']],
  ['Next.js 14', ['react', 'axios', 'lodash']],
  ['Ruby on Rails 7.1', ['nokogiri', 'puma', 'libxml2', 'openssl']],
  ['Gin 1.10', ['gin-gonic', 'grpc-go', 'protobuf', 'zlib']],
  ['Laravel 11', ['symfony/http-foundation', 'libxml2', 'openssl']],
];

const SAAS = [
  ['Okta', 'Identity'],
  ['Stripe', 'Payments'],
  ['Twilio', 'SMS & voice'],
  ['SendGrid', 'Email'],
  ['Datadog', 'Observability'],
  ['PagerDuty', 'On-call'],
  ['Salesforce', 'CRM'],
  ['Snowflake', 'Data warehouse'],
  ['GitHub', 'Source & CI'],
  ['Cloudflare', 'CDN & DNS'],
];

/** Business services: name, sites deployed to (count), saas, app VMs. */
const SERVICES = [
  ['Customer Portal', 3, ['Okta', 'Cloudflare'], 10],
  ['Orders', 2, ['Datadog'], 8],
  ['Payments', 2, ['Stripe', 'Okta'], 8],
  ['Inventory', 2, [], 6],
  ['Pricing', 2, [], 5],
  ['Search', 3, ['Cloudflare'], 8],
  ['Recommendations', 1, ['Snowflake'], 6],
  ['Notifications', 2, ['Twilio', 'SendGrid'], 5],
  ['Identity', 3, ['Okta'], 6],
  ['Fraud Scoring', 2, ['Stripe'], 7],
  ['Shipping', 1, ['Twilio'], 4],
  ['Billing', 2, ['Stripe', 'Salesforce'], 6],
  ['Reporting', 1, ['Snowflake'], 4],
  ['Data Lake Ingest', 1, ['Snowflake'], 6],
  ['Mobile API', 3, ['Cloudflare', 'Okta'], 8],
  ['Partner API', 2, ['Cloudflare'], 5],
  ['Support Desk', 1, ['Salesforce', 'SendGrid'], 4],
  ['HR Portal', 1, ['Okta'], 3],
];

/** Platform recipes: product, kind label, count, vms, quorum. */
const PLATFORMS = [
  ['PostgreSQL 16', 'database', 4, 3, 2],
  ['Apache Kafka 3.7', 'event streaming', 2, 5, 3],
  ['RabbitMQ 3.13', 'message queue', 1, 3, 2],
  ['Redis 7.2', 'cache', 3, 3, 2],
  ['Elasticsearch 8.14', 'search', 1, 5, 3],
  ['HashiCorp Vault 1.17', 'secrets', 1, 3, 2],
  ['Kong Gateway 3.7', 'API gateway', 1, 2, 1],
  ['Apache Tomcat 10.1', 'app server', 2, 4, 1],
  ['WildFly 32', 'app server', 1, 4, 1],
  ['IIS 10', 'app server', 1, 3, 1],
];

const APPLIANCES = [
  ['vcenter', 'VMware vCenter Server 8.0', 1],
  ['nsx-mgr', 'NSX Manager 4.2', 3],
  ['nsx-edge', 'NSX Edge 4.2', 2],
  ['vlb', 'Virtual load balancer (LTM-VE)', 2],
  ['vfw', 'Next-gen firewall (VM-Series)', 2],
  ['dns', 'DNS/DHCP appliance', 2],
  ['dc', 'Active Directory domain controller', 2],
  ['bkp-proxy', 'Backup proxy', 2],
  ['syslog', 'Log collector', 1],
];

const VMS_PER_SITE = 700;
const CARRIERS = ['Meridian Fiber', 'Northstar Transit', 'Polaris Wave'];

// ---------------------------------------------------------------- build

/**
 * Generate the estate.
 * @param {{seed?: string, sites?: object[]}} [options]
 * @returns {{seed: string, sites: object[], nodes: object[]}}
 */
export function generateDataCenter({
  seed = DEFAULT_SEED,
  sites = DEFAULT_SITES,
} = {}) {
  const rng = createRng(seed);
  const nodes = [];
  const byId = new Map();
  const add = (node) => {
    if (byId.has(node.id)) throw new Error(`Duplicate node id ${node.id}`);
    const full = {
      site: null,
      parent: null,
      deps: [],
      props: {},
      ...node,
    };
    nodes.push(full);
    byId.set(full.id, full);
    return full;
  };
  const anyOf = (ids, need = 1) => ({
    anyOf: ids.filter(Boolean),
    need: Math.min(need, ids.filter(Boolean).length),
  });

  // Global supply chain first: apps at every site refer to it.
  for (const [name, version, license, flag] of FOSS)
    add({
      id: `foss:${name}`,
      kind: 'foss',
      tier: 8,
      name: `${name} ${version}`,
      props: {
        version,
        license,
        advisory: flag
          ? `GEV-SA-2026-${pad(rng.int(1, 199), 4)} (synthetic)`
          : null,
      },
    });
  for (const [name, role] of SAAS)
    add({
      id: `saas:${name}`,
      kind: 'saas',
      tier: 8,
      name,
      props: { role, sla: `${rng.pick(['99.9', '99.95', '99.99'])}%` },
    });
  for (const [name, libs] of FRAMEWORKS)
    add({
      id: `fw:${name}`,
      kind: 'framework',
      tier: 7,
      name,
      deps: libs.map((lib) => `foss:${lib}`),
      props: { libraries: libs.length },
    });

  const siteRecords = sites.map((site) => ({ ...site }));
  const instancesByService = new Map(SERVICES.map(([name]) => [name, []]));

  siteRecords.forEach((site, siteIndex) => {
    buildSite(site, siteIndex);
  });

  // Global business services: up while enough site instances are up.
  for (const [name, , saas] of SERVICES) {
    const instances = instancesByService.get(name);
    add({
      id: `svc:${slug(name)}`,
      kind: 'service',
      tier: 7,
      name,
      deps: [anyOf(instances, 1)],
      props: {
        sites: instances.map((id) => byId.get(id).site).join(', '),
        saas: saas.join(', ') || 'none',
        mode: instances.length > 1 ? 'active/active' : 'single site',
      },
    });
  }

  // Inter-site WAN links (a ring).
  siteRecords.forEach((site, i) => {
    const other = siteRecords[(i + 1) % siteRecords.length];
    if (other === site) return;
    add({
      id: `wan:${site.code}-${other.code}`,
      kind: 'wan-link',
      tier: 2,
      name: `${site.code} ⇄ ${other.code} DCI`,
      deps: [`${site.code}:core:1`, `${other.code}:core:1`],
      props: {
        from: site.code,
        to: other.code,
        capacity: '4 × 100G',
        carrier: CARRIERS[i % CARRIERS.length],
      },
    });
  });

  return { seed: String(seed), sites: siteRecords, nodes };

  // ------------------------------------------------------------ one site
  function buildSite(site, siteIndex) {
    const S = site.code;
    const id = (...parts) => [S, ...parts].join(':');
    const L = LAYOUT;
    const octet = 10 + siteIndex;

    add({
      id: id('site'),
      kind: 'site',
      tier: 3,
      name: `${S} · ${site.name}`,
      site: S,
      pos: { x: L.building.x, y: L.building.y, z: 0 },
      size: { w: L.building.w, d: L.building.d, h: L.building.h },
      props: {
        region: site.region,
        tier: 'Tier III (synthetic)',
        itLoad: `${rng.int(6, 14)} MW`,
        pue: (1.18 + rng.next() * 0.2).toFixed(2),
      },
    });

    // ---- tier 1: power and cooling
    const feeds = [1, 2].map((n) =>
      add({
        id: id('utility', n),
        kind: 'utility-feed',
        tier: 1,
        name: `${S} utility feed ${n}`,
        site: S,
        path: [
          { x: 70, y: n === 1 ? -3 : 3, z: 6 },
          { x: 38, y: n === 1 ? -3 : 3, z: 6 },
        ],
        props: { voltage: '69 kV', utility: 'Regional grid (synthetic)' },
      }),
    );
    const substation = add({
      id: id('substation'),
      kind: 'substation',
      tier: 1,
      name: `${S} substation`,
      site: S,
      pos: { x: 34, y: 0, z: 0 },
      size: { w: 8, d: 10, h: 3.5 },
      deps: [anyOf(feeds.map((f) => f.id))],
      props: { capacity: `${rng.int(20, 40)} MVA` },
    });
    const sides = ['A', 'B'];
    const transformers = sides.map((side, i) =>
      add({
        id: id('tx', side),
        kind: 'transformer',
        tier: 1,
        name: `${S} MV transformer ${side}`,
        site: S,
        pos: { x: 25, y: i ? 5 : -5, z: 0 },
        size: { w: 3, d: 3, h: 3 },
        deps: [substation.id],
        props: { rating: '3 MVA', cooling: 'ONAN' },
      }),
    );
    const generators = [1, 2, 3, 4].map((n, i) =>
      add({
        id: id('gen', n),
        kind: 'generator',
        tier: 1,
        name: `${S} generator ${n}`,
        site: S,
        pos: { x: -13.5 + i * 9, y: -17, z: 0 },
        size: { w: 6, d: 2.6, h: 3 },
        props: {
          rating: '2.5 MW',
          fuel: `${rng.int(24, 72)} h diesel`,
          lastTest: `${rng.int(1, 28)} days ago`,
        },
      }),
    );
    const switchgear = sides.map((side, i) =>
      add({
        id: id('swgr', side),
        kind: 'switchgear',
        tier: 1,
        name: `${S} switchgear ${side}`,
        site: S,
        pos: { x: i ? 16 : -16, y: 8, z: 0 },
        size: { w: 3, d: 4, h: 2.4 },
        deps: [
          anyOf([
            transformers[i].id,
            generators[i * 2].id,
            generators[i * 2 + 1].id,
          ]),
        ],
        props: { bus: `Side ${side}`, ats: 'Automatic transfer' },
      }),
    );
    const upses = sides.flatMap((side, i) =>
      [1, 2].map((n) =>
        add({
          id: id('ups', `${side}${n}`),
          kind: 'ups',
          tier: 1,
          name: `${S} UPS ${side}${n}`,
          site: S,
          pos: { x: i ? 16 : -16, y: n === 1 ? -6 : -1.5, z: 0 },
          size: { w: 3, d: 3.4, h: 2.1 },
          deps: [switchgear[i].id],
          props: {
            rating: '1.2 MW',
            runtime: `${rng.int(6, 12)} min`,
            battery: rng.pick(['Li-ion', 'VRLA']),
            load: `${rng.int(38, 71)}%`,
          },
        }),
      ),
    );
    const chillers = [1, 2, 3].map((n, i) =>
      add({
        id: id('chiller', n),
        kind: 'chiller',
        tier: 1,
        name: `${S} chiller ${n}`,
        site: S,
        pos: { x: -11 + i * 11, y: 17, z: 0 },
        size: { w: 6, d: 2.8, h: 2.6 },
        deps: [anyOf(switchgear.map((s) => s.id))],
        props: { capacity: '1,400 kW', supply: `${rng.int(14, 18)} °C` },
      }),
    );

    // ---- tier 2: core network in the meet-me room
    const mmr = add({
      id: id('mmr'),
      kind: 'room',
      tier: 3,
      name: `${S} meet-me room`,
      site: S,
      pos: { x: L.mmr.x, y: L.mmr.y, z: 0 },
      size: { w: L.mmr.w, d: L.mmr.d, h: L.mmr.h },
      deps: [anyOf(upses.map((u) => u.id))],
      props: { carriers: 2, crossConnects: rng.int(80, 240) },
    });
    const wanCircuits = [1, 2].map((n) =>
      add({
        id: id('wan', n),
        kind: 'wan-circuit',
        tier: 2,
        name: `${S} transit ${n}`,
        site: S,
        parent: mmr.id,
        path: [
          { x: 0, y: n === 1 ? -14 : 14, z: 0.2 },
          { x: 0, y: n === 1 ? -3 : 3, z: 0.2 },
        ],
        props: {
          carrier: CARRIERS[(siteIndex + n) % CARRIERS.length],
          bandwidth: '100G',
          asn: `AS64${pad(rng.int(500, 999), 3)} (private)`,
        },
      }),
    );
    const cores = [1, 2].map((n) =>
      add({
        id: id('core', n),
        kind: 'core-router',
        tier: 2,
        name: `${S}-CR-0${n}`,
        site: S,
        parent: mmr.id,
        pos: { x: n === 1 ? -0.6 : 0.6, y: -1.5, z: 0 },
        size: { w: 0.6, d: 1.2, h: 2.2 },
        props: { model: 'QX-9000 router', ports: '36 × 400G' },
      }),
    );
    const firewalls = [1, 2].map((n) =>
      add({
        id: id('fw', n),
        kind: 'firewall',
        tier: 2,
        name: `${S}-FW-0${n}`,
        site: S,
        parent: mmr.id,
        pos: { x: n === 1 ? -0.6 : 0.6, y: 1.5, z: 0 },
        size: { w: 0.6, d: 1.2, h: 2.2 },
        deps: [
          anyOf(wanCircuits.map((w) => w.id)),
          anyOf(cores.map((c) => c.id)),
        ],
        props: { model: 'Sentinel 7400 (HA pair)', throughput: '90 Gbps' },
      }),
    );
    wanCircuits.forEach((circuit, i) =>
      addCable(circuit.path[1], cores[i].pos, 'fiber', cores[i].id, circuit.id),
    );

    // ---- per site virtual estate collectors
    const esxiHosts = [];
    const bareMetal = { k8s: [], db: [] };
    const arrays = [];
    const towers = [];
    const tapes = [];
    const spines = [];
    const leafsPending = [];
    const clusters = [];

    // ---- halls, gondolas, racks
    LAYOUT.halls.forEach((hallSpec, hallIndex) => {
      const crahs = [1, 2, 3, 4].map((n, i) =>
        add({
          id: id('crah', `${hallSpec.key}${n}`),
          kind: 'crah',
          tier: 1,
          name: `${S} CRAH ${hallSpec.key}${n}`,
          site: S,
          pos: {
            x: hallSpec.x + (i < 2 ? -1 : 1) * (hallSpec.w / 2 - 0.6),
            y: i % 2 ? 4 : -4,
            z: 0,
          },
          size: { w: 0.9, d: 2.4, h: 2.0 },
          deps: [
            anyOf(
              chillers.map((c) => c.id),
              2,
            ),
          ],
          props: { airflow: '28,000 m³/h', return: `${rng.int(27, 34)} °C` },
        }),
      );
      const hall = add({
        id: id('hall', hallSpec.key),
        kind: 'hall',
        tier: 3,
        name: `${S} Hall ${hallSpec.key}`,
        site: S,
        parent: id('site'),
        pos: { x: hallSpec.x, y: hallSpec.y, z: 0 },
        size: { w: hallSpec.w, d: hallSpec.d, h: hallSpec.h },
        deps: [
          anyOf(
            crahs.map((c) => c.id),
            3,
          ),
        ],
        props: {
          racks: ROW_PLANS.join('').length,
          containment: 'Hot aisle',
          density: `${rng.int(8, 18)} kW/rack`,
        },
      });
      const cluster = add({
        id: id('cluster', hallSpec.key),
        kind: 'cluster',
        tier: 5,
        name: `${S}-CL-${hallSpec.key}`,
        site: S,
        props: {
          hypervisor: 'ESXi 8.0 U3',
          ha: 'enabled',
          drs: 'fully automated',
        },
      });
      clusters.push(cluster);

      ROW_PLANS.forEach((plan, rowIndex) => {
        const rowY = hallSpec.y + LAYOUT.rowYs[rowIndex];
        const rowLetter = String.fromCharCode(65 + rowIndex);
        const gondola = add({
          id: id('row', `${hallSpec.key}${rowLetter}`),
          kind: 'gondola',
          tier: 3,
          name: `${S} Hall ${hallSpec.key} row ${rowLetter}`,
          site: S,
          parent: hall.id,
          pos: { x: hallSpec.x, y: rowY, z: 0 },
          size: { w: LAYOUT.racksPerRow * LAYOUT.rack.pitch, d: 1.3, h: 0.05 },
          props: { racks: plan.length },
        });
        const pdus = sides.map((side, i) =>
          add({
            id: id('pdu', `${hallSpec.key}${rowLetter}${side}`),
            kind: 'pdu',
            tier: 1,
            name: `${S} PDU ${hallSpec.key}${rowLetter}-${side}`,
            site: S,
            pos: {
              x:
                hallSpec.x +
                (i ? 1 : -1) *
                  ((LAYOUT.racksPerRow * LAYOUT.rack.pitch) / 2 + 0.8),
              y: rowY,
              z: 0,
            },
            size: { w: 0.7, d: 0.9, h: 1.9 },
            deps: [upses[i * 2 + (rowIndex % 2)].id],
            props: { rating: '300 kVA', feed: `Side ${side}` },
          }),
        );

        [...plan].forEach((code, slot) => {
          const role = RACK_ROLE[code];
          const rackName = `${hallSpec.key}${rowLetter}${pad(slot + 1)}`;
          const x =
            hallSpec.x +
            (slot - (LAYOUT.racksPerRow - 1) / 2) * LAYOUT.rack.pitch;
          const pos = { x, y: rowY, z: 0 };
          const powered = role !== 'reserved';
          const rack = add({
            id: id('rack', rackName),
            kind: 'rack',
            tier: 3,
            name: `${S} rack ${rackName}`,
            site: S,
            parent: gondola.id,
            pos,
            size: { w: LAYOUT.rack.w, d: LAYOUT.rack.d, h: LAYOUT.rack.h },
            props: {
              role,
              units: '48U',
              draw: powered
                ? `${(rng.int(30, 160) / 10).toFixed(1)} kW`
                : '0 kW',
              tenant:
                role === 'colo'
                  ? `Cage customer ${rng.int(100, 999)}`
                  : 'Estate',
            },
          });
          if (!powered) return;
          const whips = pdus.map((pdu, i) =>
            addCable(
              { x, y: rowY, z: LAYOUT.rack.h },
              { x: pdu.pos.x, y: rowY, z: pdu.size.h },
              'power',
              pdu.id,
              null,
              `${S} whip ${rackName}-${sides[i]}`,
              LAYOUT.powerTrayZ,
            ),
          );
          rack.deps.push(anyOf(whips.map((w) => w.id)));
          if (role === 'colo') return;

          // Top-of-rack leaf pair (network racks hold spines instead).
          if (role === 'network') {
            const n = spines.length + 1;
            spines.push(
              add({
                id: id('spine', n),
                kind: 'spine-switch',
                tier: 2,
                name: `${S}-SP-0${n}`,
                site: S,
                parent: rack.id,
                pos: { x, y: rowY, z: 1.2 },
                size: { w: 0.48, d: 0.9, h: 0.09 },
                deps: [anyOf(cores.map((c) => c.id))],
                props: { model: 'QX-7800 spine', ports: '64 × 400G' },
              }),
            );
            return;
          }
          const leafs = [1, 2].map((n) =>
            add({
              id: id('leaf', `${rackName}-${n}`),
              kind: 'leaf-switch',
              tier: 2,
              name: `${S}-LF-${rackName}-${n}`,
              site: S,
              parent: rack.id,
              pos: { x, y: rowY, z: 2.0 - n * 0.06 },
              size: { w: 0.48, d: 0.8, h: 0.045 },
              props: { model: 'QX-3400 leaf', ports: '48 × 25G + 8 × 100G' },
            }),
          );
          leafsPending.push(...leafs);
          const leafDep = anyOf(leafs.map((l) => l.id));

          if (role === 'compute') {
            [1, 2].forEach((c) => {
              const chassis = add({
                id: id('chassis', `${rackName}-${c}`),
                kind: 'chassis',
                tier: 4,
                name: `${S} chassis ${rackName}-${c}`,
                site: S,
                parent: rack.id,
                pos: { x, y: rowY, z: c === 1 ? 0.25 : 1.0 },
                size: { w: 0.48, d: 0.9, h: 0.62 },
                deps: [leafDep],
                props: {
                  model: 'GX-7000 blade chassis',
                  bays: 8,
                  psus: '6 × 3 kW',
                },
              });
              for (let b = 1; b <= 8; b++) {
                const role =
                  c === 1
                    ? 'esxi'
                    : b <= 3
                      ? 'k8s-worker'
                      : b <= 5
                        ? 'db'
                        : b <= 7
                          ? 'esxi'
                          : 'spare';
                const blade = add({
                  id: id('blade', `${rackName}-${c}-${b}`),
                  kind: 'blade',
                  tier: 4,
                  name: `${S}-BL-${rackName}-${c}${b}`,
                  site: S,
                  parent: chassis.id,
                  props: {
                    slot: b,
                    role,
                    model: 'GB-480 blade',
                    cpu: rng.pick(['2 × 32c', '2 × 48c', '2 × 64c']),
                    memory: `${rng.pick([512, 768, 1024, 1536])} GB`,
                    serial: `GB${pad(rng.int(0, 99999999), 8)}`,
                  },
                });
                if (role === 'esxi') {
                  esxiHosts.push(
                    add({
                      id: id('esxi', `${rackName}-${c}${b}`),
                      kind: 'esxi-host',
                      tier: 5,
                      name: `${S.toLowerCase()}-esx-${rackName.toLowerCase()}-${c}${b}`,
                      site: S,
                      parent: blade.id,
                      props: {
                        cluster: cluster.id,
                        version: 'ESXi 8.0 U3',
                        mgmtIp: `10.${octet}.${hallIndex * 16 + rowIndex}.${slot * 16 + c * 8 + b}`,
                      },
                    }),
                  );
                } else if (role === 'k8s-worker') bareMetal.k8s.push(blade.id);
                else if (role === 'db') bareMetal.db.push(blade.id);
              }
            });
          } else if (role === 'storage') {
            const array = add({
              id: id('array', rackName),
              kind: 'storage-array',
              tier: 4,
              name: `${S}-SAN-${rackName}`,
              site: S,
              parent: rack.id,
              pos: { x, y: rowY, z: 0.1 },
              size: { w: 0.48, d: 0.9, h: 1.7 },
              deps: [leafDep],
              props: {
                model: 'Tessera AF-9 all-flash',
                controllers: 2,
                raw: '1.47 PB',
                protocol: rng.pick(['NVMe/TCP', 'iSCSI', 'NFS v4.1']),
              },
            });
            arrays.push(array);
            for (let s = 1; s <= 4; s++) {
              const shelf = add({
                id: id('shelf', `${rackName}-${s}`),
                kind: 'disk-shelf',
                tier: 4,
                name: `${S} shelf ${rackName}-${s}`,
                site: S,
                parent: array.id,
                props: { slot: s, bays: 24, model: 'NS24 NVMe shelf' },
              });
              for (let d = 1; d <= 24; d++)
                add({
                  id: id('disk', `${rackName}-${s}-${d}`),
                  kind: 'disk',
                  tier: 4,
                  name: `${S} disk ${rackName}-${s}.${pad(d)}`,
                  site: S,
                  parent: shelf.id,
                  props: {
                    slot: d,
                    media: 'NVMe SSD 15.36 TB',
                    wear: `${rng.int(1, 38)}%`,
                    health: rng.chance(0.015) ? 'predictive failure' : 'ok',
                  },
                });
            }
          } else if (role === 'storage-tower') {
            const tower = add({
              id: id('tower', rackName),
              kind: 'storage-tower',
              tier: 4,
              name: `${S}-OBJ-${rackName}`,
              site: S,
              parent: rack.id,
              pos: { x, y: rowY, z: 0.1 },
              size: { w: 0.48, d: 0.9, h: 1.9 },
              deps: [leafDep],
              props: { model: 'Strata S3 scale-out tower', raw: '4.2 PB' },
            });
            towers.push(tower);
            for (let nIdx = 1; nIdx <= 4; nIdx++) {
              const node = add({
                id: id('objnode', `${rackName}-${nIdx}`),
                kind: 'storage-node',
                tier: 4,
                name: `${S} object node ${rackName}-${nIdx}`,
                site: S,
                parent: tower.id,
                props: { slot: nIdx, bays: 12, model: 'SN-12 storage node' },
              });
              for (let d = 1; d <= 12; d++)
                add({
                  id: id('disk', `${rackName}-n${nIdx}-${d}`),
                  kind: 'disk',
                  tier: 4,
                  name: `${S} disk ${rackName}-n${nIdx}.${pad(d)}`,
                  site: S,
                  parent: node.id,
                  props: {
                    slot: d,
                    media: 'HDD 22 TB',
                    health: rng.chance(0.02) ? 'reallocated sectors' : 'ok',
                  },
                });
            }
          } else if (role === 'backup') {
            tapes.push(
              add({
                id: id('tape', rackName),
                kind: 'tape-library',
                tier: 4,
                name: `${S}-TL-${rackName}`,
                site: S,
                parent: rack.id,
                pos: { x, y: rowY, z: 0.1 },
                size: { w: 0.5, d: 1.0, h: 2.0 },
                deps: [leafDep],
                props: { model: 'LTO-9 library', drives: 8, slots: 560 },
              }),
            );
          }
        });
      });
    });

    // Leaf uplinks: each leaf to two spines, through the fiber tray.
    for (const leaf of leafsPending) {
      const uplinks = rng
        .sample(spines, 2)
        .map((spine) =>
          addCable(
            leaf.pos,
            spine.pos,
            'fiber',
            spine.id,
            null,
            null,
            LAYOUT.fiberTrayZ,
          ),
        );
      leaf.deps.push(anyOf(uplinks.map((u) => u.id)));
    }
    for (const spine of spines)
      for (const core of cores)
        addCable(
          spine.pos,
          core.pos,
          'fiber',
          core.id,
          null,
          null,
          LAYOUT.fiberTrayZ + 0.25,
        );

    // ---- tier 5: datastores, appliances, VMs
    const datastores = arrays.map((array, i) =>
      add({
        id: id('ds', i + 1),
        kind: 'datastore',
        tier: 5,
        name: `${S}-DS-${pad(i + 1)}`,
        site: S,
        deps: [array.id],
        props: { capacity: `${rng.int(180, 420)} TB`, type: 'VMFS 6' },
      }),
    );
    let vmCount = 0;
    /** A host for a VM; members of one group avoid each other's chassis. */
    const placeVm = (group) => {
      let host = rng.pick(esxiHosts);
      for (let tries = 0; group && tries < 8; tries++) {
        const chassis = byId.get(host.parent).parent;
        if (!group.has(chassis)) break;
        host = rng.pick(esxiHosts);
      }
      group?.add(byId.get(host.parent).parent);
      return host;
    };
    const makeVm = (role, kind = 'vm', label = null, extra = {}, group) => {
      vmCount++;
      const host = placeVm(group);
      const n = vmCount;
      return add({
        id: id('vm', n),
        kind,
        tier: 5,
        name: label ?? `${S.toLowerCase()}-${role}-${pad(n, 3)}`,
        site: S,
        parent: host.id,
        deps: [rng.pick(datastores).id],
        props: {
          role,
          os: kind === 'appliance' ? 'Vendor appliance' : rng.pick(OS),
          vcpu: rng.pick([2, 4, 4, 8, 8, 16]),
          memory: `${rng.pick([4, 8, 16, 16, 32, 64])} GB`,
          ip: `10.${octet}.${64 + Math.floor(n / 250)}.${(n % 250) + 2}`,
          owner: rng.pick(TEAMS),
          ...extra,
        },
      });
    };
    const appliances = {};
    for (const [key, product, count] of APPLIANCES) {
      const group = new Set();
      appliances[key] = Array.from({ length: count }, (_, i) =>
        makeVm(
          key,
          'appliance',
          `${S.toLowerCase()}-${key}-${pad(i + 1)}`,
          { product },
          group,
        ),
      );
    }

    // ---- tier 6: platforms
    const platformsByKind = new Map();
    const addPlatform = (name, product, kindLabel, deps, props = {}) => {
      const node = add({
        id: id('plat', slug(name)),
        kind: 'platform',
        tier: 6,
        name,
        site: S,
        deps,
        props: { product, type: kindLabel, ...props },
      });
      if (!platformsByKind.has(kindLabel)) platformsByKind.set(kindLabel, []);
      platformsByKind.get(kindLabel).push(node);
      return node;
    };
    for (const [product, kindLabel, count, vms, quorum] of PLATFORMS) {
      for (let i = 1; i <= count; i++) {
        const short = slug(product.replace(/ [\d.]+$/, ''))
          .split('-')
          .pop();
        const group = new Set();
        const members = Array.from(
          { length: vms },
          () => makeVm(short, 'vm', null, {}, group).id,
        );
        addPlatform(
          `${S} ${product.replace(/ [\d.]+$/, '')} ${pad(i)}`,
          product,
          kindLabel,
          [anyOf(members, quorum)],
          { members: vms, quorum: `${quorum} of ${vms}` },
        );
      }
    }
    addPlatform(
      `${S} Oracle RAC 01`,
      'Oracle Database 19c RAC',
      'database',
      [anyOf(bareMetal.db.slice(0, 4), 1)],
      { members: Math.min(4, bareMetal.db.length), quorum: '1 node' },
    );
    for (let k = 1; k <= 2; k++) {
      const group = new Set();
      const control = Array.from(
        { length: 3 },
        () => makeVm('k8s-cp', 'vm', null, {}, group).id,
      );
      const half = Math.ceil(bareMetal.k8s.length / 2);
      const workers = bareMetal.k8s.slice((k - 1) * half, k * half);
      addPlatform(
        `${S} Kubernetes ${pad(k)}`,
        'Kubernetes 1.30',
        'container platform',
        [anyOf(control, 2), anyOf(workers, 2)],
        { controlPlane: 3, workers: workers.length },
      );
    }
    addPlatform(
      `${S} MinIO object store`,
      'MinIO',
      'object storage',
      [
        anyOf(
          towers.map((t) => t.id),
          Math.max(1, towers.length - 1),
        ),
      ],
      { towers: towers.length },
    );
    addPlatform(
      `${S} Veeam backup`,
      'Veeam Backup & Replication 12',
      'backup',
      [
        anyOf(appliances['bkp-proxy'].map((v) => v.id)),
        anyOf(tapes.map((t) => t.id)),
      ],
      { proxies: appliances['bkp-proxy'].length },
    );

    // ---- tier 7: app instances for the services deployed here
    SERVICES.forEach(([name, siteCount, saas, vmTarget], serviceIndex) => {
      const deployedHere =
        siteCount >= 3 ||
        (siteCount === 2 && (serviceIndex + siteIndex) % 3 !== 2) ||
        (siteCount === 1 && serviceIndex % 3 === siteIndex);
      if (!deployedHere) return;
      const framework =
        FRAMEWORKS[(serviceIndex * 7 + 3) % FRAMEWORKS.length][0];
      const group = new Set();
      const members = Array.from(
        { length: vmTarget },
        () => makeVm('app', 'vm', null, {}, group).id,
      );
      const deps = [
        anyOf(members, Math.ceil(vmTarget / 2)),
        `fw:${framework}`,
        anyOf(appliances.vlb.map((v) => v.id)),
        anyOf(appliances.dns.map((v) => v.id)),
        anyOf(firewalls.map((f) => f.id)),
      ];
      const pickPlatform = (kindLabel) => {
        const list = platformsByKind.get(kindLabel);
        return list?.length ? rng.pick(list).id : null;
      };
      for (const kindLabel of ['database', 'cache', 'app server'])
        if (kindLabel === 'database' || rng.chance(0.6)) {
          const platform = pickPlatform(kindLabel);
          if (platform) deps.push(platform);
        }
      if (rng.chance(0.5)) deps.push(pickPlatform('event streaming'));
      if (rng.chance(0.35)) deps.push(pickPlatform('container platform'));
      deps.push(pickPlatform('secrets'));
      for (const name of saas) deps.push(`saas:${name}`);
      const extraLib = rng.pick(FOSS)[0];
      deps.push(`foss:${extraLib}`);
      const app = add({
        id: id('app', slug(name)),
        kind: 'app',
        tier: 7,
        name: `${name} · ${S}`,
        site: S,
        deps: [...new Set(deps.filter(Boolean))],
        props: {
          service: name,
          framework,
          instances: vmTarget,
          team: rng.pick(TEAMS),
          release: `v${rng.int(1, 9)}.${rng.int(0, 30)}.${rng.int(0, 9)}`,
        },
      });
      instancesByService.get(name).push(app.id);
    });

    // ---- the general VM fleet fills the site up to its target
    while (vmCount < VMS_PER_SITE) makeVm(rng.pick(GENERAL_ROLES));

    site.counts = {
      racks: nodes.filter((n) => n.site === S && n.kind === 'rack').length,
      esxiHosts: esxiHosts.length,
      vms: vmCount,
    };

    // ------------------------------------------------------- cables
    function addCable(from, to, medium, targetId, ownerId, label, trayZ) {
      const z = trayZ ?? Math.max(from.z ?? 0, to.z ?? 0) + 0.4;
      const a = { x: from.x, y: from.y, z: from.z ?? 0 };
      const b = { x: to.x, y: to.y, z: to.z ?? 0 };
      const path = [
        a,
        { x: a.x, y: a.y, z },
        { x: b.x, y: a.y, z },
        { x: b.x, y: b.y, z },
        b,
      ];
      const n = nodes.length;
      return add({
        id: id('cable', n),
        kind: 'cable',
        tier: 2,
        name: label ?? `${S} ${medium} run ${n}`,
        site: S,
        parent: ownerId,
        path,
        deps: targetId ? [targetId] : [],
        props: {
          medium,
          spec:
            medium === 'power'
              ? '415 V 3-phase whip'
              : rng.pick(['OM4 MPO-12', 'OS2 duplex LC', 'AOC 100G']),
          length: `${Math.round(pathLength(path) * 10) / 10} m`,
        },
      });
    }
  }
}

function slug(text) {
  return String(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function pathLength(path) {
  let total = 0;
  for (let i = 1; i < path.length; i++)
    total += Math.hypot(
      path[i].x - path[i - 1].x,
      path[i].y - path[i - 1].y,
      path[i].z - path[i - 1].z,
    );
  return total;
}

/** Node counts by kind, for panels and tests. */
export function countByKind(nodes) {
  const counts = {};
  for (const node of nodes) counts[node.kind] = (counts[node.kind] ?? 0) + 1;
  return counts;
}
