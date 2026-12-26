import { INITIAL_PLAYER_TRANSFORM } from '../player/state';
import type { WorldPoint } from './DamageTypes';

export interface SpawnConfig {
  position: WorldPoint;
  yaw: number;
}

/**
 * Coordinates safe, single-flight player respawn with configurable spawn point
 * while keeping persistent player creations (custom & fused spells) untouched.
 */
export class RespawnSystem {
  private spawn: SpawnConfig;
  private respawning = false;

  constructor(initialSpawn?: Partial<SpawnConfig>) {
    const px = initialSpawn?.position?.x;
    const py = initialSpawn?.position?.y;
    const pz = initialSpawn?.position?.z;
    const yaw = initialSpawn?.yaw;
    this.spawn = {
      position: {
        x: typeof px === 'number' && Number.isFinite(px) ? px : INITIAL_PLAYER_TRANSFORM.x,
        y: typeof py === 'number' && Number.isFinite(py) ? py : INITIAL_PLAYER_TRANSFORM.y,
        z: typeof pz === 'number' && Number.isFinite(pz) ? pz : INITIAL_PLAYER_TRANSFORM.z,
      },
      yaw: typeof yaw === 'number' && Number.isFinite(yaw) ? yaw : INITIAL_PLAYER_TRANSFORM.rotationY,
    };
  }

  getSpawn(): SpawnConfig {
    return {
      position: { ...this.spawn.position },
      yaw: this.spawn.yaw,
    };
  }

  setSpawn(position: WorldPoint, yaw?: number): void {
    if (
      !Number.isFinite(position.x) ||
      !Number.isFinite(position.y) ||
      !Number.isFinite(position.z)
    ) {
      return;
    }
    this.spawn = {
      position: { x: position.x, y: position.y, z: position.z },
      yaw: yaw !== undefined && Number.isFinite(yaw) ? yaw : this.spawn.yaw,
    };
  }

  isRespawning(): boolean {
    return this.respawning;
  }

  /**
   * Executes a respawn operation safely, ignoring overlapping simultaneous calls.
   */
  execute(onRestore: (spawn: SpawnConfig) => void): boolean {
    if (this.respawning) return false;
    this.respawning = true;
    try {
      onRestore(this.getSpawn());
      return true;
    } finally {
      this.respawning = false;
    }
  }
}
