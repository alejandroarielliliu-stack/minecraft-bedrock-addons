import type { Vector3 } from "@minecraft/server";

export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp(t, 0, 1);
}

/**
 * Interpolación lineal por tramos sobre puntos ordenados por `x` ascendente.
 */
export function piecewiseLinear(
  x: number,
  points: readonly { readonly x: number; readonly y: number }[]
): number {
  if (points.length === 0) return 0;
  const first = points[0]!;
  if (x <= first.x) return first.y;
  const last = points[points.length - 1]!;
  if (x >= last.x) return last.y;

  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i]!;
    const p1 = points[i + 1]!;
    if (x >= p0.x && x <= p1.x) {
      const span = p1.x - p0.x;
      if (span <= 0) return p1.y;
      return lerp(p0.y, p1.y, (x - p0.x) / span);
    }
  }
  return last.y;
}

export function distanceSq3D(a: Vector3, b: Vector3): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return dx * dx + dy * dy + dz * dz;
}

export function distance3D(a: Vector3, b: Vector3): number {
  return Math.sqrt(distanceSq3D(a, b));
}

export function normalizeVector3(v: Vector3): Vector3 {
  const len = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
  if (len <= 1e-6) return { x: 0, y: 0, z: 0 };
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

/**
 * Convierte HP en escala Subnautica (base 100 HP) a escala real de la entidad en Minecraft
 * (p. ej. 20 HP vanilla -> factor 0.2; si otra capa sube maxHP a 100 -> factor 1.0).
 */
export function subnauticaHpToEntityHp(subnauticaHp: number, entityMaxHp: number): number {
  const safeMax = entityMaxHp > 0 ? entityMaxHp : 20;
  return subnauticaHp * (safeMax / 100);
}
