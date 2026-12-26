import type { WorldPoint } from '../combat/DamageTypes';
import type { BossAttackDefinition, BossId, BossTelegraphState } from './BossTypes';

export const MAX_ACTIVE_BOSS_TELEGRAPHS = 16;

/**
 * Manages readable, Android-capped active boss telegraphs and hazards:
 * - ground danger zones that erupt then leave temporary hazards
 * - expanding shockwave rings
 * - locked-on arcane beams
 */
export class BossTelegraphSystem {
  private readonly items: BossTelegraphState[] = [];
  private nextId = 1;

  getActive(): readonly BossTelegraphState[] {
    return this.items;
  }

  private pushCapped(entry: BossTelegraphState): void {
    if (this.items.length >= MAX_ACTIVE_BOSS_TELEGRAPHS) {
      this.items.shift();
    }
    this.items.push(entry);
  }

  spawnZone(
    bossId: BossId,
    attack: BossAttackDefinition,
    center: WorldPoint,
    damageMultiplier: number,
  ): void {
    this.pushCapped({
      id: this.nextId++,
      bossId,
      attackId: attack.id,
      kind: 'zone',
      element: attack.element,
      origin: { x: center.x, y: 0.05, z: center.z },
      direction: { x: 0, y: 0, z: 1 },
      currentRadius: 0.25,
      maxRadius: Math.max(1.4, attack.radius),
      waveSpeed: 0,
      waveThickness: 0,
      beamLength: 0,
      beamHalfWidth: 0,
      elapsedSeconds: 0,
      telegraphSeconds: Math.max(0.55, attack.telegraphSeconds),
      activeSeconds: Math.max(0.24, attack.activeSeconds),
      hazardDurationSeconds: Math.max(0, attack.hazardDurationSeconds),
      damage: Math.max(1, Math.round(attack.damage * damageMultiplier)),
      tickAccumulator: 0,
      tickIntervalSeconds: 0.85,
      triggeredImpact: false,
      hitPlayerWave: false,
      statusEffect: attack.statusEffect,
    });
  }

  spawnWave(
    bossId: BossId,
    attack: BossAttackDefinition,
    center: WorldPoint,
    damageMultiplier: number,
    overrideTelegraphSeconds?: number,
    overrideDamage?: number,
    overrideMaxRadius?: number,
  ): void {
    this.pushCapped({
      id: this.nextId++,
      bossId,
      attackId: attack.id,
      kind: 'wave',
      element: attack.element,
      origin: { x: center.x, y: 0.08, z: center.z },
      direction: { x: 0, y: 0, z: 1 },
      currentRadius: 0.8,
      maxRadius: Math.max(4, overrideMaxRadius ?? attack.radius),
      waveSpeed: Math.max(4.5, attack.waveSpeed || 6.8),
      waveThickness: Math.max(0.9, attack.waveThickness || 1.3),
      beamLength: 0,
      beamHalfWidth: 0,
      elapsedSeconds: 0,
      telegraphSeconds: Math.max(0.2, overrideTelegraphSeconds ?? attack.telegraphSeconds * 0.25),
      activeSeconds: Math.max(1.4, attack.activeSeconds),
      hazardDurationSeconds: 0,
      damage: Math.max(1, Math.round((overrideDamage ?? attack.damage) * damageMultiplier)),
      tickAccumulator: 0,
      tickIntervalSeconds: 0.5,
      triggeredImpact: false,
      hitPlayerWave: false,
      statusEffect: attack.statusEffect,
    });
  }

  spawnBeam(
    bossId: BossId,
    attack: BossAttackDefinition,
    origin: WorldPoint,
    dir: WorldPoint,
    damageMultiplier: number,
  ): void {
    const len = Math.hypot(dir.x, dir.z) || 1;
    this.pushCapped({
      id: this.nextId++,
      bossId,
      attackId: attack.id,
      kind: 'beam',
      element: attack.element,
      origin: { x: origin.x, y: origin.y, z: origin.z },
      direction: { x: dir.x / len, y: 0, z: dir.z / len },
      currentRadius: 0,
      maxRadius: 0,
      waveSpeed: 0,
      waveThickness: 0,
      beamLength: Math.max(8, attack.beamLength || 20),
      beamHalfWidth: Math.max(0.5, attack.beamHalfWidth || 0.8),
      elapsedSeconds: 0,
      telegraphSeconds: Math.max(0.6, attack.telegraphSeconds),
      activeSeconds: Math.max(0.35, attack.activeSeconds),
      hazardDurationSeconds: 0,
      damage: Math.max(1, Math.round(attack.damage * damageMultiplier)),
      tickAccumulator: 0,
      tickIntervalSeconds: 0.35,
      triggeredImpact: false,
      hitPlayerWave: false,
      statusEffect: attack.statusEffect,
    });
  }

  update(
    dt: number,
    onZoneImpact: (tg: BossTelegraphState) => void,
    onHazardTick: (tg: BossTelegraphState) => void,
    onWaveTick: (tg: BossTelegraphState) => void,
    onBeamTick: (tg: BossTelegraphState) => void,
  ): void {
    if (!Number.isFinite(dt) || dt <= 0) return;

    for (let i = this.items.length - 1; i >= 0; i--) {
      const tg = this.items[i];
      tg.elapsedSeconds += dt;

      if (tg.kind === 'zone') {
        const progress = Math.min(1, tg.elapsedSeconds / Math.max(0.1, tg.telegraphSeconds));
        tg.currentRadius = tg.maxRadius * progress;
        if (!tg.triggeredImpact && tg.elapsedSeconds >= tg.telegraphSeconds) {
          tg.triggeredImpact = true;
          onZoneImpact(tg);
          if (tg.hazardDurationSeconds > 0) {
            tg.kind = 'hazard';
            tg.elapsedSeconds = 0;
            tg.tickAccumulator = tg.tickIntervalSeconds * 0.4;
          } else {
            this.items.splice(i, 1);
          }
        }
      } else if (tg.kind === 'hazard') {
        tg.currentRadius = tg.maxRadius;
        tg.tickAccumulator += dt;
        if (tg.tickAccumulator >= tg.tickIntervalSeconds) {
          tg.tickAccumulator -= tg.tickIntervalSeconds;
          onHazardTick(tg);
        }
        if (tg.elapsedSeconds >= tg.hazardDurationSeconds) {
          this.items.splice(i, 1);
        }
      } else if (tg.kind === 'wave') {
        if (tg.elapsedSeconds >= tg.telegraphSeconds) {
          tg.triggeredImpact = true;
          const activeDt = tg.elapsedSeconds - tg.telegraphSeconds;
          tg.currentRadius = Math.min(tg.maxRadius, 0.8 + activeDt * tg.waveSpeed);
          if (!tg.hitPlayerWave) {
            onWaveTick(tg);
          }
          if (tg.currentRadius >= tg.maxRadius) {
            this.items.splice(i, 1);
          }
        } else {
          tg.currentRadius = 1.2 + (tg.elapsedSeconds / Math.max(0.1, tg.telegraphSeconds)) * 0.8;
        }
      } else if (tg.kind === 'beam') {
        if (tg.elapsedSeconds >= tg.telegraphSeconds) {
          if (!tg.triggeredImpact) {
            tg.triggeredImpact = true;
            onBeamTick(tg);
          }
          if (tg.elapsedSeconds >= tg.telegraphSeconds + tg.activeSeconds) {
            this.items.splice(i, 1);
          }
        }
      }
    }
  }

  clear(): void {
    this.items.length = 0;
  }
}
