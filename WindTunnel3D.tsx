import React, { useRef, useMemo, useState, useCallback, useEffect } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { OrbitControls, PerspectiveCamera, Center, ContactShadows, Stars } from '@react-three/drei';
import * as THREE from 'three';
import { COLORS } from '../constants';
import { GeometryConfig } from '../types';

const MAX_SEEDS = 12;
const SEED_DENSITY = 24;
const BASE_LINES = 400; 
const SEGMENTS = 30;    
const TOTAL_MAX_LINES = BASE_LINES + MAX_SEEDS * SEED_DENSITY;

const noise3D = (x: number, y: number, z: number, t: number) => {
  return Math.sin(x * 0.4 + t) * Math.cos(y * 0.4 - t * 0.5) * Math.sin(z * 0.4 + t * 0.2);
};

const VaporStreamlines = ({ velocity, aoa, geo, seeds }: any) => {
  const activeSeedCount = seeds.length;
  const [positions, colors] = useMemo(() => {
    const totalPoints = TOTAL_MAX_LINES * SEGMENTS;
    const pos = new Float32Array(totalPoints * 3);
    const col = new Float32Array(totalPoints * 3);
    for (let i = 0; i < TOTAL_MAX_LINES; i++) {
      const startX = -30 - Math.random() * 20;
      const startY = (Math.random() - 0.5) * 20;
      const startZ = (Math.random() - 0.5) * 20;
      for (let j = 0; j < SEGMENTS; j++) {
        const idx = (i * SEGMENTS + j) * 3;
        pos[idx] = startX; pos[idx + 1] = startY; pos[idx + 2] = startZ;
      }
    }
    return [pos, col];
  }, []);

  const ref = useRef<THREE.LineSegments>(null!);
  
  useFrame((state, delta) => {
    if (!ref.current) return;
    const posAttr = ref.current.geometry.attributes.position;
    const colAttr = ref.current.geometry.attributes.color;
    const pos = posAttr.array as Float32Array;
    const col = colAttr.array as Float32Array;
    const time = state.clock.getElapsedTime();
    const safeDelta = Math.min(delta, 0.05);
    const flowSpeed = (velocity / 20) * safeDelta * 15;
    const bodyRad = (geo.customMesh ? 1.5 : geo.bodyDiameter / 2 + 0.3);
    const bodyLen = geo.bodyLength;
    const noseX = -bodyLen / 2;

    for (let i = 0; i < TOTAL_MAX_LINES; i++) {
      const headIdx = (i * SEGMENTS) * 3;
      const isBase = i < BASE_LINES;
      const seedIdx = Math.floor((i - BASE_LINES) / SEED_DENSITY);
      const isSeedActive = !isBase && seedIdx < activeSeedCount;

      for (let j = SEGMENTS - 1; j > 0; j--) {
        const curr = (i * SEGMENTS + j) * 3;
        const prev = (i * SEGMENTS + j - 1) * 3;
        pos[curr] = pos[prev]; pos[curr + 1] = pos[prev + 1]; pos[curr + 2] = pos[prev + 2];
        const fade = Math.pow(1.0 - (j / SEGMENTS), 1.2);
        const xPos = pos[curr];
        const yPos = pos[curr + 1];
        const zPos = pos[curr + 2];
        const distSq = yPos * yPos + zPos * zPos;
        const r = Math.sqrt(distSq);
        const inWake = xPos > (bodyLen * 0.4) && r < bodyRad * 3;
        const vorticity = inWake ? Math.min(1.0, (xPos / 12)) : 0;

        if (isBase || isSeedActive) {
          if (vorticity > 0.25) {
            col[curr] = 0.1 * fade; col[curr + 1] = (0.7 + 0.3 * Math.sin(time + xPos * 0.5)) * fade; col[curr + 2] = (0.9 + 0.1 * Math.cos(time)) * fade;
          } else if (r < bodyRad + 0.2 && Math.abs(xPos - noseX) < bodyLen) {
            col[curr] = 1.0 * fade; col[curr + 1] = 0.95 * fade; col[curr + 2] = 0.4 * fade;
          } else {
            col[curr] = 0.9 * fade; col[curr + 1] = 0.8 * fade; col[curr + 2] = 0.3 * fade;
          }
        } else {
          col[curr] = 0; col[curr + 1] = 0; col[curr + 2] = 0;
        }
      }

      if (isBase || isSeedActive) {
        let vx = flowSpeed; let vy = 0; let vz = 0;
        const cx = pos[headIdx]; const cy = pos[headIdx + 1]; const cz = pos[headIdx + 2];
        const cr = Math.sqrt(cy * cy + cz * cz) || 0.001;
        if (cx > noseX - 1 && cx < bodyLen) {
          const influence = Math.max(0, 1 - Math.abs(cx - 0) / bodyLen);
          if (cr < bodyRad + 0.5) {
            const push = (bodyRad + 0.5 - cr) * 0.08 * influence;
            vy += (cy / cr) * push; vz += (cz / cr) * push;
          }
        }
        if (cx > bodyLen * 0.3) {
          const wakeFactor = Math.min(1.0, (cx - bodyLen * 0.3) / 8);
          const n = noise3D(cx, cy, cz, time * 1.5) * 0.04 * wakeFactor;
          const angle = time * 4 + cx * 0.8;
          const spiral = 0.15 * wakeFactor;
          vy += Math.sin(angle) * spiral + n; vz += Math.cos(angle) * spiral + n;
          vx *= (1.0 - 0.15 * wakeFactor);
        }
        pos[headIdx] += vx; pos[headIdx + 1] += vy; pos[headIdx + 2] += vz;
        if (pos[headIdx] > 35) {
          if (isBase) {
            pos[headIdx] = -35 - Math.random() * 10;
            pos[headIdx + 1] = (Math.random() - 0.5) * 22;
            pos[headIdx + 2] = (Math.random() - 0.5) * 22;
          } else {
            const s = seeds[seedIdx];
            pos[headIdx] = s.x - 1.0; pos[headIdx + 1] = s.y; pos[headIdx + 2] = s.z;
          }
          for (let k = 1; k < SEGMENTS; k++) {
            const kIdx = (i * SEGMENTS + k) * 3;
            pos[kIdx] = pos[headIdx]; pos[kIdx + 1] = pos[headIdx + 1]; pos[kIdx + 2] = pos[headIdx + 2];
          }
        }
      }
    }
    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
  });

  return (
    <lineSegments ref={ref}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" count={positions.length / 3} array={positions} itemSize={3} />
        <bufferAttribute attach="attributes-color" count={colors.length / 3} array={colors} itemSize={3} />
      </bufferGeometry>
      <lineBasicMaterial vertexColors transparent opacity={0.5} blending={THREE.AdditiveBlending} depthWrite={false} />
    </lineSegments>
  );
};

const ParametricMissile = ({ config, aoa, onClick }: any) => {
  const rotationZ = (-aoa * Math.PI) / 180;

  if (config.customMesh) {
    const s = config.originalScale || 1.0;
    return (
      <group rotation={[0, 0, rotationZ]} scale={[s, s, s]} onPointerDown={(e: any) => { e.stopPropagation(); onClick(e); }}>
        <Center top>
          <mesh geometry={config.customMesh} castShadow receiveShadow>
            <meshPhysicalMaterial 
              color="#94a3b8" 
              metalness={0.9} 
              roughness={0.2} 
              clearcoat={1} 
              reflectivity={1}
            />
          </mesh>
        </Center>
      </group>
    );
  }

  const finShape = new THREE.Shape();
  finShape.moveTo(0, 0); 
  finShape.lineTo(config.finRootChord, 0);
  
  const sweep = Math.tan((config.finSweepAngle || 45) * Math.PI / 180) * config.finSemiSpan;
  finShape.lineTo(config.finRootChord - sweep, config.finSemiSpan); 
  finShape.lineTo(config.finRootChord - sweep - config.finTipChord, config.finSemiSpan);
  finShape.lineTo(0, 0);

  return (
    <group rotation={[0, 0, rotationZ]} onPointerDown={(e: any) => { e.stopPropagation(); onClick(e); }}>
      <Center top>
        <group rotation={[0, 0, Math.PI / 2]}>
          <mesh castShadow receiveShadow>
            <cylinderGeometry args={[config.bodyDiameter/2, config.bodyDiameter/2, config.bodyLength - config.noseLength, 64]} />
            <meshPhysicalMaterial color="#cbd5e1" metalness={0.8} roughness={0.2} />
          </mesh>
          <mesh position={[0, (config.bodyLength - config.noseLength)/2 + config.noseLength/2, 0]} castShadow>
            <coneGeometry args={[config.bodyDiameter/2, config.noseLength, 64]} />
            <meshStandardMaterial color={COLORS.rocketOrange} metalness={0.95} roughness={0.05} emissive="#ff4400" emissiveIntensity={0.2} />
          </mesh>
          {Array.from({ length: config.finCount }).map((_, i) => (
            <group key={i} rotation={[0, (i * Math.PI * 2) / config.finCount, 0]} position={[0, -(config.bodyLength - config.noseLength)/2, 0]}>
              <mesh rotation={[0, -Math.PI/2, 0]} position={[config.bodyDiameter/2, 0, 0.01]} castShadow>
                <extrudeGeometry args={[finShape, { depth: 0.02, bevelEnabled: false }]} />
                <meshStandardMaterial color="#64748b" metalness={0.9} />
              </mesh>
            </group>
          ))}
        </group>
      </Center>
    </group>
  );
};

const WindTunnel3D: React.FC<{ geo: GeometryConfig, velocity: number, aoa: number, setSnapshot?: (s: string) => void }> = ({ geo, velocity, aoa, setSnapshot }) => {
  const [seeds, setSeeds] = useState<THREE.Vector3[]>([]);
  const onModelClick = useCallback((e: any) => setSeeds(p => [...p.slice(-(MAX_SEEDS - 1)), e.point.clone()]), []);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (setSnapshot && canvasRef.current) {
      const takeSnap = () => {
        try {
          const b64 = canvasRef.current!.toDataURL('image/jpeg', 0.6).split(',')[1];
          setSnapshot(b64);
        } catch (e) {
          console.warn("Snapshot capture failed:", e);
        }
      };
      const tid = setTimeout(takeSnap, 3000); 
      return () => clearTimeout(tid);
    }
  }, [geo.customMesh, setSnapshot]);

  return (
    <div className="w-full h-full bg-[#01040a] relative rounded-[3rem] overflow-hidden border border-white/5 shadow-[0_0_120px_rgba(0,0,0,0.8)]">
      <Canvas 
        ref={canvasRef} 
        shadows 
        gl={{ antialias: true, alpha: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' }} 
      >
        <PerspectiveCamera makeDefault position={[-20, 12, 20]} fov={24} />
        <Stars radius={150} depth={50} count={2000} factor={6} saturation={0.5} fade speed={1} />
        
        {/* Robust Lighting Setup */}
        <ambientLight intensity={0.5} />
        <pointLight position={[20, 20, 20]} intensity={2.0} color="#00e5ff" />
        <pointLight position={[-20, -10, -10]} intensity={1.0} color="#ffd700" />
        <directionalLight position={[-15, 25, 15]} intensity={2.5} castShadow shadow-mapSize={[1024, 1024]} />
        <pointLight position={[0, 0, -20]} intensity={1.5} color="#334155" />
        
        <ParametricMissile config={geo} aoa={aoa} onClick={onModelClick} />
        <VaporStreamlines velocity={velocity} aoa={aoa} geo={geo} seeds={seeds} />
        
        <ContactShadows resolution={512} scale={50} blur={3} opacity={0.5} far={40} color="#000" position={[0, -15, 0]} />
        <gridHelper args={[200, 100, 0x112233, 0x020408]} position={[0, -15, 0]} />
        
        <OrbitControls 
          enableDamping 
          dampingFactor={0.05} 
          minDistance={6} 
          maxDistance={100}
          makeDefault
          rotateSpeed={0.8}
        />
      </Canvas>
    </div>
  );
};
export default WindTunnel3D;
