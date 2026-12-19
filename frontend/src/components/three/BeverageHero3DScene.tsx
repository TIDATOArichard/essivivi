"use client";

import React, { Suspense, useEffect, useMemo, useRef } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import {
  ContactShadows,
  Environment,
  Float,
  Lightformer,
  OrbitControls,
  RoundedBox,
  Sparkles,
  useGLTF,
} from "@react-three/drei";
import * as THREE from "three";

export type ActiveShowcaseModel = "ALL" | "BOTTLE" | "CAN" | "CRATE";

function GlbBeverageAsset({
  url,
  position,
  scale,
  baseRotation = [0, 0, 0],
  scrollProgress,
  mouseRef,
  phaseOffset = 0,
}: {
  url: string;
  position: [number, number, number];
  scale: number;
  baseRotation?: [number, number, number];
  scrollProgress: React.MutableRefObject<number>;
  mouseRef: React.MutableRefObject<{ x: number; y: number }>;
  phaseOffset?: number;
}) {
  const { scene } = useGLTF(url);
  const cloned = useMemo(() => scene.clone(true), [scene]);
  const groupRef = useRef<THREE.Group>(null);

  useFrame(({ clock }) => {
    if (!groupRef.current) return;
    const t = clock.getElapsedTime();
    const scrollRotY = scrollProgress.current * Math.PI * 2.4;
    const scrollTiltX = scrollProgress.current * 0.45;

    const targetY =
      baseRotation[1] +
      t * 0.45 +
      scrollRotY +
      mouseRef.current.x * 0.85 +
      phaseOffset;
    const targetX =
      baseRotation[0] +
      Math.sin(t * 0.8 + phaseOffset) * 0.1 +
      scrollTiltX -
      mouseRef.current.y * 0.45;

    groupRef.current.rotation.y = THREE.MathUtils.lerp(
      groupRef.current.rotation.y,
      targetY,
      0.08
    );
    groupRef.current.rotation.x = THREE.MathUtils.lerp(
      groupRef.current.rotation.x,
      targetX,
      0.08
    );
  });

  return (
    <Float speed={2.1} rotationIntensity={0.22} floatIntensity={0.55}>
      <group ref={groupRef} position={position} scale={scale}>
        <primitive object={cloned} />
      </group>
    </Float>
  );
}

function ChilledIceCubes({
  mouseRef,
}: {
  mouseRef: React.MutableRefObject<{ x: number; y: number }>;
}) {
  const groupRef = useRef<THREE.Group>(null);

  const cubes = useMemo(
    () => [
      { pos: [-2.15, 1.05, -0.7] as [number, number, number], size: 0.44, speed: 0.7 },
      { pos: [2.25, 0.85, -0.5] as [number, number, number], size: 0.52, speed: 0.55 },
      { pos: [-1.55, -1.05, 0.65] as [number, number, number], size: 0.38, speed: 0.85 },
      { pos: [1.75, -0.95, 0.75] as [number, number, number], size: 0.42, speed: 0.65 },
      { pos: [0.15, 1.55, -0.9] as [number, number, number], size: 0.35, speed: 0.9 },
    ],
    []
  );

  useFrame(({ clock }) => {
    if (!groupRef.current) return;
    const t = clock.getElapsedTime();
    groupRef.current.rotation.y = mouseRef.current.x * 0.25 + Math.sin(t * 0.25) * 0.12;
    groupRef.current.rotation.x = -mouseRef.current.y * 0.18;
    groupRef.current.children.forEach((child, i) => {
      child.rotation.x = t * 0.4 * cubes[i].speed + i;
      child.rotation.z = t * 0.3 * cubes[i].speed + i * 0.7;
    });
  });

  return (
    <group ref={groupRef}>
      {cubes.map((c, idx) => (
        <RoundedBox
          key={idx}
          args={[c.size, c.size, c.size]}
          radius={0.08}
          smoothness={4}
          position={c.pos}
        >
          <meshPhysicalMaterial
            color="#bae6fd"
            transmission={0.78}
            opacity={0.72}
            transparent
            roughness={0.08}
            metalness={0.05}
            ior={1.31}
            thickness={0.5}
            clearcoat={1}
            clearcoatRoughness={0.06}
          />
        </RoundedBox>
      ))}
    </group>
  );
}

function RisingEffervescentBubbles() {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const count = 55;
  const dummy = useMemo(() => new THREE.Object3D(), []);

  const particles = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => ({
        x: ((i * 37) % 100) / 18 - 2.75,
        y: ((i * 53) % 100) / 22 - 2.2,
        z: ((i * 29) % 100) / 30 - 1.6,
        speed: 0.45 + (i % 7) * 0.12,
        radius: 0.03 + (i % 5) * 0.015,
      })),
    []
  );

  useFrame(({ clock }) => {
    if (!meshRef.current) return;
    const t = clock.getElapsedTime();
    particles.forEach((p, idx) => {
      const y = ((p.y + t * p.speed + 2.5) % 5.0) - 2.5;
      const wobbleX = p.x + Math.sin(t * 1.6 + idx) * 0.12;
      dummy.position.set(wobbleX, y, p.z);
      dummy.scale.setScalar(p.radius);
      dummy.updateMatrix();
      meshRef.current!.setMatrixAt(idx, dummy.matrix);
    });
    meshRef.current.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={meshRef} args={[undefined, undefined, count]}>
      <sphereGeometry args={[1, 14, 14]} />
      <meshPhysicalMaterial
        color="#e0f2fe"
        transparent
        opacity={0.62}
        roughness={0.05}
        metalness={0.1}
        clearcoat={1}
      />
    </instancedMesh>
  );
}

export default function BeverageHero3DScene({
  focusModel = "ALL",
}: {
  focusModel?: ActiveShowcaseModel;
}) {
  const scrollProgress = useRef<number>(0);
  const mouseRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  useEffect(() => {
    const onScroll = () => {
      const maxScroll = Math.max(
        1,
        document.documentElement.scrollHeight - window.innerHeight
      );
      scrollProgress.current = window.scrollY / maxScroll;
    };

    const onPointerMove = (e: PointerEvent) => {
      mouseRef.current = {
        x: (e.clientX / window.innerWidth) * 2 - 1,
        y: (e.clientY / window.innerHeight) * 2 - 1,
      };
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("pointermove", onPointerMove);
    };
  }, []);

  return (
    <div className="w-full h-[430px] sm:h-[500px] rounded-3xl overflow-hidden relative border border-cyan-400/25 bg-gradient-to-b from-cyan-950/60 via-[#041829]/85 to-[#030d18] shadow-2xl shadow-cyan-500/15">
      <div className="absolute top-3 left-3.5 z-10 px-3 py-1 rounded-full bg-slate-950/75 border border-cyan-400/30 text-[11px] font-bold text-cyan-200 backdrop-blur">
        Modèles 3D .GLB interactifs • Souris, Scroll & Rotation tactile
      </div>

      <Canvas camera={{ position: [0, 0.5, 5.2], fov: 42 }} dpr={[1, 2]}>
        <ambientLight intensity={0.85} />
        <directionalLight position={[5, 8, 6]} intensity={1.8} color="#ffffff" />
        <pointLight position={[-5, 3, 4]} intensity={1.4} color="#22d3ee" />
        <pointLight position={[4, -3, 3]} intensity={1.2} color="#fbbf24" />

        <Suspense fallback={null}>
          <Environment resolution={128}>
            <Lightformer
              intensity={2.4}
              position={[0, 5, -6]}
              scale={[10, 5, 1]}
              color="#e0f2fe"
            />
            <Lightformer
              intensity={1.8}
              position={[-6, 2, 3]}
              scale={[6, 4, 1]}
              color="#22d3ee"
            />
            <Lightformer
              intensity={1.6}
              position={[6, -1, 3]}
              scale={[6, 4, 1]}
              color="#fbbf24"
            />
          </Environment>

          {(focusModel === "ALL" || focusModel === "BOTTLE") ? (
            <GlbBeverageAsset
              url="/models/essivivi_bottle.glb"
              position={focusModel === "BOTTLE" ? [0, -0.05, 0] : [-1.55, 0.05, 0.25]}
              scale={focusModel === "BOTTLE" ? 1.25 : 0.98}
              baseRotation={[0.08, 0.3, -0.06]}
              scrollProgress={scrollProgress}
              mouseRef={mouseRef}
              phaseOffset={0}
            />
          ) : null}

          {(focusModel === "ALL" || focusModel === "CRATE") ? (
            <GlbBeverageAsset
              url="/models/essivivi_crate.glb"
              position={focusModel === "CRATE" ? [0, -0.1, 0] : [0.05, -0.32, -0.2]}
              scale={focusModel === "CRATE" ? 1.45 : 1.08}
              baseRotation={[0.25, -0.45, 0]}
              scrollProgress={scrollProgress}
              mouseRef={mouseRef}
              phaseOffset={1.2}
            />
          ) : null}

          {(focusModel === "ALL" || focusModel === "CAN") ? (
            <GlbBeverageAsset
              url="/models/essivivi_can.glb"
              position={focusModel === "CAN" ? [0, 0, 0] : [1.62, 0.12, 0.3]}
              scale={focusModel === "CAN" ? 1.45 : 1.08}
              baseRotation={[-0.1, -0.35, 0.08]}
              scrollProgress={scrollProgress}
              mouseRef={mouseRef}
              phaseOffset={2.4}
            />
          ) : null}

          <ChilledIceCubes mouseRef={mouseRef} />
          <RisingEffervescentBubbles />
          <Sparkles
            count={45}
            scale={6}
            size={2.2}
            speed={0.45}
            color="#67e8f9"
          />

          <ContactShadows
            position={[0, -1.75, 0]}
            opacity={0.45}
            scale={9}
            blur={2.4}
            far={4}
          />
        </Suspense>

        <OrbitControls
          enableZoom={false}
          enablePan={false}
          minPolarAngle={Math.PI / 3.4}
          maxPolarAngle={Math.PI / 1.65}
        />
      </Canvas>
    </div>
  );
}

useGLTF.preload("/models/essivivi_bottle.glb");
useGLTF.preload("/models/essivivi_can.glb");
useGLTF.preload("/models/essivivi_crate.glb");
