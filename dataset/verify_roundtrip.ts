/* Verifies the template WRITE→READ→FIT round-trip is lossless.
   Run: npx tsx dataset/verify_roundtrip.ts */
import { readFileSync } from "node:fs";
import { buildWindowB } from "../src/lib/fitModels.ts";
import { datasetToBlob, parseWorkbook } from "../src/lib/parseWorkbook.ts";

const example = JSON.parse(readFileSync(new URL("../public/cathode_example.json", import.meta.url), "utf8"));

const blob = datasetToBlob(example);                 // build the downloadable .xlsx
const parsed = await parseWorkbook(await blob.arrayBuffer()); // read it back
const B1 = buildWindowB(example).B;
const B2 = buildWindowB(parsed).B;

let fails = 0;
const ok = (c: boolean, m: string) => { if (!c) { console.error("  ✗ " + m); fails++; } };
ok(Object.keys(B2.models).length === Object.keys(B1.models).length, `model count ${Object.keys(B2.models).length} vs ${Object.keys(B1.models).length}`);
ok(B2.factspec.length === B1.factspec.length, `factspec ${B2.factspec.length} vs ${B1.factspec.length}`);
ok(B2.rawG.length === B1.rawG.length, `lots ${B2.rawG.length} vs ${B1.rawG.length}`);
ok(Object.keys(B2.limits).length === Object.keys(B1.limits).length, `limits ${Object.keys(B2.limits).length}`);

let maxDiff = 0;
for (const name of Object.keys(B1.models)) {
  const a = B1.models[name]?.r2, b = B2.models[name]?.r2;
  if (a == null || b == null) { fails++; console.error("  ✗ missing model after round-trip: " + name); continue; }
  maxDiff = Math.max(maxDiff, Math.abs(a - b));
}
ok(maxDiff < 1e-6, `max R² drift after round-trip = ${maxDiff}`);

console.log(`\nround-trip: ${B2.rawG.length} lots, ${Object.keys(B2.models).length} models, max R² drift ${maxDiff.toExponential(1)}`);
if (fails === 0) console.log("\n✓ TEMPLATE DOWNLOAD → UPLOAD IS LOSSLESS\n");
else { console.error(`\n✗ ${fails} check(s) failed\n`); process.exit(1); }
