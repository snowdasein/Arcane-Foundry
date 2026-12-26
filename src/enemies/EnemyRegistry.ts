import type { EnemyEntity } from './EnemyEntity';

/**
 * Central registry tracking live enemy instances with strict duplicate-ID prevention.
 */
export class EnemyRegistry {
  private readonly enemies = new Map<string, EnemyEntity>();

  register(enemy: EnemyEntity): boolean {
    if (this.enemies.has(enemy.id)) {
      return false;
    }
    this.enemies.set(enemy.id, enemy);
    return true;
  }

  unregister(id: string): EnemyEntity | undefined {
    const existing = this.enemies.get(id);
    if (existing) {
      this.enemies.delete(id);
    }
    return existing;
  }

  get(id: string): EnemyEntity | undefined {
    return this.enemies.get(id);
  }

  has(id: string): boolean {
    return this.enemies.has(id);
  }

  count(): number {
    return this.enemies.size;
  }

  aliveCount(): number {
    let n = 0;
    this.enemies.forEach((e) => {
      if (e.isAlive()) n++;
    });
    return n;
  }

  list(): EnemyEntity[] {
    return Array.from(this.enemies.values());
  }

  clear(): EnemyEntity[] {
    const all = this.list();
    this.enemies.clear();
    return all;
  }
}
