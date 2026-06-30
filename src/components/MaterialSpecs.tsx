import React, { useState } from "react";
import { 
  Plus, Edit3, Trash2, Download, RefreshCw, Sliders,
  Sparkles, Table, Activity, TrendingDown, HelpCircle, 
  Info, Check, Save, RotateCcw
} from "lucide-react";
import { MaterialSpec } from "../types";
import { INITIAL_MATERIAL_SPECS } from "../data";

interface MaterialSpecsProps {
  onAskAIAboutSpec: (specName: string, specDetails: string) => void;
}

export default function MaterialSpecs({ onAskAIAboutSpec }: MaterialSpecsProps) {
  const [specs, setSpecs] = useState<MaterialSpec[]>(INITIAL_MATERIAL_SPECS);
  const [selectedSpecId, setSelectedSpecId] = useState<string>("g1");
  const [filterType, setFilterType] = useState<string>("All");
  const [searchTerm, setSearchTerm] = useState<string>("");

  // Edit/Add State
  const [isAdding, setIsAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<Partial<MaterialSpec>>({});

  // AI Optimizer State
  const [optimizerGrade, setOptimizerGrade] = useState<string>("g1");
  const [optimizeD50, setOptimizeD50] = useState<number>(15.2);
  const [optimizeTap, setOptimizeTap] = useState<number>(1.05);
  const [optimizeSSA, setOptimizeSSA] = useState<number>(2.2);
  const [optimizeD002, setOptimizeD002] = useState<number>(0.3356);
  const [optimizeCapacity, setOptimizeCapacity] = useState<number>(355);
  const [optimizeICE, setOptimizeICE] = useState<number>(94.2);
  
  const [isOptimizing, setIsOptimizing] = useState(false);
  const [optimizationReport, setOptimizationReport] = useState<string | null>(null);

  const selectedSpec = specs.find(s => s.id === selectedSpecId) || specs[0];

  // Filters
  const filteredSpecs = specs.filter(s => {
    const matchesFilter = filterType === "All" || s.type === filterType;
    const matchesSearch = s.name.toLowerCase().includes(searchTerm.toLowerCase()) || 
                          s.description.toLowerCase().includes(searchTerm.toLowerCase());
    return matchesFilter && matchesSearch;
  });

  const handleSelectGradeForOptimizer = (id: string) => {
    const target = specs.find(s => s.id === id);
    if (target) {
      setOptimizerGrade(id);
      setOptimizeD50(target.d50);
      setOptimizeTap(target.tapDensity);
      setOptimizeSSA(target.ssa);
      setOptimizeD002(target.d002);
      setOptimizeCapacity(target.capacity);
      setOptimizeICE(target.ice);
      setOptimizationReport(null);
    }
  };

  const handleStartEdit = (spec: MaterialSpec) => {
    setEditingId(spec.id);
    setEditForm({ ...spec });
  };

  const handleSaveEdit = () => {
    if (editingId && editForm.name) {
      setSpecs(prev => prev.map(s => {
        if (s.id === editingId) {
          const updated = { ...s, ...editForm } as MaterialSpec;
          // Regenerate decay curve if cycle life changed
          if (editForm.cycleLife !== s.cycleLife) {
            updated.decayCurve = generateDecayCurve(editForm.cycleLife || 2000, 1.2);
          }
          return updated;
        }
        return s;
      }));
      setEditingId(null);
      setEditForm({});
    }
  };

  const handleDeleteSpec = (id: string) => {
    if (confirm("Are you sure you want to delete this material specification?")) {
      setSpecs(prev => prev.filter(s => s.id !== id));
      if (selectedSpecId === id) {
        setSelectedSpecId(specs[0]?.id || "");
      }
    }
  };

  const handleStartAdd = () => {
    setIsAdding(true);
    setEditForm({
      name: "GIPL-New-Grade",
      type: "Synthetic",
      description: "Custom engineered graphite grade.",
      d50: 16.0,
      tapDensity: 1.02,
      ssa: 2.1,
      capacity: 358,
      ice: 93.5,
      d002: 0.3356,
      cycleLife: 3000
    });
  };

  const handleSaveAdd = () => {
    if (editForm.name) {
      const newId = `g-${Date.now()}`;
      const newSpec: MaterialSpec = {
        id: newId,
        name: editForm.name,
        type: editForm.type as any || "Synthetic",
        description: editForm.description || "",
        d50: Number(editForm.d50) || 16.0,
        tapDensity: Number(editForm.tapDensity) || 1.0,
        ssa: Number(editForm.ssa) || 2.0,
        capacity: Number(editForm.capacity) || 355,
        ice: Number(editForm.ice) || 93.0,
        d002: Number(editForm.d002) || 0.3356,
        cycleLife: Number(editForm.cycleLife) || 3000,
        decayCurve: generateDecayCurve(Number(editForm.cycleLife) || 3000, 1.2)
      };
      setSpecs(prev => [...prev, newSpec]);
      setSelectedSpecId(newId);
      setIsAdding(false);
      setEditForm({});
    }
  };

  const generateDecayCurve = (maxCycle: number, rate: number) => {
    const data = [];
    const steps = 10;
    for (let i = 0; i <= steps; i++) {
      const cycle = Math.round((maxCycle / steps) * i);
      const factor = i / steps;
      const capacity = Math.round((100 - (20 * Math.pow(factor, rate))) * 10) / 10;
      data.push({ cycle, capacity });
    }
    return data;
  };

  // Run AI optimization analysis
  const handleRunOptimization = async () => {
    setIsOptimizing(true);
    setOptimizationReport(null);
    try {
      const gradeName = specs.find(s => s.id === optimizerGrade)?.name || "Synthetic base";
      const response = await fetch("/api/gemini/optimize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentGrade: gradeName,
          targetSpecs: {
            d50: optimizeD50,
            tapDensity: optimizeTap,
            ssa: optimizeSSA,
            d002: optimizeD002,
            capacity: optimizeCapacity,
            ice: optimizeICE
          }
        })
      });
      const data = await response.json();
      if (data.error) throw new Error(data.error);
      setOptimizationReport(data.report);
    } catch (err: any) {
      console.error(err);
      setOptimizationReport(`Failed to generate report: ${err.message || "Unknown error"}`);
    } finally {
      setIsOptimizing(false);
    }
  };

  // CSV Exporter
  const handleExportCSV = () => {
    let csv = "Product Grade,Type,D50 (um),Tap Density (g/cm3),Specific Surface Area (BET m2/g),Reversible Capacity (mAh/g),ICE (%),d002 spacing (nm),Cycle Life (80% SOH at 1C)\n";
    specs.forEach(s => {
      csv += `"${s.name}","${s.type}",${s.d50},${s.tapDensity},${s.ssa},${s.capacity},${s.ice},${s.d002},${s.cycleLife}\n`;
    });
    
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", "GIPL_Material_Specs.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Render responsive SVG decay curve chart
  const renderSVGChart = (spec: MaterialSpec) => {
    if (!spec || !spec.decayCurve) return null;
    const padding = 40;
    const w = 450;
    const h = 200;

    const maxCycle = spec.cycleLife;
    const getX = (cycle: number) => padding + (cycle / maxCycle) * (w - padding * 2);
    const getY = (capacity: number) => {
      // Scale from 70% to 100% capacity
      const minCap = 70;
      const maxCap = 100;
      const scale = (capacity - minCap) / (maxCap - minCap);
      return h - padding - scale * (h - padding * 2);
    };

    // Build SVG Path
    const points = spec.decayCurve.map(pt => `${getX(pt.cycle)},${getY(pt.capacity)}`);
    const pathD = `M ${points.join(" L ")}`;

    return (
      <svg className="w-full h-full" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="xMidYMid meet">
        {/* Grids and labels */}
        {[70, 80, 90, 100].map(val => (
          <g key={val} className="opacity-40">
            <line 
              x1={padding} 
              y1={getY(val)} 
              x2={w - padding} 
              y2={getY(val)} 
              stroke="#4B5563" 
              strokeWidth="0.5" 
              strokeDasharray="4 2"
            />
            <text 
              x={padding - 8} 
              y={getY(val) + 4} 
              fill="#9CA3AF" 
              fontSize="9" 
              fontFamily="monospace"
              textAnchor="end"
            >
              {val}%
            </text>
          </g>
        ))}

        {/* X Axis division lines */}
        {[0, 0.25, 0.5, 0.75, 1].map((ratio, idx) => {
          const cycle = Math.round(maxCycle * ratio);
          return (
            <g key={idx} className="opacity-40">
              <line 
                x1={getX(cycle)} 
                y1={getY(100)} 
                x2={getX(cycle)} 
                y2={h - padding} 
                stroke="#4B5563" 
                strokeWidth="0.5" 
              />
              <text 
                x={getX(cycle)} 
                y={h - padding + 15} 
                fill="#9CA3AF" 
                fontSize="8" 
                fontFamily="monospace"
                textAnchor="middle"
              >
                {cycle}
              </text>
            </g>
          );
        })}

        {/* Axis Titles */}
        <text 
          x={w / 2} 
          y={h - 5} 
          fill="#9CA3AF" 
          fontSize="9" 
          textAnchor="middle"
          className="font-semibold"
        >
          Cycle Number (C-rate dependent)
        </text>

        <text 
          x={10} 
          y={20} 
          fill="#9CA3AF" 
          fontSize="8" 
          transform={`rotate(-90 10,20)`}
          className="font-semibold"
        >
          SOH Capacity Retention
        </text>

        {/* Fill Under Curve */}
        {spec.decayCurve.length > 0 && (
          <path
            d={`${pathD} L ${getX(maxCycle)},${getY(70)} L ${getX(0)},${getY(70)} Z`}
            fill="url(#grad-decay)"
            className="opacity-15"
          />
        )}

        {/* Linear gradient definition for decay curve fill */}
        <defs>
          <linearGradient id="grad-decay" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#10B981" />
            <stop offset="100%" stopColor="#EF4444" stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* Decay Curve Line */}
        <path 
          d={pathD} 
          fill="none" 
          stroke={spec.type === "Synthetic" ? "#10B981" : spec.type === "Natural" ? "#D97706" : "#EC4899"} 
          strokeWidth="2.5" 
          strokeLinecap="round"
        />

        {/* SOH 80% Threshold Line */}
        <line
          x1={padding}
          y1={getY(80)}
          x2={w - padding}
          y2={getY(80)}
          stroke="#EF4444"
          strokeWidth="1.2"
          strokeDasharray="5 3"
          className="opacity-70 animate-pulse"
        />
        <text 
          x={w - padding - 5} 
          y={getY(80) - 4} 
          fill="#EF4444" 
          fontSize="7" 
          fontFamily="monospace" 
          textAnchor="end"
        >
          80% SOH Limit
        </text>

        {/* Data points */}
        {spec.decayCurve.map((pt, idx) => (
          <circle
            key={idx}
            cx={getX(pt.cycle)}
            cy={getY(pt.capacity)}
            r="3"
            fill="#111827"
            stroke={spec.type === "Synthetic" ? "#34D399" : spec.type === "Natural" ? "#F59E0B" : "#F472B6"}
            strokeWidth="1.5"
            className="cursor-pointer hover:r-5 transition-all duration-150"
            title={`${pt.cycle} cycles: ${pt.capacity}% retention`}
          />
        ))}
      </svg>
    );
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 bg-transparent text-slate-800">
      {/* LEFT COLUMN: SPECS SPREADSHEET TABLE & DECAY GRAPH */}
      <div className="xl:col-span-8 space-y-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-4">
            <div>
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Table className="w-5 h-5 text-blue-600" />
                Interactive Material Specs Sheet
              </h3>
              <p className="text-xs text-slate-500">
                Manage battery-grade anode specifications. Preserves active materials science and limits.
              </p>
            </div>
            
            <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
              <button
                onClick={handleExportCSV}
                className="text-xs py-2 px-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold uppercase tracking-wider rounded-lg border border-slate-200 transition-all cursor-pointer flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                Export
              </button>
              <button
                onClick={handleStartAdd}
                disabled={isAdding || !!editingId}
                className="text-xs py-2 px-3 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg text-white font-bold uppercase tracking-widest cursor-pointer shadow-sm transition-all flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Grade
              </button>
            </div>
          </div>

          {/* Filters Area */}
          <div className="flex flex-col sm:flex-row gap-3 mb-4">
            <input 
              type="text"
              placeholder="Search specifications..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="flex-1 text-xs bg-white border border-slate-200 focus:border-slate-400 focus:ring-1 focus:ring-slate-400 rounded-lg px-3 py-2 text-slate-800 outline-none placeholder-slate-400 shadow-sm"
            />
            
            <div className="flex items-center gap-1 bg-slate-100 p-1 border border-slate-200 rounded-lg">
              {["All", "Synthetic", "Natural", "Composite"].map(t => (
                <button
                  key={t}
                  onClick={() => setFilterType(t)}
                  className={`text-[11px] font-bold px-2.5 py-1 rounded-md transition-all ${
                    filterType === t 
                      ? "bg-slate-950 text-white shadow-sm" 
                      : "text-slate-500 hover:text-slate-900"
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          {/* Dynamic Table with Edit Form Capability */}
          <div className="overflow-x-auto border border-slate-200 rounded-lg bg-white shadow-sm">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 text-slate-500 font-bold uppercase tracking-widest text-[10px] border-b-2 border-slate-900 select-none">
                  <th className="p-3">Product Grade</th>
                  <th className="p-3">Type</th>
                  <th className="p-3 text-right">D50 (µm)</th>
                  <th className="p-3 text-right">TD (g/cm³)</th>
                  <th className="p-3 text-right">SSA (m²/g)</th>
                  <th className="p-3 text-right">Cap (mAh/g)</th>
                  <th className="p-3 text-right">ICE (%)</th>
                  <th className="p-3 text-right">d002 (nm)</th>
                  <th className="p-3 text-right text-emerald-700">Cycle Life</th>
                  <th className="p-3 text-center">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {/* Adding Row Inline */}
                {isAdding && (
                  <tr className="bg-blue-50/40 animate-fade-in font-medium text-slate-800">
                    <td className="p-2">
                      <input 
                        type="text" 
                        value={editForm.name} 
                        onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                        className="w-full bg-white border border-blue-500 rounded px-1.5 py-1 text-xs font-mono text-slate-800"
                      />
                    </td>
                    <td className="p-2">
                      <select 
                        value={editForm.type} 
                        onChange={(e) => setEditForm({ ...editForm, type: e.target.value as any })}
                        className="bg-white border border-slate-200 text-slate-700 text-[11px] rounded p-1"
                      >
                        <option value="Synthetic">Synthetic</option>
                        <option value="Natural">Natural</option>
                        <option value="Composite">Composite</option>
                      </select>
                    </td>
                    <td className="p-2 text-right">
                      <input 
                        type="number" step="0.1" 
                        value={editForm.d50} 
                        onChange={(e) => setEditForm({ ...editForm, d50: Number(e.target.value) })}
                        className="w-14 bg-white border border-slate-200 text-right rounded p-1"
                      />
                    </td>
                    <td className="p-2 text-right">
                      <input 
                        type="number" step="0.01" 
                        value={editForm.tapDensity} 
                        onChange={(e) => setEditForm({ ...editForm, tapDensity: Number(e.target.value) })}
                        className="w-14 bg-white border border-slate-200 text-right rounded p-1"
                      />
                    </td>
                    <td className="p-2 text-right">
                      <input 
                        type="number" step="0.1" 
                        value={editForm.ssa} 
                        onChange={(e) => setEditForm({ ...editForm, ssa: Number(e.target.value) })}
                        className="w-14 bg-white border border-slate-200 text-right rounded p-1"
                      />
                    </td>
                    <td className="p-2 text-right">
                      <input 
                        type="number" 
                        value={editForm.capacity} 
                        onChange={(e) => setEditForm({ ...editForm, capacity: Number(e.target.value) })}
                        className="w-16 bg-white border border-slate-200 text-right rounded p-1"
                      />
                    </td>
                    <td className="p-2 text-right">
                      <input 
                        type="number" step="0.1" 
                        value={editForm.ice} 
                        onChange={(e) => setEditForm({ ...editForm, ice: Number(e.target.value) })}
                        className="w-16 bg-white border border-slate-200 text-right rounded p-1"
                      />
                    </td>
                    <td className="p-2 text-right">
                      <input 
                        type="number" step="0.0001" 
                        value={editForm.d002} 
                        onChange={(e) => setEditForm({ ...editForm, d002: Number(e.target.value) })}
                        className="w-16 bg-white border border-slate-200 text-right rounded p-1"
                      />
                    </td>
                    <td className="p-2 text-right">
                      <input 
                        type="number" 
                        value={editForm.cycleLife} 
                        onChange={(e) => setEditForm({ ...editForm, cycleLife: Number(e.target.value) })}
                        className="w-16 bg-white border border-blue-500 text-right rounded p-1"
                      />
                    </td>
                    <td className="p-2 text-center flex items-center justify-center gap-1">
                      <button onClick={handleSaveAdd} className="p-1 text-green-700 hover:bg-green-100 bg-green-50 rounded cursor-pointer border border-green-200">
                        <Check className="w-3.5 h-3.5" />
                      </button>
                      <button onClick={() => setIsAdding(false)} className="p-1 text-slate-500 hover:bg-slate-200 bg-slate-100 rounded cursor-pointer border border-slate-200">
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                )}

                {/* Main rows mapping */}
                {filteredSpecs.map((s) => {
                  const isEditing = editingId === s.id;
                  const isSelected = selectedSpecId === s.id;

                  return (
                    <tr 
                      key={s.id}
                      onClick={() => !isEditing && setSelectedSpecId(s.id)}
                      className={`hover:bg-slate-50/70 transition-colors cursor-pointer ${
                        isSelected && !isEditing ? "bg-blue-50/40 border-l-2 border-blue-600 font-semibold text-slate-900" : ""
                      } ${isEditing ? "bg-slate-50" : ""}`}
                    >
                      {isEditing ? (
                        <>
                          {/* Editing fields inline */}
                          <td className="p-2">
                            <input 
                              type="text" 
                              value={editForm.name} 
                              onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                              className="w-full bg-white border border-blue-500 rounded px-1.5 py-0.5 text-slate-800"
                            />
                          </td>
                          <td className="p-2">
                            <select 
                              value={editForm.type} 
                              onChange={(e) => setEditForm({ ...editForm, type: e.target.value as any })}
                              className="bg-white border border-slate-200 text-slate-800 rounded p-0.5"
                            >
                              <option value="Synthetic">Synthetic</option>
                              <option value="Natural">Natural</option>
                              <option value="Composite">Composite</option>
                            </select>
                          </td>
                          <td className="p-2 text-right">
                            <input 
                              type="number" step="0.1" 
                              value={editForm.d50} 
                              onChange={(e) => setEditForm({ ...editForm, d50: Number(e.target.value) })}
                              className="w-12 bg-white border border-slate-200 text-right rounded p-0.5"
                            />
                          </td>
                          <td className="p-2 text-right">
                            <input 
                              type="number" step="0.01" 
                              value={editForm.tapDensity} 
                              onChange={(e) => setEditForm({ ...editForm, tapDensity: Number(e.target.value) })}
                              className="w-12 bg-white border border-slate-200 text-right rounded p-0.5"
                            />
                          </td>
                          <td className="p-2 text-right">
                            <input 
                              type="number" step="0.1" 
                              value={editForm.ssa} 
                              onChange={(e) => setEditForm({ ...editForm, ssa: Number(e.target.value) })}
                              className="w-12 bg-white border border-slate-200 text-right rounded p-0.5"
                            />
                          </td>
                          <td className="p-2 text-right">
                            <input 
                              type="number" 
                              value={editForm.capacity} 
                              onChange={(e) => setEditForm({ ...editForm, capacity: Number(e.target.value) })}
                              className="w-14 bg-white border border-slate-200 text-right rounded p-0.5"
                            />
                          </td>
                          <td className="p-2 text-right">
                            <input 
                              type="number" step="0.1" 
                              value={editForm.ice} 
                              onChange={(e) => setEditForm({ ...editForm, ice: Number(e.target.value) })}
                              className="w-14 bg-white border border-slate-200 text-right rounded p-0.5"
                            />
                          </td>
                          <td className="p-2 text-right">
                            <input 
                              type="number" step="0.0001" 
                              value={editForm.d002} 
                              onChange={(e) => setEditForm({ ...editForm, d002: Number(e.target.value) })}
                              className="w-16 bg-white border border-slate-200 text-right rounded p-0.5"
                            />
                          </td>
                          <td className="p-2 text-right">
                            <input 
                              type="number" 
                              value={editForm.cycleLife} 
                              onChange={(e) => setEditForm({ ...editForm, cycleLife: Number(e.target.value) })}
                              className="w-14 bg-white border border-blue-500 text-right rounded p-0.5"
                            />
                          </td>
                          <td className="p-2 text-center flex items-center justify-center gap-1">
                            <button onClick={handleSaveEdit} className="p-1 text-blue-700 hover:bg-blue-100 bg-blue-50 rounded cursor-pointer border border-blue-200">
                              <Save className="w-3.5 h-3.5" />
                            </button>
                            <button onClick={() => setEditingId(null)} className="p-1 text-slate-500 hover:bg-slate-200 bg-slate-100 rounded cursor-pointer border border-slate-200">
                              <RotateCcw className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </>
                      ) : (
                        <>
                          <td className="p-3 font-bold text-slate-900 font-mono text-[12px]">{s.name}</td>
                          <td className="p-3">
                            <span className={`text-[10px] px-2 py-0.5 rounded-full font-semibold border ${
                              s.type === "Synthetic" 
                                ? "bg-emerald-50 text-emerald-700 border-emerald-200" 
                                : s.type === "Natural" 
                                ? "bg-amber-50 text-amber-700 border-amber-200"
                                : "bg-purple-50 text-purple-700 border-purple-200"
                            }`}>
                              {s.type}
                            </span>
                          </td>
                          <td className="p-3 text-right font-mono text-slate-600">{s.d50.toFixed(1)}</td>
                          <td className="p-3 text-right font-mono text-slate-600">{s.tapDensity.toFixed(2)}</td>
                          <td className="p-3 text-right font-mono text-slate-600">{s.ssa.toFixed(1)}</td>
                          <td className="p-3 text-right font-mono text-slate-600">{s.capacity}</td>
                          <td className="p-3 text-right font-mono text-slate-600">{s.ice.toFixed(1)}%</td>
                          <td className="p-3 text-right font-mono text-blue-700">{s.d002.toFixed(4)}</td>
                          <td className="p-3 text-right font-bold font-mono text-emerald-600">{s.cycleLife.toLocaleString()}</td>
                          <td className="p-3 text-center" onClick={(e) => e.stopPropagation()}>
                            <div className="flex items-center justify-center gap-1.5 opacity-80 hover:opacity-100">
                              <button 
                                onClick={() => handleStartEdit(s)}
                                className="p-1 text-slate-500 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer transition-colors border border-slate-200"
                                title="Edit specs"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button 
                                onClick={() => handleDeleteSpec(s.id)}
                                className="p-1 text-slate-500 hover:text-red-600 bg-red-50 hover:bg-red-100 rounded cursor-pointer transition-colors border border-red-200"
                                title="Delete specs"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Selected Grade SOH Decay Profile */}
        {selectedSpec && (
          <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 mb-3.5">
              <div>
                <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Activity className="w-4 h-4 text-rose-600" />
                  State of Health (SOH) Capacity Retention Decay Profile
                </h4>
                <p className="text-[11px] text-slate-500">
                  Interactive electrochemical cycle retention model for <span className="font-bold font-mono text-slate-900">{selectedSpec.name}</span> down to 80% SOH limit.
                </p>
              </div>
              
              <div className="text-[11px] py-1 px-2.5 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 font-bold uppercase tracking-wider">
                SOH Limit: <span className="text-emerald-700">{selectedSpec.cycleLife.toLocaleString()} cycles</span>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
              {/* Plot */}
              <div className="md:col-span-8 bg-slate-900 border border-slate-950 rounded-lg p-3 h-[220px] flex items-center justify-center shadow-inner">
                {renderSVGChart(selectedSpec)}
              </div>

              {/* Stats Card */}
              <div className="md:col-span-4 bg-slate-50 border border-slate-200 rounded-lg p-5 space-y-4 self-stretch flex flex-col justify-between">
                <div>
                  <h5 className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">
                    Grade Overview
                  </h5>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed font-medium">
                    {selectedSpec.description}
                  </p>
                </div>

                <div className="space-y-1.5 border-t border-slate-200 pt-3.5">
                  <div className="flex justify-between text-[11px] font-medium">
                    <span className="text-slate-500">Target D50:</span>
                    <span className="font-mono font-bold text-slate-900">{selectedSpec.d50} µm</span>
                  </div>
                  <div className="flex justify-between text-[11px] font-medium">
                    <span className="text-slate-500">Tap Density:</span>
                    <span className="font-mono font-bold text-slate-900">{selectedSpec.tapDensity} g/cm³</span>
                  </div>
                  <div className="flex justify-between text-[11px] font-medium">
                    <span className="text-slate-500">SSA (BET):</span>
                    <span className="font-mono font-bold text-slate-900">{selectedSpec.ssa} m²/g</span>
                  </div>
                  <div className="flex justify-between text-[11px] font-medium">
                    <span className="text-slate-500">d002 spacing:</span>
                    <span className="font-mono font-bold text-blue-700">{selectedSpec.d002} nm</span>
                  </div>
                </div>

                <button
                  onClick={() => onAskAIAboutSpec(
                    selectedSpec.name,
                    `Type: ${selectedSpec.type}, D50: ${selectedSpec.d50}um, Tap density: ${selectedSpec.tapDensity} g/cm3, BET SSA: ${selectedSpec.ssa} m2/g, Reversible capacity: ${selectedSpec.capacity} mAh/g, ICE: ${selectedSpec.ice}%, d002: ${selectedSpec.d002}nm, Cycle life: ${selectedSpec.cycleLife}`
                  )}
                  className="w-full text-xs font-bold uppercase tracking-wider py-2.5 bg-white hover:bg-slate-100 rounded border border-slate-200 text-slate-700 flex items-center justify-center gap-1.5 cursor-pointer transition-colors shadow-sm"
                >
                  <Sparkles className="w-3.5 h-3.5 text-blue-500 animate-pulse" />
                  Query Spec Science
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* RIGHT COLUMN: AI PROCESS & MATERIAL OPTIMIZER */}
      <div className="xl:col-span-4 bg-white border border-slate-200 rounded-xl p-5.5 shadow-sm self-start flex flex-col space-y-4">
        <div>
          <span className="text-[10px] font-bold text-blue-600 uppercase tracking-widest">Interactive Materials Solver</span>
          <h3 className="text-base font-bold text-slate-900 flex items-center gap-2 mt-0.5">
            <Sparkles className="w-5 h-5 text-blue-600" />
            AI Spec Optimizer
          </h3>
          <p className="text-xs text-slate-500 leading-relaxed">
            Adjust desired anode specifications and simulate how changes to milling, calcination, or crystal graphitization spacing alter forecasted electrochemical cycle life.
          </p>
        </div>

        {/* Base Grade Selector */}
        <div>
          <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block mb-1.5">
            Choose Base Grade to Optimize
          </label>
          <select
            value={optimizerGrade}
            onChange={(e) => handleSelectGradeForOptimizer(e.target.value)}
            className="w-full text-xs bg-slate-50 border border-slate-200 rounded-lg p-2.5 text-slate-800 outline-none font-semibold cursor-pointer"
          >
            {specs.map(s => (
              <option key={s.id} value={s.id}>{s.name} ({s.type})</option>
            ))}
          </select>
        </div>

        {/* Sizing & Microstructure sliders */}
        <div className="space-y-4 border-t border-slate-200 pt-4">
          <div className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">
            Microstructure & Sizing
          </div>

          {/* D50 */}
          <div>
            <div className="flex justify-between text-xs mb-1 font-semibold">
              <span className="text-slate-500">Particle Size D50:</span>
              <span className="font-mono font-bold text-slate-900">{optimizeD50.toFixed(1)} µm</span>
            </div>
            <input 
              type="range" min="8" max="25" step="0.1"
              value={optimizeD50}
              onChange={(e) => setOptimizeD50(Number(e.target.value))}
              className="w-full accent-slate-900 cursor-pointer"
            />
          </div>

          {/* Tap Density */}
          <div>
            <div className="flex justify-between text-xs mb-1 font-semibold">
              <span className="text-slate-500">Tap Density:</span>
              <span className="font-mono font-bold text-slate-900">{optimizeTap.toFixed(2)} g/cm³</span>
            </div>
            <input 
              type="range" min="0.7" max="1.3" step="0.01"
              value={optimizeTap}
              onChange={(e) => setOptimizeTap(Number(e.target.value))}
              className="w-full accent-slate-900 cursor-pointer"
            />
          </div>

          {/* SSA */}
          <div>
            <div className="flex justify-between text-xs mb-1 font-semibold">
              <span className="text-slate-500">BET SSA (Surface Area):</span>
              <span className="font-mono font-bold text-slate-900">{optimizeSSA.toFixed(1)} m²/g</span>
            </div>
            <input 
              type="range" min="1.0" max="6.0" step="0.1"
              value={optimizeSSA}
              onChange={(e) => setOptimizeSSA(Number(e.target.value))}
              className="w-full accent-slate-900 cursor-pointer"
            />
          </div>

          {/* d002 */}
          <div>
            <div className="flex justify-between text-xs mb-1 font-semibold">
              <span className="text-slate-500">Interplanar d002 Spacing:</span>
              <span className="font-mono font-bold text-blue-700">{optimizeD002.toFixed(4)} nm</span>
            </div>
            <input 
              type="range" min="0.3354" max="0.3365" step="0.0001"
              value={optimizeD002}
              onChange={(e) => setOptimizeD002(Number(e.target.value))}
              className="w-full accent-blue-600 cursor-pointer"
            />
            <span className="text-[9.5px] text-slate-400 block mt-1 leading-normal font-medium">
              Theoretical minimum is 0.3354 nm (pure single-crystal graphite).
            </span>
          </div>
        </div>

        {/* Electrochemical performance targets */}
        <div className="space-y-4 border-t border-slate-200 pt-4">
          <div className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">
            Target Performance
          </div>

          {/* Reversible Capacity */}
          <div>
            <div className="flex justify-between text-xs mb-1 font-semibold">
              <span className="text-slate-500">Reversible Capacity:</span>
              <span className="font-mono font-bold text-blue-700">{optimizeCapacity} mAh/g</span>
            </div>
            <input 
              type="range" min="320" max="450" step="1"
              value={optimizeCapacity}
              onChange={(e) => setOptimizeCapacity(Number(e.target.value))}
              className="w-full accent-blue-600 cursor-pointer"
            />
          </div>

          {/* Initial Coulombic Efficiency (ICE) */}
          <div>
            <div className="flex justify-between text-xs mb-1 font-semibold">
              <span className="text-slate-500">Initial Coulombic Eff (ICE):</span>
              <span className="font-mono font-bold text-blue-700">{optimizeICE.toFixed(1)}%</span>
            </div>
            <input 
              type="range" min="85.0" max="97.0" step="0.1"
              value={optimizeICE}
              onChange={(e) => setOptimizeICE(Number(e.target.value))}
              className="w-full accent-blue-600 cursor-pointer"
            />
          </div>
        </div>

        <button
          onClick={handleRunOptimization}
          disabled={isOptimizing}
          className="w-full text-xs font-bold uppercase tracking-widest py-3.5 px-4 bg-slate-900 hover:bg-slate-800 disabled:bg-slate-700 disabled:cursor-not-allowed text-white rounded-lg flex items-center justify-center gap-2 cursor-pointer shadow-sm transition-colors"
        >
          {isOptimizing ? (
            <>
              <RefreshCw className="w-4 h-4 animate-spin" />
              Running Materials Solver...
            </>
          ) : (
            <>
              <Sparkles className="w-4 h-4 text-amber-400 animate-pulse" />
              Simulate Process & Cycle Life
            </>
          )}
        </button>

        {/* Optimization results report panel */}
        {optimizationReport && (
          <div className="bg-slate-900 border border-slate-950 rounded-lg p-3.5 text-xs leading-relaxed max-h-[300px] overflow-y-auto font-mono text-slate-200 shadow-inner">
            <div className="flex items-center justify-between border-b border-slate-800 pb-1.5 mb-2 text-blue-400 font-bold uppercase tracking-wider text-[10px]">
              <span>Microstructure Solver Output</span>
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
            </div>
            <div className="whitespace-pre-wrap select-text markdown-body leading-relaxed text-slate-300">
              {optimizationReport}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
