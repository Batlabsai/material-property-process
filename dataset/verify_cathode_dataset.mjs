/**
 * verify_cathode_dataset.mjs
 * Loads public/profiler_data_cathode.js and asserts it satisfies the exact
 * `window.B` contract consumed by public/profiler_cathode.html (the same math
 * engine as the anode profiler.html). Fails loudly on any DAG mismatch.
 *
 * Run:  node dataset/verify_cathode_dataset.mjs
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const file = join(__dirname, "..", "public", "profiler_data_cathode.js");

const src = readFileSync(file, "utf8");
const g = { window: {} };
// eslint-disable-next-line no-new-func
new Function("window", src)(g.window);
const B = g.window.B;

let fails = 0;
const ok = (cond, msg) => { if (!cond) { console.error("  ✗ " + msg); fails++; } };

const N = B.rawG.length;
const FACSET = new Set(B.factspec);
const PRODUCER = Object.assign({}, B.inline_of, B.eol_of);
const MATS = Object.keys(B.eol_of);
const resolves = c => FACSET.has(c) || PRODUCER[c] !== undefined;

// 1. factors metadata
B.factspec.forEach(c => ok(B.factors[c], "factspec col missing from factors: " + c));
Object.keys(B.factors).forEach(c => ok(FACSET.has(c), "factors has non-factspec col: " + c));

// 2. every model well-formed
for (const [name, m] of Object.entries(B.models)) {
  ok([1, 2, 3].includes(m.layer), name + ": bad layer " + m.layer);
  ok(Array.isArray(m.coef) && m.coef.length === m.factors.length + 1, name + ": coef length != factors+1");
  ok(Array.isArray(m.XtXinv) && m.XtXinv.length === m.factors.length + 1, name + ": XtXinv rows != factors+1");
  m.XtXinv && ok(m.XtXinv.every(r => r.length === m.factors.length + 1), name + ": XtXinv not square");
  ok(typeof m.s === "number" && m.s > 0, name + ": s must be > 0");
  ok(typeof m.tcrit === "number" && m.tcrit > 1.9, name + ": tcrit suspicious " + m.tcrit);
  ok(m.ymin <= m.ymax, name + ": ymin>ymax");
  ok(Array.isArray(B.rawY[name]) && B.rawY[name].length === N, name + ": rawY missing/short");
  m.factors.forEach(c => ok(resolves(c), name + ": factor does not resolve -> " + c));
}

// 3. producer maps point at real models of the right layer
Object.entries(B.inline_of).forEach(([col, mn]) => ok(B.models[mn] && B.models[mn].layer === 1, "inline_of[" + col + "] -> " + mn + " not a layer-1 model"));
Object.entries(B.eol_of).forEach(([col, mn]) => ok(B.models[mn] && B.models[mn].layer === 2, "eol_of[" + col + "] -> " + mn + " not a layer-2 model"));

// 4. raw arrays
B.factspec.forEach(c => ok(B.rawX[c] && B.rawX[c].length === N, "rawX missing/short: " + c));
ok(B.rawG.length === N, "rawG length mismatch");

// 5. partial-residual resolvability (mirror engine lotFactorVal)
const lotFactorVal = (col, k) => {
  if (B.rawX[col] !== undefined) return B.rawX[col][k];
  const p = PRODUCER[col];
  return p !== undefined && B.rawY[p] ? B.rawY[p][k] : null;
};
for (const [name, m] of Object.entries(B.models)) {
  const xv = m.factors.map(c => lotFactorVal(c, 0));
  ok(xv.every(v => v != null && !Number.isNaN(v)), name + ": lot-0 factors unresolved for residual dots");
}

// 6. presets / grades / colors
ok(B.grades.every(gr => B.presets[gr]), "a grade is missing a preset recipe");
B.grades.forEach(gr => B.factspec.forEach(c => ok(B.presets[gr][c] != null, "preset " + gr + " missing " + c)));
B.grades.forEach(gr => ok(B.gradeColors[gr], "grade color missing: " + gr));

// 7. layer counts + expected structure the HTML hardcodes
const L = l => Object.values(B.models).filter(m => m.layer === l).map(m => m.name);
ok(MATS.length === 8, "expected 8 EOL columns, got " + MATS.length);
ok(L(3).length >= 1, "no layer-3 battery models");
const expectInline = ["fs_impurity", "bl_homog", "bl_carbon", "tf_phase", "tf_Fe2P", "tf_primD50", "tf_carbon", "tf_BET", "cl_D50", "cl_span", "cl_yield", "cl_tap", "fn_FM"];
expectInline.forEach(n => ok(B.models[n] && B.models[n].layer === 1, "missing/mislayered inline gauge: " + n));

// 8. limits reference real responses
Object.keys(B.limits).forEach(n => ok(B.rawY[n], "limit references unknown response: " + n));

// summary
const layers = [1, 2, 3].map(l => l + ":" + L(l).length).join("  ");
console.log(`\nverify profiler_data_cathode.js — ${N} lots, models by layer [${layers}], EOL cols ${MATS.length}`);
console.log("MATS:", MATS.join(" | "));
if (fails === 0) console.log("\n✓ ALL CONTRACT CHECKS PASSED\n");
else { console.error(`\n✗ ${fails} CHECK(S) FAILED\n`); process.exit(1); }
