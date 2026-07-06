/**
 * datasetToCanvas.ts — derive the Plant-Canvas node graph from the SAME dataset
 * that drives the profiler, so the two tabs always show the identical process.
 *
 * Stage derivation matches buildWindowB(): ordered-unique stages from the
 * Parameter columns and the Layer-1 (in-line gauge) responses. Each stage →
 * one process node (its parameters become the node's setpoint list); stages
 * with in-line gauges get a metrology QC node anchored to them; Layer-3
 * responses roll up into a terminal outcome node.
 */
import type { CanvasNode, CanvasEquipment } from "../types";
import type { DatasetInput } from "./fitModels";

const eq = (name: string, source = "", table = "", tags = 0): CanvasEquipment =>
  ({ name, source, table, tags, connected: !!table, cs: 0, src: "" });
const KEY = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_|_$/g, "") || "STEP";
const PROC_ICONS = ["Layers", "Flame", "Wind", "Zap", "RotateCw", "Hammer"];

export interface DerivedCanvas {
  nodes: { [id: string]: CanvasNode };
  spine: string[];
  qcs: string[];
  firstId: string;
}

export function datasetToCanvas(dataset: DatasetInput): DerivedCanvas {
  const schema = dataset?.schema || [];
  const params = schema.filter((c) => c.role === "Parameter");
  const l1 = schema.filter((c) => c.role === "Response" && (c.layer || 1) === 1);
  const l3 = schema.filter((c) => c.role === "Response" && c.layer === 3);

  // ordered-unique process stages (same order the profiler uses)
  const stages: string[] = [];
  const seen = new Set<string>();
  for (const c of schema) {
    const st = c.role === "Parameter" ? c.stage : ((c.layer || 1) === 1 ? c.stage : undefined);
    if (st && !seen.has(st)) { seen.add(st); stages.push(st); }
  }

  const nodes: { [id: string]: CanvasNode } = {};
  const spine: string[] = [];
  const qcs: string[] = [];

  stages.forEach((st, i) => {
    const pid = `st${i}`;
    const sp = params.filter((p) => p.stage === st);
    const gz = l1.filter((r) => r.stage === st);
    nodes[pid] = {
      id: pid,
      role: i === 0 ? "material" : "process",
      name: st,
      icon: i === 0 ? "Package" : PROC_ICONS[(i - 1) % PROC_ICONS.length],
      desc: `${sp.length} setpoint${sp.length !== 1 ? "s" : ""}` + (gz.length ? ` · ${gz.length} in-line gauge${gz.length !== 1 ? "s" : ""}` : ""),
      equip: [eq(`${st} station`, "snowflake", `PROD.${KEY(st)}`, sp.length)],
      analytics: [],
      know: sp.map((p) => `${p.column}${p.unit ? ` (${p.unit})` : ""}`),
    };
    spine.push(pid);
    if (gz.length) {
      const qid = `qc${i}`;
      nodes[qid] = {
        id: qid, role: "metrology", name: `${st} QC`, icon: "Microscope",
        desc: `In-line metrology at ${st}`, anchorId: pid,
        equip: [eq(`${st} QC bench`, "lims", `LIMS.${KEY(st)}_QC`, gz.length)],
        analytics: gz.map((r) => r.column), know: [],
      };
      qcs.push(qid);
    }
  });

  // terminal outcome = the Layer-3 (battery/cell) responses
  nodes["out"] = {
    id: "out", role: "outcome", name: "Final material & cell", icon: "Activity",
    desc: "Predicted end-of-line material and cell outcomes",
    equip: [eq("Performance analytics", "historian", "CELL.PERF", l3.length)],
    analytics: l3.map((r) => r.column), know: [],
  };
  spine.push("out");

  return { nodes, spine, qcs, firstId: spine[0] || "out" };
}
