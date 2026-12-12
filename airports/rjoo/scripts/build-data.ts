// Builds src/data/rjoo.json from
//   - data/osm-rjoo.json      (OpenStreetMap aeroway geometry, ODbL)
//   - data/navdata/RJOO.dat   (runway thresholds, extracted from X-Plane 12 Custom Data
//                              by `pnpm extract:navdata:rjoo`)
// Usage: pnpm data:rjoo
import { createAirportBuilder, type AipStand } from "../../../scripts/shared.ts";

const b = createAirportBuilder({
  icao: "RJOO",
  origin: { lat: 34.785556, lon: 135.438056 }, // RJOO ARP (earth_aptmeta.dat)
  scriptUrl: import.meta.url,
});

b.addTaxiways();

const runways = b.buildRunways([["14L", "32R"], ["14R", "32L"]]);

// Published stands from AIP Japan RJOO AD 2.8 (INS checkpoints): missing from OSM,
// or overriding OSM stands that deviate > 20 m from AD 2.8.
const AIP_STANDS: AipStand[] = [
  { ref: "1B", lat: "N34470694", lon: "E135263960", entryRef: "E1", override: true },
  { ref: "3B", lat: "N34471526", lon: "E135264542" },
  { ref: "4B", lat: "N34471821", lon: "E135264157" },
  { ref: "12", lat: "N34471925", lon: "E135262614", override: true },
  { ref: "16", lat: "N34472468", lon: "E135261937", override: true },
  { ref: "24", lat: "N34473779", lon: "E135261940", entryRef: "S1", override: true },
  { ref: "27", lat: "N34474102", lon: "E135261526", override: true },
  { ref: "45W", lat: "N34473884", lon: "E135260967", override: true },
  { ref: "46", lat: "N34473934", lon: "E135260946", override: true },
  { ref: "51", lat: "N34473612", lon: "E135260204", entryRef: "S2", override: true },
  { ref: "52", lat: "N34473714", lon: "E135260054", entryRef: "S2", override: true },
  { ref: "53", lat: "N34473856", lon: "E135255872", entryRef: "S2", override: true },
  { ref: "70", lat: "N34474397", lon: "E135260301", entryRef: "S3" },
  { ref: "73", lat: "N34474723", lon: "E135260695", entryRef: "S3", override: true },
  { ref: "75", lat: "N34474735", lon: "E135255953", entryRef: "S3" },
  { ref: "77", lat: "N34474530", lon: "E135255701", entryRef: "R5", override: true },
  { ref: "84", lat: "N34474606", lon: "E135255098", entryRef: "A5", override: true },
];

b.addWayStands({ group: "Main" });
b.addNodeStands({ group: "Main" });
b.addAipStands(AIP_STANDS, { group: "Main" });

b.writeData({ runways, ...b.extractAreas() });
