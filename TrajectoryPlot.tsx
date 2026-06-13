
import React from 'react';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, ReferenceLine, AreaChart, Area } from 'recharts';
import { TrajectoryPoint } from '../types';
import { COLORS } from '../constants';

interface Props {
  data: TrajectoryPoint[];
  maxAltitude: number;
}

const TrajectoryPlot: React.FC<Props> = ({ data, maxAltitude }) => {
  return (
    <div className="w-full h-64 bg-slate-900/50 p-4 rounded-xl border border-slate-700/50">
      <h3 className="text-xs font-orbitron mb-4 text-slate-400 uppercase">Altitude vs Range</h3>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 5, right: 20, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="colorAlt" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor={COLORS.neonCyan} stopOpacity={0.3}/>
              <stop offset="95%" stopColor={COLORS.neonCyan} stopOpacity={0}/>
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
          <XAxis 
            dataKey="range" 
            stroke="#94a3b8" 
            fontSize={10} 
            label={{ value: 'Range (km)', position: 'insideBottomRight', offset: -5, fontSize: 10, fill: '#64748b' }}
          />
          <YAxis 
            stroke="#94a3b8" 
            fontSize={10}
            label={{ value: 'Altitude (km)', angle: -90, position: 'insideLeft', fontSize: 10, fill: '#64748b' }}
          />
          <Tooltip 
            contentStyle={{ backgroundColor: '#0f172a', border: '1px solid #334155', borderRadius: '8px', fontSize: '11px' }}
            itemStyle={{ color: COLORS.neonCyan }}
          />
          <ReferenceLine y={maxAltitude} stroke={COLORS.alertAmber} strokeDasharray="3 3" label={{ position: 'right', value: 'Ceiling', fill: COLORS.alertAmber, fontSize: 10 }} />
          <Area type="monotone" dataKey="altitude" stroke={COLORS.neonCyan} strokeWidth={2} fillOpacity={1} fill="url(#colorAlt)" dot={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
};

export default TrajectoryPlot;
