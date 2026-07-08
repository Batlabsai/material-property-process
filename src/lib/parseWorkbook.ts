/**
 * parseWorkbook.ts — read/write the 2-sheet .xlsx template.
 * -----------------------------------------------------------------------------
 *   Setup : one row per column — Column | Role | Stage | Unit | Layer | Min | Max | Group | DependsOn
 *   Data  : one row per lot — headers = every Column name (+ optional Grade)
 *   Specs : optional control limits — Column | Target | LSL | USL
 *
 * parseWorkbook(file)  → DatasetInput (throws on fatal schema/data problems)
 * datasetToBlob(data)  → a downloadable .xlsx Blob (used for the sample template)
 */
import * as XLSX from "xlsx";
import type { DatasetInput, SchemaCol, SpecLimit } from "./fitModels";

const splitDeps = (v: any): string[] =>
  v == null || v === "" ? [] : String(v).split(/[,;]/).map((s) => s.trim()).filter(Boolean);

// Transforms may contain commas INSIDE function calls — e.g. `powz(Peak Temp,1.8)` or
// `prod(Mn frac (%), Mg Dopant Level)` — so split only on top-level (paren-depth-0) commas.
const splitTransforms = (v: any): string[] => {
  if (v == null || v === "") return [];
  const out: string[] = []; let d = 0, cur = "";
  for (const ch of String(v)) {
    if (ch === "(") d++; else if (ch === ")") d--;
    if (ch === "," && d === 0) { out.push(cur); cur = ""; } else cur += ch;
  }
  if (cur.trim() !== "") out.push(cur);
  return out.map((s) => s.trim()).filter(Boolean);
};

function readWorkbook(wb: XLSX.WorkBook): DatasetInput {
  const sheetNames = Object.fromEntries(wb.SheetNames.map((n) => [n.toLowerCase().trim(), n]));
  const setupName = sheetNames["setup"];
  const dataName = sheetNames["data"];
  if (!setupName) throw new Error('Missing a "Setup" sheet (defines which columns are Parameters vs Responses).');
  if (!dataName) throw new Error('Missing a "Data" sheet (one row per lot).');

  const setupRows = XLSX.utils.sheet_to_json<any>(wb.Sheets[setupName], { defval: "" });
  const schema: SchemaCol[] = [];
  for (const r of setupRows) {
    const column = String(r.Column ?? r.column ?? "").trim();
    if (!column) continue;
    const roleRaw = String(r.Role ?? r.role ?? "").trim().toLowerCase();
    const role: SchemaCol["role"] = roleRaw.startsWith("resp") ? "Response" : "Parameter";
    const layerRaw = r.Layer ?? r.layer;
    const layer = role === "Response" ? (Number(layerRaw) || 1) as 1 | 2 | 3 : undefined;
    const numOr = (v: any) => (v === "" || v == null || Number.isNaN(Number(v)) ? undefined : Number(v));
    schema.push({
      column, role,
      stage: String(r.Stage ?? r.stage ?? "").trim() || undefined,
      group: String(r.Group ?? r.group ?? "").trim() || undefined,
      unit: String(r.Unit ?? r.unit ?? "").trim() || undefined,
      layer,
      min: numOr(r.Min ?? r.min), max: numOr(r.Max ?? r.max), dec: numOr(r.Dec ?? r.dec) as number | undefined,
      dependsOn: splitDeps(r.DependsOn ?? r.dependsOn ?? r["Depends On"]),
      transforms: ((tf) => (tf.length ? tf : undefined))(splitTransforms(r.Transforms ?? r.transforms)),
    });
  }
  if (!schema.length) throw new Error("The Setup sheet has no column definitions.");
  if (!schema.some((c) => c.role === "Parameter")) throw new Error('No Parameters in Setup (set Role = "Parameter").');
  if (!schema.some((c) => c.role === "Response")) throw new Error('No Responses in Setup (set Role = "Response").');

  const rows = XLSX.utils.sheet_to_json<Record<string, any>>(wb.Sheets[dataName], { defval: "" });
  if (!rows.length) throw new Error("The Data sheet has no rows.");

  // warn (not fatal) if declared columns are absent from Data headers
  const headers = new Set(Object.keys(rows[0]));
  const missing = schema.map((c) => c.column).filter((c) => !headers.has(c));
  if (missing.length === schema.length) throw new Error("None of the Setup columns match the Data sheet headers — check spelling/case.");

  let limits: Record<string, SpecLimit> | undefined;
  const specName = sheetNames["specs"] || sheetNames["limits"];
  if (specName) {
    limits = {};
    for (const r of XLSX.utils.sheet_to_json<any>(wb.Sheets[specName], { defval: "" })) {
      const column = String(r.Column ?? r.column ?? "").trim();
      const target = Number(r.Target ?? r.target), LSL = Number(r.LSL ?? r.lsl), USL = Number(r.USL ?? r.usl);
      if (column && !Number.isNaN(LSL) && !Number.isNaN(USL)) limits[column] = { target: Number.isNaN(target) ? (LSL + USL) / 2 : target, LSL, USL };
    }
    if (!Object.keys(limits).length) limits = undefined;
  }

  return { schema, rows, limits, meta: { source: "upload" } };
}

export async function parseWorkbook(file: File | ArrayBuffer): Promise<DatasetInput> {
  const buf = file instanceof ArrayBuffer ? file : await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: "array" });
  return readWorkbook(wb);
}

/** Build a downloadable .xlsx (Setup + Data + optional Specs) from a dataset. */
export function datasetToBlob(data: DatasetInput): Blob {
  const wb = XLSX.utils.book_new();

  const setupAoa = [["Column", "Role", "Stage", "Layer", "Unit", "Min", "Max", "Group", "DependsOn", "Transforms"]];
  for (const c of data.schema) {
    setupAoa.push([
      c.column, c.role, c.stage || "", c.layer != null ? String(c.layer) : "",
      c.unit || "", c.min != null ? String(c.min) : "", c.max != null ? String(c.max) : "",
      c.group || "", (c.dependsOn || []).join(", "), (c.transforms || []).join(", "),
    ]);
  }
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(setupAoa), "Setup");

  // Data: Grade first (if any row has it), then every schema column, in schema order
  const cols = data.schema.map((c) => c.column);
  const hasGrade = data.rows.some((r) => r.Grade != null && r.Grade !== "");
  const headers = hasGrade ? ["Grade", ...cols] : cols;
  const dataAoa = [headers, ...data.rows.map((r) => headers.map((h) => (r[h] ?? "")))];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(dataAoa), "Data");

  if (data.limits && Object.keys(data.limits).length) {
    const specAoa = [["Column", "Target", "LSL", "USL"]];
    for (const [col, l] of Object.entries(data.limits)) specAoa.push([col, String(l.target), String(l.LSL), String(l.USL)]);
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(specAoa), "Specs");
  }

  const arr = XLSX.write(wb, { bookType: "xlsx", type: "array" }) as ArrayBuffer;
  return new Blob([arr], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

/** Trigger a browser download of a Blob. */
export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
