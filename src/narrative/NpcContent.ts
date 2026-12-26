import type { DialogueTreeDef, NpcDefinition, QuestDefinition } from './NarrativeTypes';

/**
 * Phase 10 Stage 2 initial playable content slice — Sanctum Courtyard only.
 * Both quests are 100% completable inside Sanctum Courtyard without entering
 * any locked region, using existing registered exploration points and
 * ProgressionManager rewards.
 */

export const INITIAL_NPC_DEFINITIONS: readonly NpcDefinition[] = [
  {
    id: 'npc_archivist_lyra',
    regionId: 'sanctum_courtyard',
    displayName: 'Archivist Lyra',
    title: 'Keeper of the Hearth Ledger',
    description:
      'A calm scholar tending the brass compass records of the Sanctum Courtyard. She tracks courtyard resonance before dispatching apprentices to the outer realms.',
    role: 'archivist',
    position: { x: 2.4, y: 0, z: 1.1 },
    yaw: -0.81,
    interactRadius: 2.8,
    defaultDialogueId: 'dlg_archivist_lyra',
    visual: {
      robeHex: 0x244659,
      trimHex: 0xc49a52,
      accentHex: 0x6ce5ec,
      staffHex: 0x8f6b3a,
      hoodHex: 0x1d3444,
    },
  },
];

export const INITIAL_QUEST_DEFINITIONS: readonly QuestDefinition[] = [
  {
    id: 'quest_courtyard_survey',
    title: 'Survey the Sanctum',
    description:
      'Inspect the Central Resonance Obelisk and the Foundryman’s Hearth in Sanctum Courtyard to verify the courtyard beacons are active.',
    giverNpcId: 'npc_archivist_lyra',
    turnInNpcId: 'npc_archivist_lyra',
    regionId: 'sanctum_courtyard',
    explicitAccept: true,
    objectives: [
      {
        id: 'obj_discover_obelisk',
        type: 'discover_point',
        label: 'Inspect the Central Resonance Obelisk',
        targetId: 'sanctum_obelisk',
        requiredCount: 1,
      },
      {
        id: 'obj_discover_hearth',
        type: 'discover_point',
        label: 'Examine the Foundryman’s Hearth',
        targetId: 'sanctum_west_brazier',
        requiredCount: 1,
      },
    ],
    reward: {
      label: '65 XP · +1 Skill Pt · +15 Arcane Mastery',
      xp: 65,
      masteryXp: 15,
      element: 'arcane',
      skillPoints: 1,
    },
  },
  {
    id: 'quest_sanctum_attunement',
    title: 'Seal the Survey Ledger',
    description:
      'Survey the East Colonnade Marker to finish the northern bearing chart, then speak directly with Archivist Lyra to seal the ledger.',
    giverNpcId: 'npc_archivist_lyra',
    turnInNpcId: 'npc_archivist_lyra',
    regionId: 'sanctum_courtyard',
    prerequisiteQuestIds: ['quest_courtyard_survey'],
    explicitAccept: true,
    objectives: [
      {
        id: 'obj_discover_archive',
        type: 'discover_point',
        label: 'Survey the East Colonnade Marker',
        targetId: 'sanctum_east_archive',
        requiredCount: 1,
      },
      {
        id: 'obj_report_to_lyra',
        type: 'interact_npc',
        label: 'Report back to Archivist Lyra',
        targetId: 'npc_archivist_lyra',
        requiredCount: 1,
      },
    ],
    reward: {
      label: '95 XP · +1 Unlock Token · +25 Arcane Mastery',
      xp: 95,
      masteryXp: 25,
      element: 'arcane',
      unlockTokens: 1,
    },
  },
];

export const INITIAL_DIALOGUE_TREES: readonly DialogueTreeDef[] = [
  {
    id: 'dlg_archivist_lyra',
    npcId: 'npc_archivist_lyra',
    entryNodeId: 'intro',
    entryRoutes: [
      {
        conditions: {
          questStateIn: [{ questId: 'quest_sanctum_attunement', states: ['completed'] }],
        },
        nodeId: 'q2_turnin',
      },
      {
        conditions: {
          questStateIn: [{ questId: 'quest_sanctum_attunement', states: ['active'] }],
        },
        nodeId: 'q2_active',
      },
      {
        conditions: {
          questStateIn: [{ questId: 'quest_sanctum_attunement', states: ['available'] }],
        },
        nodeId: 'q2_offer',
      },
      {
        conditions: {
          questStateIn: [{ questId: 'quest_courtyard_survey', states: ['completed'] }],
        },
        nodeId: 'q1_turnin',
      },
      {
        conditions: {
          questStateIn: [{ questId: 'quest_courtyard_survey', states: ['active'] }],
        },
        nodeId: 'q1_active',
      },
      {
        conditions: {
          questStateIn: [{ questId: 'quest_sanctum_attunement', states: ['claimed'] }],
        },
        nodeId: 'epilogue',
      },
    ],
    nodes: {
      intro: {
        id: 'intro',
        speakerName: 'Archivist Lyra',
        speakerTitle: 'Keeper of the Hearth Ledger',
        text: 'Welcome back to the Sanctum Courtyard. Before you cross the outer gates, the courtyard beacons need a fresh survey for the Hearth Ledger. Would you inspect them?',
        choices: [
          {
            id: 'intro_accept_q1',
            label: 'Accept: Survey the Sanctum',
            style: 'primary',
            conditions: {
              questStateIn: [{ questId: 'quest_courtyard_survey', states: ['available'] }],
            },
            actions: [{ type: 'accept_quest', questId: 'quest_courtyard_survey' }],
            nextNodeId: 'q1_accepted',
          },
          {
            id: 'intro_lore',
            label: 'What are these beacons?',
            style: 'default',
            nextNodeId: 'lore_beacons',
          },
          {
            id: 'intro_leave',
            label: 'Not right now.',
            style: 'dismiss',
            actions: [{ type: 'close' }],
          },
        ],
      },
      lore_beacons: {
        id: 'lore_beacons',
        speakerName: 'Archivist Lyra',
        speakerTitle: 'Keeper of the Hearth Ledger',
        text: 'The Resonance Obelisk holds our ward steady, the Foundryman’s Hearth remembers the ember road, and the East Marker charts Frostspire Ridge.',
        choices: [
          {
            id: 'lore_accept_q1',
            label: 'I will survey them. (Accept Quest)',
            style: 'primary',
            conditions: {
              questStateIn: [{ questId: 'quest_courtyard_survey', states: ['available'] }],
            },
            actions: [{ type: 'accept_quest', questId: 'quest_courtyard_survey' }],
            nextNodeId: 'q1_accepted',
          },
          {
            id: 'lore_close',
            label: 'Good to know.',
            style: 'dismiss',
            actions: [{ type: 'close' }],
          },
        ],
      },
      q1_accepted: {
        id: 'q1_accepted',
        speakerName: 'Archivist Lyra',
        speakerTitle: 'Keeper of the Hearth Ledger',
        text: 'Thank you. Inspect the Central Resonance Obelisk at the far arch and the Foundryman’s Hearth to the west. Return when both marks glow cyan.',
        choices: [
          {
            id: 'q1_accepted_close',
            label: 'On my way.',
            style: 'default',
            actions: [{ type: 'close' }],
          },
        ],
      },
      q1_active: {
        id: 'q1_active',
        speakerName: 'Archivist Lyra',
        speakerTitle: 'Keeper of the Hearth Ledger',
        text: 'Still charting the courtyard? Approach the beacon crystals and press G (or tap the prompt) to record each landmark.',
        choices: [
          {
            id: 'q1_active_close',
            label: 'I will check them now.',
            style: 'dismiss',
            actions: [{ type: 'close' }],
          },
        ],
      },
      q1_turnin: {
        id: 'q1_turnin',
        speakerName: 'Archivist Lyra',
        speakerTitle: 'Keeper of the Hearth Ledger',
        text: 'Steady readings on both the Obelisk and the Hearth. Your field notes belong in the ledger—ready to claim your reward?',
        choices: [
          {
            id: 'q1_claim_reward',
            label: 'Claim Reward: Survey the Sanctum',
            style: 'reward',
            conditions: {
              questStateIn: [{ questId: 'quest_courtyard_survey', states: ['completed'] }],
            },
            actions: [{ type: 'claim_quest_reward', questId: 'quest_courtyard_survey' }],
            nextNodeId: 'q2_offer',
          },
          {
            id: 'q1_turnin_later',
            label: 'Hold on, I will return shortly.',
            style: 'dismiss',
            actions: [{ type: 'close' }],
          },
        ],
      },
      q2_offer: {
        id: 'q2_offer',
        speakerName: 'Archivist Lyra',
        speakerTitle: 'Keeper of the Hearth Ledger',
        text: 'One bearing remains. Survey the East Colonnade Marker to confirm the Frostspire line, then report back to me so we can seal this volume.',
        choices: [
          {
            id: 'q2_accept',
            label: 'Accept: Seal the Survey Ledger',
            style: 'primary',
            conditions: {
              questStateIn: [{ questId: 'quest_sanctum_attunement', states: ['available'] }],
            },
            actions: [{ type: 'accept_quest', questId: 'quest_sanctum_attunement' }],
            nextNodeId: 'q2_accepted',
          },
          {
            id: 'q2_offer_later',
            label: 'I will come back for that.',
            style: 'dismiss',
            actions: [{ type: 'close' }],
          },
        ],
      },
      q2_accepted: {
        id: 'q2_accepted',
        speakerName: 'Archivist Lyra',
        speakerTitle: 'Keeper of the Hearth Ledger',
        text: 'Find the East Colonnade Marker across the eastern dais, then speak with me once more to close out the survey.',
        choices: [
          {
            id: 'q2_accepted_close',
            label: 'Understood.',
            style: 'default',
            actions: [{ type: 'close' }],
          },
        ],
      },
      q2_active: {
        id: 'q2_active',
        speakerName: 'Archivist Lyra',
        speakerTitle: 'Keeper of the Hearth Ledger',
        text: 'I have noted your check-in. Make sure the East Colonnade Marker is surveyed and return here whenever you are ready to seal the ledger.',
        choices: [
          {
            id: 'q2_active_close',
            label: 'Understood.',
            style: 'dismiss',
            actions: [{ type: 'close' }],
          },
        ],
      },
      q2_turnin: {
        id: 'q2_turnin',
        speakerName: 'Archivist Lyra',
        speakerTitle: 'Keeper of the Hearth Ledger',
        text: 'Every courtyard bearing is confirmed and entered. With this seal, Frostspire’s route stands open whenever you are ready to venture beyond.',
        choices: [
          {
            id: 'q2_claim_reward',
            label: 'Claim Reward: Seal the Survey Ledger',
            style: 'reward',
            conditions: {
              questStateIn: [{ questId: 'quest_sanctum_attunement', states: ['completed'] }],
            },
            actions: [{ type: 'claim_quest_reward', questId: 'quest_sanctum_attunement' }],
            nextNodeId: 'epilogue',
          },
          {
            id: 'q2_turnin_later',
            label: 'Not yet.',
            style: 'dismiss',
            actions: [{ type: 'close' }],
          },
        ],
      },
      epilogue: {
        id: 'epilogue',
        speakerName: 'Archivist Lyra',
        speakerTitle: 'Keeper of the Hearth Ledger',
        text: 'The Sanctum Ledger is sealed and stored. Safe travels through the outer gates, Mage—the Foundry waits on your next discovery.',
        choices: [
          {
            id: 'epilogue_close',
            label: 'Farewell, Lyra.',
            style: 'dismiss',
            actions: [{ type: 'close' }],
          },
        ],
      },
    },
  },
];
