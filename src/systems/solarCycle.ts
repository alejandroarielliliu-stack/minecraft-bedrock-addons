import { system, world } from "@minecraft/server";
import {
  DAY_CYCLE_SECONDS,
  DAY_PHASE_SECONDS,
  ECLIPSE_MAX_DURATION_SECONDS,
  ECLIPSE_MIN_DURATION_SECONDS,
} from "../config/worldConstants.js";
import { clamp } from "../core/mathUtils.js";

const SOLAR_STATE_PROP = "pelagos:solar_cycle_v1";

interface PersistedSolarState {
  elapsedSeconds: number;
  eclipseRemainingSeconds: number;
  eclipseTotalSeconds: number;
  nextEclipseAtSeconds: number;
}

/**
 * Calcula el factor de intensidad solar [0..1] para un ciclo de 20 min (15 min día / 5 min noche)
 * y eclipses de 10-20 s (Parte 2 §2.1 y §3.2).
 */
export function computeSolarFactor(
  cycleSeconds: number,
  eclipseRemainingSeconds: number,
  eclipseTotalSeconds: number
): number {
  const pos = ((cycleSeconds % DAY_CYCLE_SECONDS) + DAY_CYCLE_SECONDS) % DAY_CYCLE_SECONDS;
  if (pos >= DAY_PHASE_SECONDS) {
    // Fase nocturna (5 min): 0% luz solar
    return 0;
  }

  // Curva suave sinusoidal de amanecer -> mediodía -> atardecer durante los 15 min diurnos
  const dayProgress = pos / DAY_PHASE_SECONDS; // 0..1
  let factor = Math.sin(dayProgress * Math.PI);
  // Meseta diurna más amplia para que el pico solar se sostenga bien en horas centrales
  factor = clamp(Math.pow(factor, 0.55), 0, 1);

  if (eclipseRemainingSeconds > 0 && eclipseTotalSeconds > 0) {
    // Durante un eclipse (10-20 s), la luz cae suavemente hasta ~5% en el pico
    const eclipseProgress = 1 - clamp(eclipseRemainingSeconds / eclipseTotalSeconds, 0, 1);
    const obscuration = Math.sin(eclipseProgress * Math.PI); // 0 -> 1 -> 0
    factor *= 1 - 0.95 * obscuration;
  }

  return Math.round(clamp(factor, 0, 1) * 1000) / 1000;
}

/**
 * Calcula el segundo de inicio del próximo amanecer en el ciclo de 20 min (1200 s).
 * Usado por la Cama (Bloque 3 §4.1) para saltar la noche de forma sincronizada.
 */
export function computeNextDawnSeconds(currentElapsedSeconds: number): number {
  const safe = Math.max(0, currentElapsedSeconds);
  const currentCycleIndex = Math.floor(safe / DAY_CYCLE_SECONDS);
  // Avanzar al inicio claro del siguiente día (+60 s de amanecer)
  return (currentCycleIndex + 1) * DAY_CYCLE_SECONDS + 60;
}

/**
 * Ciclo Día/Noche determinista de 20 min (15 día / 5 noche) + Eclipses (~10-20 s)
 * ligado directamente a la producción de los Paneles Solares.
 */
export class SolarCycleSystem {
  private state: PersistedSolarState = {
    elapsedSeconds: 300, // Inicia de día claro (~5 min)
    eclipseRemainingSeconds: 0,
    eclipseTotalSeconds: 0,
    nextEclipseAtSeconds: 900,
  };
  private runHandle: number | undefined;
  private persistCounter = 0;

  public init(): void {
    if (this.runHandle !== undefined) return;
    this.loadState();

    this.runHandle = system.runInterval(() => {
      this.tick(1);
    }, 20);
  }

  public dispose(): void {
    if (this.runHandle !== undefined) {
      system.clearRun(this.runHandle);
      this.runHandle = undefined;
    }
    this.saveState();
  }

  public getElapsedSeconds(): number {
    return this.state.elapsedSeconds;
  }

  public isDaytime(): boolean {
    return this.state.elapsedSeconds % DAY_CYCLE_SECONDS < DAY_PHASE_SECONDS;
  }

  public isEclipseActive(): boolean {
    return this.state.eclipseRemainingSeconds > 0;
  }

  public getSolarIntensity(): number {
    return computeSolarFactor(
      this.state.elapsedSeconds,
      this.state.eclipseRemainingSeconds,
      this.state.eclipseTotalSeconds
    );
  }

  /**
   * Salta la noche al próximo amanecer sincronizado con el ciclo de 20 min (Cama — Bloque 3 §4.1).
   * Retorna los segundos avanzados (0 si ya es de día y `onlyAtNight === true`).
   */
  public skipToNextDawn(onlyAtNight = true): number {
    if (onlyAtNight && this.isDaytime()) {
      return 0;
    }
    const prev = this.state.elapsedSeconds;
    const next = computeNextDawnSeconds(prev);
    this.state.elapsedSeconds = next;
    this.state.eclipseRemainingSeconds = 0;
    this.state.eclipseTotalSeconds = 0;
    this.saveState();

    try {
      world.setTimeOfDay(1000);
    } catch {
      // Ignorar si no está disponible en pruebas
    }

    return Math.max(0, next - prev);
  }

  /** Dispara un eclipse inmediato de 10-20 s (útil para pruebas o eventos). */
  public triggerEclipse(durationSeconds?: number): number {
    const dur =
      durationSeconds ??
      Math.round(
        ECLIPSE_MIN_DURATION_SECONDS +
          Math.random() * (ECLIPSE_MAX_DURATION_SECONDS - ECLIPSE_MIN_DURATION_SECONDS)
      );
    this.state.eclipseTotalSeconds = clamp(dur, ECLIPSE_MIN_DURATION_SECONDS, ECLIPSE_MAX_DURATION_SECONDS);
    this.state.eclipseRemainingSeconds = this.state.eclipseTotalSeconds;
    this.saveState();

    for (const player of world.getAllPlayers()) {
      if (!player.isValid) continue;
      player.sendMessage(
        `§8[PELAGOS]§r §5Eclipse solar en curso (§f${this.state.eclipseTotalSeconds}s§5) — la potencia de los Paneles Solares caerá brevemente.`
      );
      try {
        player.addEffect("darkness", Math.min(400, this.state.eclipseTotalSeconds * 20), {
          amplifier: 0,
          showParticles: false,
        });
      } catch {
        // Ignorar
      }
    }
    return this.state.eclipseTotalSeconds;
  }

  private tick(dtSeconds: number): void {
    this.state.elapsedSeconds += dtSeconds;

    if (this.state.eclipseRemainingSeconds > 0) {
      this.state.eclipseRemainingSeconds = Math.max(
        0,
        this.state.eclipseRemainingSeconds - dtSeconds
      );
      if (this.state.eclipseRemainingSeconds === 0) {
        this.state.eclipseTotalSeconds = 0;
        // Programar próximo eclipse en ~18-32 minutos
        this.state.nextEclipseAtSeconds =
          this.state.elapsedSeconds + 1080 + Math.floor(Math.random() * 840);
      }
    } else if (
      this.isDaytime() &&
      this.state.elapsedSeconds >= this.state.nextEclipseAtSeconds
    ) {
      this.triggerEclipse();
    }

    this.persistCounter++;
    if (this.persistCounter >= 15) {
      this.persistCounter = 0;
      this.saveState();
    }
  }

  private loadState(): void {
    try {
      const raw = world.getDynamicProperty(SOLAR_STATE_PROP);
      if (typeof raw !== "string") return;
      const parsed = JSON.parse(raw) as Partial<PersistedSolarState>;
      if (typeof parsed.elapsedSeconds === "number") {
        this.state = {
          elapsedSeconds: parsed.elapsedSeconds,
          eclipseRemainingSeconds: parsed.eclipseRemainingSeconds ?? 0,
          eclipseTotalSeconds: parsed.eclipseTotalSeconds ?? 0,
          nextEclipseAtSeconds: parsed.nextEclipseAtSeconds ?? parsed.elapsedSeconds + 900,
        };
      }
    } catch {
      // Usar estado inicial por defecto
    }
  }

  private saveState(): void {
    try {
      world.setDynamicProperty(SOLAR_STATE_PROP, JSON.stringify(this.state));
    } catch {
      // Ignorar
    }
  }
}
