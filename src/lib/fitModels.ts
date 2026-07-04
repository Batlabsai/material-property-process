/**
 * fitModels.ts — client-side OLS model builder.
 * -----------------------------------------------------------------------------
 * Takes a schema (which columns are Parameters vs Responses, their stage/layer/
 * dependencies) + raw lot rows and fits the entire L1→L2→L3 regression cascade
 * in the browser, emitting the exact `window.B` the profiler engine consumes
 * (coef, XtXinv, residual s, tcrit, R², plus derived labels/stages/limits).
 *
 * The regression math (matInv / tcrit / fitOLS) is ported verbatim from
 * dataset/generate_cathode_dataset.mjs so a re-uploaded template reproduces the
 * same fit. No external dependencies.
 */

export interface SchemaCol {
  column: string;
  role: "Parameter" | "Response";
  stage?: string;
  group?: string;
  unit?: string;
  layer?: 1 | 2 | 3;
  min?: number;
  max?: number;
  dec?: number;
  dependsOn?: string[];
}
export interface SpecLimit { target: number; LSL: number; USL: number }
export interface DatasetInput {
  schema: SchemaCol[];
  rows: Record<string, any>[];
  limits?: Record<string, SpecLimit>;
  grades?: string[];
  gradeMeta?: Record<string, { name?: string; chem?: string }>;
  gradeColors?: Record<string, string>;
  meta?: Record<string, any>;
}
export interface BuildResult { B: any; warnings: string[] }

/* --------------------------- linear algebra + OLS --------------------------- */
function matInv(A: number[][]): number[][] {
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
  return M.map((r) => r.slice(n));
}

const TT: Record<number, number> = { 1: 12.706, 2: 4.303, 3: 3.182, 4: 2.776, 5: 2.571, 6: 2.447, 7: 2.365, 8: 2.306, 9: 2.262, 10: 2.228, 12: 2.179, 15: 2.131, 20: 2.086, 24: 2.064, 30: 2.042, 40: 2.021, 50: 2.009, 60: 2.0, 80: 1.99, 120: 1.98, 1000: 1.962 };
export function tcrit(df: number): number {
  if (df <= 0) return 12.706;
  const ks = Object.keys(TT).map(Number).sort((a, b) => a - b);
  if (df <= ks[0]) return TT[ks[0]];
  for (let i = 1; i < ks.length; i++) {
    if (df <= ks[i]) { const a = ks[i - 1], b = ks[i]; return TT[a] + (TT[b] - TT[a]) * (df - a) / (b - a); }
  }
  return 1.962;
}

/** OLS fit of y on the given factor value columns. Returns null if unfittable. */
export function fitOLS(factorCols: number[][], y: number[]): any | null {
  const n = y.length, p = factorCols.length + 1;
  if (n < p + 1) return null; // need more lots than parameters
  const X: number[][] = [];
  for (let k = 0; k < n; k++) X.push([1, ...factorCols.map((c) => c[k])]);
  const XtX = Array.from({ length: p }, () => Array(p).fill(0));
  const Xty = Array(p).fill(0);
  for (let k = 0; k < n; k++) {
    for (let a = 0; a < p; a++) {
      Xty[a] += X[k][a] * y[k];
      for (let b = 0; b < p; b++) XtX[a][b] += X[k][a] * X[k][b];
    }
  }
  for (let a = 0; a < p; a++) XtX[a][a] += 1e-6; // ridge for numerical stability
  let XtXinv: number[][];
  try { XtXinv = matInv(XtX); } catch { return null; }
  const coef = Array(p).fill(0);
  for (let a = 0; a < p; a++) for (let b = 0; b < p; b++) coef[a] += XtXinv[a][b] * Xty[b];
  let sse = 0, sst = 0; const ybar = y.reduce((s, v) => s + v, 0) / n;
  const pred = (k: number) => { let v = coef[0]; for (let i = 0; i < factorCols.length; i++) v += coef[i + 1] * X[k][i + 1]; return v; };
  for (let k = 0; k < n; k++) { const e = y[k] - pred(k); sse += e * e; sst += (y[k] - ybar) ** 2; }
  const df = Math.max(1, n - p);
  const s = Math.sqrt(sse / df);
  const r2 = sst > 0 ? Math.max(0, 1 - sse / sst) : 0;
  const rmse = Math.sqrt(sse / n);
  return { coef, XtXinv, s, r2, RMSE: rmse, df, tcrit: tcrit(df), ymin: Math.min(...y), ymax: Math.max(...y) };
}

/* ------------------------------- helpers ------------------------------- */
const num = (v: any): number => (typeof v === "number" ? v : parseFloat(String(v).replace(/[, ]/g, "")));
const isNum = (v: any): boolean => v !== null && v !== undefined && v !== "" && !Number.isNaN(num(v));
function inferDec(vals: number[]): number {
  if (vals.every((v) => Number.isInteger(v))) return 0;
  const mx = Math.max(1, ...vals.map((v) => Math.abs(v)));
  return mx >= 100 ? 1 : mx >= 10 ? 2 : mx >= 1 ? 3 : 4;
}
const PALETTE = ["#2563eb", "#0891b2", "#7c3aed", "#b45309", "#db2777", "#be123c", "#9333ea", "#0d9488", "#c2410c", "#4f46e5"];

/**
 * Build the profiler `window.B` from a dataset. Auto-wires the cascade when a
 * response has no explicit dependsOn: L1←same-stage params, L2←all L1, L3←all L2.
 */
export function buildWindowB(data: DatasetInput): BuildResult {
  const warnings: string[] = [];
  const { schema, rows } = data;
  if (!schema?.length) throw new Error("Schema is empty — no columns defined.");
  if (!rows?.length) throw new Error("No data rows found.");

  const params = schema.filter((c) => c.role === "Parameter");
  const responses = schema.filter((c) => c.role === "Response");
  if (!params.length) throw new Error("No Parameter columns defined in the Setup sheet.");
  if (!responses.length) throw new Error("No Response columns defined in the Setup sheet.");

  const colExists = new Set(schema.map((c) => c.column));
  const paramCols = params.map((c) => c.column);
  const respByLayer = (L: number) => responses.filter((r) => (r.layer || 1) === L).map((r) => r.column);

  // numeric column extractor across all rows (NaN kept as null)
  const colData: Record<string, (number | null)[]> = {};
  for (const c of schema) colData[c.column] = rows.map((r) => (isNum(r[c.column]) ? num(r[c.column]) : null));

  /* factors (FAC) + factspec */
  const factors: Record<string, any> = {};
  for (const p of params) {
    const vals = (colData[p.column].filter((v) => v != null) as number[]);
    if (!vals.length) { warnings.push(`Parameter "${p.column}" has no numeric values — skipped.`); continue; }
    const dataMin = Math.min(...vals), dataMax = Math.max(...vals), mean = vals.reduce((s, v) => s + v, 0) / vals.length;
    factors[p.column] = {
      col: p.column, label: p.column, group: p.stage || "Process", unit: p.unit || "",
      dec: p.dec ?? inferDec(vals),
      min: p.min ?? dataMin, max: p.max ?? dataMax, mean,
    };
  }
  const factspec = paramCols.filter((c) => factors[c]);
  const FACSET = new Set(factspec);

  /* grades → rawG, presets, colors */
  const hasGrade = rows.some((r) => r.Grade != null && r.Grade !== "");
  const rawG = hasGrade ? rows.map((r) => String(r.Grade ?? "")) : rows.map(() => "");
  const grades = data.grades?.length ? data.grades : Array.from(new Set(rawG)).filter((g) => g !== "");
  const gradeColors: Record<string, string> = { ...(data.gradeColors || {}) };
  grades.forEach((g, i) => { if (!gradeColors[g]) gradeColors[g] = PALETTE[i % PALETTE.length]; });

  /* resolve a response's factor list (explicit dependsOn, else auto-wire) */
  const factorsFor = (r: SchemaCol): string[] => {
    let f = (r.dependsOn && r.dependsOn.length) ? r.dependsOn.slice() : autoWire(r);
    const kept = f.filter((c) => {
      if (!colExists.has(c)) { warnings.push(`Response "${r.column}" depends on unknown column "${c}" — ignored.`); return false; }
      if (c === r.column) return false;
      return true;
    });
    return kept;
  };
  const autoWire = (r: SchemaCol): string[] => {
    const L = r.layer || 1;
    if (L === 1) return paramCols.filter((pc) => factors[pc]?.group === (r.stage || "")); // same-stage params
    if (L === 2) return respByLayer(1);
    return respByLayer(2); // L3 ← all L2
  };

  /* fit every response model */
  const models: Record<string, any> = {};
  const rawY: Record<string, number[]> = {};
  const stagesOrder: string[] = [];
  const seenStage = new Set<string>();
  for (const c of schema) { // stage order = order of appearance among params + L1 responses
    const st = c.role === "Parameter" ? c.stage : ((c.layer || 1) === 1 ? c.stage : undefined);
    if (st && !seenStage.has(st)) { seenStage.add(st); stagesOrder.push(st); }
  }

  for (const r of responses) {
    const facs = factorsFor(r);
    // rows where y and all factors are numeric
    const idx: number[] = [];
    for (let k = 0; k < rows.length; k++) {
      if (colData[r.column][k] == null) continue;
      if (facs.some((f) => colData[f][k] == null)) continue;
      idx.push(k);
    }
    if (idx.length < facs.length + 2) { warnings.push(`Response "${r.column}" has too few complete rows (${idx.length}) for ${facs.length} inputs — skipped.`); continue; }
    const y = idx.map((k) => colData[r.column][k] as number);
    const factorCols = facs.map((f) => idx.map((k) => colData[f][k] as number));
    const fit = fitOLS(factorCols, y);
    if (!fit) { warnings.push(`Response "${r.column}" could not be fit (collinear or too few rows) — skipped.`); continue; }
    models[r.column] = {
      name: r.column, response: r.column, label: r.column, unit: r.unit || "",
      layer: r.layer || 1, stage: r.stage || "", group: r.group || r.stage || "",
      factors: facs, ...fit,
    };
    rawY[r.column] = rows.map((k) => (isNum(k[r.column]) ? num(k[r.column]) : (null as any)));
  }

  /* producer maps + rawX */
  const inline_of: Record<string, string> = {};
  const eol_of: Record<string, string> = {};
  for (const r of responses) {
    if (!models[r.column]) continue;
    if ((r.layer || 1) === 1) inline_of[r.column] = r.column;
    else if (r.layer === 2) eol_of[r.column] = r.column;
  }
  const rawX: Record<string, number[]> = {};
  for (const c of factspec) rawX[c] = rows.map((r) => (isNum(r[c]) ? num(r[c]) : (null as any)));

  /* presets: per-grade mean of each parameter */
  const presets: Record<string, Record<string, number>> = {};
  for (const g of grades) {
    presets[g] = {};
    const gidx = rawG.map((x, i) => (x === g ? i : -1)).filter((i) => i >= 0);
    for (const c of factspec) {
      const vals = gidx.map((i) => colData[c][i]).filter((v) => v != null) as number[];
      presets[g][c] = vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : factors[c].mean;
    }
  }

  /* control limits + Cp/Cpk from the fitted lot scatter */
  const limits: Record<string, any> = {};
  if (data.limits) {
    for (const [col, d] of Object.entries(data.limits)) {
      const vals = (colData[col]?.filter((v) => v != null) as number[]) || [];
      if (vals.length < 2) continue;
      const mean = vals.reduce((s, v) => s + v, 0) / vals.length;
      const sd = Math.sqrt(vals.reduce((s, v) => s + (v - mean) ** 2, 0) / (vals.length - 1)) || 1e-9;
      const cpk = Math.min((d.USL - mean) / (3 * sd), (mean - d.LSL) / (3 * sd));
      const cp = (d.USL - d.LSL) / (6 * sd);
      const outOfSpec = vals.filter((v) => v < d.LSL || v > d.USL).length;
      limits[col] = { ...d, mean: r3(mean), sd: r3(sd), Cp: r2(cp), Cpk: r2(cpk), outOfSpec, n: vals.length };
    }
  }

  const B = {
    meta: { lots: rows.length, ...(data.meta || {}) },
    models, factors, factspec, inline_of, eol_of,
    rawX, rawY, rawG,
    grades, gradeMeta: data.gradeMeta || {}, gradeColors, presets,
    stages: stagesOrder, limits,
  };
  return { B, warnings };
}

const r2 = (x: number) => Math.round(x * 100) / 100;
const r3 = (x: number) => Math.round(x * 1000) / 1000;
