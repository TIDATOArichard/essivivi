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

// Reference origin: Central Lomé (Tokoin Séminaire: 6.1612°N, 1.2218°E)
const ORIGIN_LAT = 6.1612;
const ORIGIN_LNG = 1.2218;
const SCALE = 180; // degrees -> 3D world units

function gpsToWorld(lat: number, lng: number): [number, number, number] {
  const x = (lng - ORIGIN_LNG) * SCALE;
  const z = -(lat - ORIGIN_LAT) * SCALE;
  return [x, 0, z];
}

function DistrictBlocks({ zones }: { zones: Zone[] }) {
  const blocks = useMemo(() => {
    return zones.map((z, idx) => {
      const [cx, , cz] = gpsToWorld(z.center_lat, z.center_lng);
      // Deterministic procedural urban skyline cluster per Lomé neighborhood
      const towers = Array.from({ length: 7 }, (_, i) => {
        const angle = (i / 7) * Math.PI * 2 + idx * 0.5;
        const radius = 0.7 + (i % 3) * 0.65;
        const h = 0.35 + ((idx * 3 + i * 5) % 9) * 0.18;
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
          {/* District base pad */}
          <mesh position={[cx, 0.02, cz]} rotation={[-Math.PI / 2, 0, 0]}>
            <circleGeometry args={[2.3, 28]} />
            <meshStandardMaterial
              color={zone.color_hex || "#0ea5e9"}
              transparent
              opacity={0.18}
            />
          </mesh>

          {/* Stylized 3D buildings of the Lomé neighborhood */}
          {towers.map((t) => (
            <mesh key={t.key} position={t.pos} castShadow receiveShadow>
              <boxGeometry args={[0.38, t.height, 0.38]} />
              <meshStandardMaterial
                color={zone.color_hex || "#38bdf8"}
                metalness={0.4}
                roughness={0.3}
                transparent
                opacity={0.72}
              />
            </mesh>
          ))}

          <Html position={[cx, 1.9, cz]} center distanceFactor={18}>
            <div className="px-2 py-0.5 rounded bg-slate-950/80 border border-cyan-500/30 text-[10px] font-bold text-cyan-200 whitespace-nowrap pointer-events-none">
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
      ? "#22d3ee"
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
      {/* Pulsing GPS halo */}
      <mesh ref={ringRef} position={[0, 0.05, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.25, 0.42, 24]} />
        <meshBasicMaterial color={color} transparent opacity={0.75} side={THREE.DoubleSide} />
      </mesh>
      {/* 3D Vehicle capsule */}
      <mesh position={[0, 0.32, 0]} castShadow>
        <coneGeometry args={[0.22, 0.55, 16]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.45} />
      </mesh>
      <Html position={[0, 0.85, 0]} center distanceFactor={15}>
        <div className="px-2 py-0.5 rounded-full bg-slate-900/90 text-white border border-white/20 text-[10px] font-bold shadow whitespace-nowrap pointer-events-none">
          🛵 {driver.full_name.split(" ")[0]} ({driver.status})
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
      1.35,
      (from[2] + to[2]) / 2,
    ];
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(...from),
      new THREE.Vector3(...mid),
      new THREE.Vector3(...to)
    );
    return curve.getPoints(28);
  }, [from, to]);

  return <Line points={points} color="#22d3ee" lineWidth={2.2} />;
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
    <div className="w-full h-[500px] rounded-2xl overflow-hidden border border-cyan-900/60 bg-[#020913] relative">
      <div className="absolute top-3 left-3 z-10 px-3 py-1.5 rounded-xl bg-slate-950/80 border border-cyan-500/30 text-xs text-cyan-200 backdrop-blur">
        <span className="font-bold text-white">Vue 3D Temps Réel — Ville de Lomé</span>{" "}
        • Glissez pour pivoter, molette pour zoomer
      </div>

      <Canvas camera={{ position: [0, 13, 16], fov: 45 }} shadows>
        <color attach="background" args={["#030b16"]} />
        <fog attach="fog" args={["#030b16", 20, 48]} />
        <ambientLight intensity={0.65} />
        <directionalLight position={[10, 18, 8]} intensity={1.3} castShadow />
        <pointLight position={[0, 8, 0]} intensity={0.8} color="#22d3ee" />
        <Stars radius={60} depth={30} count={900} factor={2.5} fade />

        {/* Lomé urban ground grid */}
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]} receiveShadow>
          <planeGeometry args={[70, 70]} />
          <meshStandardMaterial color="#071526" roughness={0.9} />
        </mesh>
        <gridHelper args={[60, 48, "#0e7490", "#082f49"]} position={[0, 0.01, 0]} />

        {/* Gulf of Guinea Ocean strip south of Lomé beach (Bè-Plage / Kodjoviakopé) */}
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[2, 0.015, 13]}>
          <planeGeometry args={[70, 12]} />
          <meshStandardMaterial
            color="#0284c7"
            metalness={0.65}
            roughness={0.2}
            transparent
            opacity={0.48}
          />
        </mesh>

        <DistrictBlocks zones={zones} />

        {/* ESSIVIVI Warehouses */}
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
              <Html position={[0, 1.35, 0]} center distanceFactor={16}>
                <div className="px-2 py-0.5 rounded bg-amber-500 text-slate-950 font-black text-[10px] shadow whitespace-nowrap pointer-events-none">
                  🏭 {w.is_main ? "Dépôt Central Tokoin" : "Dépôt Agoè"}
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
                  color="#fb7185"
                  emissive="#f43f5e"
                  emissiveIntensity={0.5}
                />
              </mesh>
              <Html position={[ox, 0.85, oz]} center distanceFactor={16}>
                <div className="px-1.5 py-0.5 rounded bg-rose-600/90 text-white text-[10px] font-bold whitespace-nowrap pointer-events-none">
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
          maxPolarAngle={Math.PI / 2.15}
          minDistance={5}
          maxDistance={36}
        />
      </Canvas>
    </div>
  );
}
