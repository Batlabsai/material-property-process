/**
 * data_cathode.ts — DROP-IN cathode dataset (LFP / LMFP, pCAM-free thermo-fusion).
 * ---------------------------------------------------------------------------
 * Parallel to src/data.ts (which stays graphite-anode). Nothing here is wired
 * into the running app yet — swapping the imports in MaterialSpecs.tsx /
 * PlantCanvas.tsx is the later "build" step. The company this is modelled on is
 * intentionally NOT named; grades use a neutral house prefix (MI-…).
 *
 * The process is a lower-purity-tolerant THERMO-FUSION line:
 *   Feedstock -> Blend(+C/dopant) -> Thermo-Fusion -> Classification -> Finish -> Pack
 * Classification is the yield lever: a tight PSD span lifts performance but costs
 * yield and shifts delithiation capacity when fines are removed.
 *
 * FIELD MAPPING to the existing anode MaterialSpec / MaterialSpecs.tsx UI:
 *   reused as-is : id, name, type(enum), description, d50, tapDensity, ssa,
 *                  capacity, ice, cycleLife, decayCurve
 *   dropped      : d002 (graphite interlayer spacing — N/A for olivine cathode)
 *   NEW columns  : primaryD50, compaction, carbon, avgVoltage, energyDensity,
 *                  mnFe, dopant, moisture, magneticFM
 * (When wiring the dashboard, add the NEW columns to MaterialSpecs.tsx and swap
 *  the `type` badge set to LFP / LMFP.)
 */

import { ProcessNode, MetrologyNode, CanvasNode, CanvasEquipment } from "./types";

/* =========================================================================
 * 1. MATERIAL SPECIFICATIONS
 * =======================================================================*/
export interface CathodeMaterialSpec {
  id: string;
  name: string;
  type: "LFP" | "LMFP";
  description: string;
  primaryD50: number;    // µm  — primary crystallite size
  d50: number;           // µm  — secondary/agglomerate D50 (maps to MaterialSpec.d50)
  tapDensity: number;    // g/cm³
  compaction: number;    // g/cm³ — pressed electrode (press) density
  ssa: number;           // m²/g — BET specific surface area
  carbon: number;        // wt%  — residual carbon coating
  capacity: number;      // mAh/g — reversible (delithiation) capacity @ 0.1C
  ice: number;           // %    — initial coulombic efficiency
  avgVoltage: number;    // V    — average discharge voltage
  energyDensity: number; // Wh/kg — cell-level gravimetric
  volumetricEnergy: number; // Wh/L — cell-level volumetric (≈ energyDensity × compaction)
  mnFe: number;          // Mn/(Mn+Fe) fraction, 0..1 (0 for LFP)
  dopant: string;        // dopant / coating descriptor
  cycleLife: number;     // cycles to 80% SOH (1C, 25°C unless noted)
  moisture: number;      // ppm  — residual moisture (target <300)
  magneticFM: number;    // ppb  — magnetic foreign matter (target ≤80–150)
  decayCurve: { cycle: number; capacity: number }[];
}

// Exponential SOH decay to ~80% at cycleLife (mirrors data.ts generateDecayCurve).
function decay(maxCycle: number, rate: number) {
  const data: { cycle: number; capacity: number }[] = [];
  const steps = 10;
  for (let i = 0; i <= steps; i++) {
    const cycle = Math.round((maxCycle / steps) * i);
    const factor = i / steps;
    const capacity = Math.round((100 - 20 * Math.pow(factor, rate)) * 10) / 10;
    data.push({ cycle, capacity });
  }
  return data;
}

export const CATHODE_MATERIAL_SPECS: CathodeMaterialSpec[] = [
  {
    id: "c-lfp-std", name: "MI-LFP-Std", type: "LFP",
    description: "Baseline LFP for volume ESS/EV. Balanced compaction and rate from a carbon-coated ~1.3 µm secondary particle.",
    primaryD50: 0.50, d50: 1.3, tapDensity: 1.20, compaction: 2.42, ssa: 9.0, carbon: 1.4,
    capacity: 157, ice: 94.2, avgVoltage: 3.42, energyDensity: 170, volumetricEnergy: 362, mnFe: 0, dopant: "carbon-coated",
    cycleLife: 5000, moisture: 320, magneticFM: 90, decayCurve: decay(5000, 1.10),
  },
  {
    id: "c-lfp-hc", name: "MI-LFP-HC", type: "LFP",
    description: "4th-generation high-compaction LFP (≥2.6 g/cm³) via bimodal particle grading and a larger, denser secondary particle for volumetric energy.",
    primaryD50: 0.55, d50: 2.6, tapDensity: 1.36, compaction: 2.62, ssa: 7.0, carbon: 1.2,
    capacity: 158, ice: 94.6, avgVoltage: 3.42, energyDensity: 171, volumetricEnergy: 395, mnFe: 0, dopant: "carbon-coated, bimodal",
    cycleLife: 5500, moisture: 280, magneticFM: 70, decayCurve: decay(5500, 1.08),
  },
  {
    id: "c-lfp-hr", name: "MI-LFP-HR", type: "LFP",
    description: "High-rate (nano) LFP: sub-micron primaries and high carbon for fast charge/discharge; trades compaction and ICE for power.",
    primaryD50: 0.35, d50: 0.9, tapDensity: 1.05, compaction: 2.30, ssa: 16.0, carbon: 3.4,
    capacity: 155, ice: 92.0, avgVoltage: 3.41, energyDensity: 168, volumetricEnergy: 340, mnFe: 0, dopant: "carbon-coated (thick)",
    cycleLife: 4000, moisture: 330, magneticFM: 110, decayCurve: decay(4000, 1.22),
  },
  {
    id: "c-lfp-eco", name: "MI-LFP-Eco", type: "LFP",
    description: "Cost-optimised LFP fed from lower-purity / recycled inputs. Thermo-fusion keeps the impurity → Fe₂P penalty shallow, so performance holds despite cheaper feed.",
    primaryD50: 0.52, d50: 1.3, tapDensity: 1.18, compaction: 2.40, ssa: 9.5, carbon: 1.6,
    capacity: 154, ice: 93.4, avgVoltage: 3.42, energyDensity: 169, volumetricEnergy: 357, mnFe: 0, dopant: "carbon-coated",
    cycleLife: 4200, moisture: 340, magneticFM: 130, decayCurve: decay(4200, 1.18),
  },
  {
    id: "c-lmfp-55", name: "MI-LMFP-55", type: "LMFP",
    description: "LMFP at Mn/Fe ≈ 0.55 — Mg-doped and carbon-coated. Higher cell energy than LFP via the ~4.05 V Mn plateau, with Mg (~1.2 mol%) tuned to hold cycle life.",
    primaryD50: 0.06, d50: 1.2, tapDensity: 1.10, compaction: 2.42, ssa: 12.0, carbon: 2.6,
    capacity: 152, ice: 92.5, avgVoltage: 3.70, energyDensity: 181, volumetricEnergy: 386, mnFe: 0.355, dopant: "Mg-doped (~1.2 mol%), C-coated",
    cycleLife: 3000, moisture: 300, magneticFM: 95, decayCurve: decay(3000, 1.35),
  },
  {
    id: "c-lmfp-70", name: "MI-LMFP-70", type: "LMFP",
    description: "High-voltage LMFP at Mn/Fe ≈ 0.70 for maximum energy; smaller primaries and heavier Mg doping fight the sharper Mn-dissolution / Jahn-Teller fade.",
    primaryD50: 0.05, d50: 1.0, tapDensity: 1.08, compaction: 2.40, ssa: 13.5, carbon: 3.0,
    capacity: 150, ice: 91.8, avgVoltage: 3.74, energyDensity: 183, volumetricEnergy: 387, mnFe: 0.412, dopant: "Mg-doped (~1.5 mol%), C-coated",
    cycleLife: 2500, moisture: 300, magneticFM: 100, decayCurve: decay(2500, 1.45),
  },
  {
    id: "c-lmfp-hr", name: "MI-LMFP-HR", type: "LMFP",
    description: "Power-oriented LMFP: fine primaries with CVD carbon and Mg doping for 2C-plus operation while keeping the LMFP energy premium.",
    primaryD50: 0.05, d50: 0.9, tapDensity: 1.06, compaction: 2.32, ssa: 15.0, carbon: 3.6,
    capacity: 151, ice: 91.5, avgVoltage: 3.68, energyDensity: 180, volumetricEnergy: 368, mnFe: 0.355, dopant: "Mg-doped (~1.3 mol%), CVD-C",
    cycleLife: 3200, moisture: 310, magneticFM: 105, decayCurve: decay(3200, 1.32),
  },
];

/* =========================================================================
 * 2. PROCESS SPINE (thermo-fusion route) — mirrors data.ts SPINE_NODES
 * =======================================================================*/
export const CATHODE_SPINE_NODES: ProcessNode[] = [
  { id: "c0", kind: "material", name: "Raw feedstock", icon: "Package", x: 24, tags: 10, equip: "Gravimetric dosing", table: "RAW.FEED_INTAKE",
    know: ["Lower-purity / recycled inputs tolerated", "Impurity (Fe, metals) by ICP-OES per lot", "Li:Fe:P (+ Mn/Fe for LMFP) target"] },
  { id: "c1", kind: "process", name: "Blend & mill + carbon", icon: "Layers", x: 172, tags: 18, equip: "High-shear blender + media mill", table: "PROD.BLEND",
    know: ["C:active ratio sets residual carbon", "Mg dopant (~1–1.5 mol%) for LMFP", "Milling energy / media size set the primary-size floor", "Mn/Fe homogeneity is a milling (mixing) outcome"] },
  { id: "c2", kind: "process", name: "Thermo-fusion", icon: "Flame", x: 320, tags: 40, equip: "Thermal-fusion module (continuous)", table: "PROD.FUSION",
    know: ["Olivine window ~600–780 °C", "Carbothermal Fe³⁺→Fe²⁺ + in-situ C", "pCAM-free: no precipitation/precursor stage"] },
  { id: "c3", kind: "process", name: "Classification", icon: "Wind", x: 468, tags: 44, equip: "Jet mill + air classifier", table: "PROD.CLASSIFY",
    know: ["Narrow PSD span target", "Fines cut-point drives yield & delithiation capacity", "D10 / D50 / D90 monitored"] },
  { id: "c4", kind: "process", name: "De-iron + finish", icon: "Magnet", x: 616, tags: 16, equip: "Magnetic separators", table: "PROD.FINISH",
    know: ["Magnetic FM stripped to ppb", "Final PSD confirmation"] },
  { id: "c5", kind: "final", name: "Final product", icon: "CheckSquare", x: 764, tags: 12, equip: "Vacuum pack (dehumidified)", table: "PROD.PACK",
    know: ["Moisture <300 ppm", "Electrochemical release (cap / ICE / rate / cycle)", "Retention sample archived"] },
];

/* =========================================================================
 * 3. METROLOGY / LIMS — mirrors data.ts METROLOGY_NODES
 * =======================================================================*/
export const CATHODE_METROLOGY_NODES: MetrologyNode[] = [
  { id: "mc1", name: "Feedstock QC", midx: 120, instr: "ICP-OES + Karl Fischer", table: "LIMS.FEED_QC",
    resp: ["Metal impurities (ICP)", "Moisture (KF)", "Li:Fe:P assay"] },
  { id: "mc2", name: "Fusion QC", midx: 360, instr: "XRD + SEM + BET / TGA", table: "LIMS.FUSION_QC",
    resp: ["XRD phase purity / Fe₂P", "Primary D50 (SEM)", "Mn/Fe homogeneity (EDS)", "BET SSA", "Carbon wt% (TGA / Raman)"] },
  { id: "mc3", name: "Classification QC", midx: 510, instr: "Laser PSD + tap bench", table: "LIMS.CLASS_QC",
    resp: ["PSD D10 / D50 / D90", "Span", "Yield", "Tap density"] },
  { id: "mc4", name: "Release QC", midx: 700, instr: "Coin-cell cycler + EIS/GITT", table: "LIMS.RELEASE_QC",
    resp: ["Reversible capacity (0.1C)", "ICE", "Rate (2C)", "Cycle life", "Compaction density", "Magnetic FM (ppb)"] },
];

/* =========================================================================
 * 4. CANVAS NODES (enriched) — mirrors data.ts INITIAL_CANVAS_NODES
 * =======================================================================*/
function eq(name: string, source = "", table = "", tags = 0): CanvasEquipment {
  return { name, source, table, tags, connected: !!table, cs: 0, src: "" };
}

export const CATHODE_CANVAS_NODES: { [id: string]: CanvasNode } = {
  c0: { id: "c0", role: "material", name: "Raw feedstock", icon: "Package", desc: "Fe / Mn / Li / P feedstocks — lower-purity & recycled inputs tolerated",
    equip: [eq("Gravimetric dosing", "snowflake", "RAW.FEED_INTAKE", 10)], analytics: ["ICP-OES", "Karl Fischer"], know: ["COA per lot", "Impurity budget"] },
  c1: { id: "c1", role: "process", name: "Blend & mill + carbon", icon: "Layers", desc: "Solids blended with carbon source and (for LMFP) Mg dopant, then milled — milling energy and media size set the primary-particle floor",
    equip: [eq("High-shear dry blender", "snowflake", "PROD.BLEND", 18), eq("Media mill", "snowflake", "PROD.MILL", 10)], analytics: [], know: ["C:active ratio", "Milling energy / media size", "Mn/Fe homogeneity (milling outcome)"] },
  c2: { id: "c2", role: "process", name: "Thermo-fusion", icon: "Flame", desc: "Direct solid-state fusion to olivine — skips the pCAM stage",
    equip: [eq("Thermal-fusion module", "snowflake", "PROD.FUSION", 40)], analytics: [], know: ["Olivine window ~600–780 °C", "Impurity tolerance is the moat"] },
  c3: { id: "c3", role: "process", name: "Classification", icon: "Wind", desc: "Milled and air-classified to a tight PSD span",
    equip: [eq("Jet mill + air classifier", "snowflake", "PROD.CLASSIFY", 44)], analytics: [], know: ["Fines cut ↔ yield ↔ capacity tradeoff"] },
  c4: { id: "c4", role: "process", name: "De-iron + finish", icon: "Magnet", desc: "Magnetic foreign matter removed to ppb levels",
    equip: [eq("Magnetic separators", "snowflake", "PROD.FINISH", 16)], analytics: [], know: ["FM ≤ 80–150 ppb"] },
  c5: { id: "c5", role: "release", name: "Final product", icon: "CheckSquare", desc: "Finished cathode powder release testing — gate before the cell line",
    equip: [eq("Release lab", "lims", "LIMS.RELEASE_QC", 12)], analytics: ["Capacity", "ICE", "XRD", "PSD"], know: ["Release disposition SOP"] },
  cellmfg: { id: "cellmfg", role: "process", name: "Cell manufacturing", icon: "Layers", desc: "Released cathode built into test cells",
    equip: [eq("Cell assembly line", "snowflake", "CELL.MFG_01", 16)], analytics: [], know: ["Electrode loading / formulation"] },
  cell: { id: "cell", role: "outcome", name: "Cell performance", icon: "Activity", desc: "Finished-cell outcomes everything upstream drives",
    equip: [eq("Battery cyclers", "historian", "CELL.PERF_TESTS", 12)], analytics: ["Cycle life", "Energy density", "Rate"], know: ["Links cathode quality to cell outcomes"] },
  mc1: { id: "mc1", role: "metrology", name: "Feedstock QC", icon: "Microscope", desc: "Impurity & moisture on incoming feed", anchorId: "c0",
    equip: [eq("ICP-OES + KF", "lims", "LIMS.FEED_QC", 4)], analytics: ["Metal impurities", "Moisture"], know: [] },
  mc2: { id: "mc2", role: "metrology", name: "Fusion QC", icon: "Microscope", desc: "Phase, size, purity of the fused olivine", anchorId: "c2",
    equip: [eq("XRD diffractometer", "lims", "LIMS.FUSION_QC", 9), eq("SEM", "", ""), eq("BET / TGA bench", "lims", "LIMS.FUSION_QC", 5)], analytics: ["XRD phase / Fe₂P", "Primary D50 (SEM)", "BET SSA", "Carbon (TGA)"], know: [] },
  mc3: { id: "mc3", role: "metrology", name: "Classification QC", icon: "Microscope", desc: "PSD, span and yield after classification", anchorId: "c3",
    equip: [eq("Laser PSD + tap bench", "lims", "LIMS.CLASS_QC", 6)], analytics: ["PSD D10/D50/D90", "Span", "Yield", "Tap density"], know: [] },
  mc4: { id: "mc4", role: "metrology", name: "Release QC", icon: "Microscope", desc: "Electrochemical release testing", anchorId: "c5",
    equip: [eq("Coin-cell cycler + EIS", "lims", "LIMS.RELEASE_QC", 8)], analytics: ["0.1C capacity", "ICE", "2C rate", "Cycle life", "Compaction"], know: [] },
};

export const CATHODE_CANVAS_SPINE: string[] = ["c0", "c1", "c2", "c3", "c4", "c5", "cellmfg", "cell"];
export const CATHODE_CANVAS_QCS: string[] = ["mc1", "mc2", "mc3", "mc4"];

/* =========================================================================
 * 5. VOLTAGE PROFILES — discharge V vs state-of-charge + dQ/dV peaks
 *    LFP: single flat plateau ~3.42 V (Fe²⁺/³⁺).
 *    LMFP: dual plateau — Mn²⁺/³⁺ ~4.05 V (upper SOC) + Fe²⁺/³⁺ ~3.5 V (lower SOC);
 *          the Mn-plateau capacity share scales with Mn/Fe.
 *    Plateau flatness tightens with smaller primaries + carbon coating (less
 *    polarization) — i.e. the same particle levers the profiler models.
 * =======================================================================*/
export interface VoltageProfile {
  id: string;
  chem: "LFP" | "LMFP";
  label: string;
  avgVoltage: number;
  mnFe: number;
  curve: { soc: number; voltage: number }[]; // discharge, SOC 100 → 0
  dqdvPeaks: { voltage: number; couple: string }[];
}

export const CATHODE_VOLTAGE_PROFILES: VoltageProfile[] = [
  {
    id: "lfp", chem: "LFP", label: "LFP · flat 3.42 V plateau", avgVoltage: 3.42, mnFe: 0,
    curve: [
      { soc: 100, voltage: 3.48 }, { soc: 95, voltage: 3.44 }, { soc: 90, voltage: 3.425 }, { soc: 80, voltage: 3.418 },
      { soc: 70, voltage: 3.412 }, { soc: 60, voltage: 3.408 }, { soc: 50, voltage: 3.404 }, { soc: 40, voltage: 3.400 },
      { soc: 30, voltage: 3.396 }, { soc: 20, voltage: 3.390 }, { soc: 15, voltage: 3.380 }, { soc: 10, voltage: 3.350 },
      { soc: 5, voltage: 3.250 }, { soc: 2, voltage: 3.050 }, { soc: 0, voltage: 2.500 },
    ],
    dqdvPeaks: [{ voltage: 3.42, couple: "Fe²⁺/³⁺" }],
  },
  {
    id: "lmfp-55", chem: "LMFP", label: "LMFP · Mn/Fe 0.55 — dual plateau", avgVoltage: 3.70, mnFe: 0.355,
    curve: [
      { soc: 100, voltage: 4.10 }, { soc: 95, voltage: 4.075 }, { soc: 90, voltage: 4.06 }, { soc: 80, voltage: 4.04 },
      { soc: 70, voltage: 4.015 }, { soc: 64, voltage: 3.98 }, { soc: 60, voltage: 3.80 }, { soc: 56, voltage: 3.56 },
      { soc: 50, voltage: 3.50 }, { soc: 40, voltage: 3.48 }, { soc: 30, voltage: 3.46 }, { soc: 20, voltage: 3.44 },
      { soc: 15, voltage: 3.41 }, { soc: 10, voltage: 3.36 }, { soc: 5, voltage: 3.20 }, { soc: 0, voltage: 2.50 },
    ],
    dqdvPeaks: [{ voltage: 4.05, couple: "Mn²⁺/³⁺" }, { voltage: 3.50, couple: "Fe²⁺/³⁺" }],
  },
  {
    id: "lmfp-70", chem: "LMFP", label: "LMFP · Mn/Fe 0.70 — high-voltage", avgVoltage: 3.74, mnFe: 0.412,
    curve: [
      { soc: 100, voltage: 4.12 }, { soc: 95, voltage: 4.10 }, { soc: 90, voltage: 4.08 }, { soc: 80, voltage: 4.055 },
      { soc: 70, voltage: 4.03 }, { soc: 62, voltage: 3.99 }, { soc: 58, voltage: 3.75 }, { soc: 54, voltage: 3.55 },
      { soc: 50, voltage: 3.50 }, { soc: 40, voltage: 3.48 }, { soc: 30, voltage: 3.46 }, { soc: 20, voltage: 3.43 },
      { soc: 15, voltage: 3.40 }, { soc: 10, voltage: 3.35 }, { soc: 5, voltage: 3.18 }, { soc: 0, voltage: 2.50 },
    ],
    dqdvPeaks: [{ voltage: 4.07, couple: "Mn²⁺/³⁺" }, { voltage: 3.50, couple: "Fe²⁺/³⁺" }],
  },
];
