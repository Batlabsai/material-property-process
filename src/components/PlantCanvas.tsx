import React, { useState, useEffect, useRef } from "react";
import { 
  Package, Hammer, Wind, RotateCw, Flame, Zap, Magnet,
  CheckSquare, Microscope, Box, Notebook, Plug,
  Sparkles, Layers, Activity, Plus, Trash2, X, Link, Unlink, Download, ChevronRight
} from "lucide-react";
import { CanvasNode, CanvasEquipment } from "../types";
import {
  CATHODE_CANVAS_NODES as INITIAL_CANVAS_NODES,
  CATHODE_CANVAS_SPINE as INITIAL_CANVAS_SPINE,
  CATHODE_CANVAS_QCS as INITIAL_CANVAS_QCS,
} from "../data_cathode";
import { createEquipment, COLORS } from "../data";
import { datasetToCanvas } from "../lib/datasetToCanvas";
import type { DatasetInput } from "../lib/fitModels";

interface PlantCanvasProps {
  selectedNodeId: string;
  onSelectNode: (id: string) => void;
  onAskAIAboutNode: (nodeName: string, context: string) => void;
  dataset?: DatasetInput | null;
}

const IconMap: { [key: string]: React.ComponentType<any> } = {
  "ti-package": Package,
  "Package": Package,
  "ti-hammer": Hammer,
  "Hammer": Hammer,
  "ti-wind": Wind,
  "Wind": Wind,
  "ti-circle-dot": RotateCw,
  "RotateCw": RotateCw,
  "ti-flame": Flame,
  "Flame": Flame,
  "ti-bolt": Zap,
  "Zap": Zap,
  "ti-clipboard-check": CheckSquare,
  "CheckSquare": CheckSquare,
  "ti-battery-3": Layers,
  "Layers": Layers,
  "ti-battery-charging": Activity,
  "Activity": Activity,
  "ti-microscope": Microscope,
  "Microscope": Microscope,
  "Magnet": Magnet
};

const SOURCES = [
  { id: "snowflake", name: "Snowflake", icon: "Database", col: "#29B5E8", tags: 30, pfx: "PROD" },
  { id: "historian", name: "Historian", icon: "Activity", col: "#5C5B56", tags: 45, pfx: "HIST" },
  { id: "lims", name: "LIMS", icon: "FlaskCon", col: "#3C3489", tags: 7, pfx: "LIMS" },
  { id: "csv", name: "CSV", icon: "FileSpreadsheet", col: "#3B6D11", tags: 9, pfx: "FILE" }
];

export default function PlantCanvas({
  selectedNodeId: externalSelectedId,
  onSelectNode: onExternalSelect,
  onAskAIAboutNode,
  dataset
}: PlantCanvasProps) {
  const [nodes, setNodes] = useState<{ [id: string]: CanvasNode }>(INITIAL_CANVAS_NODES);
  const [spine, setSpine] = useState<string[]>(INITIAL_CANVAS_SPINE);
  const [qcs, setQcs] = useState<string[]>(INITIAL_CANVAS_QCS);
  
  const [selectedId, setSelectedId] = useState<string>(externalSelectedId || "m4");
  const [justAddedId, setJustAddedId] = useState<string | null>(null);
  const [addMenuOpen, setAddMenuOpen] = useState<boolean>(false);
  const [panelOpen, setPanelOpen] = useState<boolean>(true);

  const [dimensions, setDimensions] = useState({ width: 900, height: 480 });
  const paneRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  // Sync external selection
  useEffect(() => {
    if (externalSelectedId && externalSelectedId !== selectedId) {
      setSelectedId(externalSelectedId);
      setPanelOpen(true);
    }
  }, [externalSelectedId]);

  // Measure the pane with a ResizeObserver so the serpentine re-layouts on EVERY width change
  // (window resize, inspector-panel toggle, tab switch) — not just window resize. This keeps
  // the process fit-to-width with no horizontal scroll.
  useEffect(() => {
    const el = paneRef.current;
    if (!el) return;
    const measure = () => setDimensions({ width: el.clientWidth || 900, height: el.clientHeight || 480 });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const selectNode = (id: string) => {
    setSelectedId(id);
    setPanelOpen(true);
    setAddMenuOpen(false);
    onExternalSelect(id);
  };

  // Derive the canvas from the active dataset so it mirrors the profiler's process exactly.
  const applyDataset = (ds: DatasetInput) => {
    const d = datasetToCanvas(ds);
    setNodes(d.nodes);
    setSpine(d.spine);
    setQcs(d.qcs);
    setSelectedId((prev) => (d.nodes[prev] ? prev : d.firstId));
  };
  useEffect(() => {
    if (dataset && dataset.schema && dataset.schema.length) applyDataset(dataset);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataset]);

  const resetToDemo = () => {
    if (dataset && dataset.schema && dataset.schema.length) {
      applyDataset(dataset);
    } else {
      setNodes(JSON.parse(JSON.stringify(INITIAL_CANVAS_NODES)));
      setSpine([...INITIAL_CANVAS_SPINE]);
      setQcs([...INITIAL_CANVAS_QCS]);
      setSelectedId(INITIAL_CANVAS_SPINE[0] || "");
    }
    setPanelOpen(true);
    setAddMenuOpen(false);
  };

  const startNewBlankCanvas = () => {
    setNodes({});
    setSpine([]);
    setQcs([]);
    setSelectedId("");
    setPanelOpen(false);
    setAddMenuOpen(false);
  };

  // Layout — serpentine (boustrophedon) fit-to-width: fixed, readable node width; the lane
  // wraps into rows that grow DOWNWARD so the whole process is always visible with no
  // horizontal scroll. Even rows flow left→right, odd rows right→left (see getSlotPosition).
  const PAD = 28;
  const PADTOP = 22;
  const NODEW = 168;           // fixed readable node width — titles wrap to 2 lines, never ellipsize
  const GAP = 46;              // horizontal gap that carries the connector arrow
  const NH = 92;               // card height (room for a 2-line title)
  const DSZ = 72;              // QC / outcome diamond size
  const SPINEY = 54;
  const QCDROP = 104;          // QC diamond sits directly below its node
  const STRIDE = NODEW + GAP;  // per-slot stride
  const CW = NODEW;

  // Items to place = spine nodes + the trailing "add node" tile. perRow from measured width.
  const items = (spine.length || 0) + 1;
  const perRow = Math.max(2, Math.floor((dimensions.width - 2 * PAD + GAP) / STRIDE));
  const COLS = Math.max(1, Math.min(perRow, items));
  const ROWS = Math.max(1, Math.ceil(items / COLS));
  const SLOTW = STRIDE;

  // Row band = node + QC diamond below it + breathing room (rows get taller for the QC nodes)
  const ROWBAND = 204;

  const offX = Math.max(PAD, (dimensions.width - COLS * SLOTW) / 2);
  const offY = PADTOP;

  const getSlotPosition = (k: number) => {
    const row = Math.floor(k / COLS);
    const pir = k % COLS;
    // zigzag flow layout
    const col = (row % 2 === 0) ? pir : (COLS - 1 - pir);
    return {
      x: offX + col * SLOTW + SLOTW / 2,
      y: offY + row * ROWBAND + SPINEY,
      row,
      col
    };
  };

  // Build coordinate geometry lookup
  const geo: { [id: string]: { x: number; y: number; row?: number; col?: number } } = {};
  spine.forEach((id, k) => {
    const pos = getSlotPosition(k);
    geo[id] = { x: pos.x, y: pos.y, row: pos.row, col: pos.col };
  });

  // Position metrology QC check nodes directly under their anchor process steps
  const byAnchor: { [anchorId: string]: string[] } = {};
  qcs.forEach((id) => {
    const node = nodes[id];
    if (node && node.anchorId) {
      if (!byAnchor[node.anchorId]) byAnchor[node.anchorId] = [];
      byAnchor[node.anchorId].push(id);
    }
  });

  Object.keys(byAnchor).forEach((anchorId) => {
    const g = geo[anchorId];
    if (g) {
      const list = byAnchor[anchorId];
      list.forEach((id, i) => {
        geo[id] = {
          x: g.x + (i - (list.length - 1) / 2) * 80,
          y: g.y + QCDROP
        };
      });
    }
  });

  const nextSlotPos = getSlotPosition(spine.length);

  // Find max boundary to set height (include the trailing add-node tile so it is never clipped)
  let maxBottom = 200;
  Object.keys(geo).forEach((id) => {
    const g = geo[id];
    const node = nodes[id];
    if (node) {
      const sizeY = node.role === "metrology" || node.role === "release" || node.role === "outcome" ? DSZ / 2 : NH / 2;
      maxBottom = Math.max(maxBottom, g.y + sizeY + 40);
    }
  });
  if (spine.length) maxBottom = Math.max(maxBottom, nextSlotPos.y + NH / 2 + 32);
  const computedStageHeight = Math.max(200, maxBottom);

  const handleAddNode = (role: "material" | "process" | "metrology") => {
    const newId = role.charAt(0) + Math.floor(Math.random() * 10000);
    const newNode: CanvasNode = {
      id: newId,
      role: role === "metrology" ? "metrology" : (role === "material" ? "material" : "process"),
      name: role === "metrology" ? "New QC" : (role === "material" ? "New Feedstock" : "New Process"),
      icon: role === "metrology" ? "Microscope" : (role === "material" ? "Package" : "Hammer"),
      desc: "",
      equip: [createEquipment("", "", "")],
      analytics: [],
      know: []
    };

    if (role === "metrology") {
      let anchorId = selectedId && spine.includes(selectedId) ? selectedId : null;
      if (!anchorId) {
        const processes = spine.filter(s => nodes[s]?.role === "process");
        anchorId = processes[processes.length - 1] || spine[spine.length - 1] || null;
      }
      if (!anchorId) {
        alert("Please create at least one process step before adding a Metrology QC check!");
        return;
      }
      newNode.anchorId = anchorId;
      setNodes(prev => ({ ...prev, [newId]: newNode }));
      setQcs(prev => [...prev, newId]);
    } else {
      setNodes(prev => ({ ...prev, [newId]: newNode }));
      // insert after selected spine node, or at end
      const selIdx = spine.indexOf(selectedId);
      const newSpine = [...spine];
      if (selIdx >= 0) {
        newSpine.splice(selIdx + 1, 0, newId);
      } else {
        newSpine.push(newId);
      }
      setSpine(newSpine);
    }

    setSelectedId(newId);
    setPanelOpen(true);
    setJustAddedId(newId);
    setAddMenuOpen(false);
  };

  const handleDeleteNode = (id: string) => {
    const updatedNodes = { ...nodes };
    delete updatedNodes[id];
    setNodes(updatedNodes);

    const spineIdx = spine.indexOf(id);
    if (spineIdx >= 0) {
      const newSpine = spine.filter(s => s !== id);
      setSpine(newSpine);
      // clean up orphaned QC checks
      const orphanedQcs = qcs.filter(q => nodes[q]?.anchorId === id);
      setQcs(qcs.filter(q => !orphanedQcs.includes(q) && q !== id));
      setSelectedId(newSpine[Math.max(0, spineIdx - 1)] || "");
    } else {
      setQcs(qcs.filter(q => q !== id));
      setSelectedId(spine[0] || "");
    }
  };

  const handleUpdateField = (field: keyof CanvasNode, value: any) => {
    if (!selectedId || !nodes[selectedId]) return;
    setNodes(prev => ({
      ...prev,
      [selectedId]: {
        ...prev[selectedId],
        [field]: value
      }
    }));
  };

  const handleUpdateEquip = (idx: number, field: keyof CanvasEquipment, value: any) => {
    if (!selectedId || !nodes[selectedId]) return;
    const node = nodes[selectedId];
    const newEquip = [...node.equip];
    newEquip[idx] = { ...newEquip[idx], [field]: value };
    handleUpdateField("equip", newEquip);
  };

  const handleAddEquip = () => {
    if (!selectedId || !nodes[selectedId]) return;
    const node = nodes[selectedId];
    handleUpdateField("equip", [...node.equip, createEquipment("", "", "")]);
  };

  const handleDelEquip = (idx: number) => {
    if (!selectedId || !nodes[selectedId]) return;
    const node = nodes[selectedId];
    const newEquip = [...node.equip];
    newEquip.splice(idx, 1);
    handleUpdateField("equip", newEquip);
  };

  const handleAddAnalytic = () => {
    if (!selectedId || !nodes[selectedId]) return;
    const node = nodes[selectedId];
    handleUpdateField("analytics", [...node.analytics, "New analytic"]);
  };

  const handleUpdateAnalytic = (idx: number, val: string) => {
    if (!selectedId || !nodes[selectedId]) return;
    const node = nodes[selectedId];
    const newAna = [...node.analytics];
    newAna[idx] = val;
    handleUpdateField("analytics", newAna);
  };

  const handleDelAnalytic = (idx: number) => {
    if (!selectedId || !nodes[selectedId]) return;
    const node = nodes[selectedId];
    const newAna = [...node.analytics];
    newAna.splice(idx, 1);
    handleUpdateField("analytics", newAna);
  };

  const handleAddKnow = (val: string) => {
    if (!selectedId || !nodes[selectedId]) return;
    const node = nodes[selectedId];
    handleUpdateField("know", [...node.know, val]);
  };

  const handleUpdateKnow = (idx: number, val: string) => {
    if (!selectedId || !nodes[selectedId]) return;
    const node = nodes[selectedId];
    const newKnow = [...node.know];
    newKnow[idx] = val;
    handleUpdateField("know", newKnow);
  };

  const handleDelKnow = (idx: number) => {
    if (!selectedId || !nodes[selectedId]) return;
    const node = nodes[selectedId];
    const newKnow = [...node.know];
    newKnow.splice(idx, 1);
    handleUpdateField("know", newKnow);
  };

  const getArrowPath = (x1: number, y1: number, x2: number, y2: number, isRightFlow: boolean) => {
    const dx = Math.max(16, Math.abs(x2 - x1) / 2);
    if (isRightFlow) {
      return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
    } else {
      return `M ${x1} ${y1} C ${x1 - dx} ${y1}, ${x2 + dx} ${y2}, ${x2} ${y2}`;
    }
  };

  return (
    <div ref={containerRef} className="flex flex-col lg:flex-row bg-white text-slate-800 border border-slate-200 rounded-xl overflow-hidden shadow-sm">
      
      {/* Stage Area */}
      <div className="flex-1 flex flex-col min-w-0">
        
        {/* Toolbar & Demo Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 p-4 border-b border-slate-200 bg-slate-50">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10px] font-extrabold uppercase tracking-widest text-slate-400 select-none mr-2">
              Add Node:
            </span>
            <button 
              onClick={() => handleAddNode("material")}
              className="px-2.5 py-1.5 bg-white border border-amber-200 hover:border-amber-400 rounded-lg text-xs font-bold text-amber-800 flex items-center gap-1.5 transition-all shadow-sm cursor-pointer"
            >
              <span className="w-2.5 h-2.5 rounded bg-[#FAC775]" />
              Material Feed
            </button>
            <button 
              onClick={() => handleAddNode("process")}
              className="px-2.5 py-1.5 bg-white border border-emerald-200 hover:border-emerald-400 rounded-lg text-xs font-bold text-emerald-800 flex items-center gap-1.5 transition-all shadow-sm cursor-pointer"
            >
              <span className="w-2.5 h-2.5 rounded bg-[#9FE1CB]" />
              Process Step
            </button>
            <button 
              onClick={() => handleAddNode("metrology")}
              className="px-2.5 py-1.5 bg-white border border-purple-200 hover:border-purple-400 rounded-lg text-xs font-bold text-purple-800 flex items-center gap-1.5 transition-all shadow-sm cursor-pointer"
            >
              <span className="w-2.5 h-2.5 rotate-45 bg-[#CECBF6]" />
              Metrology QC
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button 
              onClick={startNewBlankCanvas}
              className="px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg border border-slate-200 transition-all cursor-pointer"
            >
              Blank Canvas
            </button>
            <button 
              onClick={resetToDemo}
              className="px-2.5 py-1.5 text-xs font-bold text-blue-600 hover:text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg border border-blue-100 transition-all cursor-pointer flex items-center gap-1"
            >
              Reset Demo
            </button>
          </div>
        </div>

        {/* Legend */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-2.5 border-b border-slate-200 bg-slate-50/50 text-[10px] font-bold text-slate-400 uppercase tracking-widest select-none">
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded bg-emerald-600" />
              <span>Process Line</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-2 h-2 rotate-45 bg-purple-600" />
              <span>Metrology QC / Gate</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded bg-amber-600" />
              <span>Feedstock / Materials</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded bg-green-700" />
              <span>Performance Outcome</span>
            </div>
          </div>
          <span className="hidden sm:inline font-mono lowercase font-semibold text-slate-400">
            * processes wrap & zigzag automatically
          </span>
        </div>

        {/* Main interactive SVG stage */}
        <div 
          ref={paneRef}
          className="relative w-full overflow-hidden bg-slate-50/40 select-none"
          style={{ height: `${computedStageHeight}px` }}
        >
          <div style={{ width: "100%", height: `${computedStageHeight}px`, position: "relative" }}>
            
            {spine.length === 0 ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-6 bg-slate-50/20">
                <div className="max-w-md space-y-4">
                  <div className="w-12 h-12 rounded-xl bg-slate-100 flex items-center justify-center mx-auto text-slate-400">
                    <Layers className="w-6 h-6 stroke-1.5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-800">Blank Map</h3>
                    <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                      Start mapping your plant by clicking the toolbar buttons above. Connect equipment sensors to build the model.
                    </p>
                  </div>
                  <div className="flex justify-center gap-2">
                    <button 
                      onClick={() => handleAddNode("material")} 
                      className="px-3 py-1.5 bg-slate-900 text-white rounded-lg text-xs font-bold shadow-sm hover:bg-slate-800 transition-all cursor-pointer"
                    >
                      Add Feedstock
                    </button>
                    <button 
                      onClick={resetToDemo} 
                      className="px-3 py-1.5 bg-blue-50 text-blue-700 border border-blue-100 rounded-lg text-xs font-bold hover:bg-blue-100 transition-all cursor-pointer"
                    >
                      Load Pilot Demo
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <>
                <svg width="100%" height={computedStageHeight} className="absolute inset-0 pointer-events-none">
                  <defs>
                    <pattern id="canvas-dots" width="18" height="18" patternUnits="userSpaceOnUse">
                      <circle cx="1.5" cy="1.5" r="0.75" fill="#CBD5E1" />
                    </pattern>
                    <marker id="stage-arrow" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto">
                      <path d="M0,0 L6,3 L0,6" fill="none" stroke="#64748B" strokeWidth="1.5" />
                    </marker>
                  </defs>
                  
                  <rect width="100%" height="100%" fill="url(#canvas-dots)" opacity="0.4" />

                  {/* SVG paths representing physical flow lines */}
                  {spine.map((id, idx) => {
                    if (idx === spine.length - 1) return null;
                    const nextId = spine[idx + 1];
                    const a = geo[id];
                    const b = geo[nextId];
                    if (!a || !b) return null;

                    const ha = nodes[id]?.role === "metrology" || nodes[id]?.role === "release" || nodes[id]?.role === "outcome" ? DSZ / 2 : CW / 2;
                    const hb = nodes[nextId]?.role === "metrology" || nodes[nextId]?.role === "release" || nodes[nextId]?.role === "outcome" ? DSZ / 2 : CW / 2;

                    if (a.row === b.row) {
                      const isRight = a.x < b.x;
                      const sx = isRight ? a.x + ha : a.x - ha;
                      const ex = isRight ? b.x - hb : b.x + hb;
                      return (
                        <path
                          key={`flow-${id}`}
                          d={getArrowPath(sx, a.y, ex, b.y, isRight)}
                          fill="none"
                          stroke="#64748B"
                          strokeWidth="1.8"
                          markerEnd="url(#stage-arrow)"
                          opacity="0.8"
                        />
                      );
                    } else {
                      // Row wrapping connection
                      const r = 12;
                      if (a.col === COLS - 1) {
                        const ax = a.x + ha;
                        const bx = b.x + hb;
                        const lane = Math.min(Math.max(ax, bx) + 36, dimensions.width - 20);
                        return (
                          <path
                            key={`wrap-${id}`}
                            d={`M ${ax} ${a.y} H ${lane - r} Q ${lane} ${a.y} ${lane} ${a.y + r} V ${b.y - r} Q ${lane} ${b.y} ${lane - r} ${b.y} H ${bx}`}
                            fill="none"
                            stroke="#64748B"
                            strokeWidth="1.8"
                            markerEnd="url(#stage-arrow)"
                            opacity="0.8"
                          />
                        );
                      } else {
                        const ax = a.x - ha;
                        const bx = b.x - hb;
                        const lane = Math.max(Math.min(ax, bx) - 36, 20);
                        return (
                          <path
                            key={`wrap-${id}`}
                            d={`M ${ax} ${a.y} H ${lane + r} Q ${lane} ${a.y} ${lane} ${a.y + r} V ${b.y - r} Q ${lane} ${b.y} ${lane + r} ${b.y} H ${bx}`}
                            fill="none"
                            stroke="#64748B"
                            strokeWidth="1.8"
                            markerEnd="url(#stage-arrow)"
                            opacity="0.8"
                          />
                        );
                      }
                    }
                  })}

                  {/* SVG paths representing in-process metrology checks links */}
                  {qcs.map((id) => {
                    const q = geo[id];
                    const anchorId = nodes[id]?.anchorId;
                    if (!q || !anchorId) return null;
                    const a = geo[anchorId];
                    if (!a) return null;

                    return (
                      <line
                        key={`qc-link-${id}`}
                        x1={a.x}
                        y1={a.y + NH / 2}
                        x2={q.x}
                        y2={q.y - DSZ / 2}
                        stroke="#94A3B8"
                        strokeWidth="1.5"
                        strokeDasharray="4 3"
                      />
                    );
                  })}
                </svg>

                {/* DOM Nodes: SPINE CARDS */}
                {spine.map((id) => {
                  const node = nodes[id];
                  const g = geo[id];
                  if (!node || !g) return null;

                  const isSelected = id === selectedId;
                  const config = COLORS[node.role as keyof typeof COLORS] || COLORS.process;
                  const IconComponent = IconMap[node.icon] || Package;

                  if (node.role === "release" || node.role === "outcome") {
                    // render diamonds for final release and performance metrics
                    return (
                      <div
                        key={id}
                        onClick={() => selectNode(id)}
                        style={{ 
                          left: `${g.x - DSZ / 2}px`, 
                          top: `${g.y - DSZ / 2}px`,
                          width: `${DSZ}px`,
                          height: `${DSZ}px`
                        }}
                        className={`absolute cursor-pointer transition-all duration-200 hover:scale-105 group select-none ${
                          justAddedId === id ? "animate-pulse" : ""
                        }`}
                      >
                        <div 
                          style={{ borderColor: config[1], backgroundColor: config[0] }}
                          className={`absolute inset-0 rounded-xl transform rotate-45 border-2 transition-all duration-200 ${
                            isSelected 
                              ? "ring-4 ring-blue-100 shadow-md" 
                              : "hover:shadow-sm"
                          }`}
                        />
                        <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-0.5 pointer-events-none">
                          <IconComponent className="w-4 h-4 mb-0.5" style={{ color: config[1] }} />
                          <span title={node.name} className="text-[8.5px] font-extrabold text-slate-800 leading-[1.05] tracking-tight line-clamp-2 max-w-[62px]">
                            {node.name || "Output"}
                          </span>
                        </div>
                      </div>
                    );
                  }

                  // standard process cards
                  return (
                    <div
                      key={id}
                      onClick={() => selectNode(id)}
                      style={{ 
                        left: `${g.x - CW / 2}px`, 
                        top: `${g.y - NH / 2}px`,
                        width: `${CW}px`,
                        height: `${NH}px`
                      }}
                      className={`absolute bg-white border rounded-xl p-3 cursor-pointer transition-all duration-200 hover:translate-y-[-2px] select-none hover:shadow-md ${
                        isSelected 
                          ? "border-emerald-600 ring-4 ring-emerald-100 bg-emerald-50/10 shadow-sm" 
                          : "border-slate-200"
                      } ${justAddedId === id ? "animate-pulse" : ""}`}
                    >
                      <div className="flex items-start gap-2">
                        <span
                          className="w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0"
                          style={{ backgroundColor: `${config[0]}`, color: config[1] }}
                        >
                          <IconComponent className="w-4 h-4" />
                        </span>
                        <span title={node.name} className="text-xs font-bold text-slate-900 leading-tight flex-1 line-clamp-2">
                          {node.name || "Untitled"}
                        </span>
                      </div>
                      
                      <div className="mt-3.5 flex items-center justify-between text-[10px] font-bold text-slate-400 select-none">
                        <span>{node.equip.length} equipment</span>
                        <span className="flex items-center gap-1 text-emerald-600">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                          online
                        </span>
                      </div>
                    </div>
                  );
                })}

                {/* DOM Nodes: METROLOGY DIAMONDS */}
                {qcs.map((id) => {
                  const node = nodes[id];
                  const g = geo[id];
                  if (!node || !g) return null;

                  const isSelected = id === selectedId;
                  const config = COLORS.metrology;
                  
                  return (
                    <div
                      key={id}
                      onClick={() => selectNode(id)}
                      style={{ 
                        left: `${g.x - DSZ / 2}px`, 
                        top: `${g.y - DSZ / 2}px`,
                        width: `${DSZ}px`,
                        height: `${DSZ}px`
                      }}
                      className="absolute cursor-pointer transition-all duration-200 hover:scale-105 group select-none"
                    >
                      <div 
                        style={{ borderColor: config[1], backgroundColor: config[0] }}
                        className={`absolute inset-0 rounded-xl transform rotate-45 border-2 transition-all duration-200 ${
                          isSelected 
                            ? "ring-4 ring-blue-100 shadow-md border-blue-600 bg-blue-50/30" 
                            : "hover:shadow-sm"
                        }`}
                      />
                      <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-0.5 pointer-events-none">
                        <Microscope className="w-4 h-4 mb-0.5" style={{ color: config[1] }} />
                        <span title={node.name} className="text-[8.5px] font-extrabold text-slate-800 leading-[1.05] tracking-tight line-clamp-2 max-w-[58px]">
                          {(node.name || "QC").replace(/\s*QC$/, "")}
                        </span>
                      </div>
                    </div>
                  );
                })}

                {/* Add node slot button or wrap menu */}
                <div
                  style={{
                    left: `${nextSlotPos.x - CW / 2}px`,
                    top: `${nextSlotPos.y - NH / 2}px`,
                    width: `${CW}px`,
                    height: `${NH}px`
                  }}
                  className="absolute"
                >
                  {addMenuOpen ? (
                    <div className="w-full h-full bg-white border border-slate-200 rounded-xl p-2 flex flex-col justify-center gap-1 shadow-lg z-30">
                      <div className="text-[8px] font-extrabold uppercase tracking-widest text-slate-400 text-center mb-1">
                        Select Node Type
                      </div>
                      <button 
                        onClick={() => handleAddNode("process")}
                        className="w-full py-1 text-[10px] font-bold text-emerald-800 hover:bg-emerald-50 rounded-md transition-all cursor-pointer text-left px-2 flex items-center justify-between"
                      >
                        <span>Process Step</span>
                        <ChevronRight className="w-3 h-3" />
                      </button>
                      <button 
                        onClick={() => handleAddNode("metrology")}
                        className="w-full py-1 text-[10px] font-bold text-purple-800 hover:bg-purple-50 rounded-md transition-all cursor-pointer text-left px-2 flex items-center justify-between"
                      >
                        <span>Metrology QC</span>
                        <ChevronRight className="w-3 h-3" />
                      </button>
                      <button 
                        onClick={() => handleAddNode("material")}
                        className="w-full py-1 text-[10px] font-bold text-amber-800 hover:bg-amber-50 rounded-md transition-all cursor-pointer text-left px-2 flex items-center justify-between"
                      >
                        <span>Material Feed</span>
                        <ChevronRight className="w-3 h-3" />
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => setAddMenuOpen(true)}
                      className="w-full h-full border border-dashed border-slate-300 hover:border-slate-500 hover:bg-white rounded-xl text-xs font-bold text-slate-400 hover:text-slate-700 flex flex-col items-center justify-center gap-1 bg-slate-50/20 transition-all cursor-pointer"
                    >
                      <Plus className="w-5 h-5 stroke-[2.5]" />
                      <span>Add Node</span>
                    </button>
                  )}
                </div>
              </>
            )}

          </div>
        </div>
      </div>

      {/* Docked Inspection Sidebar panel */}
      {panelOpen && selectedId && nodes[selectedId] && (
        <div className="w-full lg:w-[320px] flex-shrink-0 border-t lg:border-t-0 lg:border-l border-slate-200 bg-slate-50 p-5 flex flex-col max-h-[560px] lg:max-h-none overflow-y-auto">
          
          {/* Header Action */}
          <div className="flex items-center justify-between border-b border-slate-200 pb-3 mb-4">
            <span className="text-[10px] tracking-widest text-slate-400 uppercase font-extrabold">
              Node Parameters
            </span>
            <button 
              onClick={() => setPanelOpen(false)}
              className="p-1 text-slate-400 hover:text-slate-700 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Node Meta */}
          <div className="space-y-4 flex-1">
            <div className="flex items-center gap-3">
              <span className="p-2 bg-white border border-slate-200 rounded-lg shadow-sm font-semibold text-slate-800">
                {selectedId}
              </span>
              <input
                type="text"
                value={nodes[selectedId].name}
                onChange={(e) => handleUpdateField("name", e.target.value)}
                placeholder="Name of this step"
                className="flex-1 bg-white border border-slate-200 focus:border-slate-400 rounded-lg px-2.5 py-1.5 text-xs font-bold text-slate-900 shadow-sm outline-none"
              />
            </div>

            {/* What happens here / Description */}
            <div>
              <label className="text-[9.5px] font-bold text-slate-400 uppercase tracking-wider mb-1 block select-none">
                Process / Check Description
              </label>
              <textarea
                rows={2}
                value={nodes[selectedId].desc}
                onChange={(e) => handleUpdateField("desc", e.target.value)}
                placeholder="Briefly explain what this step models or validates. The AI reads this context..."
                className="w-full bg-white border border-slate-200 focus:border-slate-400 rounded-lg p-2 text-xs text-slate-700 shadow-sm outline-none resize-none leading-relaxed"
              />
            </div>

            {/* Equipment / Instruments Section */}
            <div>
              <label className="text-[9.5px] font-bold text-slate-400 uppercase tracking-wider mb-2 block select-none">
                {nodes[selectedId].role === "metrology" || nodes[selectedId].role === "release" ? "QC Instruments" : "Active Plant Equipment"}
              </label>
              <div className="space-y-3 mb-2">
                {nodes[selectedId].equip.map((eq, eqIdx) => {
                  return (
                    <div key={eqIdx} className="border border-slate-200 bg-white rounded-lg p-3 shadow-sm space-y-2">
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={eq.name}
                          onChange={(e) => handleUpdateEquip(eqIdx, "name", e.target.value)}
                          placeholder="Device / Probe Name"
                          className="flex-1 bg-slate-50 border border-slate-200 focus:border-slate-400 rounded px-2 py-1 text-xs font-bold text-slate-800 outline-none"
                        />
                        {nodes[selectedId].equip.length > 1 && (
                          <button 
                            onClick={() => handleDelEquip(eqIdx)}
                            className="p-1 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded transition-all cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      {/* Connection state options */}
                      {eq.connected ? (
                        <div className="flex items-center justify-between text-xs bg-emerald-50 text-emerald-800 border border-emerald-100 rounded px-2 py-1 font-semibold">
                          <code className="text-[10px] font-mono font-extrabold">{eq.table}</code>
                          <div className="flex items-center gap-1.5">
                            <span className="text-[10px]">{eq.tags} tags</span>
                            <button 
                              onClick={() => {
                                handleUpdateEquip(eqIdx, "connected", false);
                                handleUpdateEquip(eqIdx, "table", "");
                                handleUpdateEquip(eqIdx, "tags", 0);
                              }}
                              className="p-0.5 text-emerald-600 hover:text-red-600 rounded cursor-pointer"
                              title="Disconnect table"
                            >
                              <Unlink className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ) : eq.cs === 1 ? (
                        <div className="space-y-1.5 pt-1">
                          <div className="text-[8px] font-extrabold uppercase tracking-widest text-slate-400">
                            Select Cloud Integration:
                          </div>
                          <div className="grid grid-cols-4 gap-1.5">
                            {SOURCES.map(sc => (
                              <button
                                key={sc.id}
                                onClick={() => {
                                  handleUpdateEquip(eqIdx, "src", sc.id);
                                  handleUpdateEquip(eqIdx, "cs", 2);
                                }}
                                className="p-1 bg-slate-50 border border-slate-200 hover:border-blue-400 hover:bg-white rounded text-[9px] font-bold text-slate-700 text-center flex flex-col items-center gap-1 cursor-pointer"
                              >
                                <span>{sc.name}</span>
                              </button>
                            ))}
                          </div>
                        </div>
                      ) : eq.cs === 2 ? (
                        <div className="space-y-2 pt-1">
                          <div className="text-[9px] font-bold text-blue-700 flex items-center justify-between">
                            <span>Bespoke connection suggested</span>
                            <button 
                              onClick={() => handleUpdateEquip(eqIdx, "cs", 1)}
                              className="text-slate-400 text-[8px]"
                            >
                              back
                            </button>
                          </div>
                          <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 p-1.5 rounded text-[10px] font-semibold text-slate-600">
                            <code className="flex-1 font-mono">{nodes[selectedId].role === "metrology" || nodes[selectedId].role === "release" ? "LIMS" : "PROD"}.{nodes[selectedId].name.toUpperCase().replace(/\s+/g, "_") || "STEP"}_QC</code>
                            <button
                              onClick={() => {
                                const sc = SOURCES.find(s => s.id === eq.src) || SOURCES[0];
                                const isQC = nodes[selectedId].role === "metrology" || nodes[selectedId].role === "release";
                                const tbl = `${isQC ? "LIMS" : sc.pfx}.${nodes[selectedId].name.toUpperCase().replace(/\s+/g, "_") || "STEP"}_QC`;
                                handleUpdateEquip(eqIdx, "table", tbl);
                                handleUpdateEquip(eqIdx, "tags", sc.tags);
                                handleUpdateEquip(eqIdx, "connected", true);
                                handleUpdateEquip(eqIdx, "cs", 0);
                              }}
                              className="px-2 py-1 bg-slate-900 text-white rounded text-[9px] font-bold flex items-center gap-1 cursor-pointer"
                            >
                              <Download className="w-2.5 h-2.5" /> Bind
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          onClick={() => handleUpdateEquip(eqIdx, "cs", 1)}
                          className="w-full py-1 bg-slate-50 hover:bg-slate-100 border border-dashed border-slate-300 rounded text-[10px] font-bold text-slate-600 flex items-center justify-center gap-1 transition-all cursor-pointer"
                        >
                          <Link className="w-3 h-3 text-slate-400" /> Connect database source
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              <button
                onClick={handleAddEquip}
                className="w-full py-1.5 text-[10px] font-bold text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-slate-200 border-dashed rounded-lg flex items-center justify-center gap-1 transition-all cursor-pointer"
              >
                + Add Equipment Unit
              </button>
            </div>

            {/* Metrology Measured responses */}
            {(nodes[selectedId].role === "metrology" || nodes[selectedId].role === "release" || nodes[selectedId].role === "outcome") && (
              <div>
                <label className="text-[9.5px] font-bold text-slate-400 uppercase tracking-wider mb-2 block select-none">
                  Measured Analytics
                </label>
                <div className="space-y-1.5 mb-2">
                  {nodes[selectedId].analytics.map((ana, anaIdx) => (
                    <div key={anaIdx} className="flex items-center gap-2">
                      <input
                        type="text"
                        value={ana}
                        onChange={(e) => handleUpdateAnalytic(anaIdx, e.target.value)}
                        placeholder="e.g. PSD D50"
                        className="flex-1 bg-white border border-slate-200 focus:border-slate-400 rounded-lg px-2.5 py-1 text-xs text-slate-800 shadow-sm outline-none"
                      />
                      <button 
                        onClick={() => handleDelAnalytic(anaIdx)}
                        className="p-1 text-slate-400 hover:text-red-600 rounded transition-all cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
                <button
                  onClick={handleAddAnalytic}
                  className="w-full py-1 text-[10px] font-bold text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-slate-200 border-dashed rounded-lg flex items-center justify-center gap-1 transition-all cursor-pointer"
                >
                  + Add Analytic
                </button>
              </div>
            )}

            {/* Knowledge base */}
            <div>
              <label className="text-[9.5px] font-bold text-slate-400 uppercase tracking-wider mb-2 block select-none">
                SOP Knowledge & Guardrails
              </label>
              <div className="space-y-2 mb-2">
                {nodes[selectedId].know.map((kn, knIdx) => (
                  <div key={knIdx} className="flex items-start gap-2">
                    <textarea
                      rows={1}
                      value={kn}
                      onChange={(e) => handleUpdateKnow(knIdx, e.target.value)}
                      placeholder="e.g. Target D50 < 18 um required"
                      className="flex-1 bg-white border border-slate-200 focus:border-slate-400 rounded-lg px-2.5 py-1 text-xs text-slate-700 shadow-sm outline-none resize-none leading-relaxed font-medium"
                    />
                    <button 
                      onClick={() => handleDelKnow(knIdx)}
                      className="p-1 text-slate-400 hover:text-red-600 rounded transition-all cursor-pointer mt-0.5"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => handleAddKnow("New SOP constraint rules")}
                  className="py-1 text-[9.5px] font-bold text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-slate-200 border-dashed rounded-lg flex items-center justify-center gap-1 transition-all cursor-pointer"
                >
                  + Add rule
                </button>
                <button
                  onClick={() => handleAddKnow("Standard SOP Document.pdf")}
                  className="py-1 text-[9.5px] font-bold text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-slate-200 border-dashed rounded-lg flex items-center justify-center gap-1 transition-all cursor-pointer"
                >
                  + Attach doc
                </button>
              </div>
            </div>

            {/* Delete entire node */}
            <div className="pt-4 border-t border-slate-200">
              <button
                onClick={() => handleDeleteNode(selectedId)}
                className="w-full py-2 bg-red-50 hover:bg-red-100 text-red-700 border border-red-100 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-1.5"
              >
                <Trash2 className="w-4 h-4" />
                Delete Node
              </button>
            </div>

            {/* Troubleshooting AI Prompt */}
            <div className="pt-4">
              <button
                onClick={() => {
                  const node = nodes[selectedId];
                  const eqDetails = node.equip.map(e => `${e.name} (${e.connected ? "connected " + e.table : "disconnected"})`).join("; ");
                  onAskAIAboutNode(
                    node.name,
                    `Inspecting ${node.role} node on Plant Canvas Map. Description: ${node.desc}. Equipment: ${eqDetails}. Measured analytics: ${node.analytics.join(", ") || "none"}. Knowledge base: ${node.know.join("; ") || "none"}.`
                  );
                }}
                className="w-full py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-bold tracking-wider uppercase transition-all cursor-pointer flex items-center justify-center gap-1.5 shadow-sm"
              >
                <Sparkles className="w-3.5 h-3.5 text-blue-400 animate-pulse" />
                Troubleshoot with AI
              </button>
            </div>

          </div>

        </div>
      )}

    </div>
  );
}
