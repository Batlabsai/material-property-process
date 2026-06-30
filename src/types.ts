export interface CanvasEquipment {
  name: string;
  source: string;
  table: string;
  tags: number;
  connected: boolean;
  cs: number;
  src: string;
}

export interface CanvasNode {
  id: string;
  role: "material" | "process" | "metrology" | "release" | "outcome";
  name: string;
  icon: string;
  desc: string;
  anchorId?: string;
  equip: CanvasEquipment[];
  analytics: string[];
  know: string[];
}

export interface ProcessNode {
  id: string;
  kind: "material" | "process" | "final";
  name: string;
  icon: string;
  x: number;
  tags: number;
  equip: string;
  table: string;
  know: string[];
}

export interface MetrologyNode {
  id: string;
  name: string;
  midx: number;
  instr: string;
  table: string;
  resp: string[];
}

export interface MaterialSpec {
  id: string;
  name: string;
  type: "Synthetic" | "Natural" | "Composite";
  description: string;
  d50: number; // µm
  tapDensity: number; // g/cm³
  ssa: number; // m²/g
  capacity: number; // mAh/g
  ice: number; // %
  d002: number; // nm
  cycleLife: number; // cycles to 80% SOH
  decayCurve: { cycle: number; capacity: number }[]; // custom decay curve data
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  message: string;
  timestamp: Date;
}

