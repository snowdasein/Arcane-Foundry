import { getBossConfig } from './BossConfig';
import { BossEntity } from './BossEntity';
import type { BossId } from './BossTypes';

export class BossFactory {
  create(bossId: BossId): BossEntity {
    return new BossEntity(getBossConfig(bossId));
  }
}
