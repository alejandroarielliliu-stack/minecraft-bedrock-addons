import {
  type BlockCustomComponent,
  EntityComponentTypes,
  EquipmentSlot,
  type Player,
  type StartupEvent,
  type Vector3,
  system,
  world,
} from "@minecraft/server";
import { SEA_LEVEL_Y } from "../config/zones.js";
import { ModalFormData } from "@minecraft/server-ui";
import { REPAIR_TOOL_ITEM_ID } from "../config/gear.js";
import {
  AURORA_EXPLOSION_MAX_SECONDS,
  AURORA_EXPLOSION_MIN_SECONDS,
  AURORA_RADIATION_CLEAR_MAX_SECONDS,
  AURORA_RADIATION_CLEAR_MIN_SECONDS,
  AURORA_RADIATION_RADIUS_METERS,
  AURORA_REACTOR_LEAK_COUNT,
  AURORA_VALID_CODES,
  SUNBEAM_COUNTDOWN_SECONDS,
  SUNBEAM_NEAR_SITE_RADIUS,
} from "../config/worldConstants.js";
import { clamp, distance3D } from "../core/mathUtils.js";
import type { IRadiationStateProvider } from "./hazards.js";
import type { KharaaSystem } from "./kharaa.js";

export const KEYPAD_DOOR_BLOCK_ID = "pelagos:keypad_door";
export const KEYPAD_DOOR_COMPONENT_ID = "pelagos:keypad_door_behavior";
export const AURORA_LEAK_BLOCK_ID = "pelagos:aurora_leak";
export const AURORA_LEAK_COMPONENT_ID = "pelagos:aurora_leak_behavior";
export const QEP_TERMINAL_BLOCK_ID = "pelagos:qep_terminal";
export const QEP_TERMINAL_COMPONENT_ID = "pelagos:qep_terminal_behavior";

const WORLD_EVENTS_PROP = "pelagos:world_events_v1";

export type AuroraPhase = "intact" | "exploded_irradiated" | "clearing" | "cleared";
export type SunbeamPhase =
  | "idle"
  | "countdown"
  | "destroyed_witnessed"
  | "destroyed_distant"
  | "aborted_safe";

export interface WorldEventsState {
  // Aurora
  auroraPhase: AuroraPhase;
  auroraElapsedSeconds: number;
  auroraExplosionAtSeconds: number;
  auroraCenter: Vector3;
  auroraDimensionId: string;
  auroraLeaksRemaining: number;
  radiationClearElapsedSeconds: number;
  radiationClearTotalSeconds: number;
  unlockedDoorKeys: string[];

  // QEP + Sunbeam
  qepActive: boolean;
  sunbeamPhase: SunbeamPhase;
  sunbeamRemainingSeconds: number;
  sunbeamLandingSite: Vector3;
  sunbeamMilestonesSent: number[];
}

/**
 * Máquinas de Estado Globales (Parte 2 §3.2):
 *  - Evento Aurora: explosión aleatoria 46-80 min -> radiación 940 m -> fugas reparables ->
 *    limpieza en 2-3 días + 4 puertas con teclado numérico (1454, 1869, 2679, 6483).
 *  - Evento Sunbeam: cuenta regresiva 40 min con 3 desenlaces (destrucción si QEP activa cerca,
 *    cancelación si QEP desactivada antes, variante lejos).
 *  - Terminal QEP: solo se desactiva cuando el jugador está Curado de Kharaa.
 */
export class WorldEventsSystem implements IRadiationStateProvider {
  private state: WorldEventsState;
  private runHandle: number | undefined;
  private persistCounter = 0;

  constructor(private readonly kharaa: KharaaSystem) {
    this.state = this.createDefaultState();
  }

  public registerComponents(startupEvent: StartupEvent): void {
    // 1. Puertas con teclado numérico (1454, 1869, 2679, 6483)
    const keypadComp: BlockCustomComponent = {
      onPlayerInteract: (event) => {
        if (!event.player) return;
        void this.handleKeypadInteract(event.player, event.block.dimension.id, event.block.location);
      },
    };

    // 2. Fugas reparables del reactor de la Aurora (requiere `pelagos:repair_tool`)
    const leakComp: BlockCustomComponent = {
      onPlayerInteract: (event) => {
        if (!event.player) return;
        this.handleLeakRepair(event.player, event.block.dimension.id, event.block.location);
      },
    };

    // 3. Terminal de desactivación QEP (requiere Kharaa Curado)
    const qepComp: BlockCustomComponent = {
      onPlayerInteract: (event) => {
        if (!event.player) return;
        this.handleQepInteract(event.player);
      },
    };

    startupEvent.blockComponentRegistry.registerCustomComponent(KEYPAD_DOOR_COMPONENT_ID, keypadComp);
    startupEvent.blockComponentRegistry.registerCustomComponent(AURORA_LEAK_COMPONENT_ID, leakComp);
    startupEvent.blockComponentRegistry.registerCustomComponent(QEP_TERMINAL_COMPONENT_ID, qepComp);
  }

  public init(): void {
    if (this.runHandle !== undefined) return;
    this.state = this.createDefaultState();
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

  public getState(): Readonly<WorldEventsState> {
    return this.state;
  }

  public isQepActive(): boolean {
    return this.state.qepActive;
  }

  public setAuroraCenter(dimensionId: string, center: Vector3): void {
    this.state.auroraDimensionId = dimensionId;
    this.state.auroraCenter = {
      x: Math.floor(center.x),
      y: Math.floor(center.y),
      z: Math.floor(center.z),
    };
    this.saveState();
  }

  public setSunbeamLandingSite(site: Vector3): void {
    this.state.sunbeamLandingSite = {
      x: Math.floor(site.x),
      y: Math.floor(site.y),
      z: Math.floor(site.z),
    };
    this.saveState();
  }

  public getActiveRadiationSphere():
    | { dimensionId: string; center: Vector3; radius: number }
    | undefined {
    if (this.state.auroraPhase === "exploded_irradiated") {
      return {
        dimensionId: this.state.auroraDimensionId,
        center: this.state.auroraCenter,
        radius: AURORA_RADIATION_RADIUS_METERS,
      };
    }

    if (this.state.auroraPhase === "clearing") {
      const progress = clamp(
        this.state.radiationClearElapsedSeconds / Math.max(1, this.state.radiationClearTotalSeconds),
        0,
        1
      );
      const radius = Math.round(AURORA_RADIATION_RADIUS_METERS * (1 - progress));
      if (radius <= 0) return undefined;
      return {
        dimensionId: this.state.auroraDimensionId,
        center: this.state.auroraCenter,
        radius,
      };
    }

    return undefined;
  }

  public triggerAuroraExplosionNow(): void {
    if (this.state.auroraPhase !== "intact") return;
    this.state.auroraPhase = "exploded_irradiated";
    this.state.auroraLeaksRemaining = AURORA_REACTOR_LEAK_COUNT;
    this.saveState();

    for (const p of world.getAllPlayers()) {
      if (!p.isValid) continue;
      p.onScreenDisplay.setTitle("§c§lEXPLOSIÓN DEL REACTOR", {
        subtitle: "§eAurora detonada — Radiación activa (940 m)",
        fadeInDuration: 6,
        stayDuration: 70,
        fadeOutDuration: 20,
      });
      p.sendMessage(
        "§c[AURORA]§r El núcleo de la Aurora ha detonado. Esfera de radiación activa en §e940 m§r. Equipa las 3 piezas del Traje de Radiación y sella las 10 fugas con la Herramienta Reparadora."
      );
      try {
        p.playSound("random.explode", { volume: 1.0, pitch: 0.5 });
      } catch {
        // Ignorar
      }
    }
  }

  public sealAllAuroraLeaks(): void {
    if (this.state.auroraPhase !== "exploded_irradiated") return;
    this.state.auroraLeaksRemaining = 0;
    this.state.auroraPhase = "clearing";
    this.state.radiationClearElapsedSeconds = 0;
    this.state.radiationClearTotalSeconds = Math.round(
      AURORA_RADIATION_CLEAR_MIN_SECONDS +
        Math.random() * (AURORA_RADIATION_CLEAR_MAX_SECONDS - AURORA_RADIATION_CLEAR_MIN_SECONDS)
    );
    this.saveState();

    const mins = Math.round(this.state.radiationClearTotalSeconds / 60);
    world.sendMessage(
      `§a[AURORA]§r Todas las fugas del reactor selladas. La radiación desaparecerá gradualmente en ~${mins} min (2–3 días).`
    );
  }

  public startSunbeamCountdown(seconds = SUNBEAM_COUNTDOWN_SECONDS): void {
    if (this.state.sunbeamPhase !== "idle") return;
    this.state.sunbeamPhase = "countdown";
    this.state.sunbeamRemainingSeconds = seconds;
    this.state.sunbeamMilestonesSent = [];
    this.saveState();

    world.sendMessage(
      `§b[RADIO — SUNBEAM]§r Señal recibida: la nave Sunbeam iniciará aterrizaje de rescate en §e${Math.round(seconds / 60)} min§r en X=${this.state.sunbeamLandingSite.x}, Z=${this.state.sunbeamLandingSite.z}.`
    );
  }

  public resolveSunbeamNow(): SunbeamPhase {
    if (this.state.sunbeamPhase === "idle") {
      this.state.sunbeamPhase = "countdown";
    }
    this.state.sunbeamRemainingSeconds = 0;
    this.finishSunbeamEvent();
    return this.state.sunbeamPhase;
  }

  public disableQep(force = false): boolean {
    if (!force && !this.kharaa.isCured()) {
      return false;
    }
    this.state.qepActive = false;
    this.saveState();
    world.sendMessage(
      "§a§l[QEP]§r Plataforma de Cuarentena desactivada. El espacio aéreo del planeta queda abierto."
    );
    return true;
  }

  private tick(dtSeconds: number): void {
    // 1. Máquina de estado Aurora
    if (this.state.auroraPhase === "intact") {
      this.state.auroraElapsedSeconds += dtSeconds;
      if (this.state.auroraElapsedSeconds >= this.state.auroraExplosionAtSeconds) {
        this.triggerAuroraExplosionNow();
      }
    } else if (this.state.auroraPhase === "clearing") {
      this.state.radiationClearElapsedSeconds += dtSeconds;
      if (this.state.radiationClearElapsedSeconds >= this.state.radiationClearTotalSeconds) {
        this.state.auroraPhase = "cleared";
        this.saveState();
        world.sendMessage("§a[AURORA]§r Niveles de radiación en 0. Ya es seguro quitarse el Traje de Radiación.");
      }
    }

    // 2. Máquina de estado Sunbeam (cuenta regresiva 40 min)
    if (this.state.sunbeamPhase === "countdown") {
      this.state.sunbeamRemainingSeconds = Math.max(
        0,
        this.state.sunbeamRemainingSeconds - dtSeconds
      );

      for (const milestone of [1200, 600, 300, 60, 10]) {
        if (
          this.state.sunbeamRemainingSeconds <= milestone &&
          !this.state.sunbeamMilestonesSent.includes(milestone)
        ) {
          this.state.sunbeamMilestonesSent.push(milestone);
          const label = milestone >= 60 ? `${milestone / 60} min` : `${milestone} s`;
          world.sendMessage(`§b[SUNBEAM]§r Aproximación de aterrizaje en §e${label}§r.`);
        }
      }

      if (this.state.sunbeamRemainingSeconds <= 0) {
        this.finishSunbeamEvent();
      }
    }

    this.persistCounter++;
    if (this.persistCounter >= 15) {
      this.persistCounter = 0;
      this.saveState();
    }
  }

  private finishSunbeamEvent(): void {
    // Desenlace 2: QEP desactivada antes -> cancelación segura por escombros orbitales
    if (!this.state.qepActive) {
      this.state.sunbeamPhase = "aborted_safe";
      this.saveState();
      world.sendMessage(
        "§a[RADIO — SUNBEAM]§r ¡QEP inactiva! Sin embargo detectamos un campo de escombros orbitales denso; abortamos el aterrizaje y regresamos sanos y salvos. Tendrás que construir tu propio vehículo de escape."
      );
      return;
    }

    // Comprobar si algún jugador está cerca del sitio de aterrizaje
    const anyNear = world.getAllPlayers().some(
      (p) =>
        p.isValid &&
        distance3D(p.location, this.state.sunbeamLandingSite) <= SUNBEAM_NEAR_SITE_RADIUS
    );

    if (anyNear) {
      // Desenlace 1: Destrucción presenciada en el sitio
      this.state.sunbeamPhase = "destroyed_witnessed";
      this.saveState();
      for (const p of world.getAllPlayers()) {
        if (!p.isValid) continue;
        p.onScreenDisplay.setTitle("§4§lSUNBEAM DESTRUIDA", {
          subtitle: "§cLa Plataforma de Cuarentena (QEP) ha disparado",
          fadeInDuration: 6,
          stayDuration: 75,
          fadeOutDuration: 20,
        });
        try {
          p.playSound("random.explode", { volume: 1.0, pitch: 0.45 });
        } catch {
          // Ignorar
        }
      }
      world.sendMessage(
        "§c[QEP]§r La Plataforma de Cuarentena ha derribado a la Sunbeam frente a la isla. Desactiva la QEP tras curar la infección Kharaa."
      );
    } else {
      // Desenlace 3: Variante lejos (transmisión a distancia)
      this.state.sunbeamPhase = "destroyed_distant";
      this.saveState();
      world.sendMessage(
        "§c[RADIO — INTERFERENCIA]§r Se detectó un pico masivo de energía desde la isla. Se perdió contacto con la Sunbeam en órbita baja (QEP activa)."
      );
    }
  }

  private async handleKeypadInteract(
    player: Player,
    dimensionId: string,
    loc: Vector3
  ): Promise<void> {
    const key = `${dimensionId}:${Math.floor(loc.x)},${Math.floor(loc.y)},${Math.floor(loc.z)}`;
    if (this.state.unlockedDoorKeys.includes(key)) {
      player.sendMessage("§a[Puerta Aurora]§r Esta puerta ya está desbloqueada.");
      return;
    }

    const modal = new ModalFormData()
      .title("Teclado Numérico — Aurora")
      .textField("Introduce el código de 4 dígitos (1454 / 1869 / 2679 / 6483):", "0000");

    const resp = await modal.show(player).catch(() => undefined);
    if (!resp || resp.canceled || !resp.formValues || !player.isValid) return;

    const entered = String(resp.formValues[0] ?? "").trim();
    const matchedDoor = AURORA_VALID_CODES.get(entered);

    if (!matchedDoor) {
      player.sendMessage(`§c[Teclado]§r Código incorrecto (${entered}). Acceso denegado.`);
      try {
        player.playSound("note.bass", { volume: 0.7, pitch: 0.5 });
      } catch {
        // Ignorar
      }
      return;
    }

    this.state.unlockedDoorKeys.push(key);
    this.saveState();

    // Abrir la puerta retirando el bloque del teclado
    try {
      const dim = world.getDimension(dimensionId);
      const blk = dim.getBlock({
        x: Math.floor(loc.x),
        y: Math.floor(loc.y),
        z: Math.floor(loc.z),
      });
      if (blk) blk.setType("minecraft:air");
      player.playSound("random.levelup", { volume: 0.65, pitch: 1.3 });
    } catch {
      // Ignorar
    }

    player.sendMessage(
      `§a[Teclado]§r Código §b${matchedDoor.code}§r aceptado — §f${matchedDoor.label}§a desbloqueada.`
    );
  }

  private handleLeakRepair(player: Player, dimensionId: string, loc: Vector3): void {
    const eq = player.getComponent(EntityComponentTypes.Equippable);
    const held = eq?.getEquipment(EquipmentSlot.Mainhand);
    if (held?.typeId !== REPAIR_TOOL_ITEM_ID) {
      player.sendMessage(
        "§e[Reactor Aurora]§r Usa la §bHerramienta Reparadora§r (`pelagos:repair_tool`) para sellar esta fuga."
      );
      return;
    }

    try {
      const dim = world.getDimension(dimensionId);
      const blk = dim.getBlock({
        x: Math.floor(loc.x),
        y: Math.floor(loc.y),
        z: Math.floor(loc.z),
      });
      if (blk) blk.setType("minecraft:cut_copper");
      player.playSound("random.anvil_use", { volume: 0.55, pitch: 1.35 });
    } catch {
      // Ignorar
    }

    if (this.state.auroraPhase === "exploded_irradiated") {
      this.state.auroraLeaksRemaining = Math.max(0, this.state.auroraLeaksRemaining - 1);
      if (this.state.auroraLeaksRemaining === 0) {
        this.sealAllAuroraLeaks();
      } else {
        this.saveState();
        player.sendMessage(
          `§a[Aurora]§r Fuga sellada. Restan §e${this.state.auroraLeaksRemaining}§r fuga(s) en el reactor.`
        );
      }
    }
  }

  private handleQepInteract(player: Player): void {
    if (!this.state.qepActive) {
      player.sendMessage("§a[QEP]§r La Plataforma de Cuarentena ya está desactivada.");
      return;
    }

    if (!this.kharaa.isCured()) {
      player.sendMessage(
        `§c[QEP]§r Acceso denegado: sujetos infectados (Kharaa Etapa ${this.kharaa.getStage()}/5) no pueden desactivar la cuarentena. Aplica §bEnzima 42§r primero.`
      );
      try {
        player.playSound("note.bass", { volume: 0.8, pitch: 0.5 });
      } catch {
        // Ignorar
      }
      return;
    }

    this.disableQep(false);
    try {
      player.playSound("beacon.deactivate", { volume: 0.85, pitch: 0.9 });
    } catch {
      // Ignorar
    }
  }

  private createDefaultState(): WorldEventsState {
    const randomExplosion = Math.round(
      AURORA_EXPLOSION_MIN_SECONDS +
        Math.random() * (AURORA_EXPLOSION_MAX_SECONDS - AURORA_EXPLOSION_MIN_SECONDS)
    );
    return {
      auroraPhase: "intact",
      auroraElapsedSeconds: 0,
      auroraExplosionAtSeconds: randomExplosion,
      auroraCenter: { x: 400, y: SEA_LEVEL_Y, z: 0 },
      auroraDimensionId: "minecraft:overworld",
      auroraLeaksRemaining: AURORA_REACTOR_LEAK_COUNT,
      radiationClearElapsedSeconds: 0,
      radiationClearTotalSeconds: AURORA_RADIATION_CLEAR_MIN_SECONDS,
      unlockedDoorKeys: [],
      qepActive: true,
      sunbeamPhase: "idle",
      sunbeamRemainingSeconds: SUNBEAM_COUNTDOWN_SECONDS,
      sunbeamLandingSite: { x: 0, y: SEA_LEVEL_Y + 2, z: -320 },
      sunbeamMilestonesSent: [],
    };
  }

  private loadState(): void {
    try {
      const raw = world.getDynamicProperty(WORLD_EVENTS_PROP);
      if (typeof raw !== "string" || raw.length === 0) return;
      const parsed = JSON.parse(raw) as Partial<WorldEventsState>;
      this.state = { ...this.createDefaultState(), ...parsed };
    } catch {
      // Mantener por defecto
    }
  }

  private saveState(): void {
    try {
      world.setDynamicProperty(WORLD_EVENTS_PROP, JSON.stringify(this.state));
    } catch {
      // Ignorar
    }
  }
}
