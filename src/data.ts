import { ProcessNode, MetrologyNode, MaterialSpec } from "./types";

export const COLORS = {
  process: ["#E1F5EE", "#0F6E56"],
  metrology: ["#EEEDFE", "#3C3489"],
  material: ["#FAEEDA", "#854F0B"],
  final: ["#EAF3DE", "#3B6D11"]
};

export const SPINE_NODES: ProcessNode[] = [
  {
    id: "p0",
    kind: "material",
    name: "Raw feedstock",
    icon: "Package",
    x: 24,
    tags: 8,
    equip: "Coke intake",
    table: "RAW.COKE_INTAKE",
    know: ["COA per lot verification", "Spec Sulfur S < 0.5% required", "Moisture verification < 0.2%"]
  },
  {
    id: "p1",
    kind: "process",
    name: "Crushing",
    icon: "Hammer",
    x: 172,
    tags: 22,
    equip: "Jaw + roll crusher",
    table: "PROD.CRUSH_01",
    know: ["SOP-crush-01", "Gap setting verification every shift", "Dust extraction unit pressure check"]
  },
  {
    id: "p2",
    kind: "process",
    name: "Impact milling",
    icon: "Wind",
    x: 320,
    tags: 34,
    equip: "Impact mill (ACM)",
    table: "PROD.MILL_01",
    know: ["Classifier speed controls fines", "Target D50 range: 14.5 - 19.0 µm", "Air flow volume optimization SOP"]
  },
  {
    id: "p3",
    kind: "process",
    name: "Shaping",
    icon: "RotateCw",
    x: 468,
    tags: 41,
    equip: "Spheroidization mill",
    table: "PROD.SHAPE_01",
    know: ["Target D50 10–20µm", "Yield vs fines ratio balance", "Rotor tip speed limits vs wear"]
  },
  {
    id: "p4",
    kind: "process",
    name: "Calcination",
    icon: "Flame",
    x: 616,
    tags: 19,
    equip: "Rotary calciner",
    table: "PROD.CALC_01",
    know: ["Temp-profile SOP", "Heating rate 5°C/min to 1100°C", "Inert gas purge nitrogen flows"]
  },
  {
    id: "p5",
    kind: "process",
    name: "Graphitization",
    icon: "Zap",
    x: 764,
    tags: 28,
    equip: "Acheson / LWG furnace",
    table: "PROD.GRAPH_01",
    know: ["d002 targeting < 0.3360 nm", "Graphitization vs peak temp (up to 3000°C)", "Power input integration profile"]
  },
  {
    id: "p6",
    kind: "final",
    name: "Final product",
    icon: "CheckSquare",
    x: 912,
    tags: 12,
    equip: "Blend + pack",
    table: "PROD.PACK_01",
    know: ["Metal contamination screening (100ppb limit)", "Sealed packaging with N2 backfill", "Retention sample archived"]
  }
];

export const METROLOGY_NODES: MetrologyNode[] = [
  {
    id: "m1",
    name: "PSD check",
    midx: 307,
    instr: "Laser PSD analyzer",
    table: "LIMS.PSD_CRUSH",
    resp: ["PSD D50", "PSD D10 / D90"]
  },
  {
    id: "m2",
    name: "Mill PSD",
    midx: 455,
    instr: "Laser PSD analyzer",
    table: "LIMS.PSD_MILL",
    resp: ["PSD D50", "PSD D90"]
  },
  {
    id: "m3",
    name: "Shaping QC",
    midx: 603,
    instr: "SEM + PSD / tap / BET",
    table: "LIMS.SHAPE_QC",
    resp: ["Morphology (SEM)", "PSD D50", "Tap density", "SSA (BET)"]
  },
  {
    id: "m4",
    name: "Calcination QC",
    midx: 751,
    instr: "Tap / PSD / BET bench",
    table: "LIMS.CALC_QC",
    resp: ["Tap density", "PSD D50", "SSA (BET)"]
  },
  {
    id: "m5",
    name: "Graphite QC",
    midx: 899,
    instr: "XRD + benches",
    table: "LIMS.GRAPH_QC",
    resp: ["XRD Lc / La", "d002 spacing", "PSD D50", "SSA (BET)", "Weight loss (DTA)", "Physisorption"]
  }
];

// Dynamically generate reasonable cycle life decay curves down to ~75% capacity retention
function generateDecayCurve(maxCycle: number, rate: number) {
  const data = [];
  const steps = 10;
  for (let i = 0; i <= steps; i++) {
    const cycle = Math.round((maxCycle / steps) * i);
    // Exponential decay model with a slight curve
    // Cap retention starts at 100%, and reaches ~80% at maxCycle
    const factor = i / steps;
    // quadratic curve starting at 100%, curving down to 80% (or slightly less, e.g. 78% at 1.1x cycle limit)
    const capacity = Math.round((100 - (20 * Math.pow(factor, rate))) * 10) / 10;
    data.push({ cycle, capacity });
  }
  return data;
}

export const INITIAL_MATERIAL_SPECS: MaterialSpec[] = [
  {
    id: "g1",
    name: "GIPL-Syn-15",
    type: "Synthetic",
    description: "High-Power Synthetic Graphite with optimized sizing for fast charge/discharge capabilities and balanced tap density.",
    d50: 15.2,
    tapDensity: 1.05,
    ssa: 2.2,
    capacity: 355,
    ice: 94.2,
    d002: 0.3356,
    cycleLife: 3500,
    decayCurve: generateDecayCurve(3500, 1.2)
  },
  {
    id: "g2",
    name: "GIPL-Syn-18",
    type: "Synthetic",
    description: "Premium High-Energy Synthetic Graphite designed for high capacity retention, extreme heat treatment for lowest d002, and high tap density.",
    d50: 18.5,
    tapDensity: 1.10,
    ssa: 1.5,
    capacity: 362,
    ice: 93.8,
    d002: 0.3355,
    cycleLife: 4500,
    decayCurve: generateDecayCurve(4500, 1.15)
  },
  {
    id: "g3",
    name: "GIPL-Nat-16",
    type: "Natural",
    description: "Spherical Natural Graphite, cost-effective high-capacity anode material with highly-engineered spherical particle morphology.",
    d50: 16.0,
    tapDensity: 0.98,
    ssa: 3.1,
    capacity: 365,
    ice: 92.5,
    d002: 0.3354,
    cycleLife: 2500,
    decayCurve: generateDecayCurve(2500, 1.3)
  },
  {
    id: "g4",
    name: "GIPL-Composite-5S",
    type: "Composite",
    description: "Silicon-Graphite Composite active material containing 5wt% Silicon for ultra-high capacity applications, balanced with cycle stabilizers.",
    d50: 15.5,
    tapDensity: 1.12,
    ssa: 2.8,
    capacity: 420,
    ice: 90.5,
    d002: 0.3358,
    cycleLife: 1500,
    decayCurve: generateDecayCurve(1500, 1.5)
  }
];

import { CanvasNode, CanvasEquipment } from "./types";

export function createEquipment(name: string, source = "", table = "", tags = 0): CanvasEquipment {
  return {
    name,
    source,
    table,
    tags,
    connected: !!table,
    cs: 0,
    src: ""
  };
}

export const INITIAL_CANVAS_NODES: { [id: string]: CanvasNode } = {
  p0: {
    id: "p0",
    role: "material",
    name: "Raw graphite",
    icon: "Package",
    desc: "Incoming raw graphite feedstock",
    equip: [createEquipment("Graphite intake", "snowflake", "RAW.GRAPHITE_INTAKE", 8)],
    analytics: [],
    know: ["COA per lot", "Ash / impurity spec"]
  },
  p1: {
    id: "p1",
    role: "process",
    name: "Crushing",
    icon: "Hammer",
    desc: "Raw graphite broken down to coarse particles",
    equip: [createEquipment("Jaw + roll crusher", "snowflake", "PROD.CRUSH_01", 22)],
    analytics: [],
    know: ["SOP-crush-01"]
  },
  p2: {
    id: "p2",
    role: "process",
    name: "Impact milling",
    icon: "Wind",
    desc: "Size reduction to ~10-20 um",
    equip: [createEquipment("Impact mill (ACM)", "snowflake", "PROD.MILL_01", 34)],
    analytics: [],
    know: ["Classifier speed sets fines"]
  },
  p3: {
    id: "p3",
    role: "process",
    name: "Shaping",
    icon: "RotateCw",
    desc: "Particles rounded into 'potato' morphology",
    equip: [createEquipment("Spheroidization mill", "snowflake", "PROD.SHAPE_01", 41)],
    analytics: [],
    know: ["Target D50 10-20um", "Yield vs fines tradeoff"]
  },
  p4: {
    id: "p4",
    role: "process",
    name: "Carbonization",
    icon: "Flame",
    desc: "Pitch / coating carbonized onto particle surface",
    equip: [createEquipment("Carbonization furnace", "snowflake", "PROD.CARB_01", 19)],
    analytics: [],
    know: ["Coating weight vs temperature"]
  },
  p5: {
    id: "p5",
    role: "process",
    name: "Graphitization",
    icon: "Zap",
    desc: "High-temp crystalline ordering of the carbon",
    equip: [createEquipment("Acheson / LWG furnace", "snowflake", "PROD.GRAPH_01", 28)],
    analytics: [],
    know: ["d002 / Lc track degree of graphitization"]
  },
  rel: {
    id: "rel",
    role: "release",
    name: "Final product",
    icon: "CheckSquare",
    desc: "Finished active anode powder release testing - gate before the cell line",
    equip: [createEquipment("Release lab", "lims", "LIMS.RELEASE_QC", 10)],
    analytics: ["PSD", "XRD", "Ash", "Impurities"],
    know: ["Release disposition SOP"]
  },
  cellmfg: {
    id: "cellmfg",
    role: "process",
    name: "Cell manufacturing",
    icon: "Layers",
    desc: "Released anode powder built into test cells",
    equip: [createEquipment("Cell assembly line", "snowflake", "CELL.MFG_01", 16)],
    analytics: [],
    know: ["Electrode loading / formulation"]
  },
  cell: {
    id: "cell",
    role: "outcome",
    name: "Cell performance",
    icon: "Activity",
    desc: "Finished-cell performance - the outcomes everything upstream drives",
    equip: [createEquipment("Battery cyclers", "historian", "CELL.PERF_TESTS", 12)],
    analytics: ["Cycle life", "Coulombic efficiency", "Lithiation capacity"],
    know: ["Links anode quality to cell outcomes"]
  },
  m1: {
    id: "m1",
    role: "metrology",
    name: "Crushing QC",
    icon: "Microscope",
    desc: "In-process check on crushed product",
    anchorId: "p1",
    equip: [createEquipment("PSD + optical microscope", "lims", "LIMS.CRUSH_QC", 5)],
    analytics: ["PSD", "Optical (microscopy)"],
    know: []
  },
  m2: {
    id: "m2",
    role: "metrology",
    name: "Impact milling QC",
    icon: "Microscope",
    desc: "In-process check on milled product",
    anchorId: "p2",
    equip: [createEquipment("PSD / tap / BET bench", "lims", "LIMS.MILL_QC", 6)],
    analytics: ["PSD", "Tap density", "BET SSA"],
    know: []
  },
  m3: {
    id: "m3",
    role: "metrology",
    name: "Shaping QC",
    icon: "Microscope",
    desc: "In-process check on shaped particles",
    anchorId: "p3",
    equip: [createEquipment("SEM", "", ""), createEquipment("PSD / tap / BET bench", "lims", "LIMS.SHAPE_QC", 9)],
    analytics: ["Morphology -> SEM", "Tap density", "PSD", "BET SSA"],
    know: []
  },
  m4: {
    id: "m4",
    role: "metrology",
    name: "Carbonization QC",
    icon: "Microscope",
    desc: "In-process check on carbonized powder",
    anchorId: "p4",
    equip: [createEquipment("PSD / BET bench", "lims", "LIMS.CARB_QC", 4)],
    analytics: ["PSD", "BET SSA"],
    know: []
  },
  m5: {
    id: "m5",
    role: "metrology",
    name: "Graphitization QC",
    icon: "Microscope",
    desc: "In-process check on graphitized powder",
    anchorId: "p5",
    equip: [createEquipment("XRD diffractometer", "lims", "LIMS.GRAPH_QC", 6)],
    analytics: ["La/Lc (crystallite size)", "XRD (d-spacing)"],
    know: []
  }
};

export const INITIAL_CANVAS_SPINE: string[] = ["p0", "p1", "p2", "p3", "p4", "p5", "rel", "cellmfg", "cell"];
export const INITIAL_CANVAS_QCS: string[] = ["m1", "m2", "m3", "m4", "m5"];

