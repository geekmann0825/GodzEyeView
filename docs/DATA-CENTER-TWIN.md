# Data Center Twin

A synthetic data center estate drawn as a 3D schematic on the globe, from the
utility feeds to the SaaS it depends on. Everything in it is generated: no
facility, operator, customer, address or advisory in it is real.

Turn on **Infrastructure → Data Center Twin** in the layer panel. The camera
flies to the first site.

## What you see

| Tier | What                                                                                        | Where                                    |
| ---- | ------------------------------------------------------------------------------------------- | ---------------------------------------- |
| L1   | Utility feeds, substation, transformers, generators, switchgear, UPS, PDUs, chillers, CRAHs | True scale, round and in the building    |
| L2   | WAN circuits, core routers, firewalls, spines, leafs, power whips and fiber runs            | True scale, cable trays over the rows    |
| L3   | Site, halls, gondolas (rows), racks, meet-me room                                           | True scale                               |
| L4   | Chassis, blades, storage arrays, shelves, storage towers, disks, tape                       | Inside racks; click a rack to open it up |
| L5   | ESXi hosts, VMs, appliances, clusters, datastores                                           | Floor 28 m above the site                |
| L6   | Databases, queues, caches, Kubernetes, app servers, object and backup platforms             | Floor 46 m above the site                |
| L7   | App deployments per site                                                                    | Floor 64 m above the site                |
| L7–8 | Business services, frameworks, FOSS libraries, SaaS                                         | Rings 900 km up over the Atlantic        |

The default estate has three sites (Ashburn, Frankfurt, Singapore), 216
racks, 576 blades, 1,728 disks, 2,100 VMs and appliances, 66 platforms, 34
app deployments and 18 services: about 6,300 nodes.

## Interaction

- **Click anything** to select it. Everything it runs on, and everything that
  would go down with it, lights up; the rest dims. Its card lists its
  properties and what a failure would cost.
- **Click the card** to simulate the failure: what goes down turns red, what
  loses redundancy but keeps running turns amber. Click the card again to go
  back.
- **Click a rack** (or anything in it) to open it up: its chassis and blades,
  or its shelves and disks, hover above it, each clickable.
- **Click empty space** to clear.

## The failure model

Every node has a parent (a blade's chassis, a VM's host) and dependencies. A
dependency is either hard (an id) or a redundancy group `{ anyOf, need }`:
at least `need` of the group must survive. So racks ride through one PDU side
(A/B power), a Postgres cluster survives one VM of three, a hall survives one
CRAH of four, and a multi-site service survives a whole site. A node whose
group is short but still at quorum is _degraded_.

## Code

| File                                     | What                                                        |
| ---------------------------------------- | ----------------------------------------------------------- |
| `src/layers/dataCenterTwin/generator.js` | Seeded, pure generator of the estate (`generateDataCenter`) |
| `src/layers/dataCenterTwin/graph.js`     | Index, `simulateFailure`, `upstreamOf`                      |
| `src/layers/dataCenterTwin/layout.js`    | Local metres to the globe; logical floors and rings         |
| `src/layers/dataCenterTwin/index.js`     | The layer: draw sets, labels, card, clicks, drill-down      |
| `src/layers/dataCenterTwin/model.js`     | Tiers, colours, heights                                     |
| `src/app/layers/dataCenterTwin.js`       | Application wiring                                          |

`generateDataCenter({ seed, sites })` builds another estate: a different seed
gives different gear, names and placement; `sites` takes any list of
`{ code, name, region, lon, lat, groundM }`. The layer is local-only: it is
not saved in share links.

Run its tests with `node --test src/layers/dataCenterTwin/*.test.mjs`.
