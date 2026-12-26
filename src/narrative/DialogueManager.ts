import type {
  ActiveDialogueSnapshot,
  DialogueAction,
  DialogueActionResult,
  DialogueChoiceDef,
  DialogueChoiceId,
  DialogueCondition,
  DialogueNodeId,
  DialogueSelectResult,
  DialogueTreeDef,
  DialogueTreeId,
  NarrativeContext,
  NpcId,
} from './NarrativeTypes';

export interface RegisterDialogueResult {
  ok: boolean;
  reason?: string;
}

export interface OpenDialogueResult {
  ok: boolean;
  snapshot: ActiveDialogueSnapshot | null;
  reason?: string;
}

const MAX_NODES_PER_SESSION = 64;

/**
 * Pure, data-driven dialogue engine.
 * - Opening dialogue never mutates quest or progression state.
 * - Choice actions execute only when explicitly selected and validated.
 * - Re-entrancy lock prevents double activation from rapid clicks or Android touch.
 * - Guards against missing nodes, invalid choices, and cyclic references.
 */
export class DialogueManager {
  private readonly trees = new Map<DialogueTreeId, DialogueTreeDef>();
  private activeSession: {
    treeId: DialogueTreeId;
    npcId: NpcId;
    nodeId: DialogueNodeId;
    steps: number;
  } | null = null;
  private processingChoice = false;

  constructor(initialTrees: readonly DialogueTreeDef[] = []) {
    for (let i = 0; i < initialTrees.length; i++) {
      this.register(initialTrees[i]);
    }
  }

  register(tree: DialogueTreeDef): RegisterDialogueResult {
    const id = typeof tree?.id === 'string' ? tree.id.trim() : '';
    if (!id) {
      return { ok: false, reason: 'Dialogue tree ID must be a non-empty string.' };
    }
    if (this.trees.has(id)) {
      return { ok: false, reason: `Dialogue tree "${id}" is already registered.` };
    }
    if (!tree.npcId || !tree.npcId.trim()) {
      return { ok: false, reason: `Dialogue tree "${id}" requires an npcId.` };
    }
    if (!tree.nodes || typeof tree.nodes !== 'object') {
      return { ok: false, reason: `Dialogue tree "${id}" requires a nodes map.` };
    }
    if (!tree.entryNodeId || !tree.nodes[tree.entryNodeId]) {
      return { ok: false, reason: `Dialogue tree "${id}" entryNodeId "${tree.entryNodeId}" does not exist.` };
    }

    if (tree.entryRoutes) {
      for (let i = 0; i < tree.entryRoutes.length; i++) {
        const route = tree.entryRoutes[i];
        if (!tree.nodes[route.nodeId]) {
          return {
            ok: false,
            reason: `Dialogue tree "${id}" entry route references missing node "${route.nodeId}".`,
          };
        }
      }
    }

    for (const [nodeKey, node] of Object.entries(tree.nodes)) {
      if (!node || node.id !== nodeKey) {
        return { ok: false, reason: `Dialogue tree "${id}" has mismatched node key "${nodeKey}".` };
      }
      if (typeof node.text !== 'string' || !node.text.trim()) {
        return { ok: false, reason: `Dialogue node "${nodeKey}" in "${id}" requires non-empty text.` };
      }
      if (node.choices) {
        const seenChoiceIds = new Set<string>();
        for (let i = 0; i < node.choices.length; i++) {
          const ch = node.choices[i];
          const chId = typeof ch?.id === 'string' ? ch.id.trim() : '';
          if (!chId || seenChoiceIds.has(chId)) {
            return {
              ok: false,
              reason: `Dialogue node "${nodeKey}" in "${id}" has invalid or duplicate choice ID "${ch?.id}".`,
            };
          }
          seenChoiceIds.add(chId);
          if (ch.nextNodeId !== undefined && !tree.nodes[ch.nextNodeId]) {
            return {
              ok: false,
              reason: `Choice "${chId}" in "${id}.${nodeKey}" references missing nextNodeId "${ch.nextNodeId}".`,
            };
          }
        }
      }
    }

    this.trees.set(id, tree);
    return { ok: true };
  }

  has(treeId: DialogueTreeId): boolean {
    return this.trees.has(treeId);
  }

  get(treeId: DialogueTreeId): DialogueTreeDef | undefined {
    return this.trees.get(treeId);
  }

  /**
   * Detects cycles reachable from entry/route nodes for static content validation.
   */
  hasCycles(treeId: DialogueTreeId): boolean {
    const tree = this.trees.get(treeId);
    if (!tree) return false;
    const state = new Map<string, 1 | 2>(); // 1 = visiting, 2 = done
    const dfs = (nodeId: string): boolean => {
      const s = state.get(nodeId);
      if (s === 1) return true;
      if (s === 2) return false;
      state.set(nodeId, 1);
      const node = tree.nodes[nodeId];
      if (node?.choices) {
        for (let i = 0; i < node.choices.length; i++) {
          const next = node.choices[i].nextNodeId;
          if (next && dfs(next)) return true;
        }
      }
      state.set(nodeId, 2);
      return false;
    };
    for (const nodeId of Object.keys(tree.nodes)) {
      if (dfs(nodeId)) return true;
    }
    return false;
  }

  static isConditionMet(
    cond: DialogueCondition | undefined,
    ctx: NarrativeContext,
  ): boolean {
    if (!cond) return true;
    if (typeof cond.minPlayerLevel === 'number' && ctx.playerLevel < cond.minPlayerLevel) {
      return false;
    }
    if (cond.discoveredPointId && !ctx.discoveredPointIds.has(cond.discoveredPointId)) {
      return false;
    }
    if (cond.regionFlag) {
      if (ctx.getRegionFlag(cond.regionFlag.regionId, cond.regionFlag.key) !== cond.regionFlag.value) {
        return false;
      }
    }
    if (cond.questStateIn) {
      for (let i = 0; i < cond.questStateIn.length; i++) {
        const rule = cond.questStateIn[i];
        const actual = ctx.getQuestState(rule.questId);
        if (!actual || !rule.states.includes(actual)) {
          return false;
        }
      }
    }
    return true;
  }

  openDialogue(
    npcId: NpcId,
    treeId: DialogueTreeId,
    ctx: NarrativeContext,
  ): OpenDialogueResult {
    const tree = this.trees.get(treeId);
    if (!tree) {
      return {
        ok: false,
        snapshot: null,
        reason: `Dialogue tree "${treeId}" is not registered.`,
      };
    }
    if (tree.npcId !== npcId) {
      return {
        ok: false,
        snapshot: null,
        reason: `Dialogue tree "${treeId}" does not belong to NPC "${npcId}".`,
      };
    }

    let startNodeId = tree.entryNodeId;
    if (tree.entryRoutes) {
      for (let i = 0; i < tree.entryRoutes.length; i++) {
        const route = tree.entryRoutes[i];
        if (tree.nodes[route.nodeId] && DialogueManager.isConditionMet(route.conditions, ctx)) {
          startNodeId = route.nodeId;
          break;
        }
      }
    }

    if (!tree.nodes[startNodeId]) {
      return {
        ok: false,
        snapshot: null,
        reason: `Entry node "${startNodeId}" is missing from dialogue "${treeId}".`,
      };
    }

    this.activeSession = {
      treeId: tree.id,
      npcId,
      nodeId: startNodeId,
      steps: 0,
    };

    return {
      ok: true,
      snapshot: this.getActiveSnapshot(ctx),
    };
  }

  isOpen(): boolean {
    return this.activeSession !== null;
  }

  getActiveNpcId(): NpcId | null {
    return this.activeSession?.npcId ?? null;
  }

  getActiveSnapshot(ctx: NarrativeContext): ActiveDialogueSnapshot | null {
    const session = this.activeSession;
    if (!session) return null;
    const tree = this.trees.get(session.treeId);
    const node = tree?.nodes[session.nodeId];
    if (!tree || !node) {
      this.activeSession = null;
      return null;
    }

    const visibleChoices: DialogueChoiceDef[] = [];
    if (node.choices) {
      for (let i = 0; i < node.choices.length; i++) {
        const ch = node.choices[i];
        if (DialogueManager.isConditionMet(ch.conditions, ctx)) {
          visibleChoices.push(ch);
        }
      }
    }

    return {
      treeId: tree.id,
      npcId: session.npcId,
      nodeId: node.id,
      speakerName: node.speakerName,
      speakerTitle: node.speakerTitle,
      text: node.text,
      choices: visibleChoices.map((ch) => ({
        id: ch.id,
        label: ch.label,
        style: ch.style ?? 'default',
      })),
    };
  }

  selectChoice(
    choiceId: DialogueChoiceId,
    ctx: NarrativeContext,
    executeAction: (action: DialogueAction, npcId: NpcId) => DialogueActionResult,
  ): DialogueSelectResult {
    if (this.processingChoice) {
      return {
        ok: false,
        closed: false,
        reason: 'Dialogue choice already being processed.',
        messages: [],
      };
    }

    const cleanChoiceId = typeof choiceId === 'string' ? choiceId.trim() : '';
    const session = this.activeSession;
    if (!session) {
      return {
        ok: false,
        closed: true,
        reason: 'No active dialogue session.',
        messages: [],
      };
    }

    const tree = this.trees.get(session.treeId);
    const node = tree?.nodes[session.nodeId];
    if (!tree || !node) {
      this.activeSession = null;
      return {
        ok: false,
        closed: true,
        reason: 'Active dialogue node is missing; closing safely.',
        messages: [],
      };
    }

    const choice = node.choices?.find((c) => c.id === cleanChoiceId);
    if (!choice) {
      return {
        ok: false,
        closed: false,
        reason: `Choice "${cleanChoiceId}" is invalid for node "${node.id}".`,
        messages: [],
      };
    }

    if (!DialogueManager.isConditionMet(choice.conditions, ctx)) {
      return {
        ok: false,
        closed: false,
        reason: `Choice "${cleanChoiceId}" requirements are not currently met.`,
        messages: [],
      };
    }

    this.processingChoice = true;
    try {
      const messages: string[] = [];
      let shouldClose = false;

      if (choice.actions) {
        for (let i = 0; i < choice.actions.length; i++) {
          const action = choice.actions[i];
          if (action.type === 'close') {
            shouldClose = true;
            continue;
          }
          const res = executeAction(action, session.npcId);
          if (!res.ok) {
            return {
              ok: false,
              closed: false,
              reason: res.reason ?? `Action "${action.type}" failed.`,
              messages,
            };
          }
          if (res.reason) {
            messages.push(res.reason);
          }
        }
      }

      if (shouldClose || !choice.nextNodeId) {
        this.activeSession = null;
        return { ok: true, closed: true, messages };
      }

      if (!tree.nodes[choice.nextNodeId]) {
        this.activeSession = null;
        return {
          ok: false,
          closed: true,
          reason: `Target dialogue node "${choice.nextNodeId}" is missing; closing safely.`,
          messages,
        };
      }

      session.steps += 1;
      if (session.steps > MAX_NODES_PER_SESSION) {
        this.activeSession = null;
        return {
          ok: false,
          closed: true,
          reason: 'Dialogue cycle safety limit reached; closing conversation.',
          messages,
        };
      }

      session.nodeId = choice.nextNodeId;
      return { ok: true, closed: false, messages };
    } finally {
      this.processingChoice = false;
    }
  }

  closeDialogue(): { npcId: NpcId; treeId: DialogueTreeId } | null {
    if (!this.activeSession) return null;
    const prev = { npcId: this.activeSession.npcId, treeId: this.activeSession.treeId };
    this.activeSession = null;
    return prev;
  }
}
