import React from 'react';

export default function AnodeProfiler() {
  return (
    <div className="w-full h-full min-h-[1000px] bg-white rounded-xl overflow-hidden">
      <iframe 
        src="/profiler.html" 
        className="w-full h-full min-h-[1000px] border-none"
        title="Anode Prediction Profiler"
      />
    </div>
  );
}
