"use client";

import React, { useMemo, useRef } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { Html, Line, OrbitControls, Stars } from "@react-three/drei";
import * as THREE from "three";
import type { Zone } from "@/lib/types";
import type {
  MapDriverMarker,
  MapOrderMarker,
  MapWarehouseMarker,
} from "@/components/maps/LomeLiveMap";

// Reference origin: Grand Lomé Central Axis (Rond-Point Colombe de la Paix / Tokoin: 6.175°N, 1.225°E)
const ORIGIN_LAT = 6.175;
const ORIGIN_LNG = 1.225;
const SCALE = 150; // degrees -> 3D world units covering Zanguéra (1.12°E) to Kpogan (1.36°E)

function gpsToWorld(lat: number, lng: number): [number, number, number] {
  const x = (lng - ORIGIN_LNG) * SCALE;
  const z = -(lat - ORIGIN_LAT) * SCALE;
  return [x, 0, z];
}

function DistrictBlocks({ zones }: { zones: Zone[] }) {
  const blocks = useMemo(() => {
    return zones.map((z, idx) => {
      const [cx, , cz] = gpsToWorld(z.center_lat, z.center_lng);
      const towers = Array.from({ length: 7 }, (_, i) => {
        const angle = (i / 7) * Math.PI * 2 + idx * 0.5;
        const radius = 0.65 + (i % 3) * 0.6;
        const h = 0.35 + ((idx * 3 + i * 5) % 9) * 0.17;
        return {
          key: `${z.id}-b-${i}`,
          pos: [
            cx + Math.cos(angle) * radius,
            h / 2,
            cz + Math.sin(angle) * radius,
          ] as [number, number, number],
          height: h,
        };
      });
      return { zone: z, cx, cz, towers };
    });
  }, [zones]);

  return (
    <group>
      {blocks.map(({ zone, cx, cz, towers }) => (
        <group key={zone.id}>
          <mesh position={[cx, 0.02, cz]} rotation={[-Math.PI / 2, 0, 0]}>
            <circleGeometry args={[2.1, 28]} />
            <meshStandardMaterial
              color={zone.color_hex || "#10b981"}
              transparent
              opacity={0.2}
            />
          </mesh>

          {towers.map((t) => (
            <mesh key={t.key} position={t.pos} castShadow receiveShadow>
              <boxGeometry args={[0.36, t.height, 0.36]} />
              <meshStandardMaterial
                color={zone.color_hex || "#10b981"}
                metalness={0.35}
                roughness={0.35}
                transparent
                opacity={0.78}
              />
            </mesh>
          ))}

          <Html position={[cx, 1.85, cz]} center distanceFactor={20}>
            <div className="px-2 py-0.5 rounded-md bg-zinc-950/85 border border-emerald-500/35 text-[10px] font-bold text-emerald-200 whitespace-nowrap pointer-events-none">
              {zone.name}
            </div>
          </Html>
        </group>
      ))}
    </group>
  );
}

function DriverBeacon3D({ driver }: { driver: MapDriverMarker }) {
  const ringRef = useRef<THREE.Mesh>(null);
  const [x, , z] = gpsToWorld(driver.lat, driver.lng);

  const color =
    driver.status === "AVAILABLE"
      ? "#10b981"
      : driver.status === "EN_ROUTE"
      ? "#38bdf8"
      : driver.status === "RESTOCKING"
      ? "#a855f7"
      : "#f59e0b";

  useFrame(({ clock }) => {
    if (ringRef.current) {
      const s = 1 + Math.sin(clock.getElapsedTime() * 3.5) * 0.25;
      ringRef.current.scale.set(s, s, 1);
    }
  });

  return (
    <group position={[x, 0, z]}>
      <mesh
        ref={ringRef}
        position={[0, 0.05, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
      >
        <ringGeometry args={[0.25, 0.42, 24]} />
        <meshBasicMaterial
          color={color}
          transparent
          opacity={0.75}
          side={THREE.DoubleSide}
        />
      </mesh>
      <mesh position={[0, 0.32, 0]} castShadow>
        <coneGeometry args={[0.22, 0.55, 16]} />
        <meshStandardMaterial
          color={color}
          emissive={color}
          emissiveIntensity={0.45}
        />
      </mesh>
      <Html position={[0, 0.85, 0]} center distanceFactor={17}>
        <div className="px-2 py-0.5 rounded-full bg-zinc-900/90 text-white border border-white/20 text-[10px] font-bold shadow whitespace-nowrap pointer-events-none">
          🛵 {driver.full_name.split(" ")[0]}
        </div>
      </Html>
    </group>
  );
}

function DeliveryArc3D({
  from,
  to,
}: {
  from: [number, number, number];
  to: [number, number, number];
}) {
  const points = useMemo(() => {
    const mid: [number, number, number] = [
      (from[0] + to[0]) / 2,
      1.4,
      (from[2] + to[2]) / 2,
    ];
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(...from),
      new THREE.Vector3(...mid),
      new THREE.Vector3(...to)
    );
    return curve.getPoints(28);
  }, [from, to]);

  return <Line points={points} color="#10b981" lineWidth={2.4} />;
}

function depotShortName(name: string, isMain: boolean): string {
  if (isMain) return "Dépôt Central Tokoin";
  if (name.toLowerCase().includes("ago")) return "Dépôt Nord Agoè";
  if (name.toLowerCase().includes("baguida")) return "Dépôt Est Baguida";
  return name;
}

export default function LomeCity3DView({
  zones,
  warehouses,
  drivers,
  orders,
}: {
  zones: Zone[];
  warehouses: MapWarehouseMarker[];
  drivers: MapDriverMarker[];
  orders: MapOrderMarker[];
}) {
  return (
    <div className="w-full h-[500px] rounded-2xl overflow-hidden border border-stone-200 dark:border-zinc-800 bg-[#09120e] relative">
      <div className="absolute top-3 left-3 z-10 px-3.5 py-1.5 rounded-xl bg-black/75 border border-emerald-500/35 text-xs text-emerald-100 backdrop-blur">
        <span className="font-bold text-white">
          Vue 3D Temps Réel — Grand Lomé &amp; Environs (Togo)
        </span>{" "}
        • Glissez pour pivoter, molette pour zoomer
      </div>

      <Canvas camera={{ position: [0, 16, 22], fov: 45 }} shadows>
        <color attach="background" args={["#07100c"]} />
        <fog attach="fog" args={["#07100c", 26, 65]} />
        <ambientLight intensity={0.7} />
        <directionalLight position={[12, 20, 10]} intensity={1.35} castShadow />
        <pointLight position={[0, 10, 0]} intensity={0.9} color="#10b981" />
        <Stars radius={70} depth={30} count={800} factor={2.5} fade />

        {/* Greater Lomé land plane */}
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]} receiveShadow>
          <planeGeometry args={[90, 90]} />
          <meshStandardMaterial color="#0d1c15" roughness={0.9} />
        </mesh>
        <gridHelper
          args={[80, 56, "#065f46", "#064e3b"]}
          position={[0, 0.01, 0]}
        />

        {/* Gulf of Guinea Ocean south of Kodjoviakopé -> Bè -> Baguida -> Kpogan */}
        <mesh
          rotation={[-Math.PI / 2, 0, -0.18]}
          position={[3, 0.015, 13.5]}
        >
          <planeGeometry args={[90, 13]} />
          <meshStandardMaterial
            color="#0284c7"
            metalness={0.6}
            roughness={0.22}
            transparent
            opacity={0.5}
          />
        </mesh>

        <DistrictBlocks zones={zones} />

        {/* ESSIVIVI Warehouses across Grand Lomé */}
        {warehouses.map((w) => {
          const [wx, , wz] = gpsToWorld(w.lat, w.lng);
          return (
            <group key={w.id} position={[wx, 0, wz]}>
              <mesh position={[0, 0.55, 0]} castShadow>
                <cylinderGeometry args={[0.42, 0.5, 1.1, 6]} />
                <meshStandardMaterial
                  color="#f59e0b"
                  emissive="#d97706"
                  emissiveIntensity={0.35}
                />
              </mesh>
              <Html position={[0, 1.35, 0]} center distanceFactor={18}>
                <div className="px-2 py-0.5 rounded bg-amber-500 text-slate-950 font-black text-[10px] shadow whitespace-nowrap pointer-events-none">
                  🏭 {depotShortName(w.name, w.is_main)}
                </div>
              </Html>
            </group>
          );
        })}

        {/* Real-time Drivers */}
        {drivers.map((d) => (
          <DriverBeacon3D key={d.id} driver={d} />
        ))}

        {/* Active Orders & 3D Delivery Trajectory Arcs */}
        {orders.map((o) => {
          const [ox, , oz] = gpsToWorld(o.lat, o.lng);
          const drv = o.assigned_driver_id
            ? drivers.find((d) => d.id === o.assigned_driver_id)
            : undefined;
          return (
            <group key={o.id}>
              <mesh position={[ox, 0.35, oz]}>
                <octahedronGeometry args={[0.26, 0]} />
                <meshStandardMaterial
                  color="#fb923c"
                  emissive="#ea580c"
                  emissiveIntensity={0.5}
                />
              </mesh>
              <Html position={[ox, 0.85, oz]} center distanceFactor={18}>
                <div className="px-1.5 py-0.5 rounded bg-amber-600 text-white text-[10px] font-bold whitespace-nowrap pointer-events-none">
                  📦 {o.order_number.slice(-4)}
                </div>
              </Html>
              {drv ? (
                <DeliveryArc3D
                  from={gpsToWorld(drv.lat, drv.lng)}
                  to={[ox, 0.25, oz]}
                />
              ) : null}
            </group>
          );
        })}

        <OrbitControls
          enablePan={true}
          enableZoom={true}
          maxPolarAngle={Math.PI / 2.12}
          minDistance={5}
          maxDistance={52}
        />
      </Canvas>
    </div>
  );
}
