import type { WorldPoint } from '../combat/DamageTypes';
import { getEnemyArchetype } from './EnemyConfig';
import { EnemyEntity } from './EnemyEntity';
import type { EnemyArchetypeId } from './EnemyTypes';

/**
 * Creates validated, unique EnemyEntity instances from archetype configurations.
 */
export class EnemyFactory {
  private nextSerial = 1;

  create(archetypeId: EnemyArchetypeId, spawn: WorldPoint, initialYaw = 0, explicitId?: string): EnemyEntity {
    const config = getEnemyArchetype(archetypeId);
    const id = explicitId ?? `enemy_${archetypeId}_${this.nextSerial++}`;
    return new EnemyEntity(id, config, spawn, initialYaw);
  }

  resetIds(): void {
    this.nextSerial = 1;
  }
}
