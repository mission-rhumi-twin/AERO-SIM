import React, { useState, useEffect, useCallback, useRef } from 'react';
import WindTunnel3D from './components/WindTunnel3D';
import { GeometryConfig, TunnelConfig, AeroResults, ChatMessage } from './types';
import { INITIAL_GEOMETRY, INITIAL_TUNNEL } from './constants';
import { solveAerodynamics } from './services/physicsEngine';
import { processAeroRequest, analyzeCADModel, parseInpConfiguration } from './services/geminiService';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader';
import * as THREE from 'three';

const MAX_STL_SIZE = 50 * 1024 * 1024; // 50MB safety limit

const App: React.FC = () => {
  const [geo, setGeo] = useState<GeometryConfig>(INITIAL_GEOMETRY);
  const [tunnel, setTunnel] = useState<TunnelConfig>(INITIAL_TUNNEL);
  const [results, setResults] = useState<AeroResults | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([
    { role: 'assistant', content: "Aerodynamic Terminal Online. Physics version 5.1 active: High-fidelity Cd(Re) skin-friction correlation implemented (OpenRocket standard). Ready for CAD import." }
  ]);
  const [input, setInput] = useState('');
  const [isAiThinking, setIsAiThinking] = useState(false);
  const [snapshot, setSnapshot] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const inpInputRef = useRef<HTMLInputElement>(null);

  const solve = useCallback(() => {
    const res = solveAerodynamics(geo, tunnel);
    setResults(res);
  }, [geo, tunnel]);

  useEffect(() => { solve(); }, [solve]);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > MAX_STL_SIZE) {
      setMessages(prev => [...prev, { 
        role: 'assistant', 
        content: `Error: File "${file.name}" is too large (${(file.size / 1024 / 1024).toFixed(1)}MB). Limit is 50MB.` 
      }]);
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const loader = new STLLoader();
        const geometry = loader.parse(event.target?.result as ArrayBuffer);
        
        geometry.computeVertexNormals();
        geometry.computeBoundingBox();
        const box = geometry.boundingBox!;
        const size = new THREE.Vector3();
        box.getSize(size);
        geometry.center();
        
        const maxDim = Math.max(size.x, size.y, size.z);
        // Standardize: Body length along X-axis
        if (size.y === maxDim) {
          geometry.rotateZ(Math.PI / 2);
        } else if (size.z === maxDim) {
          geometry.rotateY(-Math.PI / 2);
        }
        
        // Target display size ~10 units
        const targetDisplayLength = 10.0;
        const displayScale = targetDisplayLength / maxDim;
        
        // Auto-scale to meters if model seems to be in mm
        const physicsScale = maxDim > 50 ? 0.001 : 1.0; 
        const scaledLength = maxDim * physicsScale;
        const scaledDiameter = (Math.min(size.x, size.y, size.z) || (maxDim * 0.1)) * physicsScale;

        setGeo(prev => ({ 
          ...prev, 
          customMesh: geometry, 
          customAero: undefined,
          bodyLength: scaledLength, 
          bodyDiameter: scaledDiameter,
          cylindricalLength: scaledLength * 0.8,
          noseLength: scaledLength * 0.2,
          referenceArea: (Math.PI * Math.pow(scaledDiameter, 2)) / 4,
          finenessRatio: scaledLength / scaledDiameter,
          originalScale: displayScale,
          sourceType: 'stl',
          detectedDimensions: { x: size.x * 1000, y: size.y * 1000, z: size.z * 1000 } 
        }));

        setMessages(prev => [...prev, { 
          role: 'assistant', 
          content: `Model "${file.name}" imported. Length: ${(scaledLength * 1000).toFixed(1)}mm. Dashboard updated with new physics profile.` 
        }]);
      } catch (err) {
        console.error("STL Parse failed", err);
        setMessages(prev => [...prev, { 
          role: 'assistant', 
          content: "Critical error during CAD import. Please ensure the STL file is valid binary or ASCII." 
        }]);
      }
    };
    reader.readAsArrayBuffer(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleInpUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (event) => {
      const content = event.target?.result as string;
      setIsAiThinking(true);
      setMessages(prev => [...prev, { role: 'assistant', content: `Parsing configuration file: ${file.name}...` }]);
      
      const parsedData = await parseInpConfiguration(content);
      setIsAiThinking(false);
      
      if (parsedData) {
        setGeo(prev => ({ 
          ...prev, 
          ...parsedData, 
          sourceType: 'inp' 
        }));
        setMessages(prev => [...prev, { role: 'assistant', content: `Precision geometry locked from ${file.name}. Physics engine synchronized to .inp truth hierarchy.` }]);
      } else {
        setMessages(prev => [...prev, { role: 'assistant', content: "Failed to parse .inp file. Please check the format." }]);
      }
    };
    reader.readAsText(file);
    if (inpInputRef.current) inpInputRef.current.value = '';
  };

  const handleFlipModel = () => {
    if (!geo.customMesh) return;
    const newMesh = geo.customMesh.clone();
    newMesh.rotateY(Math.PI);
    setGeo(prev => ({ ...prev, customMesh: newMesh }));
    setMessages(prev => [...prev, { role: 'assistant', content: "Orientation inverted. Re-calculating flow vectors." }]);
  };

  const handleAiAnalyzeCAD = async () => {
    if (!snapshot) return;
    setIsAiThinking(true);
    const data = await analyzeCADModel(snapshot);
    setIsAiThinking(false);
    if (data) {
      setGeo(prev => ({ ...prev, customAero: data }));
      setMessages(prev => [...prev, { role: 'assistant', content: `AI Visual Audit: ${data.aiExplanation}` }]);
    }
  };

  const handleChat = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || isAiThinking) return;
    const userMsg = input.trim();
    setInput('');
    setMessages(prev => [...prev, { role: 'user', content: userMsg }]);
    
    setIsAiThinking(true);
    processAeroRequest(userMsg, geo, tunnel).then(aiResponse => {
      setIsAiThinking(false);
      if (aiResponse?.explanation) {
        setMessages(prev => [...prev, { role: 'assistant', content: aiResponse.explanation }]);
        if (aiResponse.suggestedGeometry) setGeo(prev => ({ ...prev, ...aiResponse.suggestedGeometry }));
      }
    });
  };

  return (
    <div className="flex flex-col h-screen bg-[#020617] text-slate-200 overflow-hidden font-inter relative">
      <div className="absolute inset-0 pointer-events-none bg-[radial-gradient(circle_at_50%_50%,rgba(6,182,212,0.15)_0%,transparent_100%)] opacity-40 z-0"></div>
      
      <header className="h-16 shrink-0 flex items-center justify-between px-8 border-b border-slate-800 bg-[#020617]/95 backdrop-blur-3xl z-50">
        <div className="flex items-center gap-4">
          <div className="w-10 h-10 bg-blue-600 rounded-2xl flex items-center justify-center shadow-[0_0_30px_rgba(37,99,235,0.4)] border border-blue-400/40">
            <svg className="w-6 h-6 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path d="M13 10V3L4 14h7v7l9-11h-7z" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/></svg>
          </div>
          <div>
            <h1 className="text-xl font-orbitron font-bold tracking-[0.4em] text-white">AEROSIM <span className="text-blue-400">PRO</span></h1>
            <p className="text-[9px] text-slate-500 font-mono tracking-widest uppercase font-bold">Digital Twin Platform v6.0</p>
          </div>
        </div>
        <div className="flex items-center gap-6">
          <button onClick={() => setGeo(INITIAL_GEOMETRY)} className="px-5 py-2 border border-slate-700 rounded-full text-[10px] font-bold uppercase hover:bg-slate-800 hover:border-cyan-500/50 transition-all">Reset Lab</button>
          <div className="flex items-center gap-6 text-[11px] font-mono text-slate-400 bg-slate-900/80 px-5 py-2.5 rounded-2xl border border-slate-800 shadow-xl ring-1 ring-white/5">
            <span className="flex items-center gap-2 text-cyan-400 font-bold uppercase"><span className="w-2.5 h-2.5 rounded-full bg-cyan-500 animate-pulse shadow-[0_0_10px_#06b6d4]"></span> {geo.customMesh ? 'CAD_DATA_LOCKED' : 'WIND_TUNNEL_READY'}</span>
          </div>
        </div>
      </header>

      <main className="flex-1 flex overflow-hidden z-10">
        <aside className="w-[24rem] shrink-0 border-r border-slate-800 flex flex-col bg-slate-950/60 backdrop-blur-2xl overflow-hidden shadow-2xl">
          <div className="flex-1 overflow-y-auto p-6 space-y-8 scrollbar-hide">
            
            <section className="space-y-6">
              <h2 className="text-[11px] font-orbitron uppercase text-blue-400 tracking-[0.2em] font-bold flex items-center gap-2">
                <span className="w-4 h-px bg-blue-500/50"></span> 00 INPUT HIERARCHY
              </h2>
              <div className="space-y-4">
                {/* INP Uploader - PRIMARY TRUTH */}
                <div 
                  onClick={() => inpInputRef.current?.click()}
                  className={`border-2 border-dashed rounded-[2rem] p-6 flex flex-col items-center justify-center gap-3 cursor-pointer transition-all ${geo.sourceType === 'inp' ? 'border-blue-500/50 bg-blue-500/5' : 'border-slate-800 hover:border-blue-500/60 bg-slate-900/50'}`}
                >
                  <div className={`p-3 rounded-2xl ${geo.sourceType === 'inp' ? 'bg-blue-500/20 text-blue-400' : 'bg-slate-800 text-slate-500'}`}>
                    <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>
                  </div>
                  <div className="text-center">
                    <span className="text-[11px] font-bold uppercase tracking-widest text-slate-200 block">Import .INP CONFIG</span>
                    <span className="text-[8px] text-slate-500 uppercase mt-1 block font-mono">PRIMARY PHYSICS TRUTH</span>
                  </div>
                  <input ref={inpInputRef} type="file" accept=".inp" className="hidden" onChange={handleInpUpload} />
                </div>

                {/* STL Uploader - VISUAL ONLY */}
                <div 
                  onClick={() => fileInputRef.current?.click()}
                  className={`border-2 border-dashed rounded-[2rem] p-6 flex flex-col items-center justify-center gap-3 cursor-pointer transition-all ${geo.customMesh ? 'border-emerald-500/50 bg-emerald-500/5' : 'border-slate-800 hover:border-emerald-500/60 bg-slate-900/50'}`}
                >
                  <div className={`p-3 rounded-2xl ${geo.customMesh ? 'bg-emerald-500/20 text-emerald-400' : 'bg-slate-800 text-slate-500'}`}>
                    <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path d="M21 16V8a2 2 0 00-1-1.73l-7-4a2 2 0 00-2 0l-7 4A2 2 0 003 8v8a2 2 0 001 1.73l7 4a2 2 0 002 0l7-4A2 2 0 0021 16z" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>
                  </div>
                  <div className="text-center">
                    <span className="text-[11px] font-bold uppercase tracking-widest text-slate-200 block">Import STL MESH</span>
                    <span className="text-[8px] text-slate-500 uppercase mt-1 block font-mono">VISUAL MAPPING ONLY</span>
                  </div>
                  <input ref={fileInputRef} type="file" accept=".stl" className="hidden" onChange={handleFileUpload} />
                </div>

                {geo.customMesh && (
                  <div className="grid grid-cols-1 gap-3">
                    <button 
                      onClick={handleAiAnalyzeCAD}
                      disabled={isAiThinking}
                      className="w-full py-5 bg-gradient-to-br from-purple-600 to-blue-700 hover:from-purple-500 hover:to-blue-600 text-white rounded-3xl text-[11px] font-bold uppercase shadow-2xl flex items-center justify-center gap-4 transition-all hover:scale-[1.02] active:scale-[0.98]"
                    >
                      {isAiThinking ? <div className="w-5 h-5 border-2 border-white/20 border-t-white rounded-full animate-spin"></div> : <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>}
                      {isAiThinking ? 'Processing...' : 'Run AI Vision Audit'}
                    </button>
                    <button 
                      onClick={handleFlipModel}
                      className="w-full py-3 border border-slate-700 hover:border-purple-500/50 hover:bg-slate-800 text-slate-400 hover:text-white rounded-2xl text-[10px] font-bold uppercase transition-all flex items-center justify-center gap-2"
                    >
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>
                      Invert Orientation
                    </button>
                  </div>
                )}
              </div>
            </section>

            <section className="space-y-6 pt-4 border-t border-slate-900/50">
              <h2 className="text-[11px] font-orbitron uppercase text-orange-400 tracking-[0.2em] font-bold flex items-center gap-2">
                <span className="w-4 h-px bg-orange-400/50"></span> 01 TUNNEL STATE
              </h2>
              <div className="space-y-6 bg-slate-900/40 p-6 rounded-[2.5rem] border border-slate-800/60 shadow-inner ring-1 ring-white/5">
                <div className="space-y-3">
                    <label className="text-[10px] text-slate-500 uppercase font-bold tracking-wider flex justify-between">Velocity (m/s) <span>{tunnel.velocity}</span></label>
                    <div className="flex gap-3">
                      <input type="range" min="0" max="1500" value={tunnel.velocity} onChange={e => setTunnel(p => ({...p, velocity: +e.target.value, mach: 0}))} className="flex-1 accent-orange-500 h-1.5 rounded-full bg-slate-800 mt-2"/>
                      <input type="number" min="0" max="5000" value={tunnel.velocity} onChange={e => setTunnel(p => ({...p, velocity: +e.target.value, mach: 0}))} className="w-20 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-[11px] font-mono text-orange-400 font-bold outline-none"/>
                    </div>
                </div>

                <div className="space-y-3">
                    <label className="text-[10px] text-slate-500 uppercase font-bold tracking-wider flex justify-between">Mach Number (M) <span>{tunnel.mach || (results?.atmosphere.soundSpeed ? (tunnel.velocity / results.atmosphere.soundSpeed).toFixed(3) : '0')}</span></label>
                    <div className="flex gap-3">
                      <input type="range" min="0" max="5" step="0.01" value={tunnel.mach} onChange={e => setTunnel(p => ({...p, mach: +e.target.value}))} className="flex-1 accent-red-500 h-1.5 rounded-full bg-slate-800 mt-2"/>
                      <input type="number" min="0" max="10" step="0.01" value={tunnel.mach} onChange={e => setTunnel(p => ({...p, mach: +e.target.value}))} className="w-20 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-[11px] font-mono text-red-500 font-bold outline-none"/>
                    </div>
                </div>

                <div className="space-y-3">
                    <label className="text-[10px] text-slate-500 uppercase font-bold tracking-wider flex justify-between">Altitude (m) <span>{tunnel.altitude}</span></label>
                    <div className="flex gap-3">
                      <input type="range" min="0" max="11000" step="100" value={tunnel.altitude} onChange={e => setTunnel(p => ({...p, altitude: +e.target.value}))} className="flex-1 accent-blue-500 h-1.5 rounded-full bg-slate-800 mt-2"/>
                      <input type="number" min="0" max="50000" value={tunnel.altitude} onChange={e => setTunnel(p => ({...p, altitude: +e.target.value}))} className="w-20 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-[11px] font-mono text-blue-400 font-bold outline-none"/>
                    </div>
                </div>

                <div className="space-y-3">
                    <label className="text-[10px] text-slate-500 uppercase font-bold tracking-wider flex justify-between">AoA (α) <span>{tunnel.aoa.toFixed(1)}°</span></label>
                    <div className="flex gap-3">
                      <input type="range" min="-15" max="15" step="0.1" value={tunnel.aoa} onChange={e => setTunnel(p => ({...p, aoa: +e.target.value}))} className="flex-1 accent-cyan-400 h-1.5 rounded-full bg-slate-800 mt-2"/>
                      <input type="number" min="-90" max="90" step="0.1" value={tunnel.aoa} onChange={e => setTunnel(p => ({...p, aoa: +e.target.value}))} className="w-20 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-[11px] font-mono text-cyan-400 font-bold outline-none"/>
                    </div>
                </div>

                <div className="flex items-center justify-between pt-2">
                  <span className="text-[10px] text-slate-500 uppercase font-bold tracking-wider">Engine Power State</span>
                  <button 
                    onClick={() => setTunnel(p => ({...p, powerOn: !p.powerOn}))}
                    className={`px-4 py-1.5 rounded-full text-[9px] font-bold uppercase transition-all border ${tunnel.powerOn ? 'bg-orange-500/20 text-orange-400 border-orange-500/50 shadow-[0_0_10px_rgba(249,115,22,0.3)]' : 'bg-slate-800 text-slate-500 border-slate-700'}`}
                  >
                    {tunnel.powerOn ? 'Power ON (Plume Active)' : 'Power OFF (Base Vacuum)'}
                  </button>
                </div>
              </div>
            </section>

            <section className="space-y-6 pt-4 border-t border-slate-900/50">
              <h2 className="text-[11px] font-orbitron uppercase text-green-400 tracking-[0.2em] font-bold flex items-center gap-2">
                <span className="w-4 h-px bg-green-400/50"></span> 02 SURFACE PHYSICS
              </h2>
              <div className="space-y-6 bg-slate-900/40 p-6 rounded-[2.5rem] border border-slate-800/60 shadow-inner ring-1 ring-white/5">
                <div className="space-y-3">
                  <label className="text-[10px] text-slate-500 uppercase font-bold tracking-wider flex justify-between">Roughness (k) <span>{geo.surfaceRoughness.toFixed(2)}</span></label>
                  <input type="range" min="0.5" max="10.0" step="0.1" value={geo.surfaceRoughness} onChange={e => setGeo(p => ({...p, surfaceRoughness: +e.target.value}))} className="w-full accent-purple-500 h-1.5 rounded-full bg-slate-800"/>
                </div>
              </div>
            </section>
          </div>

          <div className="h-80 bg-slate-950/95 border-t border-slate-800 flex flex-col overflow-hidden shrink-0 shadow-[0_-10px_30px_rgba(0,0,0,0.4)]">
            <div className="px-6 py-4 border-b border-slate-800 bg-slate-900/50 flex items-center justify-between">
              <div className="flex items-center gap-2"><div className="w-2.5 h-2.5 rounded-full bg-cyan-500 animate-pulse"></div><span className="text-[11px] font-orbitron font-bold text-cyan-400 tracking-wider uppercase">Mission Advisor</span></div>
            </div>
            <div className="flex-1 overflow-y-auto p-5 space-y-4 text-[11px] scrollbar-hide font-mono">
              {messages.map((m, i) => (
                <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                  <div className={`max-w-[90%] px-5 py-4 rounded-[1.5rem] border ${m.role === 'user' ? 'bg-cyan-600/10 text-cyan-50 border-cyan-500/20 shadow-lg' : 'bg-slate-800/50 border-slate-700/40 text-slate-300 shadow-md'}`}>
                    {m.content}
                  </div>
                </div>
              ))}
            </div>
            <form onSubmit={handleChat} className="p-5 bg-slate-950 border-t border-slate-800 flex gap-3">
              <input type="text" value={input} onChange={(e: any) => setInput(e.target.value)} placeholder="Query design audit..." className="flex-1 bg-slate-900/80 border border-slate-800 rounded-2xl px-5 py-3 text-[12px] focus:outline-none focus:border-cyan-500/50 transition-all font-medium ring-1 ring-white/5"/>
              <button className="w-12 h-12 bg-slate-800 hover:bg-cyan-900/30 rounded-2xl flex items-center justify-center transition-all border border-slate-700 hover:border-cyan-500/50"><svg className="w-5 h-5 text-cyan-400" fill="currentColor" viewBox="0 0 20 20"><path d="M10.894 2.553a1 1 0 00-1.788 0l-7 14a1 1 0 001.169 1.409l5-1.429A1 1 0 009 15.571V11a1 1 0 112 0v4.571a1 1 0 00.725.962l5 1.428a1 1 0 001.17-1.408l-7-14z"/></svg></button>
            </form>
          </div>
        </aside>

        <section className="flex-1 flex flex-col p-10 space-y-10 bg-[#010206] relative">
          <div className="flex-1 relative group rounded-[3rem] overflow-hidden shadow-[inset_0_0_100px_rgba(0,0,0,0.8)] border border-white/5">
            <WindTunnel3D geo={geo} velocity={tunnel.velocity} aoa={tunnel.aoa} setSnapshot={setSnapshot} />
            
          <div className="absolute top-12 right-12 p-8 bg-black/70 backdrop-blur-3xl border border-white/10 rounded-[3rem] shadow-2xl pointer-events-none ring-1 ring-white/10 transition-all group-hover:scale-[1.02]">
               <div className="text-[11px] font-orbitron text-blue-400 uppercase tracking-[0.3em] mb-2 font-bold flex items-center gap-2">
                 <div className="w-2 h-2 rounded-full bg-blue-500 animate-pulse shadow-[0_0_10px_rgba(59,130,246,0.8)]"></div>
                 Static Margin
               </div>
               <div className={`text-4xl font-mono font-bold ${results?.stability.isStable ? 'text-emerald-400' : 'text-rose-400'}`}>
                {(results?.stability.staticMargin || 0).toFixed(3)} 
                <span className="text-[14px] opacity-40 uppercase ml-3 font-orbitron">Cal</span>
               </div>
               <div className="mt-5 h-2.5 w-64 bg-slate-800/60 rounded-full overflow-hidden shadow-inner ring-1 ring-white/5">
                <div className={`h-full transition-all duration-1000 ${results?.stability.isStable ? 'bg-emerald-500 shadow-[0_0_20px_rgba(16,185,129,0.5)]' : 'bg-rose-500 shadow-[0_0_20px_rgba(244,63,94,0.5)]'}`} style={{ width: `${Math.min(100, Math.max(5, (results?.stability.staticMargin || 0) * 40))}%` }}></div>
               </div>
               <p className={`mt-4 text-[11px] font-mono font-bold uppercase tracking-[0.4em] text-center ${results?.stability.isStable ? 'text-emerald-500/80' : 'text-rose-500/80'}`}>
                {results?.stability.isStable ? 'STABLE_AIRFRAME' : 'VULNERABLE_MODE'}
               </p>
            </div>

            <div className="absolute bottom-12 right-12 p-8 bg-black/60 backdrop-blur-3xl border border-white/10 rounded-[3rem] shadow-2xl w-80 pointer-events-none ring-1 ring-white/10 transition-all group-hover:scale-[1.01] group-hover:bg-black/70">
              <h3 className="text-[11px] font-orbitron text-slate-400 uppercase tracking-[0.3em] mb-6 font-bold flex items-center gap-3">
                <div className="w-1.5 h-1.5 rounded-full bg-orange-500"></div> Drag Breakdown
              </h3>
              <div className="space-y-4">
                {[
                  { label: 'Nose Component', value: results?.dragBreakdown.nose, color: 'bg-orange-400' },
                  { label: 'Body Cylinder', value: results?.dragBreakdown.body, color: 'bg-blue-400' },
                  { label: 'Fin Assembly', value: results?.dragBreakdown.fins, color: 'bg-emerald-400' },
                  { label: 'Base Drag', value: results?.dragBreakdown.base, color: 'bg-purple-400' },
                  { label: 'Induced Drag', value: results?.dragBreakdown.induced, color: 'bg-cyan-400' },
                  { label: 'Wave (Transonic)', value: results?.dragBreakdown.wave, color: 'bg-red-400' },
                ].map(item => (
                  <div key={item.label} className="space-y-2">
                    <div className="flex justify-between items-baseline">
                      <span className="text-[9px] uppercase font-bold text-slate-400 tracking-widest">{item.label}</span>
                      <span className="text-[12px] font-mono text-slate-200">{(item.value || 0).toFixed(4)}</span>
                    </div>
                    <div className="h-1 bg-slate-800/40 rounded-full overflow-hidden">
                      <div className={`h-full ${item.color} shadow-[0_0_8px_currentColor]`} style={{ width: `${Math.min(100, (item.value || 0) * 1000)}%` }}></div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="absolute bottom-12 left-12 p-8 bg-slate-950/80 backdrop-blur-3xl border border-blue-500/20 rounded-[3rem] flex flex-col gap-6 min-w-[320px] shadow-2xl ring-1 ring-blue-500/10 transition-all hover:bg-slate-950/90 group/telemetry">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-2 h-6 bg-blue-500 rounded-full shadow-[0_0_15px_rgba(59,130,246,0.6)]"></div>
                    <span className="text-[12px] font-orbitron font-bold text-blue-400 uppercase tracking-[0.4em]">Geometric Truth</span>
                  </div>
                  <span className={`text-[9px] font-mono font-bold px-2 py-0.5 rounded-full border ${geo.sourceType === 'inp' ? 'text-blue-400 border-blue-500/30 bg-blue-500/10' : 'text-amber-400 border-amber-500/30 bg-amber-500/10'}`}>
                    {geo.sourceType === 'inp' ? 'ACTIVE_INP' : 'STL_VISUAL'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  {[
                    { label: 'Length (L)', value: geo.bodyLength.toFixed(3), unit: 'm' },
                    { label: 'Diameter (D)', value: geo.bodyDiameter.toFixed(3), unit: 'm' },
                    { label: 'Ref Area (S)', value: geo.referenceArea.toFixed(4), unit: 'm²' },
                    { label: 'Finness (f)', value: geo.finenessRatio.toFixed(2), unit: 'ratio' },
                    { label: 'Fin Span (b)', value: geo.finSemiSpan.toFixed(3), unit: 'm' },
                    { label: 'Sweep (Λ)', value: geo.finSweepAngle.toFixed(1), unit: 'deg' },
                  ].map(item => (
                    <div key={item.label} className="bg-slate-900/60 p-3 rounded-2xl border border-white/5 space-y-1">
                      <span className="text-[8px] text-slate-500 uppercase font-bold tracking-widest">{item.label}</span>
                      <div className="text-[12px] font-mono text-white font-bold">{item.value} <span className="text-[9px] opacity-40">{item.unit}</span></div>
                    </div>
                  ))}
                </div>
              </div>
          </div>

          <div className="h-52 grid grid-cols-5 gap-6">
            {[
              { label: 'Lift Vector', value: results?.forces.lift, unit: 'N', color: 'text-blue-400', meta: `C_L: ${results?.coefficients.cl.toFixed(3)}` },
              { label: 'Drag Force', value: results?.forces.drag, unit: 'N', color: 'text-rose-400', meta: `C_D: ${results?.coefficients.cd.toFixed(4)}` },
              { label: 'Dynamic Pressure', value: results?.dynamicPressure, unit: 'Pa', color: 'text-white', meta: `q = ½ρv²` },
              { label: 'Reynolds Number', value: results?.reynoldsNumber, unit: 'Re', color: 'text-emerald-400', meta: `Inertial/Viscous` },
              { label: 'Aero Efficiency', value: results?.stability.ldRatio, unit: 'L/D', color: 'text-amber-400', meta: `Lift/Drag Ratio` },
            ].map((stat, idx) => (
              <div key={idx} className="bg-slate-900/40 border border-slate-800/80 rounded-[3rem] p-6 flex flex-col justify-between hover:bg-slate-900/60 transition-all shadow-2xl group cursor-default ring-1 ring-white/5 hover:-translate-y-1">
                <span className="text-[10px] text-slate-500 uppercase font-orbitron font-bold tracking-[0.2em]">{stat.label}</span>
                <div className="flex flex-col gap-1 pt-2">
                  <span className={`text-3xl font-bold font-mono tracking-tighter ${stat.color}`}>
                    {idx === 3 ? (stat.value || 0).toExponential(2) : (stat.value || 0).toFixed(2)}
                  </span>
                  <span className="text-[11px] text-slate-600 font-bold uppercase">{stat.unit}</span>
                </div>
                <div className="pt-3 border-t border-slate-800/50 text-[10px] text-slate-500 font-mono italic truncate">{stat.meta}</div>
              </div>
            ))}
          </div>
        </section>

        <aside className="w-[22rem] shrink-0 border-l border-slate-800 bg-slate-950/60 backdrop-blur-2xl p-7 space-y-12 overflow-y-auto shadow-2xl scrollbar-hide">
           <div className="flex items-center gap-4 pb-5 border-b border-slate-800/80">
             <div className="w-2.5 h-6 bg-blue-500 rounded-full shadow-[0_0_15px_#3b82f6]"></div>
             <h2 className="text-[14px] font-orbitron font-bold text-slate-100 uppercase tracking-widest">Telemetry Hub</h2>
           </div>
           <div className="space-y-12">
              <div className="space-y-5">
                <h3 className="text-[11px] text-slate-500 uppercase font-bold tracking-[0.3em]">Atmosphere Telemetry</h3>
                <div className="bg-slate-900/40 p-7 rounded-[3rem] border border-slate-800/60 grid grid-cols-2 gap-4 shadow-2xl ring-1 ring-white/5 font-mono">
                  <div className="flex flex-col"><span className="text-[8px] text-slate-500 uppercase">Temp</span><span className="text-white text-[12px]">{results?.atmosphere.temperature.toFixed(1)} K</span></div>
                  <div className="flex flex-col"><span className="text-[8px] text-slate-500 uppercase">Pressure</span><span className="text-white text-[12px]">{(results?.atmosphere.pressure || 0).toFixed(0)} Pa</span></div>
                  <div className="flex flex-col"><span className="text-[8px] text-slate-500 uppercase">Density</span><span className="text-white text-[12px]">{results?.atmosphere.rho.toFixed(3)} kg/m³</span></div>
                  <div className="flex flex-col"><span className="text-[8px] text-slate-500 uppercase">SoS (a)</span><span className="text-white text-[12px]">{results?.atmosphere.soundSpeed.toFixed(1)} m/s</span></div>
                </div>
              </div>

              <div className="space-y-5">
                <h3 className="text-[11px] text-slate-500 uppercase font-bold tracking-[0.3em]">Stability Analysis</h3>
                <div className="bg-slate-900/40 p-7 rounded-[3rem] border border-slate-800/60 space-y-6 shadow-2xl ring-1 ring-white/5">
                  <div className="flex justify-between items-center text-[12px] font-mono"><span className="text-slate-500 font-bold uppercase tracking-wider">C_P (Center)</span><span className="text-white font-bold">{results?.stability.centerOfPressure.toFixed(3)} m</span></div>
                  <div className="flex justify-between items-center text-[12px] font-mono"><span className="text-slate-500 font-bold uppercase tracking-wider">C_G (Center)</span><span className="text-white font-bold">{results?.stability.centerOfGravity.toFixed(3)} m</span></div>
                  <div className="h-px bg-slate-800/60 mx-1"></div>
                  <div className="flex justify-between items-center text-[13px]"><span className="text-blue-400 font-orbitron font-bold uppercase tracking-[0.2em]">Static Margin</span><span className={`${results?.stability.isStable ? 'text-emerald-400' : 'text-rose-400'} font-bold font-mono text-xl`}>{(results?.stability.staticMargin || 0).toFixed(2)} Cal</span></div>
                </div>
              </div>
              
              <div className="space-y-5">
                <h3 className="text-[11px] text-slate-500 uppercase font-bold tracking-[0.3em]">AI Scan Diagnostics</h3>
                <div className="bg-slate-900/50 border border-slate-800/80 p-7 rounded-[3rem] flex flex-col gap-5 shadow-2xl ring-1 ring-white/5">
                  {geo.customAero ? (
                    <>
                      <div className="space-y-3 font-mono">
                        <div className="flex justify-between items-center"><span className="text-[12px] text-purple-400 font-bold">AI Base Cd</span><span className="text-white font-bold text-lg">{geo.customAero.cd0.toFixed(4)}</span></div>
                        <div className="flex justify-between items-center"><span className="text-[12px] text-purple-400 font-bold">Lift Slope</span><span className="text-white font-bold text-lg">{geo.customAero.cl_alpha.toFixed(4)}</span></div>
                      </div>
                      <p className="text-[11px] text-slate-400 italic leading-relaxed pt-5 border-t border-slate-800/80 font-medium">{geo.customAero.aiExplanation}</p>
                    </>
                  ) : (
                    <div className="py-12 text-center border-2 border-dashed border-slate-800/50 rounded-[2.5rem] bg-slate-950/20">
                      <p className="text-[11px] text-slate-600 italic font-bold px-6 uppercase tracking-wider">No CAD Data Scanned</p>
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-5">
                <h3 className="text-[11px] text-slate-500 uppercase font-bold tracking-[0.3em]">Coefficient Matrix</h3>
                <div className="grid grid-cols-2 gap-5 font-mono">
                  {[ { l: 'C_L', v: results?.coefficients.cl }, { l: 'C_D', v: results?.coefficients.cd }, { l: 'C_M', v: results?.coefficients.cm }, { l: 'C_N', v: results?.coefficients.cn }].map(c => (
                    <div key={c.l} className="bg-slate-900/30 border border-slate-800/60 p-5 rounded-3xl flex flex-col gap-2 shadow-inner ring-1 ring-white/5"><span className="text-[12px] text-cyan-500 font-bold tracking-widest">{c.l}</span><span className="text-[16px] text-slate-100 font-bold">{(c.v || 0).toFixed(4)}</span></div>
                  ))}
                </div>
              </div>
           </div>
        </aside>
      </main>

      <footer className="h-10 shrink-0 bg-[#010206]/95 border-t border-slate-800 px-10 flex items-center justify-between text-[10px] text-slate-500 font-mono tracking-[4px] z-50">
        <div className="flex gap-10 items-center"><span className="flex items-center gap-3 font-bold uppercase"><span className="w-2.5 h-2.5 bg-green-500 rounded-full shadow-[0_0_15px_#22c55e]"></span> DATA_LINK_NOMINAL</span></div>
        <div className="flex gap-10 items-center uppercase font-bold tracking-[0.3em] opacity-60 text-slate-400">
          <span>Flow Axis: -X Striking</span>
          <span>Trajectory Lab v5.1</span>
        </div>
      </footer>
    </div>
  );
};

export default App;