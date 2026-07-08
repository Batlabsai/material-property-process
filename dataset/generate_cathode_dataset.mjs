/**
 * generate_cathode_dataset.mjs
 * ------------------------------------------------------------------------
 * Reproducible generator for the LFP / LMFP cathode "Battery Performance"
 * profiler dataset. Emits BOTH:
 *   public/profiler_data_cathode.js  as `window.B = {...}` (static profiler)
 *   public/cathode_example.json      the app's template + default dataset
 * matching the exact contract consumed by the profiler engine
 * (public/profiler_app.html / public/profiler_cathode.html) and the
 * in-browser refit path (src/lib/fitModels.ts).
 *
 * Domain model: a pCAM-free THERMO-FUSION line (un-branded), the process a
 * lower-purity-tolerant olivine-phosphate maker runs:
 *   Feedstock -> Blend & Mill(+C/Mg dopant) -> Thermo-Fusion -> Classification -> Finish
 *
 * The engine is a 3-layer linear-regression cascade fit on TRANSFORMED
 * features (§ "feature engine" below) so non-linear ground truths are fit —
 * and drawn — in their linearizing parameter:
 *   Layer 1  setpoints            -> inline gauges
 *   Layer 2  inline gauges        -> end-of-line (EOL) material properties
 *   Layer 3  EOL properties       -> battery / cell outcomes
 * Each model carries coef[], XtXinv, residual s, R2, RMSE, tcrit, ymin/ymax,
 * factors[] (raw columns, for cascade wiring) and features[] (the parsed AST
 * the fit is linear in) so the bands, partial-residual dots, the finite-diff
 * recipe solver and the transformed curves all work.
 *
 * Philosophy: "real directional physics with synthetic lot values" — every
 * relationship below is signed and grounded in LFP/LMFP process science; the
 * lot noise is synthetic.
 *
 * Run:  node dataset/generate_cathode_dataset.mjs
 * ------------------------------------------------------------------------
 */

import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO = join(__dirname, "..");

/* ============================ deterministic RNG ============================ */
// mulberry32 — seeded so re-runs are byte-stable (no Math.random / Date).
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const SEED = process.env.CATHODE_SEED ? (Number(process.env.CATHODE_SEED) >>> 0) : 8080; // seed chosen so every §6 check clears with margin
const rng = mulberry32(SEED);
function randn(sd = 1) { // Box-Muller
  let u = 0, v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const round = (x, d = 4) => Math.round(x * 10 ** d) / 10 ** d;
const z = (x, lo, hi) => clamp((x - lo) / ((hi - lo) || 1), 0, 1);
const unif = (a, b) => a + rng() * (b - a);

/* ============================ feature engine (transforms) ============================ *
 * Keep byte-identical in behaviour with src/lib/fitModels.ts and the two profiler HTMLs.
 * A feature is linear-in-parameters once transformed; the design matrix is built from
 * evalFeature() and the model is plain OLS on those columns.                            */
function splitTop(s) { // split on top-level commas, respecting parentheses
  const out = []; let d = 0, cur = "";
  for (const ch of s) {
    if (ch === "(") d++; else if (ch === ")") d--;
    if (ch === "," && d === 0) { out.push(cur); cur = ""; } else cur += ch;
  }
  if (cur.trim() !== "") out.push(cur);
  return out.map((x) => x.trim()).filter((x) => x.length);
}
function parseUnary(str, range) { // Col | sqrt(Col) | hinge(Col,k) | satexp(Col,tau) | powz(Col,p)
  str = str.trim();
  const m = str.match(/^([a-zA-Z]+)\((.*)\)$/);
  if (!m) return { op: "id", col: str };
  const fn = m[1].toLowerCase(), a = splitTop(m[2]);
  if (fn === "sqrt") return { op: "sqrt", col: a[0] };
  if (fn === "hinge") return { op: "hinge", col: a[0], k: parseFloat(a[1]) };
  if (fn === "satexp") return { op: "satexp", col: a[0], tau: parseFloat(a[1]) };
  if (fn === "powz") { const r = range(a[0]) || [0, 1]; return { op: "powz", col: a[0], p: parseFloat(a[1]), min: r[0], max: r[1] }; }
  return { op: "id", col: str };
}
function parseFeature(str, range) { // one feature — may be prod(A,B)
  str = str.trim();
  const m = str.match(/^prod\((.*)\)$/i);
  if (m) { const a = splitTop(m[1]); return { op: "prod", a: parseUnary(a[0], range), b: parseUnary(a[1], range) }; }
  return parseUnary(str, range);
}
const parseFeatures = (list, range) => list.map((s) => parseFeature(s, range));
function evalUnary(f, g) {
  const x = g(f.col);
  if (f.op === "id") return x;
  if (f.op === "sqrt") return Math.sqrt(Math.max(0, x));
  if (f.op === "hinge") return Math.max(0, x - f.k);
  if (f.op === "satexp") return 1 - Math.exp(-x / f.tau);
  if (f.op === "powz") { let zz = (x - f.min) / ((f.max - f.min) || 1); zz = zz < 0 ? 0 : zz > 1 ? 1 : zz; return Math.pow(zz, f.p); }
  return x;
}
const evalFeature = (f, g) => (f.op === "prod" ? evalUnary(f.a, g) * evalUnary(f.b, g) : evalUnary(f, g));
// unique RAW columns a feature list references, first-appearance order (cascade factors)
function featureFactors(feats) {
  const seen = new Set(), out = [];
  const add = (c) => { if (!seen.has(c)) { seen.add(c); out.push(c); } };
  feats.forEach((f) => { if (f.op === "prod") { add(f.a.col); add(f.b.col); } else add(f.col); });
  return out;
}
// serialize a feature back to a string, renaming raw columns via nm()
function featToStr(f, nm) {
  const u = (t) => t.op === "id" ? nm(t.col)
    : t.op === "sqrt" ? `sqrt(${nm(t.col)})`
    : t.op === "hinge" ? `hinge(${nm(t.col)},${t.k})`
    : t.op === "satexp" ? `satexp(${nm(t.col)},${t.tau})`
    : t.op === "powz" ? `powz(${nm(t.col)},${t.p})`
    : nm(t.col);
  return f.op === "prod" ? `prod(${u(f.a)}, ${u(f.b)})` : u(f);
}

/* ============================ setpoint factors ============================ */
// group MUST equal a stage name used downstream (Feedstock / Blend & Mill / …).
const FAC = {
  "rm:Feedstock Purity (%)":   { label: "Feedstock Purity", group: "Feedstock", unit: "%",      dec: 1, min: 95,   max: 99.9, mean: 98.2 },
  "rm:Impurity Load (ppm)":    { label: "Impurity Load",    group: "Feedstock", unit: "ppm",    dec: 0, min: 50,   max: 2000, mean: 620 },
  "rm:Li:Fe Ratio":            { label: "Li:Fe Ratio",      group: "Feedstock", unit: "",       dec: 3, min: 0.98, max: 1.06, mean: 1.012 },

  "bl:Mn/Fe Ratio":            { label: "Mn/Fe Ratio",      group: "Blend & Mill", unit: "",     dec: 2, min: 0,    max: 0.70, mean: 0.22 },
  "bl:Carbon Ratio (%)":       { label: "Carbon Ratio",     group: "Blend & Mill", unit: "%",    dec: 1, min: 2,    max: 10,   mean: 4.6 },
  "bl:Mg Dopant Level (mol%)": { label: "Mg Dopant Level",  group: "Blend & Mill", unit: "mol%", dec: 1, min: 0,    max: 5,    mean: 1.3 },
  "bl:Milling Energy (kWh/kg)":{ label: "Milling Energy",   group: "Blend & Mill", unit: "kWh/kg", dec: 3, min: 0.05, max: 0.5, mean: 0.25 },
  "bl:Media Size (mm)":        { label: "Media Size",       group: "Blend & Mill", unit: "mm",   dec: 2, min: 0.3,  max: 1.0,  mean: 0.6 },

  "tf:Peak Temp (°C)":         { label: "Peak Temp",        group: "Thermo-Fusion", unit: "°C", dec: 0, min: 600,  max: 780,  mean: 702 },
  "tf:Hold Time (h)":          { label: "Hold Time",        group: "Thermo-Fusion", unit: "h",  dec: 1, min: 1,    max: 8,    mean: 3.9 },
  "tf:Ramp Rate (°C/min)":     { label: "Ramp Rate",        group: "Thermo-Fusion", unit: "°C/min", dec: 1, min: 2, max: 15, mean: 7.0 },
  "tf:Atmosphere O₂ (ppm)":    { label: "Atmosphere O₂",    group: "Thermo-Fusion", unit: "ppm", dec: 0, min: 10,  max: 500,  mean: 150 },
  "tf:Throughput (kg/h)":      { label: "Throughput",       group: "Thermo-Fusion", unit: "kg/h", dec: 0, min: 5,  max: 50,   mean: 25 },

  "cl:Fines Cut Point (µm)":   { label: "Fines Cut Point",  group: "Classification", unit: "µm", dec: 2, min: 0.30, max: 2.00, mean: 0.80 },
  "cl:Coarse Cut Point (µm)":  { label: "Coarse Cut Point", group: "Classification", unit: "µm", dec: 1, min: 5,   max: 25,   mean: 15 },
  "cl:Classifier Speed (rpm)": { label: "Classifier Speed", group: "Classification", unit: "rpm", dec: 0, min: 3000, max: 9000, mean: 6000 },
  "cl:Target D50 (µm)":        { label: "Target D50",       group: "Classification", unit: "µm", dec: 1, min: 0.8, max: 8,    mean: 3.0 },

  "fn:Mill Pressure (bar)":    { label: "Mill Pressure",    group: "Finish",    unit: "bar",    dec: 1, min: 3,    max: 10,   mean: 6.0 },
  "fn:Magnet Gauss":           { label: "Magnet Gauss",     group: "Finish",    unit: "G",      dec: 0, min: 8000, max: 14000, mean: 11000 },
};
const FACSPEC = Object.keys(FAC);
const facRange = (col) => (FAC[col] ? [FAC[col].min, FAC[col].max] : [0, 1]);

/* ============================ grade presets ============================ */
// Partial recipes (unset factors default to FAC.mean). chem drives Mn / voltage / energy.
const PRESETS = {
  P1: { name: "LFP · standard",            chem: "LFP",
    r: { "bl:Mn/Fe Ratio": 0, "bl:Carbon Ratio (%)": 3.4, "bl:Mg Dopant Level (mol%)": 0.2, "tf:Peak Temp (°C)": 720, "tf:Hold Time (h)": 5, "cl:Target D50 (µm)": 2.4, "cl:Fines Cut Point (µm)": 0.9, "cl:Coarse Cut Point (µm)": 18, "rm:Feedstock Purity (%)": 99.0, "rm:Impurity Load (ppm)": 300 } },
  P2: { name: "LFP · 4th-gen high-compaction", chem: "LFP",
    r: { "bl:Mn/Fe Ratio": 0, "bl:Carbon Ratio (%)": 2.8, "bl:Mg Dopant Level (mol%)": 0.2, "tf:Peak Temp (°C)": 742, "tf:Hold Time (h)": 6, "cl:Target D50 (µm)": 3.4, "cl:Coarse Cut Point (µm)": 22, "cl:Fines Cut Point (µm)": 1.1, "cl:Classifier Speed (rpm)": 4600, "rm:Feedstock Purity (%)": 99.5, "rm:Impurity Load (ppm)": 150 } },
  P3: { name: "LFP · high-rate (nano)",    chem: "LFP",
    r: { "bl:Mn/Fe Ratio": 0, "bl:Carbon Ratio (%)": 6.6, "bl:Mg Dopant Level (mol%)": 0.2, "tf:Peak Temp (°C)": 678, "tf:Hold Time (h)": 3, "cl:Target D50 (µm)": 1.6, "cl:Fines Cut Point (µm)": 0.6, "cl:Classifier Speed (rpm)": 8200, "rm:Feedstock Purity (%)": 99.2, "rm:Impurity Load (ppm)": 220 } },
  P4: { name: "LFP · low-purity feedstock", chem: "LFP",
    r: { "bl:Mn/Fe Ratio": 0, "bl:Carbon Ratio (%)": 4.6, "bl:Mg Dopant Level (mol%)": 0.2, "tf:Peak Temp (°C)": 712, "tf:Hold Time (h)": 5, "cl:Target D50 (µm)": 2.4, "cl:Fines Cut Point (µm)": 0.9, "rm:Feedstock Purity (%)": 96.0, "rm:Impurity Load (ppm)": 1450 } },
  P5: { name: "LMFP · Mn/Fe 0.55 · Mg-doped", chem: "LMFP",
    r: { "bl:Mn/Fe Ratio": 0.55, "bl:Carbon Ratio (%)": 5.0, "tf:Peak Temp (°C)": 660, "tf:Hold Time (h)": 2.5, "cl:Target D50 (µm)": 3.5, "cl:Fines Cut Point (µm)": 1.0, "rm:Feedstock Purity (%)": 99.0, "rm:Impurity Load (ppm)": 260 } },
  P6: { name: "LMFP · Mn/Fe 0.70 · Mg-doped high-voltage", chem: "LMFP",
    r: { "bl:Mn/Fe Ratio": 0.69, "bl:Carbon Ratio (%)": 5.6, "tf:Peak Temp (°C)": 650, "tf:Hold Time (h)": 2, "cl:Target D50 (µm)": 3.3, "cl:Fines Cut Point (µm)": 0.9, "rm:Feedstock Purity (%)": 99.2, "rm:Impurity Load (ppm)": 240 } },
  P7: { name: "LMFP · Mg-doped high-rate",  chem: "LMFP",
    r: { "bl:Mn/Fe Ratio": 0.545, "bl:Carbon Ratio (%)": 7.0, "tf:Peak Temp (°C)": 646, "tf:Hold Time (h)": 2, "cl:Target D50 (µm)": 2.9, "cl:Fines Cut Point (µm)": 0.8, "cl:Classifier Speed (rpm)": 8500, "rm:Feedstock Purity (%)": 99.3, "rm:Impurity Load (ppm)": 230 } },
};
const GRADES = Object.keys(PRESETS);
const GRADE_COLORS = { P1: "#2563eb", P2: "#0891b2", P3: "#7c3aed", P4: "#b45309", P5: "#db2777", P6: "#be123c", P7: "#9333ea" };
const LOTS_PER_GRADE = 12; // 7 x 12 = 84 lots
// Per-factor lot spread: wide on process knobs (explore the space), narrow on the
// chemistry-defining knobs. Mn/Fe and Mg are sampled specially (see below).
const JITTER = { "rm:Feedstock Purity (%)": 0.14 };

/* ============================ lot sampling ============================ */
function presetVal(g, col) {
  const r = PRESETS[g].r;
  return r[col] != null ? r[col] : FAC[col].mean;
}
const rawX = {}; FACSPEC.forEach(c => (rawX[c] = []));
const rawG = [];
for (const g of GRADES) {
  const chem = PRESETS[g].chem;
  for (let i = 0; i < LOTS_PER_GRADE; i++) {
    rawG.push(g);
    for (const col of FACSPEC) {
      const f = FAC[col], span = f.max - f.min;
      let val;
      if (col === "bl:Mg Dopant Level (mol%)") {
        // widen LMFP Mg sampling to bracket the interior optimum; LFP stays ~undoped
        val = chem === "LMFP" ? unif(0.5, 4.8) : unif(0.0, 0.6);
      } else if (col === "bl:Mn/Fe Ratio") {
        // LFP is genuinely Mn-free (exactly 0) so Mg's Mn-mediated rate/cycle benefit is exactly
        // zero for LFP (no residual-Mn artifact); LMFP sits at its preset ± small jitter.
        val = chem === "LMFP" ? presetVal(g, col) + (rng() - 0.5) * 2 * 0.02 : 0;
      } else if (col === "bl:Milling Energy (kWh/kg)") {
        val = unif(0.07, 0.48);   // wide, grade-independent — milling is the size lever
      } else if (col === "bl:Media Size (mm)") {
        val = unif(0.45, 0.80);   // moderate spread so milling energy stays the dominant Milled-D50 lever
      } else {
        const frac = JITTER[col] != null ? JITTER[col] : 0.20;
        val = presetVal(g, col) + (rng() - 0.5) * 2 * frac * span;
      }
      rawX[col].push(round(clamp(val, f.min, f.max), f.dec + 2));
    }
  }
}
const N = rawG.length;

/* ============================ physics (true responses) ============================ */
// Returns per-lot observed values for every inline gauge, EOL prop, battery metric.
// All relationships are signed; noise sd chosen to give lot CVs ~1-3%.
function physics(k) {
  const X = c => rawX[c][k];
  const purity = X("rm:Feedstock Purity (%)");
  const impurity = X("rm:Impurity Load (ppm)");
  const liFe = X("rm:Li:Fe Ratio");
  const mnFe = X("bl:Mn/Fe Ratio");
  const carbIn = X("bl:Carbon Ratio (%)");
  const mg = X("bl:Mg Dopant Level (mol%)");
  const millE = X("bl:Milling Energy (kWh/kg)");
  const mediaSz = X("bl:Media Size (mm)");
  const peakT = X("tf:Peak Temp (°C)");
  const hold = X("tf:Hold Time (h)");
  const o2 = X("tf:Atmosphere O₂ (ppm)");
  const thru = X("tf:Throughput (kg/h)");
  const finesCut = X("cl:Fines Cut Point (µm)");
  const coarseCut = X("cl:Coarse Cut Point (µm)");
  const classSpd = X("cl:Classifier Speed (rpm)");
  const targetD50 = X("cl:Target D50 (µm)");
  const millP = X("fn:Mill Pressure (bar)");
  const gauss = X("fn:Magnet Gauss");

  /* ---- Layer 1: inline gauges ---- */
  // worse purity → more impurity survives blending into the fused solid
  const fs_impurity = clamp(impurity * (0.8 + 0.5 * z(purity, 99.9, 95)) + randn(0.03 * impurity), 20, 2600);
  // Mn/Fe homogeneity is a MILLING outcome (mixing), not a chemistry one
  const bl_homog = clamp(99.9 - 1.2 * z(mnFe, 0, 0.7) - 1.6 * (1 - z(millE, 0.05, 0.5)) - 0.6 * z(thru, 5, 50) + randn(0.35), 92, 99.95);
  const bl_carbon = clamp(0.88 * carbIn + randn(0.08), 1.5, 9.5);
  // milling sets the primary-size floor: bigger media + gentler milling → coarser
  const bl_milledD = clamp(0.30 + 0.55 * z(mediaSz, 0.3, 1.0) + 0.70 * (1 - Math.sqrt(z(millE, 0.05, 0.5))) + randn(0.03), 0.20, 1.70);
  // Thermo-fusion
  const mg_pp = Math.max(0, mg - 3.0) * 0.5; // Mg phase penalty only above ~3 mol%
  const tf_phase = clamp(99.6 - 1.6 * (1 - z(peakT, 600, 780)) - 1.1 * z(fs_impurity, 0, 1000) - 1.0 * z(mnFe, 0, 0.7) - mg_pp + randn(0.22), 92, 99.95);
  const tf_Fe2P = clamp(Math.max(0, 250 * Math.pow(z(peakT, 600, 780), 1.8) * (1.2 - 0.6 * z(o2, 10, 500)) + 0.15 * fs_impurity + 45 * z(mnFe, 0, 0.7) + randn(12)), 20, 900);
  // sintering coarsens FROM the milled floor
  const tf_primD50 = clamp(0.40 + 0.34 * bl_milledD + 0.16 * z(peakT, 600, 780) + 0.10 * z(hold, 1, 8) + randn(0.025), 0.30, 1.60);
  const tf_carbon = clamp(bl_carbon * (1.10 - 0.30 * z(peakT, 600, 780)) + randn(0.08), 0.5, 8.0);
  const tf_BET = clamp(3.6 + 0.80 * bl_carbon + 3.0 * (0.90 - tf_primD50) - 1.0 * z(hold, 1, 8) + randn(0.35), 2.5, 14);
  // Classification (the yield <-> span <-> capacity lever)
  const cl_D50 = clamp(Math.max(finesCut + 0.1, targetD50 * 0.95 - 0.10) + randn(0.06), 0.6, 9);
  const cl_span = clamp(1.18 + 0.52 * z(coarseCut - finesCut, 4, 24) - 0.30 * z(classSpd, 3000, 9000) + randn(0.04), 0.65, 2.15);
  const cl_yield = clamp(96 - 10 * z(finesCut, 0.3, 2) - 6 * z(classSpd, 3000, 9000) + 4 * z(coarseCut - finesCut, 4, 24) + randn(1.2), 52, 99.5);
  const cl_tap = clamp(1.10 + 0.16 * z(cl_span, 0.9, 1.7) + 0.11 * z(cl_D50, 0.6, 4) + randn(0.02), 0.85, 1.60);
  // Finish: magnetic foreign matter (ppb)
  const fn_FM = clamp(Math.max(20, 120 - 0.006 * (gauss - 8000) + 6 * z(millP, 3, 10) + 0.010 * impurity + randn(6)), 15, 260);

  /* ---- Layer 2: EOL material properties ---- */
  const eol_D50 = clamp(cl_D50 + randn(0.05), 0.6, 9);
  const eol_span = clamp(cl_span + randn(0.03), 0.6, 2.2);
  const eol_BET = clamp(0.92 * tf_BET + 0.30 * z(cl_span, 0.9, 1.7) + 0.45 * z(millP, 3, 10) + randn(0.3), 2.5, 14); // Mill Pressure: weak +
  const eol_compaction = clamp(2.30 + 0.30 * z(cl_tap, 1.10, 1.35) + 0.20 * z(cl_D50, 0.6, 4) + 0.10 * z(cl_span, 0.9, 1.7) + randn(0.02), 2.10, 2.85);
  const eol_carbon = clamp(0.50 + 0.45 * tf_carbon + randn(0.05), 0.5, 5.0);
  const eol_Fe2P = clamp(tf_Fe2P + randn(10), 20, 950);
  const eol_mn = clamp(100 * (mnFe / (1 + mnFe)) * (0.90 + 0.10 * z(bl_homog, 96, 99.9)) * (1 + randn(0.012)), 0, 45); // Mn fraction of TM, % (multiplicative noise → exactly 0 when Mn-free)
  const eol_primD50 = clamp(tf_primD50 + randn(0.02), 0.30, 1.65);
  // final-material chemistry as-measured: the recipe's Li:Fe stoichiometry and Mg dopant level
  // carried through to the finished cathode, where they act directly on the battery outcomes.
  const eol_life = clamp(liFe + randn(0.003), 0.95, 1.10);
  const eol_mg = clamp(mg + randn(0.02), 0, 5.2);

  /* ---- Layer 3: battery / cell outcomes ---- */
  const zMn = z(eol_mn, 0, 42);
  const bat_capacity = clamp(161 - 0.010 * eol_Fe2P - 0.4 * (eol_carbon - 2) - 0.30 * (eol_BET - 6) - 0.115 * eol_mn - 1.65 * mg + 8 * (liFe - 1.01) + randn(0.8), 138, 168); // Li-richer stoichiometry lifts capacity a touch
  const bat_ice = clamp(96 - 0.25 * (eol_BET - 6) - 0.004 * eol_Fe2P - 0.30 * (eol_carbon - 2) - 0.15 * z(millP, 3, 10) + randn(0.35), 86, 98);
  const mg_help = 0.85 * mg * zMn;
  const bat_rate = clamp(85 + 2.0 * z(eol_BET, 3.5, 8.5) + 1.0 * z(eol_carbon, 1.5, 2.7) - 11 * (eol_primD50 - 0.6) - 1.5 * (eol_D50 - 1.0) - 12 * zMn + mg_help + randn(0.5), 60, 96);
  const Vavg = 3.40 + 0.0085 * eol_mn;                          // ~3.40 LFP → ~3.72 high-Mn LMFP
  const bat_energy = clamp(Vavg / (0.01377 + 1.0 / bat_capacity) + randn(1.1), 150, 205); // CELL Wh/kg
  const bat_volumetric = clamp(bat_energy * eol_compaction * 0.881 + randn(2), 320, 480);  // CELL Wh/L
  const mg_cyc = 1050 * zMn * (1 - Math.exp(-mg / 1.0));        // saturating, Mn-scaled benefit
  const bat_cyclelife = clamp(5200 - 2450 * zMn + mg_cyc - 400 * z(eol_Fe2P, 0, 350) - 300 * z(eol_BET, 3.5, 8.5) + 150 * z(eol_compaction, 2.35, 2.75) - 400 * Math.max(0, (fn_FM - 120) / 80) + randn(70), 800, 6500);

  return {
    // layer 1
    fs_impurity, bl_homog, bl_carbon, bl_milledD, tf_phase, tf_Fe2P, tf_primD50, tf_carbon, tf_BET,
    cl_D50, cl_span, cl_yield, cl_tap, fn_FM,
    // layer 2
    eol_D50, eol_span, eol_BET, eol_compaction, eol_carbon, eol_Fe2P, eol_mn, eol_primD50, eol_life, eol_mg,
    // layer 3
    bat_capacity, bat_ice, bat_rate, bat_energy, bat_volumetric, bat_cyclelife,
  };
}

const rawY = {};
const SIM = [];
for (let k = 0; k < N; k++) { const r = physics(k); SIM.push(r); }
for (const key of Object.keys(SIM[0])) rawY[key] = SIM.map(r => round(r[key], 4));

/* ============================ model specs (the DAG) ============================ */
// ycol      : the column key other models reference this producer by (inline/eol/bat).
// factors   : raw columns feeding the cascade (setpoint keys, inline ycols, eol/bat colkeys).
// transforms: optional feature-string list the fit is linear in (else identity(factors)).
const INLINE = [
  { name: "fs_impurity", response: "Available impurity", ycol: "Feedstock|Impurity", unit: "ppm", factors: ["rm:Impurity Load (ppm)", "rm:Feedstock Purity (%)"] },
  { name: "bl_homog", response: "Mn/Fe homogeneity", ycol: "Blend|Homogeneity", unit: "%", factors: ["bl:Mn/Fe Ratio", "bl:Milling Energy (kWh/kg)", "tf:Throughput (kg/h)"] },
  { name: "bl_carbon", response: "Carbon loading", ycol: "Blend|CarbonLoad", unit: "%", factors: ["bl:Carbon Ratio (%)"] },
  { name: "bl_milledD", response: "Milled D50", ycol: "Blend|MilledD", unit: "µm", factors: ["bl:Milling Energy (kWh/kg)", "bl:Media Size (mm)"], transforms: ["sqrt(bl:Milling Energy (kWh/kg))", "bl:Media Size (mm)"] },
  { name: "tf_phase", response: "Phase purity", ycol: "Fusion|Phase", unit: "%", factors: ["tf:Peak Temp (°C)", "Feedstock|Impurity", "bl:Mn/Fe Ratio", "bl:Mg Dopant Level (mol%)"], transforms: ["tf:Peak Temp (°C)", "Feedstock|Impurity", "bl:Mn/Fe Ratio", "hinge(bl:Mg Dopant Level (mol%),3)"] },
  { name: "tf_Fe2P", response: "Fe₂P impurity", ycol: "Fusion|Fe2P", unit: "ppm", factors: ["tf:Peak Temp (°C)", "tf:Atmosphere O₂ (ppm)", "Feedstock|Impurity", "bl:Mn/Fe Ratio"], transforms: ["powz(tf:Peak Temp (°C),1.8)", "tf:Atmosphere O₂ (ppm)", "Feedstock|Impurity", "bl:Mn/Fe Ratio"] },
  { name: "tf_primD50", response: "Primary D50", ycol: "Fusion|PrimD50", unit: "µm", factors: ["Blend|MilledD", "tf:Peak Temp (°C)", "tf:Hold Time (h)"] },
  { name: "tf_carbon", response: "Residual carbon", ycol: "Fusion|Carbon", unit: "wt%", factors: ["Blend|CarbonLoad", "tf:Peak Temp (°C)"] },
  { name: "tf_BET", response: "BET SSA", ycol: "Fusion|BET", unit: "m²/g", factors: ["Blend|CarbonLoad", "Fusion|PrimD50", "tf:Hold Time (h)"] },
  { name: "cl_D50", response: "Classified D50", ycol: "Class|D50", unit: "µm", factors: ["cl:Target D50 (µm)", "cl:Fines Cut Point (µm)", "cl:Coarse Cut Point (µm)"] },
  { name: "cl_span", response: "PSD span", ycol: "Class|Span", unit: "", factors: ["cl:Fines Cut Point (µm)", "cl:Coarse Cut Point (µm)", "cl:Classifier Speed (rpm)"] },
  { name: "cl_yield", response: "Classification yield", ycol: "Class|Yield", unit: "%", factors: ["cl:Fines Cut Point (µm)", "cl:Coarse Cut Point (µm)", "cl:Classifier Speed (rpm)"] },
  { name: "cl_tap", response: "Tap density", ycol: "Class|Tap", unit: "g/cm³", factors: ["Class|Span", "Class|D50"] },
  { name: "fn_FM", response: "Magnetic FM", ycol: "Finish|FM", unit: "ppb", factors: ["fn:Magnet Gauss", "fn:Mill Pressure (bar)", "rm:Impurity Load (ppm)"] },
];
// EOL colkeys are what the battery layer references and the top panel iterates.
const EOL = [
  { name: "eol_D50", col: "D50 (µm)", unit: "µm", factors: ["Class|D50"] },
  { name: "eol_span", col: "Span", unit: "", factors: ["Class|Span"] },
  { name: "eol_BET", col: "BET (m²/g)", unit: "m²/g", factors: ["Fusion|BET", "Class|Span", "fn:Mill Pressure (bar)"] },
  { name: "eol_compaction", col: "Compaction (g/cm³)", unit: "g/cm³", factors: ["Class|Tap", "Class|D50", "Class|Span"] },
  { name: "eol_carbon", col: "Carbon (wt%)", unit: "wt%", factors: ["Fusion|Carbon"] },
  { name: "eol_Fe2P", col: "Fe₂P (ppm)", unit: "ppm", factors: ["Fusion|Fe2P"] },
  { name: "eol_mn", col: "Mn frac (%)", unit: "%", factors: ["bl:Mn/Fe Ratio", "Blend|Homogeneity"] },
  { name: "eol_primD50", col: "Prim D50 (µm)", unit: "µm", factors: ["Fusion|PrimD50"] },
  // as-measured final-material chemistry (pass-through of the setpoints) — surfaced as final
  // material properties because they feed the battery layer directly.
  { name: "eol_life", col: "Li:Fe (final)", unit: "", factors: ["rm:Li:Fe Ratio"] },
  { name: "eol_mg", col: "Mg (mol%)", unit: "mol%", factors: ["bl:Mg Dopant Level (mol%)"] },
];
const BAT = [
  { name: "bat_capacity", response: "Reversible capacity", unit: "mAh/g", factors: ["Fe₂P (ppm)", "Carbon (wt%)", "BET (m²/g)", "Mn frac (%)", "D50 (µm)", "Mg (mol%)", "Li:Fe (final)"] },
  { name: "bat_ice", response: "First-cycle efficiency", unit: "%", factors: ["BET (m²/g)", "Fe₂P (ppm)", "Carbon (wt%)", "fn:Mill Pressure (bar)"] },
  { name: "bat_rate", response: "Rate retention 2C", unit: "%", factors: ["BET (m²/g)", "Carbon (wt%)", "Prim D50 (µm)", "D50 (µm)", "Mn frac (%)", "Mg (mol%)"], transforms: ["BET (m²/g)", "Carbon (wt%)", "Prim D50 (µm)", "D50 (µm)", "Mn frac (%)", "prod(Mn frac (%), Mg (mol%))"] },
  { name: "bat_energy", response: "Energy density", unit: "Wh/kg", factors: ["Reversible capacity", "Mn frac (%)"] },
  { name: "bat_volumetric", response: "Volumetric energy density", unit: "Wh/L", factors: ["Energy density", "Compaction (g/cm³)"], transforms: ["prod(Energy density, Compaction (g/cm³))"] },
  { name: "bat_cyclelife", response: "Cycle life (80%)", unit: "cyc", factors: ["Fe₂P (ppm)", "Mn frac (%)", "BET (m²/g)", "Compaction (g/cm³)", "Mg (mol%)", "Finish|FM"], transforms: ["Fe₂P (ppm)", "Mn frac (%)", "BET (m²/g)", "Compaction (g/cm³)", "prod(Mn frac (%), satexp(Mg (mol%),1.0))", "hinge(Finish|FM,120)"] },
];

const inline_of = {}; INLINE.forEach(m => (inline_of[m.ycol] = m.name));
const eol_of = {}; EOL.forEach(m => (eol_of[m.col] = m.name));
const bat_of = {}; BAT.forEach(m => (bat_of[m.response] = m.name)); // layer-3 producers (Energy density → Volumetric, capacity → energy)
const PRODUCER = Object.assign({}, inline_of, eol_of, bat_of);
const FACSET = new Set(FACSPEC);

// resolve a raw column to its observed per-lot value (mirrors the engine).
function lotVal(col, k) {
  if (rawX[col] !== undefined) return rawX[col][k];
  const p = PRODUCER[col];
  if (p !== undefined && rawY[p] !== undefined) return rawY[p][k];
  return NaN;
}
// range lookup for powz — setpoint columns carry Setup Min/Max
const rangeOf = (col) => (FAC[col] ? [FAC[col].min, FAC[col].max] : null);

/* ============================ linear algebra + OLS ============================ */
function matInv(A) { // Gauss-Jordan with partial pivoting; A is n x n (mutated copy)
  const n = A.length;
  const M = A.map((r, i) => r.concat(Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))));
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    if (Math.abs(M[piv][col]) < 1e-12) throw new Error("singular matrix");
    [M[col], M[piv]] = [M[piv], M[col]];
    const d = M[col][col];
    for (let j = 0; j < 2 * n; j++) M[col][j] /= d;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = M[r][col];
      if (f === 0) continue;
      for (let j = 0; j < 2 * n; j++) M[r][j] -= f * M[col][j];
    }
  }
  return M.map(r => r.slice(n));
}
// Student-t 0.975 two-sided critical value by df (table + interpolation).
const TT = { 1: 12.706, 2: 4.303, 3: 3.182, 4: 2.776, 5: 2.571, 6: 2.447, 7: 2.365, 8: 2.306, 9: 2.262, 10: 2.228, 12: 2.179, 15: 2.131, 20: 2.086, 24: 2.064, 30: 2.042, 40: 2.021, 50: 2.009, 60: 2.000, 80: 1.990, 120: 1.980, 1000: 1.962 };
function tcrit(df) {
  if (df <= 0) return 12.706;
  const ks = Object.keys(TT).map(Number).sort((a, b) => a - b);
  if (df <= ks[0]) return TT[ks[0]];
  for (let i = 1; i < ks.length; i++) {
    if (df <= ks[i]) { const a = ks[i - 1], b = ks[i]; return round(TT[a] + (TT[b] - TT[a]) * (df - a) / (b - a), 4); }
  }
  return 1.962;
}
// OLS of y on the design matrix built from `features` (evaluated per lot via lotVal).
function fitOLS(features, y) {
  const n = y.length, p = features.length + 1;
  const X = [];
  for (let k = 0; k < n; k++) { const g = c => lotVal(c, k); X.push([1, ...features.map(f => evalFeature(f, g))]); }
  const XtX = Array.from({ length: p }, () => Array(p).fill(0));
  const Xty = Array(p).fill(0);
  for (let k = 0; k < n; k++) {
    for (let a = 0; a < p; a++) {
      Xty[a] += X[k][a] * y[k];
      for (let b = 0; b < p; b++) XtX[a][b] += X[k][a] * X[k][b];
    }
  }
  for (let a = 0; a < p; a++) XtX[a][a] += 1e-6; // tiny ridge for numerical stability
  const XtXinv = matInv(XtX);
  const coef = Array(p).fill(0);
  for (let a = 0; a < p; a++) for (let b = 0; b < p; b++) coef[a] += XtXinv[a][b] * Xty[b];
  let sse = 0, sst = 0; const ybar = y.reduce((s, v) => s + v, 0) / n;
  const pred = k => { let v = coef[0]; for (let i = 0; i < features.length; i++) v += coef[i + 1] * X[k][i + 1]; return v; };
  for (let k = 0; k < n; k++) { const e = y[k] - pred(k); sse += e * e; sst += (y[k] - ybar) ** 2; }
  const df = Math.max(1, n - p);
  const s = Math.sqrt(sse / df);
  const r2 = sst > 0 ? Math.max(0, 1 - sse / sst) : 0;
  const rmse = Math.sqrt(sse / n);
  return {
    coef: coef.map(v => round(v, 8)),
    XtXinv: XtXinv.map(r => r.map(v => round(v, 10))),
    s: round(s, 6), r2: round(r2, 4), RMSE: round(rmse, 4), tcrit: tcrit(df),
    ymin: round(Math.min(...y), 4), ymax: round(Math.max(...y), 4),
  };
}

/* ============================ build models ============================ */
const models = {};
function addModel(spec, layer, extra) {
  const y = rawY[spec.name];
  const features = spec.transforms ? parseFeatures(spec.transforms, rangeOf) : spec.factors.map(c => ({ op: "id", col: c }));
  const fit = fitOLS(features, y);
  models[spec.name] = Object.assign(
    { name: spec.name, response: spec.response || spec.col, unit: spec.unit, layer, factors: spec.factors, features },
    extra, fit
  );
}
INLINE.forEach(m => addModel(m, 1, { ycol: m.ycol, maps_to: m.ycol }));
EOL.forEach(m => addModel({ name: m.name, response: m.col, unit: m.unit, factors: m.factors, transforms: m.transforms }, 2, { ycol: m.col, maps_to: m.col }));
BAT.forEach(m => addModel(m, 3, {}));

/* ============================ control limits (per grade family) ============================ */
// A bimodal LFP+LMFP dataset — pooled Cpk hides one family behind the other, so we
// compute Cpk per family (LFP / LMFP) and surface the WORST family in the profiler.
const LIMIT_DEFS = {
  "cl_span":        { target: 1.30, LSL: 0.90, USL: 1.70, dir: "lower" },
  "cl_yield":       { target: 90,   LSL: 82,   USL: 100,  dir: "higher" },
  "tf_Fe2P":        { target: 150,  LSL: 0,    USL: 350,  dir: "lower" },
  "eol_compaction": { target: 2.50, LSL: 2.35, USL: 2.75, dir: "higher" },
  "bat_capacity":   { target: 156,  LSL: 152,  USL: 165,  dir: "higher" },
  "bat_ice":        { target: 94,   LSL: 92,   USL: 98,   dir: "higher" },
  "bat_cyclelife":  { target: 4000, LSL: 3000, USL: 7000, dir: "higher" },
  "fn_FM":          { target: 50,   LSL: 0,    USL: 150,  dir: "lower" },
};
const famOfLot = k => PRESETS[rawG[k]].chem; // "LFP" | "LMFP"
function famStat(vals, d) {
  const n = vals.length;
  const mean = vals.reduce((s, v) => s + v, 0) / n;
  const sd = Math.sqrt(vals.reduce((s, v) => s + (v - mean) ** 2, 0) / Math.max(1, n - 1)) || 1e-9;
  const cpk = round(Math.min((d.USL - mean) / (3 * sd), (mean - d.LSL) / (3 * sd)), 2);
  const cp = round((d.USL - d.LSL) / (6 * sd), 2);
  const outOfSpec = vals.filter(v => v < d.LSL || v > d.USL).length;
  return { mean: round(mean, 3), sd: round(sd, 4), Cp: cp, Cpk: cpk, outOfSpec, n };
}
function famLimits(y, d) {
  const pooled = famStat(y, d);
  const fam = {};
  ["LFP", "LMFP"].forEach(F => {
    const vals = y.filter((_, k) => famOfLot(k) === F);
    if (vals.length >= 2) fam[F] = famStat(vals, d);
  });
  let worst = null;
  Object.keys(fam).forEach(F => { if (!worst || fam[F].Cpk < worst.Cpk) worst = { fam: F, Cpk: fam[F].Cpk }; });
  return Object.assign({ target: d.target, LSL: d.LSL, USL: d.USL, dir: d.dir }, pooled, { fam, worst });
}
const limits = {};
for (const [name, d] of Object.entries(LIMIT_DEFS)) { const y = rawY[name]; if (y) limits[name] = famLimits(y, d); }

/* ============================ stage notes (Bug 6) ============================ */
const NOTES = {
  "Blend & Mill": "Primary particle size is set HERE by milling — fusion only coarsens; Mn/Fe homogeneity is a milling (mixing) outcome, not a chemistry one.",
  "Thermo-Fusion": "Thermo-fusion tolerates lower-purity feedstock — the impurity → Fe₂P slope is deliberately shallow. Phase purity and Fe₂P are the hardest responses to hold, which is exactly why tight control matters here.",
  "Classification": "Classification is the yield lever: tightening the fines cut narrows PSD span and lifts compaction, but drops yield and shifts delithiation capacity — the core tradeoff to dial in.",
};

/* ============================ assemble + emit window.B ============================ */
const presetsOut = {};
GRADES.forEach(g => { presetsOut[g] = {}; FACSPEC.forEach(c => (presetsOut[g][c] = round(presetVal(g, c), FAC[c].dec + 2))); });
const gradeMeta = {};
GRADES.forEach(g => (gradeMeta[g] = { name: PRESETS[g].name, chem: PRESETS[g].chem }));

const B = {
  meta: {
    domain: "LFP/LMFP cathode · pCAM-free thermo-fusion (un-branded)",
    generated_by: "dataset/generate_cathode_dataset.mjs",
    lots: N, note: "Representative — real directional physics with synthetic lot values.",
  },
  models,
  factors: FAC,
  factspec: FACSPEC,
  inline_of,
  eol_of,
  bat_of,
  notes: NOTES,
  rawX, rawY, rawG,
  grades: GRADES,
  gradeMeta,
  gradeColors: GRADE_COLORS,
  presets: presetsOut,
  limits,
};

const out = "/* AUTO-GENERATED by dataset/generate_cathode_dataset.mjs — do not edit by hand. */\n"
  + "window.B = " + JSON.stringify(B) + ";\n";
writeFileSync(join(REPO, "public", "profiler_data_cathode.js"), out);

/* ============ emit public/cathode_example.json — the app's template + default ============ *
 * Unified clean column names (label for params, response/col for responses) used as the
 * Data-sheet headers, model keys AND dependsOn / Transforms references. Re-uploading the
 * downloaded template reproduces this exact cathode sheet (same 84 lots + same DAG).      */
const INLINE_STAGE = { fs_impurity: "Feedstock", bl_homog: "Blend & Mill", bl_carbon: "Blend & Mill", bl_milledD: "Blend & Mill", tf_phase: "Thermo-Fusion", tf_Fe2P: "Thermo-Fusion", tf_primD50: "Thermo-Fusion", tf_carbon: "Thermo-Fusion", tf_BET: "Thermo-Fusion", cl_D50: "Classification", cl_span: "Classification", cl_yield: "Classification", cl_tap: "Classification", fn_FM: "Finish" };
const EOL_GROUP = { eol_D50: "PSD", eol_span: "PSD", eol_primD50: "PSD", eol_BET: "BET", eol_compaction: "Density", eol_carbon: "Carbon", eol_Fe2P: "Purity", eol_mn: "Mn", eol_life: "Chemistry", eol_mg: "Chemistry" };
const ycolToResp = {}; INLINE.forEach(m => (ycolToResp[m.ycol] = m.response));
const remapRef = ref => (FAC[ref] ? FAC[ref].label : (ycolToResp[ref] || ref)); // param key→label, inline ycol→response, eol/bat col→itself
const transformsFor = spec => (spec.transforms ? parseFeatures(spec.transforms, rangeOf).map(f => featToStr(f, remapRef)) : undefined);
const schema = [];
FACSPEC.forEach(c => schema.push({ column: FAC[c].label, role: "Parameter", stage: FAC[c].group, unit: FAC[c].unit, dec: FAC[c].dec, min: FAC[c].min, max: FAC[c].max }));
INLINE.forEach(m => { const row = { column: m.response, role: "Response", layer: 1, stage: INLINE_STAGE[m.name], unit: m.unit, dependsOn: m.factors.map(remapRef) }; const t = transformsFor(m); if (t) row.transforms = t; schema.push(row); });
EOL.forEach(m => { const row = { column: m.col, role: "Response", layer: 2, group: EOL_GROUP[m.name], unit: m.unit, dependsOn: m.factors.map(remapRef) }; const t = transformsFor(m); if (t) row.transforms = t; schema.push(row); });
BAT.forEach(m => { const row = { column: m.response, role: "Response", layer: 3, stage: "Battery", unit: m.unit, dependsOn: m.factors.map(remapRef) }; const t = transformsFor(m); if (t) row.transforms = t; schema.push(row); });

const colValue = {};
FACSPEC.forEach(c => (colValue[FAC[c].label] = rawX[c]));
INLINE.forEach(m => (colValue[m.response] = rawY[m.name]));
EOL.forEach(m => (colValue[m.col] = rawY[m.name]));
BAT.forEach(m => (colValue[m.response] = rawY[m.name]));
const exRows = [];
for (let k = 0; k < N; k++) { const r = { Grade: rawG[k] }; for (const col of Object.keys(colValue)) r[col] = colValue[col][k]; exRows.push(r); }

const modelToCol = {}; INLINE.forEach(m => (modelToCol[m.name] = m.response)); EOL.forEach(m => (modelToCol[m.name] = m.col)); BAT.forEach(m => (modelToCol[m.name] = m.response));
const limitsByCol = {};
for (const [name, d] of Object.entries(LIMIT_DEFS)) { const col = modelToCol[name] || name; limitsByCol[col] = { target: d.target, LSL: d.LSL, USL: d.USL }; }

const example = { meta: { ...B.meta, source: "cathode_example.json" }, schema, rows: exRows, limits: limitsByCol, grades: GRADES, gradeMeta, gradeColors: GRADE_COLORS, notes: NOTES };
writeFileSync(join(REPO, "public", "cathode_example.json"), JSON.stringify(example));
console.log("✓ wrote public/cathode_example.json  (" + schema.length + " columns, " + exRows.length + " rows)");

/* ============================ console summary ============================ */
const line = (a, b) => console.log("  " + a.padEnd(28) + b);
console.log("\n✓ wrote public/profiler_data_cathode.js  (" + (out.length / 1024).toFixed(1) + " KB, " + N + " lots)\n");
console.log("R² by model:");
for (const layer of [1, 2, 3]) {
  console.log("  — layer " + layer + " —");
  Object.values(models).filter(m => m.layer === layer).forEach(m => line(m.name, "R²=" + m.r2.toFixed(2) + "  RMSE=" + m.RMSE + " " + m.unit + "  n_feat=" + m.features.length));
}
console.log("\nControl limits (worst-family Cpk):");
for (const [name, l] of Object.entries(limits)) line(name, "pooledCpk=" + l.Cpk + "  worst=" + (l.worst ? l.worst.Cpk + " (" + l.worst.fam + ")" : "—") + "  oos=" + l.outOfSpec + "/" + l.n);
// quick invariants
const mean = arr => arr.reduce((s, v) => s + v, 0) / arr.length;
const byFam = key => { const lfp = [], lmfp = []; rawG.forEach((g, k) => (PRESETS[g].chem === "LFP" ? lfp : lmfp).push(rawY[key][k])); return [mean(lfp), mean(lmfp)]; };
console.log("\nInvariants:");
line("max capacity (<170)", Math.max(...rawY.bat_capacity).toFixed(1) + " mAh/g");
{ const [a, b] = byFam("bat_energy"); line("energy LFP → LMFP", a.toFixed(0) + " → " + b.toFixed(0) + " Wh/kg"); }
{ const [a, b] = byFam("bat_volumetric"); line("volumetric LFP → LMFP", a.toFixed(0) + " → " + b.toFixed(0) + " Wh/L"); }
console.log("");
