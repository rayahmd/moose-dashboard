"use client";
import { Canvas, useFrame } from "@react-three/fiber";
import { ContactShadows, Float, PresentationControls, Sparkles } from "@react-three/drei";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import type { Status } from "@/lib/types";

/** Tampilan susu per status: warna, tinggi isi, gelombang permukaan, gumpalan, bau. */
const LOOK: Record<Status | "none", { milk: string; fill: number; wave: number; lumps: number; stink: number; tilt: number; shake: number }> = {
  layak: { milk: "#FBF8EE", fill: 0.82, wave: 0.025, lumps: 0, stink: 0, tilt: 0, shake: 0 },
  perhatian: { milk: "#F0E2B2", fill: 0.7, wave: 0.045, lumps: 0.35, stink: 0.35, tilt: 0.05, shake: 0.2 },
  tidak_layak: { milk: "#CFC977", fill: 0.6, wave: 0.07, lumps: 1, stink: 1, tilt: 0.12, shake: 1 },
  none: { milk: "#FBF8EE", fill: 0.04, wave: 0.0, lumps: 0, stink: 0, tilt: 0, shake: 0 },
};

const GLASS_H = 2.3;
const R_BOTTOM = 0.72;
const R_TOP = 0.92;
const WALL = 0.06;
const BASE = 0.14;
const innerR = (y: number) => R_BOTTOM - WALL + ((R_TOP - R_BOTTOM) * y) / GLASS_H;
const damp = THREE.MathUtils.damp;

function Glass() {
  const geo = useMemo(() => {
    const pts = [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(R_BOTTOM - 0.04, 0),
      new THREE.Vector2(R_BOTTOM, 0.04),
      new THREE.Vector2(R_TOP, GLASS_H),
      new THREE.Vector2(R_TOP - WALL, GLASS_H),
      new THREE.Vector2(R_BOTTOM - WALL, BASE + 0.02),
      new THREE.Vector2(0, BASE),
    ];
    return new THREE.LatheGeometry(pts, 64);
  }, []);
  return (
    <mesh geometry={geo} renderOrder={2}>
      <meshPhysicalMaterial color="#EEF2FF" transparent opacity={0.22} roughness={0.04} metalness={0} clearcoat={1} clearcoatRoughness={0.05} side={THREE.DoubleSide} depthWrite={false} />
    </mesh>
  );
}

function Milk({ status }: { status: Status | "none" }) {
  const body = useRef<THREE.Mesh>(null);
  const top = useRef<THREE.Mesh>(null);
  const mat = useRef<THREE.MeshPhysicalMaterial>(null);
  const topMat = useRef<THREE.MeshPhysicalMaterial>(null);
  const built = useRef(-1);
  const lumps = useRef<THREE.Group>(null);
  const state = useRef({ fill: 0.04, wave: 0, lump: 0, color: new THREE.Color("#FBF8EE") });
  const target = LOOK[status];
  const targetColor = useMemo(() => new THREE.Color(target.milk), [target.milk]);

  // Permukaan susu: cakram bersegmen yang vertex-nya digoyang setiap frame
  const topGeo = useMemo(() => new THREE.CircleGeometry(1, 48, 0, Math.PI * 2).rotateX(-Math.PI / 2), []);
  const base = useMemo(() => Float32Array.from(topGeo.attributes.position.array as Float32Array), [topGeo]);
  const lumpSeeds = useMemo(
    () => Array.from({ length: 9 }, (_, i) => ({ a: (i / 9) * Math.PI * 2 + Math.random(), r: 0.15 + Math.random() * 0.45, s: 0.07 + Math.random() * 0.07, d: Math.random() * 0.5 })),
    [],
  );

  useFrame((_, dt) => {
    const s = state.current;
    s.fill = damp(s.fill, target.fill, 2.2, dt);
    s.wave = damp(s.wave, target.wave, 2, dt);
    s.lump = damp(s.lump, target.lumps, 2, dt);
    s.color.lerp(targetColor, 1 - Math.exp(-2.5 * dt));
    if (mat.current) { mat.current.color.copy(s.color); mat.current.emissive.copy(s.color).multiplyScalar(0.32); }
    if (topMat.current) { topMat.current.color.copy(s.color); topMat.current.emissive.copy(s.color).multiplyScalar(0.4); }

    const h = Math.max(0.02, s.fill * (GLASS_H - BASE));
    const yTop = BASE + h;
    if (body.current && Math.abs(h - built.current) > 0.002) {
      // bangun ulang kerucut agar mengikuti lancip dinding gelas pada ketinggian isi saat ini
      body.current.geometry.dispose();
      body.current.geometry = new THREE.CylinderGeometry(innerR(yTop) - 0.004, innerR(BASE) - 0.004, h, 64, 1, true);
      body.current.position.y = BASE + h / 2;
      built.current = h;
    }
    if (top.current) {
      const r = innerR(yTop) - 0.004;
      top.current.position.y = yTop;
      top.current.scale.set(r, 1, r);
      const t = performance.now() / 1000;
      const pos = topGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const x = base[i * 3], z = base[i * 3 + 2];
        const d = Math.hypot(x, z);
        pos.setY(i, s.wave * (Math.sin(d * 9 - t * 3) * (1 - d * 0.4) + Math.sin(x * 5 + t * 2.1) * 0.5 * s.lump));
      }
      pos.needsUpdate = true;
      topGeo.computeVertexNormals();
    }
    if (lumps.current) {
      lumps.current.position.y = yTop;
      lumps.current.children.forEach((c, i) => {
        const sd = lumpSeeds[i];
        const t = performance.now() / 1000;
        const k = THREE.MathUtils.clamp(s.lump * 1.4 - sd.d, 0, 1);
        c.scale.setScalar(sd.s * k + 0.0001);
        const rr = sd.r * innerR(yTop);
        c.position.set(Math.cos(sd.a + t * 0.15) * rr, 0.02 + Math.sin(t * 1.5 + i) * 0.015, Math.sin(sd.a + t * 0.15) * rr);
      });
    }
  });

  return (
    <group>
      <mesh ref={body} renderOrder={1}>
        <meshPhysicalMaterial ref={mat} roughness={0.35} sheen={1} sheenColor="#ffffff" clearcoat={0.3} side={THREE.DoubleSide} />
      </mesh>
      <mesh ref={top} geometry={topGeo} renderOrder={1}>
        <meshPhysicalMaterial ref={topMat} roughness={0.25} clearcoat={0.6} />
      </mesh>
      <group ref={lumps}>
        {lumpSeeds.map((_, i) => (
          <mesh key={i}>
            <icosahedronGeometry args={[1, 1]} />
            <meshStandardMaterial color="#B9AE5C" roughness={0.9} flatShading />
          </mesh>
        ))}
      </group>
    </group>
  );
}

/** Gelembung kecil yang naik di dalam susu (asam/basi). */
function Bubbles({ amount, fill }: { amount: number; fill: number }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const N = 24;
  const seeds = useMemo(() => Array.from({ length: N }, () => ({ a: Math.random() * Math.PI * 2, r: Math.random() * 0.55, sp: 0.15 + Math.random() * 0.3, o: Math.random() })), []);
  const m = useMemo(() => new THREE.Matrix4(), []);
  const cur = useRef(0);
  useFrame((_, dt) => {
    cur.current = damp(cur.current, amount, 2, dt);
    const t = performance.now() / 1000;
    const top = BASE + fill * (GLASS_H - BASE);
    seeds.forEach((s, i) => {
      const p = (s.o + t * s.sp) % 1;
      const y = BASE + 0.05 + p * (top - BASE - 0.1);
      const sc = 0.025 * cur.current * (i < N * cur.current ? 1 : 0);
      m.makeScale(sc, sc, sc).setPosition(Math.cos(s.a) * s.r, y, Math.sin(s.a) * s.r);
      ref.current?.setMatrixAt(i, m);
    });
    if (ref.current) ref.current.instanceMatrix.needsUpdate = true;
  });
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, N]} renderOrder={3}>
      <sphereGeometry args={[1, 10, 10]} />
      <meshStandardMaterial color="#ffffff" transparent opacity={0.85} />
    </instancedMesh>
  );
}

/** Garis bau bergelombang yang naik dari mulut gelas. */
function Stink({ amount }: { amount: number }) {
  const group = useRef<THREE.Group>(null);
  const cur = useRef(0);
  const curves = useMemo(() => [-0.35, 0, 0.35].map((x, i) => {
    const pts = Array.from({ length: 10 }, (_, k) => new THREE.Vector3(x + Math.sin(k * 0.9 + i) * 0.12, k * 0.075, 0));
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.042, 8, false);
  }), []);
  useFrame((_, dt) => {
    cur.current = damp(cur.current, amount, 2, dt);
    const t = performance.now() / 1000;
    group.current?.children.forEach((c, i) => {
      const p = (t * 0.35 + i / 3) % 1;
      c.position.y = GLASS_H - 0.35 + p * 0.45;
      c.rotation.y = Math.sin(t + i) * 0.4;
      const mesh = c as THREE.Mesh;
      (mesh.material as THREE.MeshStandardMaterial).opacity = cur.current * Math.sin(p * Math.PI) * 0.9;
      c.visible = cur.current > 0.02;
    });
  });
  return (
    <group ref={group}>
      {curves.map((g, i) => (
        <mesh key={i} geometry={g}>
          <meshStandardMaterial color="#5E8C2E" emissive="#5E8C2E" emissiveIntensity={0.35} transparent opacity={0} roughness={0.6} depthWrite={false} />
        </mesh>
      ))}
    </group>
  );
}

function Straw({ show }: { show: number }) {
  const ref = useRef<THREE.Group>(null);
  const cur = useRef(0);
  const tex = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = 8; c.height = 64;
    const g = c.getContext("2d")!;
    for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? "#F4EFD9" : "#3D3F91"; g.fillRect(0, i * 8, 8, 8); }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1, 3);
    return t;
  }, []);
  useFrame((_, dt) => {
    cur.current = damp(cur.current, show, 3, dt);
    if (ref.current) { ref.current.position.y = 0.4 + (1 - cur.current) * 1.6; ref.current.visible = cur.current > 0.02; }
  });
  return (
    <group ref={ref} rotation={[0, 0, -0.32]} position={[0.25, 0.4, 0.1]}>
      <mesh position={[0, 1.2, 0]}>
        <cylinderGeometry args={[0.07, 0.07, 2.6, 20]} />
        <meshStandardMaterial map={tex} roughness={0.4} />
      </mesh>
    </group>
  );
}

function Scene({ status }: { status: Status | "none" }) {
  const look = LOOK[status];
  const rig = useRef<THREE.Group>(null);
  const shake = useRef(0);
  useFrame((_, dt) => {
    shake.current = damp(shake.current, look.shake, 2, dt);
    if (!rig.current) return;
    const t = performance.now() / 1000;
    rig.current.rotation.z = damp(rig.current.rotation.z, look.tilt + Math.sin(t * 9) * 0.012 * shake.current, 4, dt);
    rig.current.rotation.y += dt * 0.25;
  });
  return (
    <>
      <ambientLight intensity={1.2} />
      <hemisphereLight args={["#ffffff", "#AFC0EC", 0.8]} />
      <directionalLight position={[3, 5, 4]} intensity={1.6} />
      <directionalLight position={[-4, 2, -2]} intensity={0.6} color="#AFC0EC" />
      <PresentationControls global={false} cursor snap polar={[-0.2, 0.3]} azimuth={[-0.8, 0.8]}>
        <Float speed={1.6} rotationIntensity={0.15} floatIntensity={0.5}>
          <group ref={rig} position={[0, -1.15, 0]}>
            <Milk status={status} />
            <Bubbles amount={status === "perhatian" ? 0.5 : status === "tidak_layak" ? 1 : 0} fill={look.fill} />
            <Straw show={status === "layak" ? 1 : 0} />
            <Glass />
            <Stink amount={look.stink} />
          </group>
        </Float>
      </PresentationControls>
      {status === "layak" && <Sparkles count={26} scale={[3.2, 3.2, 2]} size={4} speed={0.4} color="#FFFFFF" opacity={0.9} />}
      <ContactShadows position={[0, -1.3, 0]} opacity={0.45} scale={5} blur={2.6} far={2} color="#1C2470" />
    </>
  );
}

export default function MilkModel({ status }: { status: Status | null }) {
  return (
    <Canvas camera={{ position: [0, 0.5, 6.4], fov: 36 }} dpr={[1, 2]} gl={{ alpha: true, antialias: true }} style={{ touchAction: "pan-y" }} aria-hidden="true">
      <Scene status={status ?? "none"} />
    </Canvas>
  );
}
