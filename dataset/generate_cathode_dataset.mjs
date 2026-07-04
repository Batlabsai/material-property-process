/**
 * generate_cathode_dataset.mjs
 * ------------------------------------------------------------------------
 * Reproducible generator for the LFP / LMFP cathode "Battery Performance"
 * profiler dataset. Emits public/profiler_data_cathode.js as `window.B = {...}`
 * matching the exact contract consumed by public/profiler_cathode.html
 * (same math engine as the anode profiler.html).
 *
 * Domain model: a pCAM-free THERMO-FUSION line (un-branded), the process a
 * lower-purity-tolerant olivine-phosphate maker runs:
 *   Feedstock -> Blend(+C/dopant) -> Thermo-Fusion -> Classification -> Finish
 *
 * The engine is a 3-layer linear-regression cascade:
 *   Layer 1  setpoints            -> inline gauges
 *   Layer 2  inline gauges        -> end-of-line (EOL) material properties
 *   Layer 3  EOL properties       -> battery outcomes
 * Each model carries coef[], XtXinv, residual s, R2, RMSE, tcrit, ymin/ymax so
 * the confidence/prediction bands, partial-residual dots and the finite-diff
 * recipe solver all work unchanged.
 *
 * Philosophy (matches the anode file's footer): "real directional physics with
 * synthetic lot values" — every relationship below is signed and grounded in
 * LFP/LMFP process science; the lot noise is synthetic.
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
const rng = mulberry32(20260702);
function randn(sd = 1) { // Box-Muller
  let u = 0, v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const round = (x, d = 4) => Math.round(x * 10 ** d) / 10 ** d;

/* ============================ setpoint factors ============================ */
// group MUST equal a STEPDEF step name in profiler_cathode.html.
const FAC = {
  "rm:Feedstock Purity (%)":   { label: "Feedstock Purity", group: "Feedstock", unit: "%",      dec: 1, min: 95,   max: 99.9, mean: 98.2 },
  "rm:Impurity Load (ppm)":    { label: "Impurity Load",    group: "Feedstock", unit: "ppm",    dec: 0, min: 50,   max: 2000, mean: 620 },
  "rm:Li:Fe Ratio":            { label: "Li:Fe Ratio",      group: "Feedstock", unit: "",       dec: 3, min: 0.98, max: 1.06, mean: 1.012 },

  "bl:Mn/Fe Ratio":            { label: "Mn/Fe Ratio",      group: "Blend",     unit: "",       dec: 2, min: 0,    max: 0.70, mean: 0.22 },
  "bl:Carbon Ratio (%)":       { label: "Carbon Ratio",     group: "Blend",     unit: "%",      dec: 1, min: 2,    max: 10,   mean: 4.6 },
  "bl:Dopant Level (mol%)":    { label: "Dopant Level",     group: "Blend",     unit: "mol%",   dec: 1, min: 0,    max: 5,    mean: 1.3 },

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

/* ============================ grade presets ============================ */
// Partial recipes (unset factors default to FAC.mean). chem drives voltage/energy.
const PRESETS = {
  P1: { name: "LFP · standard",            chem: "LFP",
    r: { "bl:Mn/Fe Ratio": 0, "bl:Carbon Ratio (%)": 3.4, "bl:Dopant Level (mol%)": 0, "tf:Peak Temp (°C)": 720, "tf:Hold Time (h)": 5, "cl:Target D50 (µm)": 1.3, "cl:Fines Cut Point (µm)": 0.6, "cl:Coarse Cut Point (µm)": 16, "rm:Feedstock Purity (%)": 99.0, "rm:Impurity Load (ppm)": 300 } },
  P2: { name: "LFP · 4th-gen high-compaction", chem: "LFP",
    r: { "bl:Mn/Fe Ratio": 0, "bl:Carbon Ratio (%)": 2.8, "bl:Dopant Level (mol%)": 0, "tf:Peak Temp (°C)": 742, "tf:Hold Time (h)": 6, "cl:Target D50 (µm)": 2.6, "cl:Coarse Cut Point (µm)": 21, "cl:Fines Cut Point (µm)": 0.9, "cl:Classifier Speed (rpm)": 5000, "rm:Feedstock Purity (%)": 99.5, "rm:Impurity Load (ppm)": 150 } },
  P3: { name: "LFP · high-rate (nano)",    chem: "LFP",
    r: { "bl:Mn/Fe Ratio": 0, "bl:Carbon Ratio (%)": 6.6, "bl:Dopant Level (mol%)": 0, "tf:Peak Temp (°C)": 678, "tf:Hold Time (h)": 3, "cl:Target D50 (µm)": 0.9, "cl:Fines Cut Point (µm)": 0.4, "cl:Classifier Speed (rpm)": 8200, "rm:Feedstock Purity (%)": 99.2, "rm:Impurity Load (ppm)": 220 } },
  P4: { name: "LFP · low-purity feedstock", chem: "LFP",
    r: { "bl:Mn/Fe Ratio": 0, "bl:Carbon Ratio (%)": 4.6, "bl:Dopant Level (mol%)": 0, "tf:Peak Temp (°C)": 712, "tf:Hold Time (h)": 5, "cl:Target D50 (µm)": 1.3, "cl:Fines Cut Point (µm)": 0.7, "rm:Feedstock Purity (%)": 96.0, "rm:Impurity Load (ppm)": 1450 } },
  P5: { name: "LMFP · Mn/Fe 0.55",         chem: "LMFP",
    r: { "bl:Mn/Fe Ratio": 0.55, "bl:Carbon Ratio (%)": 5.0, "bl:Dopant Level (mol%)": 2.0, "tf:Peak Temp (°C)": 660, "tf:Hold Time (h)": 2.5, "cl:Target D50 (µm)": 1.2, "cl:Fines Cut Point (µm)": 0.7, "rm:Feedstock Purity (%)": 99.0, "rm:Impurity Load (ppm)": 260 } },
  P6: { name: "LMFP · Mn/Fe 0.70 (high-V)", chem: "LMFP",
    r: { "bl:Mn/Fe Ratio": 0.70, "bl:Carbon Ratio (%)": 5.6, "bl:Dopant Level (mol%)": 3.0, "tf:Peak Temp (°C)": 650, "tf:Hold Time (h)": 2, "cl:Target D50 (µm)": 1.0, "cl:Fines Cut Point (µm)": 0.6, "rm:Feedstock Purity (%)": 99.2, "rm:Impurity Load (ppm)": 240 } },
  P7: { name: "LMFP · doped high-rate",    chem: "LMFP",
    r: { "bl:Mn/Fe Ratio": 0.55, "bl:Carbon Ratio (%)": 7.0, "bl:Dopant Level (mol%)": 4.0, "tf:Peak Temp (°C)": 646, "tf:Hold Time (h)": 2, "cl:Target D50 (µm)": 0.9, "cl:Fines Cut Point (µm)": 0.5, "cl:Classifier Speed (rpm)": 8500, "rm:Feedstock Purity (%)": 99.3, "rm:Impurity Load (ppm)": 230 } },
};
const GRADES = Object.keys(PRESETS);
const GRADE_COLORS = { P1: "#2563eb", P2: "#0891b2", P3: "#7c3aed", P4: "#b45309", P5: "#db2777", P6: "#be123c", P7: "#9333ea" };
const LOTS_PER_GRADE = 7; // 7 x 7 = 49 lots
// Per-factor lot spread: wide on process knobs (explore the space), narrow on the
// chemistry-defining knobs so LFP stays ~Mn-free and LMFP grades stay distinct.
const JITTER = { "bl:Mn/Fe Ratio": 0.04, "bl:Dopant Level (mol%)": 0.12, "rm:Feedstock Purity (%)": 0.14 };

/* ============================ lot sampling ============================ */
function presetVal(g, col) {
  const r = PRESETS[g].r;
  return r[col] != null ? r[col] : FAC[col].mean;
}
const rawX = {}; FACSPEC.forEach(c => (rawX[c] = []));
const rawG = [];
for (const g of GRADES) {
  for (let i = 0; i < LOTS_PER_GRADE; i++) {
    rawG.push(g);
    for (const col of FACSPEC) {
      const f = FAC[col], span = f.max - f.min;
      const frac = JITTER[col] != null ? JITTER[col] : 0.20;
      const jitter = (rng() - 0.5) * 2 * frac * span;
      rawX[col].push(round(clamp(presetVal(g, col) + jitter, f.min, f.max), f.dec + 2));
    }
  }
}
const N = rawG.length;

/* ============================ physics (true responses) ============================ */
// Returns per-lot observed values for every inline gauge, EOL prop, battery metric.
// All relationships are signed; noise sd chosen to give R^2 in a believable band.
function physics(k) {
  const X = c => rawX[c][k];
  const purity = X("rm:Feedstock Purity (%)");
  const impurity = X("rm:Impurity Load (ppm)");
  const mnFe = X("bl:Mn/Fe Ratio");
  const carbIn = X("bl:Carbon Ratio (%)");
  const dopant = X("bl:Dopant Level (mol%)");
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
  // Feedstock: impurity that survives blending into the fused solid.
  const fs_impurity = clamp(0.85 * impurity + 60 * (99.9 - purity) + randn(28), 20, 2400);
  // Blend: Mn/Fe homogeneity (higher better); trivially high for LFP, harder as Mn rises.
  const bl_homog = clamp(99.6 - 21 * mnFe + 2.8 * dopant - 0.05 * (thru - 25) + randn(1.2), 78, 99.9);
  const bl_carbon = clamp(0.94 * carbIn + randn(0.14), 1.5, 9.8); // carbon loaded into blend
  // Thermo-fusion:
  const impPer = fs_impurity / 1000;
  const tf_phase = clamp(99.5 - 0.00085 * (peakT - 715) ** 2 - 1.05 * impPer - 0.9 * mnFe * (1 - dopant / 8) + randn(0.22), 92, 99.95);
  const overT = Math.max(0, peakT - 728);
  const tf_Fe2P = clamp(70 + 6.5 * overT + 0.075 * fs_impurity + 70 * mnFe * (1 - dopant / 7) + 45 * Math.max(0, (120 - o2)) / 120 + randn(17), 20, 900);
  const tf_primD50 = clamp(0.34 + 0.0016 * (peakT - 600) + 0.05 * hold + randn(0.045), 0.30, 1.20);
  const tf_carbon = clamp(0.60 * bl_carbon - 0.0009 * (peakT - 640) + randn(0.11), 0.5, 5.5); // residual carbon wt%
  const tf_BET = clamp(8.0 + 1.45 * bl_carbon - 8.2 * (tf_primD50 - 0.34) - 0.30 * hold + randn(0.75), 4, 22);
  // Classification (the yield <-> span <-> capacity lever):
  const cl_D50 = clamp(targetD50 + 0.9 * (finesCut - 0.8) - 0.03 * (20 - coarseCut) + randn(0.10), 0.6, 9);
  const cl_span = clamp(1.95 - 0.42 * (finesCut - 0.30) - 0.012 * (25 - coarseCut) - 0.00004 * (classSpd - 3000) + randn(0.045), 0.65, 2.15);
  const cl_yield = clamp(99 - 16 * (finesCut - 0.30) - 0.70 * (25 - coarseCut) - 0.0006 * (classSpd - 3000) + randn(1.2), 52, 99.5);
  const cl_tap = clamp(1.10 + 0.30 * (2.0 - cl_span) + 0.03 * (cl_D50 - 1) + randn(0.02), 0.85, 1.60);
  // Finish: magnetic foreign matter (ppb).
  const fn_FM = clamp(200 - 0.011 * gauss + 0.030 * impurity + 3.0 * millP + randn(11), 20, 260);

  /* ---- Layer 2: EOL material properties ---- */
  const eol_D50 = clamp(cl_D50 + randn(0.07), 0.6, 9);
  const eol_span = clamp(cl_span + randn(0.035), 0.6, 2.2);
  const eol_BET = clamp(0.92 * tf_BET - 1.6 * (2.0 - cl_span) + randn(0.38), 3.5, 22);   // fines removal (low span) lowers BET
  const eol_compaction = clamp(1.46 + 0.80 * cl_tap + 0.05 * (cl_D50 - 1) - 0.04 * (cl_span - 1) + randn(0.02), 2.0, 2.75);
  const eol_carbon = clamp(tf_carbon + randn(0.07), 0.5, 5.5);
  const eol_Fe2P = clamp(tf_Fe2P + randn(14), 20, 950);
  const eol_mn = clamp((mnFe / (1 + mnFe)) * 100 * (bl_homog / 99) + randn(0.45), 0, 45); // Mn fraction of TM, %
  const eol_primD50 = clamp(tf_primD50 + randn(0.028), 0.30, 1.25);

  /* ---- Layer 3: battery outcomes ---- */
  // Reversible capacity (0.1C, mAh/g): impurity & carbon dilute; very high BET loses surface;
  //   over-classified coarse D50 (>~3.2 um) drops accessible delithiation capacity.
  const bat_capacity = clamp(160 - 0.010 * eol_Fe2P - 1.0 * eol_carbon - 0.18 * Math.max(0, eol_BET - 13) - 0.05 * eol_mn - 0.6 * Math.max(0, eol_D50 - 3.2) + randn(0.9), 140, 168);
  // First-cycle efficiency (%): lower surface (BET) and cleaner phase -> higher ICE.
  const bat_ice = clamp(97.5 - 0.32 * eol_BET - 0.004 * eol_Fe2P - 0.30 * eol_carbon + randn(0.4), 88, 97.8);
  // Rate retention at 2C (%): small primaries + surface + carbon help; coarse D50 hurts.
  const bat_rate = clamp(78 + 0.9 * eol_BET + 1.3 * eol_carbon - 2.2 * eol_primD50 - 1.6 * Math.max(0, eol_D50 - 3) + randn(0.8), 78, 95);
  // Energy density (Wh/kg, gravimetric index): Mn plateau lifts voltage; compaction adds; carbon dilutes.
  const bat_energy = clamp(528 + 2.6 * eol_mn + 32 * (eol_compaction - 2.40) - 0.8 * eol_carbon + randn(4), 505, 660);
  // Cycle life to 80% (cycles): Fe2P & Mn dissolution & surface fade; dopant + compaction help.
  const bat_cyclelife = clamp(5200 - 3.0 * eol_Fe2P - 38 * eol_mn - 60 * Math.max(0, eol_BET - 13) + 220 * dopant + 300 * (eol_compaction - 2.3) + randn(120), 800, 6500);

  return {
    // layer 1
    fs_impurity, bl_homog, bl_carbon, tf_phase, tf_Fe2P, tf_primD50, tf_carbon, tf_BET,
    cl_D50, cl_span, cl_yield, cl_tap, fn_FM,
    // layer 2
    eol_D50, eol_span, eol_BET, eol_compaction, eol_carbon, eol_Fe2P, eol_mn, eol_primD50,
    // layer 3
    bat_capacity, bat_ice, bat_rate, bat_energy, bat_cyclelife,
  };
}

const rawY = {};
const SIM = [];
for (let k = 0; k < N; k++) { const r = physics(k); SIM.push(r); }
for (const key of Object.keys(SIM[0])) rawY[key] = SIM.map(r => round(r[key], 4));

/* ============================ model specs (the DAG) ============================ */
// ycol   : the column key other models reference this producer by (inline/eol).
// factors: columns feeding the regression (setpoint keys, inline ycols, or eol colkeys).
const INLINE = [
  { name: "fs_impurity", response: "Available impurity", ycol: "Feedstock|Impurity", unit: "ppm", factors: ["rm:Impurity Load (ppm)", "rm:Feedstock Purity (%)"] },
  { name: "bl_homog", response: "Mn/Fe homogeneity", ycol: "Blend|Homogeneity", unit: "%", factors: ["bl:Mn/Fe Ratio", "bl:Dopant Level (mol%)", "tf:Throughput (kg/h)"] },
  { name: "bl_carbon", response: "Carbon loading", ycol: "Blend|CarbonLoad", unit: "%", factors: ["bl:Carbon Ratio (%)"] },
  { name: "tf_phase", response: "Phase purity", ycol: "Fusion|Phase", unit: "%", factors: ["tf:Peak Temp (°C)", "Feedstock|Impurity", "bl:Mn/Fe Ratio", "bl:Dopant Level (mol%)"] },
  { name: "tf_Fe2P", response: "Fe₂P impurity", ycol: "Fusion|Fe2P", unit: "ppm", factors: ["tf:Peak Temp (°C)", "tf:Atmosphere O₂ (ppm)", "Feedstock|Impurity", "bl:Mn/Fe Ratio"] },
  { name: "tf_primD50", response: "Primary D50", ycol: "Fusion|PrimD50", unit: "µm", factors: ["tf:Peak Temp (°C)", "tf:Hold Time (h)"] },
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
  { name: "eol_BET", col: "BET (m²/g)", unit: "m²/g", factors: ["Fusion|BET", "Class|Span"] },
  { name: "eol_compaction", col: "Compaction (g/cm³)", unit: "g/cm³", factors: ["Class|Tap", "Class|D50", "Class|Span"] },
  { name: "eol_carbon", col: "Carbon (wt%)", unit: "wt%", factors: ["Fusion|Carbon"] },
  { name: "eol_Fe2P", col: "Fe₂P (ppm)", unit: "ppm", factors: ["Fusion|Fe2P"] },
  { name: "eol_mn", col: "Mn frac (%)", unit: "%", factors: ["bl:Mn/Fe Ratio", "Blend|Homogeneity"] },
  { name: "eol_primD50", col: "Prim D50 (µm)", unit: "µm", factors: ["Fusion|PrimD50"] },
];
const BAT = [
  { name: "bat_capacity", response: "Reversible capacity", unit: "mAh/g", factors: ["Fe₂P (ppm)", "Carbon (wt%)", "BET (m²/g)", "Mn frac (%)", "D50 (µm)"] },
  { name: "bat_ice", response: "First-cycle efficiency", unit: "%", factors: ["BET (m²/g)", "Fe₂P (ppm)", "Carbon (wt%)"] },
  { name: "bat_rate", response: "Rate retention 2C", unit: "%", factors: ["BET (m²/g)", "Carbon (wt%)", "Prim D50 (µm)", "D50 (µm)"] },
  { name: "bat_energy", response: "Energy density", unit: "Wh/kg", factors: ["Mn frac (%)", "Compaction (g/cm³)", "Carbon (wt%)"] },
  { name: "bat_cyclelife", response: "Cycle life (80%)", unit: "cyc", factors: ["Fe₂P (ppm)", "Mn frac (%)", "BET (m²/g)", "Compaction (g/cm³)", "bl:Dopant Level (mol%)"] },
];

const inline_of = {}; INLINE.forEach(m => (inline_of[m.ycol] = m.name));
const eol_of = {}; EOL.forEach(m => (eol_of[m.col] = m.name));
const PRODUCER = Object.assign({}, inline_of, eol_of);
const FACSET = new Set(FACSPEC);

// resolve a factor column to its observed per-lot value (mirrors the engine).
function lotVal(col, k) {
  if (rawX[col] !== undefined) return rawX[col][k];
  const p = PRODUCER[col];
  if (p !== undefined && rawY[p] !== undefined) return rawY[p][k];
  return NaN;
}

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
function fitOLS(name, factors, y) {
  const n = y.length, p = factors.length + 1;
  const X = [];
  for (let k = 0; k < n; k++) X.push([1, ...factors.map(c => lotVal(c, k))]);
  // XtX (+ tiny ridge for numerical stability), Xty
  const XtX = Array.from({ length: p }, () => Array(p).fill(0));
  const Xty = Array(p).fill(0);
  for (let k = 0; k < n; k++) {
    for (let a = 0; a < p; a++) {
      Xty[a] += X[k][a] * y[k];
      for (let b = 0; b < p; b++) XtX[a][b] += X[k][a] * X[k][b];
    }
  }
  for (let a = 0; a < p; a++) XtX[a][a] += 1e-6;
  const XtXinv = matInv(XtX);
  const coef = Array(p).fill(0);
  for (let a = 0; a < p; a++) for (let b = 0; b < p; b++) coef[a] += XtXinv[a][b] * Xty[b];
  // stats
  let sse = 0, sst = 0; const ybar = y.reduce((s, v) => s + v, 0) / n;
  const pred = k => { let v = coef[0]; for (let i = 0; i < factors.length; i++) v += coef[i + 1] * X[k][i + 1]; return v; };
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
  const fit = fitOLS(spec.name, spec.factors, y);
  models[spec.name] = Object.assign(
    { name: spec.name, response: spec.response || spec.col, unit: spec.unit, layer, factors: spec.factors },
    extra, fit
  );
}
INLINE.forEach(m => addModel(m, 1, { ycol: m.ycol, maps_to: m.ycol }));
EOL.forEach(m => addModel({ name: m.name, response: m.col, unit: m.unit, factors: m.factors }, 2, { ycol: m.col, maps_to: m.col }));
BAT.forEach(m => addModel(m, 3, {}));

/* ============================ control limits (tight-window story) ============================ */
// target/LSL/USL reflect a demanding customer spec; Cpk computed from lot scatter.
const LIMIT_DEFS = {
  "cl_span":        { target: 1.30, LSL: 0.90, USL: 1.70, dir: "lower" },
  "cl_yield":       { target: 90,   LSL: 82,   USL: 100,  dir: "higher" },
  "tf_Fe2P":        { target: 150,  LSL: 0,    USL: 350,  dir: "lower" },
  "eol_compaction": { target: 2.50, LSL: 2.35, USL: 2.75, dir: "higher" },
  "bat_capacity":   { target: 156,  LSL: 152,  USL: 165,  dir: "higher" },
  "bat_ice":        { target: 94,   LSL: 92,   USL: 98,   dir: "higher" },
  "bat_cyclelife":  { target: 4000, LSL: 3000, USL: 7000, dir: "higher" },
};
const limits = {};
for (const [name, d] of Object.entries(LIMIT_DEFS)) {
  const y = rawY[name]; if (!y) continue;
  const mean = y.reduce((s, v) => s + v, 0) / y.length;
  const sd = Math.sqrt(y.reduce((s, v) => s + (v - mean) ** 2, 0) / (y.length - 1));
  const cpu = (d.USL - mean) / (3 * sd), cpl = (mean - d.LSL) / (3 * sd);
  const cpk = round(Math.min(cpu, cpl), 2), cp = round((d.USL - d.LSL) / (6 * sd), 2);
  const outOfSpec = y.filter(v => v < d.LSL || v > d.USL).length;
  limits[name] = Object.assign({}, d, { mean: round(mean, 3), sd: round(sd, 4), Cp: cp, Cpk: cpk, outOfSpec, n: y.length });
}

/* ============================ assemble + emit ============================ */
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
 * Data-sheet headers, model keys AND dependsOn references. Re-uploading the downloaded
 * template reproduces this exact cathode sheet (same 49 lots + same DAG).                */
const INLINE_STAGE = { fs_impurity: "Feedstock", bl_homog: "Blend", bl_carbon: "Blend", tf_phase: "Thermo-Fusion", tf_Fe2P: "Thermo-Fusion", tf_primD50: "Thermo-Fusion", tf_carbon: "Thermo-Fusion", tf_BET: "Thermo-Fusion", cl_D50: "Classification", cl_span: "Classification", cl_yield: "Classification", cl_tap: "Classification", fn_FM: "Finish" };
const EOL_GROUP = { eol_D50: "PSD", eol_span: "PSD", eol_primD50: "PSD", eol_BET: "BET", eol_compaction: "Density", eol_carbon: "Carbon", eol_Fe2P: "Purity", eol_mn: "Mn" };
const ycolToResp = {}; INLINE.forEach(m => (ycolToResp[m.ycol] = m.response));
const remapRef = ref => (FAC[ref] ? FAC[ref].label : (ycolToResp[ref] || ref)); // param key→label, inline ycol→response, eol col→itself
const schema = [];
FACSPEC.forEach(c => schema.push({ column: FAC[c].label, role: "Parameter", stage: FAC[c].group, unit: FAC[c].unit, dec: FAC[c].dec, min: FAC[c].min, max: FAC[c].max }));
INLINE.forEach(m => schema.push({ column: m.response, role: "Response", layer: 1, stage: INLINE_STAGE[m.name], unit: m.unit, dependsOn: m.factors.map(remapRef) }));
EOL.forEach(m => schema.push({ column: m.col, role: "Response", layer: 2, group: EOL_GROUP[m.name], unit: m.unit, dependsOn: m.factors.map(remapRef) }));
BAT.forEach(m => schema.push({ column: m.response, role: "Response", layer: 3, stage: "Battery", unit: m.unit, dependsOn: m.factors.map(remapRef) }));

const colValue = {};
FACSPEC.forEach(c => (colValue[FAC[c].label] = rawX[c]));
[...INLINE, ...BAT].forEach(m => (colValue[m.response] = rawY[m.name]));
EOL.forEach(m => (colValue[m.col] = rawY[m.name]));
const exRows = [];
for (let k = 0; k < N; k++) { const r = { Grade: rawG[k] }; for (const col of Object.keys(colValue)) r[col] = colValue[col][k]; exRows.push(r); }

const modelToCol = {}; INLINE.forEach(m => (modelToCol[m.name] = m.response)); EOL.forEach(m => (modelToCol[m.name] = m.col)); BAT.forEach(m => (modelToCol[m.name] = m.response));
const limitsByCol = {};
for (const [name, d] of Object.entries(LIMIT_DEFS)) { const col = modelToCol[name] || name; limitsByCol[col] = { target: d.target, LSL: d.LSL, USL: d.USL }; }

const example = { meta: { ...B.meta, source: "cathode_example.json" }, schema, rows: exRows, limits: limitsByCol, grades: GRADES, gradeMeta, gradeColors: GRADE_COLORS };
writeFileSync(join(REPO, "public", "cathode_example.json"), JSON.stringify(example));
console.log("✓ wrote public/cathode_example.json  (" + schema.length + " columns, " + exRows.length + " rows)");

/* ============================ console summary ============================ */
const line = (a, b) => console.log("  " + a.padEnd(26) + b);
console.log("\n✓ wrote public/profiler_data_cathode.js  (" + (out.length / 1024).toFixed(1) + " KB, " + N + " lots)\n");
console.log("R² by model:");
for (const layer of [1, 2, 3]) {
  console.log("  — layer " + layer + " —");
  Object.values(models).filter(m => m.layer === layer).forEach(m => line(m.name, "R²=" + m.r2.toFixed(2) + "  RMSE=" + m.RMSE + " " + m.unit + "  n_fac=" + m.factors.length));
}
console.log("\nControl limits (Cpk<1.33 = not yet in tight control):");
for (const [name, l] of Object.entries(limits)) line(name, "mean=" + l.mean + "  Cpk=" + l.Cpk + "  out-of-spec=" + l.outOfSpec + "/" + l.n);
// quick invariants
const cap = rawY["bat_capacity"], en = rawY["bat_energy"];
console.log("\nInvariants:");
line("max capacity (<170)", Math.max(...cap).toFixed(1) + " mAh/g");
line("energy LFP vs LMFP", (() => {
  const lfp = [], lmfp = [];
  rawG.forEach((g, k) => (PRESETS[g].chem === "LFP" ? lfp : lmfp).push(en[k]));
  const a = lfp.reduce((s, v) => s + v, 0) / lfp.length, b = lmfp.reduce((s, v) => s + v, 0) / lmfp.length;
  return "LFP " + a.toFixed(0) + " → LMFP " + b.toFixed(0) + " Wh/kg (+" + (((b - a) / a) * 100).toFixed(1) + "%)";
})());
console.log("");
