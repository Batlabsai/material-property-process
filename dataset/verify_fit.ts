/* Verifies src/lib/fitModels.ts reproduces the cathode fit from cathode_example.json.
   Run: npx tsx dataset/verify_fit.ts */
import { readFileSync } from "node:fs";
import { buildWindowB } from "../src/lib/fitModels.ts";

const example = JSON.parse(readFileSync(new URL("../public/cathode_example.json", import.meta.url), "utf8"));
const { B, warnings } = buildWindowB(example);

// reference: the generator-emitted window.B
const refSrc = readFileSync(new URL("../public/profiler_data_cathode.js", import.meta.url), "utf8");
const win: any = {};
new Function("window", refSrc)(win);
const ref = win.B;

let fails = 0;
const ok = (c: boolean, m: string) => { if (!c) { console.error("  ✗ " + m); fails++; } };

ok(Object.keys(B.models).length === 30, `model count ${Object.keys(B.models).length} (want 30)`);
ok(B.factspec.length === 19, `factspec ${B.factspec.length} (want 19)`);
ok(Object.keys(B.eol_of).length === 10, `eol cols ${Object.keys(B.eol_of).length} (want 10)`);
ok(Object.keys(B.bat_of).length === 6, `bat_of ${Object.keys(B.bat_of).length} (want 6)`);
ok(Object.values(B.models).filter((m: any) => m.layer === 3).length === 6, "6 battery models");
ok(B.stages.length === 5, `stages ${JSON.stringify(B.stages)}`);
ok(Object.keys(B.limits).length === 8, `limits ${Object.keys(B.limits).length}`);
ok(warnings.length === 0, `warnings: ${warnings.join(" | ")}`);

// R² parity vs reference (same lots + DAG → should match closely)
const pairs: [string, string][] = [
  ["Reversible capacity", "bat_capacity"], ["First-cycle efficiency", "bat_ice"],
  ["Cycle life (80%)", "bat_cyclelife"], ["PSD span", "cl_span"], ["Classification yield", "cl_yield"],
  ["BET (m²/g)", "eol_BET"], ["Fe₂P impurity", "tf_Fe2P"],
];
console.log("\nR² parity (fitted vs generator):");
for (const [col, refName] of pairs) {
  const a = B.models[col]?.r2, b = ref.models[refName]?.r2;
  const dOk = a != null && b != null && Math.abs(a - b) < 0.02;
  console.log(`  ${dOk ? "✓" : "✗"} ${col.padEnd(24)} fit R²=${a?.toFixed(3)}  gen R²=${b?.toFixed(3)}`);
  if (!dOk) fails++;
}
// Cpk story survives
console.log("\nControl limits:");
for (const [c, l] of Object.entries<any>(B.limits)) console.log(`  ${c.padEnd(24)} Cpk=${l.Cpk}  out=${l.outOfSpec}/${l.n}`);

if (fails === 0) console.log("\n✓ FITTER REPRODUCES THE CATHODE SHEET\n");
else { console.error(`\n✗ ${fails} check(s) failed\n`); process.exit(1); }
