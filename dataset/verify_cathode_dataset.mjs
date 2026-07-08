/**
 * verify_cathode_dataset.mjs
 * ------------------------------------------------------------------------
 * Two-part verification of the regenerated cathode dataset:
 *   A. CONTRACT — public/profiler_data_cathode.js (window.B) satisfies the exact
 *      shape the profiler engine consumes (models, producer maps incl. bat_of,
 *      parsed features, per-family limits, notes).
 *   B. §6 NUMERIC — the acceptance checks computed on public/cathode_example.json
 *      rows (Simpson's-paradox Mg↔cycle-life story, milling → size, cell-level
 *      energy/volumetric, per-family Cpk, transformed-vs-linear R², …).
 *
 * Run:  node dataset/generate_cathode_dataset.mjs && node dataset/verify_cathode_dataset.mjs
 * ------------------------------------------------------------------------
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO = join(__dirname, "..");

let fails = 0;
const ok = (cond, msg) => { if (!cond) { console.error("  ✗ " + msg); fails++; } return !!cond; };
const pass = (msg, detail) => console.log("  ✓ " + msg + (detail ? "  —  " + detail : ""));

/* ============================ A. CONTRACT (window.B) ============================ */
const src = readFileSync(join(REPO, "public", "profiler_data_cathode.js"), "utf8");
const B = (new Function("window", src + "\nreturn window;"))({}).B;

const N = B.rawG.length;
const FACSET = new Set(B.factspec);
const PRODUCER = Object.assign({}, B.inline_of, B.eol_of, B.bat_of || {});
const MATS = Object.keys(B.eol_of);
const resolves = c => FACSET.has(c) || PRODUCER[c] !== undefined;

console.log("=== A. profiler_data_cathode.js contract ===");

// 1. factors metadata
B.factspec.forEach(c => ok(B.factors[c], "factspec col missing from factors: " + c));
Object.keys(B.factors).forEach(c => ok(FACSET.has(c), "factors has non-factspec col: " + c));

// 2. every model well-formed (coef length must equal FEATURES + 1, not raw factors)
for (const [name, m] of Object.entries(B.models)) {
  ok([1, 2, 3].includes(m.layer), name + ": bad layer " + m.layer);
  ok(Array.isArray(m.features) && m.features.length >= 1, name + ": missing features[]");
  ok(Array.isArray(m.coef) && m.coef.length === m.features.length + 1, name + ": coef length != features+1");
  ok(Array.isArray(m.XtXinv) && m.XtXinv.length === m.features.length + 1, name + ": XtXinv rows != features+1");
  m.XtXinv && ok(m.XtXinv.every(r => r.length === m.features.length + 1), name + ": XtXinv not square");
  ok(typeof m.s === "number" && m.s > 0, name + ": s must be > 0");
  ok(typeof m.tcrit === "number" && m.tcrit > 1.9, name + ": tcrit suspicious " + m.tcrit);
  ok(m.ymin <= m.ymax, name + ": ymin>ymax");
  ok(Array.isArray(B.rawY[name]) && B.rawY[name].length === N, name + ": rawY missing/short");
  m.factors.forEach(c => ok(resolves(c), name + ": factor does not resolve -> " + c));
  // every raw column referenced by a feature must be in m.factors
  m.features.forEach(f => (f.op === "prod" ? [f.a.col, f.b.col] : [f.col]).forEach(c => ok(m.factors.indexOf(c) >= 0, name + ": feature col not in factors -> " + c)));
}

// 3. producer maps point at real models of the right layer
Object.entries(B.inline_of).forEach(([col, mn]) => ok(B.models[mn] && B.models[mn].layer === 1, "inline_of[" + col + "] -> " + mn + " not a layer-1 model"));
Object.entries(B.eol_of).forEach(([col, mn]) => ok(B.models[mn] && B.models[mn].layer === 2, "eol_of[" + col + "] -> " + mn + " not a layer-2 model"));
Object.entries(B.bat_of || {}).forEach(([col, mn]) => ok(B.models[mn] && B.models[mn].layer === 3, "bat_of[" + col + "] -> " + mn + " not a layer-3 model"));

// 4. raw arrays + rawG length
B.factspec.forEach(c => ok(B.rawX[c] && B.rawX[c].length === N, "rawX missing/short: " + c));
ok(B.rawG.length === N, "rawG length mismatch");

// 5. partial-residual resolvability (mirror engine lotFactorVal, incl. bat producers)
const lotFactorVal = (col, k) => {
  if (B.rawX[col] !== undefined) return B.rawX[col][k];
  const p = PRODUCER[col];
  return p !== undefined && B.rawY[p] ? B.rawY[p][k] : null;
};
for (const [name, m] of Object.entries(B.models)) {
  const xv = m.factors.map(c => lotFactorVal(c, 0));
  ok(xv.every(v => v != null && !Number.isNaN(v)), name + ": lot-0 factors unresolved for residual dots");
}

// 6. presets / grades / colors / notes
ok(B.grades.every(gr => B.presets[gr]), "a grade is missing a preset recipe");
B.grades.forEach(gr => B.factspec.forEach(c => ok(B.presets[gr][c] != null, "preset " + gr + " missing " + c)));
B.grades.forEach(gr => ok(B.gradeColors[gr], "grade color missing: " + gr));
ok(B.notes && B.notes["Blend & Mill"], "B.notes missing Blend & Mill note");

// 7. layer counts + structure the profiler derives
const L = l => Object.values(B.models).filter(m => m.layer === l).map(m => m.name);
ok(MATS.length === 10, "expected 10 EOL columns, got " + MATS.length);
ok(L(1).length === 14, "expected 14 inline gauges, got " + L(1).length);
["Li:Fe (final)", "Mg (mol%)"].forEach(c => ok(B.eol_of[c], "missing final-material chemistry column: " + c));
ok(B.models.bat_capacity.factors.indexOf("Li:Fe (final)") >= 0 && B.models.bat_capacity.factors.indexOf("Mg (mol%)") >= 0, "capacity must depend on the Li:Fe (final) + Mg (mol%) material columns");
ok(L(3).length === 6, "expected 6 battery outputs, got " + L(3).length);
const expectInline = ["fs_impurity", "bl_homog", "bl_carbon", "bl_milledD", "tf_phase", "tf_Fe2P", "tf_primD50", "tf_carbon", "tf_BET", "cl_D50", "cl_span", "cl_yield", "cl_tap", "fn_FM"];
expectInline.forEach(n => ok(B.models[n] && B.models[n].layer === 1, "missing/mislayered inline gauge: " + n));
ok(B.bat_of && Object.keys(B.bat_of).length === 6, "bat_of should map 6 layer-3 producers");
ok(B.models.bat_volumetric && B.models.bat_volumetric.factors.indexOf("Energy density") >= 0, "Volumetric must depend on Energy density (bat→bat)");

// 8. transformed responses carry non-identity features
const TRANSFORMED = ["bl_milledD", "tf_phase", "tf_Fe2P", "bat_rate", "bat_volumetric", "bat_cyclelife"];
TRANSFORMED.forEach(n => ok(B.models[n] && B.models[n].features.some(f => f.op !== "id"), n + " should carry a non-identity feature"));

// 9. limits reference real responses + carry per-family breakdown
Object.entries(B.limits).forEach(([n, l]) => {
  ok(B.rawY[n], "limit references unknown response: " + n);
  ok(l.fam && (l.fam.LFP || l.fam.LMFP), "limit " + n + " missing per-family Cpk");
});
if (fails === 0) pass("all contract checks passed", `${N} lots · L1 ${L(1).length} · L2 ${MATS.length} · L3 ${L(3).length}`);

/* ============================ B. §6 NUMERIC (cathode_example.json) ============================ */
console.log("\n=== B. §6 numeric acceptance checks (cathode_example.json) ===");
const ex = JSON.parse(readFileSync(join(REPO, "public", "cathode_example.json"), "utf8"));
const rows = ex.rows;
const col = c => rows.map(r => Number(r[c]));
const idxLMFP = rows.map((r, i) => Number(r["Mn/Fe Ratio"]) > 0.3 ? i : -1).filter(i => i >= 0);
const idxLFP = rows.map((r, i) => Number(r["Mn/Fe Ratio"]) <= 0.3 ? i : -1).filter(i => i >= 0);
const sub = (a, idx) => idx.map(i => a[i]);
const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
const std = a => { const m = mean(a); return Math.sqrt(mean(a.map(v => (v - m) ** 2))); };
const zc = a => { const m = mean(a), s = std(a) || 1e-9; return a.map(v => (v - m) / s); };
function corr(a, b) { const ma = mean(a), mb = mean(b); let n = 0, da = 0, db = 0; for (let i = 0; i < a.length; i++) { n += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2; } return n / (Math.sqrt(da * db) || 1e-9); }
function ols(Xcols, y) {
  const n = y.length, p = Xcols.length + 1, X = [];
  for (let k = 0; k < n; k++) X.push([1, ...Xcols.map(c => c[k])]);
  const XtX = Array.from({ length: p }, () => Array(p).fill(0)), Xty = Array(p).fill(0);
  for (let k = 0; k < n; k++) for (let a = 0; a < p; a++) { Xty[a] += X[k][a] * y[k]; for (let b = 0; b < p; b++) XtX[a][b] += X[k][a] * X[k][b]; }
  for (let a = 0; a < p; a++) XtX[a][a] += 1e-9;
  const M = XtX.map((r, i) => r.concat(Array.from({ length: p }, (_, j) => i === j ? 1 : 0)));
  for (let c = 0; c < p; c++) { let piv = c; for (let r = c + 1; r < p; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;[M[c], M[piv]] = [M[piv], M[c]]; const d = M[c][c]; for (let j = 0; j < 2 * p; j++) M[c][j] /= d; for (let r = 0; r < p; r++) { if (r === c) continue; const f = M[r][c]; for (let j = 0; j < 2 * p; j++) M[r][j] -= f * M[c][j]; } }
  const inv = M.map(r => r.slice(p)), coef = Array(p).fill(0);
  for (let a = 0; a < p; a++) for (let b = 0; b < p; b++) coef[a] += inv[a][b] * Xty[b];
  let sse = 0, sst = 0; const yb = mean(y);
  for (let k = 0; k < n; k++) { let pr = coef[0]; for (let i = 0; i < Xcols.length; i++) pr += coef[i + 1] * X[k][i + 1]; sse += (y[k] - pr) ** 2; sst += (y[k] - yb) ** 2; }
  return { coef, r2: sst > 0 ? 1 - sse / sst : 0 };
}
const chk = (cond, name, detail) => { if (cond) pass(name, detail); else { console.error("  ✗ " + name + "  —  " + detail); fails++; } };

// 1. Simpson's paradox on Mg vs cycle life
const mg = col("Mg Dopant Level"), cyc = col("Cycle life (80%)");
chk(corr(mg, cyc) < 0, "1a pooled corr(Mg,Cycle) < 0", "pooled=" + corr(mg, cyc).toFixed(3));
chk(corr(sub(mg, idxLMFP), sub(cyc, idxLMFP)) >= 0.5, "1b within-LMFP corr(Mg,Cycle) ≥ +0.5", corr(sub(mg, idxLMFP), sub(cyc, idxLMFP)).toFixed(3));
chk(Math.abs(corr(sub(mg, idxLFP), sub(cyc, idxLFP))) <= 0.15, "1c within-LFP |corr(Mg,Cycle)| ≤ 0.15", corr(sub(mg, idxLFP), sub(cyc, idxLFP)).toFixed(3));

// 2. multiple-regression slope of capacity on Mg
const s2 = ols([col("Mg Dopant Level"), col("Mn frac (%)"), col("Fe₂P (ppm)"), col("BET (m²/g)"), col("Carbon (wt%)")], col("Reversible capacity")).coef[1];
chk(s2 >= -1.7 && s2 <= -1.5, "2 cap~Mg slope ∈ [-1.7,-1.5] mAh/g/mol%", s2.toFixed(3));

// 3. interior Mg optimum
{
  const cap = col("Reversible capacity"), bins = {};
  idxLMFP.forEach(i => { const m = Number(rows[i]["Mg Dopant Level"]); const b = Math.floor(m / 0.5) * 0.5 + 0.25; (bins[b] ||= []).push(Math.min((cap[i] - 152) / 13, (cyc[i] - 3000) / 4000)); });
  let best = null; Object.keys(bins).map(Number).forEach(c => { const mm = mean(bins[c]); if (!best || mm > best.m) best = { c, m: mm }; });
  chk(best.c >= 0.7 && best.c <= 1.6, "3 interior Mg optimum ≈ 0.75–1.5 mol%", "peak bin center=" + best.c);
}

// 4. milling → size + homogeneity
const millE = col("Milling Energy"), primD = col("Prim D50 (µm)"), rate = col("Rate retention 2C");
chk(corr(millE, col("Milled D50")) <= -0.5, "4a corr(MillE,Milled D50) ≤ -0.5", corr(millE, col("Milled D50")).toFixed(3));
chk(corr(millE, primD) <= -0.4, "4b corr(MillE,Prim D50) ≤ -0.4", corr(millE, primD).toFixed(3));
chk(corr(sub(primD, idxLFP), sub(rate, idxLFP)) <= -0.35, "4c within-LFP corr(Prim D50,Rate) ≤ -0.35", corr(sub(primD, idxLFP), sub(rate, idxLFP)).toFixed(3));
chk(corr(millE, col("Mn/Fe homogeneity")) >= 0.4, "4d corr(MillE,homogeneity) ≥ +0.4", corr(millE, col("Mn/Fe homogeneity")).toFixed(3));

// 5. compaction / volumetric / energy
const comp = col("Compaction (g/cm³)"), vol = col("Volumetric energy density"), en = col("Energy density");
chk(corr(comp, vol) >= 0.7, "5a corr(Compaction,Volumetric) ≥ +0.7", corr(comp, vol).toFixed(3));
chk(Math.abs(corr(comp, en)) <= 0.2, "5b |corr(Compaction,Energy)| ≤ 0.2", corr(comp, en).toFixed(3));
chk(mean(sub(en, idxLFP)) >= 168 && mean(sub(en, idxLFP)) <= 172, "5c Energy LFP ∈ 168–172", mean(sub(en, idxLFP)).toFixed(1));
chk(mean(sub(en, idxLMFP)) >= 179 && mean(sub(en, idxLMFP)) <= 183, "5d Energy LMFP ∈ 179–183", mean(sub(en, idxLMFP)).toFixed(1));
chk(mean(sub(vol, idxLFP)) >= 380 && mean(sub(vol, idxLFP)) <= 400, "5e Volumetric LFP ∈ 380–400", mean(sub(vol, idxLFP)).toFixed(1));
chk(mean(sub(vol, idxLMFP)) >= 410 && mean(sub(vol, idxLMFP)) <= 430, "5f Volumetric LMFP ∈ 410–430", mean(sub(vol, idxLMFP)).toFixed(1));

// 6. magnetic FM decoupled + no Finish param in top-3 L3 drivers
chk(Math.abs(corr(col("Magnetic FM"), cyc)) <= 0.1, "6a |corr(Magnetic FM,Cycle)| ≤ 0.1", corr(col("Magnetic FM"), cyc).toFixed(3));
{
  const params = ex.schema.filter(c => c.role === "Parameter").map(c => c.column);
  const l3 = ex.schema.filter(c => c.role === "Response" && c.layer === 3).map(c => c.column);
  const Z = params.map(p => zc(col(p)));
  const bad = [];
  l3.forEach(y => {
    const r = ols(Z, zc(col(y)));
    const top3 = params.map((p, i) => ({ p, b: Math.abs(r.coef[i + 1]) })).sort((a, b) => b.b - a.b).slice(0, 3).map(x => x.p);
    if (top3.includes("Mill Pressure") || top3.includes("Magnet Gauss")) bad.push(y + ":[" + top3.join(",") + "]");
  });
  chk(bad.length === 0, "6b no Finish param in top-3 drivers of any L3 output", bad.length ? bad.join(" ; ") : "clean");
}

// 7. each family has ≥1 lot passing all specs
{
  const specs = ex.limits;
  const passAll = i => Object.entries(specs).every(([c, d]) => { const v = Number(rows[i][c]); return v >= d.LSL && v <= d.USL; });
  chk(idxLFP.filter(passAll).length >= 1 && idxLMFP.filter(passAll).length >= 1, "7 each family ≥1 lot passing all specs", "LFP " + idxLFP.filter(passAll).length + " · LMFP " + idxLMFP.filter(passAll).length);
}

// 8. transformed R² ≥ plain-linear R² for every transformed response
{
  const Ftf = {
    "Milled D50": r => [Math.sqrt(+r["Milling Energy"]), +r["Media Size"]],
    "Phase purity": r => [+r["Peak Temp"], +r["Available impurity"], +r["Mn/Fe Ratio"], Math.max(0, +r["Mg Dopant Level"] - 3)],
    "Fe₂P impurity": r => [Math.pow(Math.min(1, Math.max(0, (+r["Peak Temp"] - 600) / 180)), 1.8), +r["Atmosphere O₂"], +r["Available impurity"], +r["Mn/Fe Ratio"]],
    "Rate retention 2C": r => [+r["BET (m²/g)"], +r["Carbon (wt%)"], +r["Prim D50 (µm)"], +r["D50 (µm)"], +r["Mn frac (%)"], (+r["Mn frac (%)"]) * (+r["Mg Dopant Level"])],
    "Volumetric energy density": r => [(+r["Energy density"]) * (+r["Compaction (g/cm³)"])],
    "Cycle life (80%)": r => [+r["Fe₂P (ppm)"], +r["Mn frac (%)"], +r["BET (m²/g)"], +r["Compaction (g/cm³)"], (+r["Mn frac (%)"]) * (1 - Math.exp(-(+r["Mg Dopant Level"]))), Math.max(0, +r["Magnetic FM"] - 120)],
  };
  const raw = {
    "Milled D50": ["Milling Energy", "Media Size"],
    "Phase purity": ["Peak Temp", "Available impurity", "Mn/Fe Ratio", "Mg Dopant Level"],
    "Fe₂P impurity": ["Peak Temp", "Atmosphere O₂", "Available impurity", "Mn/Fe Ratio"],
    "Rate retention 2C": ["BET (m²/g)", "Carbon (wt%)", "Prim D50 (µm)", "D50 (µm)", "Mn frac (%)", "Mg Dopant Level"],
    "Volumetric energy density": ["Energy density", "Compaction (g/cm³)"],
    "Cycle life (80%)": ["Fe₂P (ppm)", "Mn frac (%)", "BET (m²/g)", "Compaction (g/cm³)", "Mg Dopant Level", "Magnetic FM"],
  };
  let allGE = true; const lines = [];
  Object.keys(Ftf).forEach(resp => {
    const y = col(resp), nf = Ftf[resp](rows[0]).length;
    const Xt = Array.from({ length: nf }, (_, j) => rows.map(r => Ftf[resp](r)[j]));
    const rt = ols(Xt, y).r2, rl = ols(raw[resp].map(c => col(c)), y).r2;
    if (rt + 1e-9 < rl) allGE = false;
    lines.push(`${resp}: lin ${rl.toFixed(3)}→tf ${rt.toFixed(3)}`);
  });
  chk(allGE, "8 transformed R² ≥ plain-linear R² (all)", lines.join(" · "));
}

/* ============================ summary ============================ */
console.log("");
if (fails === 0) console.log("✓ ALL CONTRACT + §6 CHECKS PASSED\n");
else { console.error("✗ " + fails + " CHECK(S) FAILED\n"); process.exit(1); }
