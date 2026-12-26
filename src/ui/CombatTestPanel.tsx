import { useState } from 'react';
import {
  ArrowLeft,
  Crown,
  Flame,
  Heart,
  RefreshCw,
  Shield,
  Skull,
  Snowflake,
  Sparkles,
  Swords,
  Users,
  Wind,
  X,
  Zap,
} from 'lucide-react';
import { BOSS_CONFIGS, BOSS_ORDER } from '../bosses/BossConfig';
import type { BossId } from '../bosses/BossTypes';
import {
  ALL_COMBAT_ELEMENTS,
  type CombatDamageElement,
  type DamageCategory,
  type DefensePresetId,
} from '../combat/DamageTypes';
import { DEFENSE_PRESETS } from '../combat/PlayerDefenseSystem';
import type { EngineSnapshot } from '../core/state';
import type { EnemyArchetypeId } from '../enemies/EnemyTypes';

export type TestHitDirection = 'front' | 'left' | 'right' | 'rear';

interface CombatTestPanelProps {
  open: boolean;
  snapshot: EngineSnapshot;
  onClose: () => void;
  onTriggerDamage: (opts: {
    amount: number;
    element: CombatDamageElement;
    category: DamageCategory;
    direction: TestHitDirection;
    label?: string;
  }) => void;
  onTriggerStatus: (status: 'burn' | 'slow' | 'freeze' | 'stun') => void;
  onHeal: (amount: number) => void;
  onGrantShield: (amount: number, durationSeconds: number) => void;
  onApplyPreset: (preset: DefensePresetId) => void;
  onSetArmor: (armor: number) => void;
  onTriggerDeath: () => void;
  onRespawn: () => void;
  onResetArena: () => void;
  onSpawnEnemy: (archetypeId: EnemyArchetypeId) => void;
  onStartEncounter: () => void;
  onResetEnemies: () => void;
  onStartBoss: (bossId: BossId) => void;
  onResetBoss: () => void;
  onExitBossArena: () => void;
}

const DIRECTIONS: readonly { id: TestHitDirection; label: string }[] = [
  { id: 'front', label: 'Front' },
  { id: 'left', label: 'Left' },
  { id: 'right', label: 'Right' },
  { id: 'rear', label: 'Rear' },
];

const CATEGORIES: readonly { id: DamageCategory; label: string }[] = [
  { id: 'direct', label: 'Direct' },
  { id: 'area', label: 'Area' },
  { id: 'dot', label: 'DoT' },
  { id: 'secondary_fusion', label: 'Fusion' },
];

const PRESET_LIST: readonly DefensePresetId[] = [
  'balanced',
  'fire_ward',
  'frost_vulnerable',
  'arcane_bastion',
];

/**
 * Compact collapsible Combat & Enemy Test Arena drawer connected exclusively to real
 * production PlayerDamageSystem, MagicCore, and EnemySpawnSystem inside GameEngine.
 */
export function CombatTestPanel({
  open,
  snapshot,
  onClose,
  onTriggerDamage,
  onTriggerStatus,
  onHeal,
  onGrantShield,
  onApplyPreset,
  onSetArmor,
  onTriggerDeath,
  onRespawn,
  onResetArena,
  onSpawnEnemy,
  onStartEncounter,
  onResetEnemies,
  onStartBoss,
  onResetBoss,
  onExitBossArena,
}: CombatTestPanelProps) {
  const [tab, setTab] = useState<'player' | 'enemies' | 'bosses'>('bosses');
  const [element, setElement] = useState<CombatDamageElement>('fire');
  const [direction, setDirection] = useState<TestHitDirection>('front');
  const [category, setCategory] = useState<DamageCategory>('direct');
  const [amount, setAmount] = useState<number>(28);

  if (!open) return null;

  const resistanceEntries = Object.entries(snapshot.playerResistances).filter(
    (entry): entry is [CombatDamageElement, number] => typeof entry[1] === 'number' && Math.abs(entry[1]) >= 0.01,
  );

  return (
    <aside
      data-testid="combat-test-panel"
      className="fixed right-3 top-14 z-30 w-[min(324px,calc(100vw-24px))] max-h-[calc(100dvh-100px)] overflow-y-auto rounded-xl border border-amber-300/25 bg-[#12161f]/95 p-3.5 text-slate-100 shadow-2xl"
    >
      <div className="mb-2.5 flex items-center justify-between border-b border-white/10 pb-2">
        <div className="flex items-center gap-2">
          <Swords className="h-4 w-4 text-amber-300" />
          <h3 className="text-xs font-bold uppercase tracking-[0.14em] text-amber-100">
            Combat Test Arena
          </h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close combat test panel"
          className="flex h-7 w-7 items-center justify-center rounded border border-white/15 bg-white/5 text-slate-300 hover:bg-white/15"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Mode Tabs */}
      <div className="mb-3 grid grid-cols-3 gap-1 rounded-lg bg-black/30 p-1">
        <button
          type="button"
          data-testid="tab-combat-player"
          onClick={() => setTab('player')}
          className={`flex items-center justify-center gap-1 rounded py-1.5 text-[10px] font-bold uppercase tracking-wider transition ${
            tab === 'player'
              ? 'bg-amber-500/25 text-amber-100 border border-amber-300/45'
              : 'text-slate-400 hover:text-slate-200 border border-transparent'
          }`}
        >
          <Shield className="h-3 w-3" />
          Player
        </button>
        <button
          type="button"
          data-testid="tab-combat-enemies"
          onClick={() => setTab('enemies')}
          className={`flex items-center justify-center gap-1 rounded py-1.5 text-[10px] font-bold uppercase tracking-wider transition ${
            tab === 'enemies'
              ? 'bg-rose-500/25 text-rose-100 border border-rose-300/45'
              : 'text-slate-400 hover:text-slate-200 border border-transparent'
          }`}
        >
          <Users className="h-3 w-3" />
          Foes ({snapshot.enemyAliveCount})
        </button>
        <button
          type="button"
          data-testid="tab-combat-bosses"
          onClick={() => setTab('bosses')}
          className={`flex items-center justify-center gap-1 rounded py-1.5 text-[10px] font-bold uppercase tracking-wider transition ${
            tab === 'bosses'
              ? 'bg-violet-500/25 text-violet-100 border border-violet-300/45'
              : 'text-slate-400 hover:text-slate-200 border border-transparent'
          }`}
        >
          <Crown className="h-3 w-3" />
          Bosses
        </button>
      </div>

      {tab === 'bosses' ? (
        <div className="space-y-3" data-testid="boss-test-section">
          {/* Boss Summary */}
          <div className="flex items-center justify-between rounded-lg border border-white/10 bg-black/25 px-2.5 py-2 text-[11px]">
            <div>
              <div className="text-[9px] uppercase tracking-wider text-slate-400">
                {snapshot.activeArena === 'sanctum'
                  ? 'Sanctum Courtyard'
                  : snapshot.bossHud.arenaName}
              </div>
              <div className="font-bold text-amber-200" data-testid="boss-score-readout">
                Score {snapshot.bossHud.totalBossScore} · Defeated {snapshot.bossHud.defeatedCount}
              </div>
            </div>
            <div className="text-right">
              <div className="text-[9px] uppercase tracking-wider text-slate-400">Stage</div>
              <div className="font-bold uppercase text-violet-200" data-testid="boss-stage-readout">
                {snapshot.bossHud.encounterStage}
              </div>
            </div>
          </div>

          {/* Launch Dedicated Boss Arenas */}
          <section>
            <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Challenge Boss Arena
            </div>
            <div className="space-y-1.5">
              {BOSS_ORDER.map((bossId) => {
                const cfg = BOSS_CONFIGS[bossId];
                const isCurrent = snapshot.bossHud.bossId === bossId && snapshot.bossHud.active;
                return (
                  <button
                    key={bossId}
                    type="button"
                    data-testid={`btn-boss-${bossId}`}
                    onClick={() => onStartBoss(bossId)}
                    className={`flex w-full items-center justify-between rounded-lg border px-2.5 py-2 text-left transition ${
                      isCurrent
                        ? 'border-amber-300/65 bg-amber-500/20 text-amber-100'
                        : 'border-white/12 bg-white/5 text-slate-200 hover:bg-white/10'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-[11px] font-bold">
                        <Crown className="h-3 w-3 shrink-0 text-amber-300" />
                        <span className="truncate">{cfg.name}</span>
                      </div>
                      <div className="truncate text-[9px] text-slate-400">
                        {cfg.arena.name} · {cfg.maxHealth} HP · {cfg.mechanic.label}
                      </div>
                    </div>
                    <span className="ml-2 shrink-0 rounded bg-white/10 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-200">
                      {isCurrent ? 'Active' : 'Fight'}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Boss Encounter Controls */}
          <section className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              data-testid="btn-boss-reset"
              disabled={!snapshot.bossHud.active && snapshot.activeArena === 'sanctum'}
              onClick={onResetBoss}
              className="flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg border border-amber-300/45 bg-amber-500/20 px-2.5 text-[11px] font-bold uppercase tracking-wide text-amber-100 hover:bg-amber-500/30 disabled:opacity-40"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Reset Boss
            </button>
            <button
              type="button"
              data-testid="btn-boss-exit"
              disabled={snapshot.activeArena === 'sanctum' && !snapshot.bossHud.active}
              onClick={onExitBossArena}
              className="flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2.5 text-[11px] font-bold uppercase tracking-wide text-slate-200 hover:bg-white/15 disabled:opacity-40"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Courtyard
            </button>
          </section>

          {/* Live Boss Inspector */}
          {snapshot.bossHud.active && (
            <section
              data-testid="boss-inspector-card"
              className="rounded-lg border border-violet-300/30 bg-black/30 p-2.5 text-[10px]"
            >
              <div className="mb-1 flex items-center justify-between">
                <span className="font-bold text-slate-100">{snapshot.bossHud.phaseLabel}</span>
                <span className="rounded bg-violet-500/25 px-1.5 py-px text-[9px] font-bold uppercase text-violet-200">
                  P{snapshot.bossHud.phase}/{snapshot.bossHud.totalPhases} · {snapshot.bossHud.state}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-slate-300">
                <span>
                  HP {Math.round(snapshot.bossHud.health)}/{Math.round(snapshot.bossHud.maxHealth)}
                </span>
                <span className="text-right">
                  SHD {Math.round(snapshot.bossHud.shield)} · Armor {snapshot.bossHud.armor}
                </span>
                <span>
                  Dist {snapshot.bossHud.distanceToPlayer.toFixed(1)}m
                </span>
                <span className="text-right">
                  LOS{' '}
                  <b className={snapshot.bossHud.hasLineOfSight ? 'text-emerald-300' : 'text-slate-500'}>
                    {snapshot.bossHud.hasLineOfSight ? 'YES' : 'NO'}
                  </b>
                </span>
              </div>
              {snapshot.bossHud.activeAttackLabel && (
                <div className="mt-1 text-[9px] text-amber-200">
                  Attack: {snapshot.bossHud.activeAttackLabel} ({snapshot.bossHud.attackPhase})
                </div>
              )}
              <div className="mt-1 text-[9px] text-sky-200">
                {snapshot.bossHud.mechanicLabel}: {snapshot.bossHud.mechanicStatusText}
              </div>
            </section>
          )}
        </div>
      ) : tab === 'enemies' ? (
        <div className="space-y-3" data-testid="enemy-test-section">
          {/* Encounter summary */}
          <div className="flex items-center justify-between rounded-lg border border-white/10 bg-black/25 px-2.5 py-2 text-[11px]">
            <div>
              <div className="text-[9px] uppercase tracking-wider text-slate-400">
                {snapshot.encounterActive ? snapshot.encounterName : 'Arena Sandbox'}
              </div>
              <div className="font-bold text-amber-200" data-testid="encounter-score-readout">
                Score {snapshot.encounterScore} · KO {snapshot.enemiesDefeated}
              </div>
            </div>
            <div className="text-right">
              <div className="text-[9px] uppercase tracking-wider text-slate-400">Active</div>
              <div className="font-bold text-rose-200" data-testid="enemy-alive-readout">
                {snapshot.enemyAliveCount} / {snapshot.enemyCount}
              </div>
            </div>
          </div>

          {/* Spawn Archetypes */}
          <section>
            <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Spawn Enemy
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                data-testid="btn-spawn-stalker"
                onClick={() => onSpawnEnemy('arcane_stalker')}
                className="min-h-[38px] rounded border border-rose-400/40 bg-rose-500/15 px-1.5 py-1.5 text-[10px] font-bold text-rose-100 hover:bg-rose-500/25"
              >
                Stalker
              </button>
              <button
                type="button"
                data-testid="btn-spawn-arcanist"
                onClick={() => onSpawnEnemy('elemental_arcanist')}
                className="min-h-[38px] rounded border border-cyan-400/40 bg-cyan-500/15 px-1.5 py-1.5 text-[10px] font-bold text-cyan-100 hover:bg-cyan-500/25"
              >
                Arcanist
              </button>
              <button
                type="button"
                data-testid="btn-spawn-warden"
                onClick={() => onSpawnEnemy('void_warden')}
                className="min-h-[38px] rounded border border-violet-400/40 bg-violet-500/15 px-1.5 py-1.5 text-[10px] font-bold text-violet-100 hover:bg-violet-500/25"
              >
                Warden
              </button>
            </div>
          </section>

          {/* Encounter Actions */}
          <section className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              data-testid="btn-start-encounter"
              onClick={onStartEncounter}
              className="flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-amber-300/50 bg-amber-500/25 px-2.5 text-[11px] font-bold uppercase tracking-wide text-amber-100 hover:bg-amber-500/35"
            >
              <Swords className="h-3.5 w-3.5" />
              Skirmish
            </button>
            <button
              type="button"
              data-testid="btn-reset-enemies"
              onClick={onResetEnemies}
              className="flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2.5 text-[11px] font-bold uppercase tracking-wide text-slate-200 hover:bg-white/15"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Clear
            </button>
          </section>

          {/* Live Enemy Inspector */}
          <section>
            <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Enemy Inspector
            </div>
            {snapshot.enemySummaries.length === 0 ? (
              <div className="rounded border border-dashed border-white/15 px-3 py-4 text-center text-[11px] text-slate-400">
                No enemies active. Spawn an archetype or start a skirmish.
              </div>
            ) : (
              <div className="space-y-1.5" data-testid="enemy-inspector-list">
                {snapshot.enemySummaries.map((en) => {
                  const hpPct = Math.round((en.health / Math.max(1, en.maxHealth)) * 100);
                  return (
                    <div
                      key={en.id}
                      data-testid={`enemy-row-${en.archetypeId}`}
                      className="rounded-lg border border-white/12 bg-black/30 p-2 text-[10px]"
                    >
                      <div className="mb-1 flex items-center justify-between gap-1">
                        <span className="font-bold text-slate-100 truncate">{en.name}</span>
                        <span className="rounded border border-amber-300/35 bg-amber-500/15 px-1.5 py-px text-[9px] font-bold uppercase text-amber-200">
                          {en.state}
                        </span>
                      </div>
                      <div className="mb-1 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                        <div
                          className="h-full bg-rose-400"
                          style={{ width: `${Math.max(0, Math.min(100, hpPct))}%` }}
                        />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[9px] text-slate-300">
                        <span>
                          HP {Math.round(en.health)}/{Math.round(en.maxHealth)}
                          {en.shield > 0 ? ` · SHD ${Math.round(en.shield)}` : ''}
                        </span>
                        <span>
                          {en.distanceToPlayer.toFixed(1)}m · LOS{' '}
                          <b className={en.hasLineOfSight ? 'text-emerald-300' : 'text-slate-500'}>
                            {en.hasLineOfSight ? 'YES' : 'NO'}
                          </b>
                        </span>
                      </div>
                      {(en.attackPhase !== 'none' || en.activeStatuses.length > 0) && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {en.attackPhase !== 'none' && (
                            <span className="rounded bg-rose-950/90 px-1 py-px text-[8px] font-bold uppercase text-rose-200">
                              {en.attackPhase}
                            </span>
                          )}
                          {en.activeStatuses.map((st) => (
                            <span
                              key={st}
                              className="rounded bg-cyan-950/90 px-1 py-px text-[8px] font-bold uppercase text-cyan-200"
                            >
                              {st}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      ) : (
        <>
      {/* Defense Preset & Armor */}
      <section className="mb-3">
        <div className="mb-1.5 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-400">
          <span>Defense Profile</span>
          <span className="text-amber-200">
            Armor {Math.round(snapshot.playerArmor)} · DR {Math.round(snapshot.playerDamageReduction * 100)}%
          </span>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {PRESET_LIST.map((presetId) => {
            const active = snapshot.defensePreset === presetId;
            return (
              <button
                key={presetId}
                type="button"
                data-testid={`btn-preset-${presetId}`}
                onClick={() => onApplyPreset(presetId)}
                className={`rounded border px-2 py-1.5 text-[11px] font-semibold transition ${
                  active
                    ? 'border-amber-300/60 bg-amber-500/20 text-amber-100'
                    : 'border-white/12 bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                {DEFENSE_PRESETS[presetId].label}
              </button>
            );
          })}
        </div>
        <div className="mt-2">
          <div className="mb-0.5 flex justify-between text-[10px] text-slate-400">
            <span>Armor</span>
            <span>{Math.round(snapshot.playerArmor)}</span>
          </div>
          <input
            type="range"
            min={0}
            max={150}
            step={5}
            value={Math.round(snapshot.playerArmor)}
            onChange={(e) => onSetArmor(Number(e.target.value))}
            aria-label="Player Armor"
            className="w-full accent-amber-400"
          />
        </div>
        {resistanceEntries.length > 0 && (
          <div className="mt-1.5 flex flex-wrap gap-1">
            {resistanceEntries.map(([el, val]) => (
              <span
                key={el}
                className={`rounded border px-1.5 py-0.5 text-[10px] font-medium uppercase ${
                  val > 0
                    ? 'border-sky-400/35 bg-sky-500/15 text-sky-200'
                    : 'border-red-400/35 bg-red-500/15 text-red-200'
                }`}
              >
                {el} {val > 0 ? `+${Math.round(val * 100)}%` : `${Math.round(val * 100)}%`}
              </span>
            ))}
          </div>
        )}
      </section>

      {/* Incoming Hit Simulator */}
      <section className="mb-3 rounded-lg border border-white/10 bg-black/25 p-2.5">
        <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
          Incoming Hit
        </div>

        <div className="mb-2 flex flex-wrap gap-1">
          {ALL_COMBAT_ELEMENTS.map((el) => (
            <button
              key={el}
              type="button"
              onClick={() => setElement(el)}
              className={`rounded border px-1.5 py-0.5 text-[10px] capitalize transition ${
                element === el
                  ? 'border-amber-300/60 bg-amber-400/20 text-amber-100'
                  : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
              }`}
            >
              {el}
            </button>
          ))}
        </div>

        <div className="mb-2 grid grid-cols-4 gap-1">
          {DIRECTIONS.map((dir) => (
            <button
              key={dir.id}
              type="button"
              onClick={() => setDirection(dir.id)}
              className={`rounded border py-1 text-[10px] font-medium transition ${
                direction === dir.id
                  ? 'border-rose-300/60 bg-rose-500/25 text-rose-100'
                  : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
              }`}
            >
              {dir.label}
            </button>
          ))}
        </div>

        <div className="mb-2 grid grid-cols-4 gap-1">
          {CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCategory(cat.id)}
              className={`rounded border py-1 text-[10px] font-medium transition ${
                category === cat.id
                  ? 'border-violet-300/60 bg-violet-500/25 text-violet-100'
                  : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        <div className="mb-2 flex items-center gap-1.5">
          {[15, 28, 50].map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setAmount(v)}
              className={`flex-1 rounded border py-1 text-[10px] font-semibold ${
                amount === v
                  ? 'border-amber-300/60 bg-amber-500/20 text-amber-100'
                  : 'border-white/10 bg-white/5 text-slate-300'
              }`}
            >
              {v} dmg
            </button>
          ))}
        </div>

        <button
          type="button"
          data-testid="btn-test-hit"
          disabled={snapshot.playerDead}
          onClick={() =>
            onTriggerDamage({
              amount,
              element,
              category,
              direction,
              label: `Arena ${element} test`,
            })
          }
          className="flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-lg border border-red-400/50 bg-red-600/85 px-3 py-2 text-xs font-bold uppercase tracking-wider text-white transition hover:bg-red-500 disabled:opacity-45"
        >
          <Sparkles className="h-3.5 w-3.5" />
          Hit Player ({amount} {element})
        </button>
      </section>

      {/* Status Effects */}
      <section className="mb-3">
        <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
          Apply Status Effect
        </div>
        <div className="grid grid-cols-4 gap-1.5">
          <button
            type="button"
            data-testid="btn-status-burn"
            disabled={snapshot.playerDead}
            onClick={() => onTriggerStatus('burn')}
            className="flex flex-col items-center gap-0.5 rounded border border-orange-400/35 bg-orange-500/15 py-1.5 text-[10px] font-semibold text-orange-200 hover:bg-orange-500/25 disabled:opacity-45"
          >
            <Flame className="h-3.5 w-3.5" />
            Burn
          </button>
          <button
            type="button"
            data-testid="btn-status-slow"
            disabled={snapshot.playerDead}
            onClick={() => onTriggerStatus('slow')}
            className="flex flex-col items-center gap-0.5 rounded border border-sky-400/35 bg-sky-500/15 py-1.5 text-[10px] font-semibold text-sky-200 hover:bg-sky-500/25 disabled:opacity-45"
          >
            <Wind className="h-3.5 w-3.5" />
            Slow
          </button>
          <button
            type="button"
            data-testid="btn-status-freeze"
            disabled={snapshot.playerDead}
            onClick={() => onTriggerStatus('freeze')}
            className="flex flex-col items-center gap-0.5 rounded border border-cyan-400/35 bg-cyan-500/15 py-1.5 text-[10px] font-semibold text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-45"
          >
            <Snowflake className="h-3.5 w-3.5" />
            Freeze
          </button>
          <button
            type="button"
            data-testid="btn-status-stun"
            disabled={snapshot.playerDead}
            onClick={() => onTriggerStatus('stun')}
            className="flex flex-col items-center gap-0.5 rounded border border-yellow-400/35 bg-yellow-500/15 py-1.5 text-[10px] font-semibold text-yellow-200 hover:bg-yellow-500/25 disabled:opacity-45"
          >
            <Zap className="h-3.5 w-3.5" />
            Stun
          </button>
        </div>
      </section>

      {/* Survival Actions */}
      <section className="mb-3 grid grid-cols-2 gap-1.5">
        <button
          type="button"
          data-testid="btn-test-heal"
          disabled={snapshot.playerDead}
          onClick={() => onHeal(30)}
          className="flex min-h-[36px] items-center justify-center gap-1.5 rounded border border-emerald-400/40 bg-emerald-500/20 px-2 py-1.5 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/30 disabled:opacity-45"
        >
          <Heart className="h-3.5 w-3.5" />
          Heal +30
        </button>
        <button
          type="button"
          data-testid="btn-test-shield"
          disabled={snapshot.playerDead}
          onClick={() => onGrantShield(40, 12)}
          className="flex min-h-[36px] items-center justify-center gap-1.5 rounded border border-sky-400/40 bg-sky-500/20 px-2 py-1.5 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/30 disabled:opacity-45"
        >
          <Shield className="h-3.5 w-3.5" />
          Shield +40
        </button>
      </section>

      {/* Death / Respawn / Reset */}
      <section className="grid grid-cols-3 gap-1.5 border-t border-white/10 pt-2.5">
        <button
          type="button"
          data-testid="btn-test-lethal"
          disabled={snapshot.playerDead}
          onClick={onTriggerDeath}
          className="flex min-h-[34px] items-center justify-center gap-1 rounded border border-red-400/40 bg-red-900/50 px-2 text-[10px] font-bold uppercase text-red-200 hover:bg-red-800/60 disabled:opacity-40"
        >
          <Skull className="h-3 w-3" />
          Lethal
        </button>
        <button
          type="button"
          data-testid="btn-test-respawn"
          onClick={onRespawn}
          className="flex min-h-[34px] items-center justify-center gap-1 rounded border border-amber-400/40 bg-amber-500/20 px-2 text-[10px] font-bold uppercase text-amber-100 hover:bg-amber-500/30"
        >
          <RefreshCw className="h-3 w-3" />
          Respawn
        </button>
        <button
          type="button"
          data-testid="btn-test-reset"
          onClick={onResetArena}
          className="flex min-h-[34px] items-center justify-center gap-1 rounded border border-white/15 bg-white/5 px-2 text-[10px] font-bold uppercase text-slate-200 hover:bg-white/15"
        >
          Reset
        </button>
      </section>
        </>
      )}
    </aside>
  );
}
