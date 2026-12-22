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
    const scrollRotY = scrollProgress.current * Math.PI * 2.2;
    const scrollTiltX = scrollProgress.current * 0.35;

    const targetY =
      baseRotation[1] +
      t * 0.38 +
      scrollRotY +
      mouseRef.current.x * 0.75 +
      phaseOffset;
    const targetX =
      baseRotation[0] +
      Math.sin(t * 0.75 + phaseOffset) * 0.08 +
      scrollTiltX -
      mouseRef.current.y * 0.38;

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
    <Float speed={1.9} rotationIntensity={0.18} floatIntensity={0.45}>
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
      {
        pos: [-2.15, 0.95, -0.65] as [number, number, number],
        size: 0.4,
        speed: 0.65,
      },
      {
        pos: [2.2, 0.8, -0.5] as [number, number, number],
        size: 0.46,
        speed: 0.55,
      },
      {
        pos: [-1.55, -1.05, 0.65] as [number, number, number],
        size: 0.34,
        speed: 0.8,
      },
      {
        pos: [1.7, -0.95, 0.7] as [number, number, number],
        size: 0.38,
        speed: 0.6,
      },
    ],
    []
  );

  useFrame(({ clock }) => {
    if (!groupRef.current) return;
    const t = clock.getElapsedTime();
    groupRef.current.rotation.y =
      mouseRef.current.x * 0.22 + Math.sin(t * 0.25) * 0.1;
    groupRef.current.rotation.x = -mouseRef.current.y * 0.15;
    groupRef.current.children.forEach((child, i) => {
      child.rotation.x = t * 0.35 * cubes[i].speed + i;
      child.rotation.z = t * 0.25 * cubes[i].speed + i * 0.7;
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
            color="#e2f1f8"
            transmission={0.82}
            opacity={0.68}
            transparent
            roughness={0.06}
            metalness={0.04}
            ior={1.31}
            thickness={0.5}
            clearcoat={1}
            clearcoatRoughness={0.05}
          />
        </RoundedBox>
      ))}
    </group>
  );
}

function RisingEffervescentBubbles() {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const count = 48;
  const dummy = useMemo(() => new THREE.Object3D(), []);

  const particles = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => ({
        x: ((i * 37) % 100) / 18 - 2.75,
        y: ((i * 53) % 100) / 22 - 2.2,
        z: ((i * 29) % 100) / 30 - 1.6,
        speed: 0.4 + (i % 7) * 0.1,
        radius: 0.025 + (i % 5) * 0.012,
      })),
    []
  );

  useFrame(({ clock }) => {
    if (!meshRef.current) return;
    const t = clock.getElapsedTime();
    particles.forEach((p, idx) => {
      const y = ((p.y + t * p.speed + 2.5) % 5.0) - 2.5;
      const wobbleX = p.x + Math.sin(t * 1.5 + idx) * 0.1;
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
        color="#fef3c7"
        transparent
        opacity={0.55}
        roughness={0.05}
        metalness={0.1}
        clearcoat={1}
      />
    </instancedMesh>
  );
}

const SHOWCASE_CAPTIONS: Record<ActiveShowcaseModel, string> = {
  ALL: "Flag Spéciale 65cl • Casier BB Lomé • Djama Pilsner 33cl — Vue 360°",
  BOTTLE: "Flag Spéciale 65cl — Bouteille verre glacée (BB Lomé)",
  CAN: "Djama Pilsner 33cl — Canette fraîcheur houblon (SNB Togo)",
  CRATE: "Casier Brasserie 12 × 65cl — Flag Spéciale & Beaufort Lager",
};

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
    <div className="w-full h-[390px] sm:h-[440px] rounded-3xl overflow-hidden relative border border-stone-200/90 dark:border-zinc-800 bg-[radial-gradient(ellipse_at_top,_#143326_0%,_#0c1d16_52%,_#09110e_100%)] shadow-commercial-lg">
      <div className="absolute top-3.5 left-4 z-10 px-3.5 py-1.5 rounded-full bg-black/55 border border-amber-400/35 text-[11px] font-bold text-amber-100 backdrop-blur-md">
        {SHOWCASE_CAPTIONS[focusModel]}
      </div>

      <Canvas camera={{ position: [0, 0.45, 5.1], fov: 41 }} dpr={[1, 2]}>
        <ambientLight intensity={1.05} />
        <directionalLight
          position={[5, 8, 6]}
          intensity={2.2}
          color="#fffbeb"
        />
        <pointLight position={[-5, 3, 4]} intensity={1.4} color="#34d399" />
        <pointLight position={[4, -2, 3]} intensity={1.5} color="#fbbf24" />

        <Suspense fallback={null}>
          <Environment resolution={128}>
            <Lightformer
              intensity={2.8}
              position={[0, 5, -5]}
              scale={[10, 5, 1]}
              color="#fffbeb"
            />
            <Lightformer
              intensity={1.9}
              position={[-6, 2, 3]}
              scale={[6, 4, 1]}
              color="#a7f3d0"
            />
            <Lightformer
              intensity={2.0}
              position={[6, 0, 3]}
              scale={[6, 4, 1]}
              color="#fde68a"
            />
          </Environment>

          {focusModel === "ALL" || focusModel === "BOTTLE" ? (
            <GlbBeverageAsset
              url="/models/essivivi_bottle.glb"
              position={
                focusModel === "BOTTLE" ? [0, -0.08, 0] : [-1.58, 0.04, 0.25]
              }
              scale={focusModel === "BOTTLE" ? 1.28 : 0.98}
              baseRotation={[0.06, 0.25, -0.05]}
              scrollProgress={scrollProgress}
              mouseRef={mouseRef}
              phaseOffset={0}
            />
          ) : null}

          {focusModel === "ALL" || focusModel === "CRATE" ? (
            <GlbBeverageAsset
              url="/models/essivivi_crate.glb"
              position={
                focusModel === "CRATE" ? [0, -0.1, 0] : [0.04, -0.32, -0.18]
              }
              scale={focusModel === "CRATE" ? 1.48 : 1.08}
              baseRotation={[0.24, -0.42, 0]}
              scrollProgress={scrollProgress}
              mouseRef={mouseRef}
              phaseOffset={1.2}
            />
          ) : null}

          {focusModel === "ALL" || focusModel === "CAN" ? (
            <GlbBeverageAsset
              url="/models/essivivi_can.glb"
              position={focusModel === "CAN" ? [0, 0, 0] : [1.62, 0.1, 0.3]}
              scale={focusModel === "CAN" ? 1.48 : 1.08}
              baseRotation={[-0.08, -0.32, 0.06]}
              scrollProgress={scrollProgress}
              mouseRef={mouseRef}
              phaseOffset={2.4}
            />
          ) : null}

          <ChilledIceCubes mouseRef={mouseRef} />
          <RisingEffervescentBubbles />
          <Sparkles
            count={38}
            scale={6}
            size={2.0}
            speed={0.4}
            color="#fde68a"
          />

          <ContactShadows
            position={[0, -1.75, 0]}
            opacity={0.5}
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
