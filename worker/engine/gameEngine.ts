import { CORE_CARDS, getCardDef, isUnicornType } from '../../shared/cards/coreDeck';
import {
    NEIGH_MIN_BUFFER_MS,
    NEIGH_WINDOW_MS,
    WIN_UNICORN_COUNT,
    EFFECT_ANIMATION_MS,
} from '../../shared/constants';
import type {
    ActionLogEntry,
    CardInstance,
    ChoiceOptionBoardCard,
    ClientGameView,
    ClientPlayerView,
    GamePhase,
    NeighStackEntry,
    PendingChoice,
    PlayerGameState,
    PlayerSlot,
    RoomSettings,
    RecentPlayInfo,
    CardEffectEvent,
    CardEffectKind,
} from '../../shared/types';
import {
    canCardBeNeighed,
    canDestroyStableUnicorn,
    canPlayBasicUnicorn,
    canPlayMagicCard,
    canPlayUpgradeCard,
    canPlayerPlayNeigh,
    getEffectiveUnicornCount,
    getHandLimit,
    getMaxPlaysPerTurn,
    hasActiveStableCard,
    hasActiveUnicornSkill,
    hasBarbedWire,
    hasDowngrade,
    hasUpgrade,
    isHandRevealed,
    isPandaAffected,
    isTinyStableOverflow,
} from './modifiers';

export type SoundKind = 'draw' | 'unicorn' | 'magic' | 'neigh' | 'upgrade' | 'downgrade' | 'win';

export type EngineTask =
    | { kind: 'draw_cards'; playerId: string; count: number }
    | { kind: 'discard_hand'; playerId: string; optional?: boolean; prompt: string; filter?: 'basic' | 'unicorn'; followUp?: string; nextFollowUp?: string }
    | { kind: 'select_player'; playerId: string; handler: string; prompt: string; includeSelf?: boolean; excludePanda?: boolean; requireHand?: boolean; requireNonBaby?: boolean; excludePlayerId?: string; meta?: Record<string, string> }
    | { kind: 'select_board_card'; playerId: string; handler: string; prompt: string; optional?: boolean; scope: 'all_unicorns' | 'own_unicorns' | 'opp_unicorns' | 'all_board' | 'own_board' | 'all_upgrades' | 'opp_upgrades' | 'upgrades_or_own_downgrades' | 'all_upgrades_and_downgrades'; restrictOwnerId?: string; byMagicCard?: boolean; meta?: Record<string, string> }
    | { kind: 'select_pile_card'; playerId: string; pile: 'deck' | 'discard' | 'nursery'; handler: string; prompt: string; optional?: boolean; filterType?: 'unicorn' | 'magic' | 'instant' | 'upgrade' | 'downgrade' | 'narwhal'; excludeCardUid?: string; meta?: Record<string, string> }
    | { kind: 'confirm_optional'; playerId: string; handler: string; prompt: string; meta?: Record<string, string> }
    | { kind: 'select_hand_basic_unicorn'; playerId: string; prompt: string; optional?: boolean }
    | { kind: 'request_destroy'; ownerId: string; zone: 'stable' | 'upgrades' | 'downgrades'; cardUid: string; byMagicCard: boolean; skipPhoenix?: boolean; skipBlackKnight?: boolean }
    | { kind: 'request_sacrifice'; ownerId: string; zone: 'stable' | 'upgrades' | 'downgrades'; cardUid: string; skipPhoenix?: boolean }
    | { kind: 'execute_leave'; ownerId: string; zone: 'stable' | 'upgrades' | 'downgrades'; cardUid: string; reason: 'sacrifice' | 'destroy' | 'bounce' }
    | { kind: 'enter_stable'; ownerId: string; card: CardInstance; triggerEnter: boolean }
    | { kind: 'check_tiny_stable'; ownerId?: string }
    | { kind: 'shuffle_discard_into_deck' }
    | { kind: 'enter_draw_phase' }
    | { kind: 'after_play_step' }
    | { kind: 'end_turn_effects' }
    | { kind: 'check_hand_limit' }
    | { kind: 'advance_turn' };

export interface ServerGameState {
    roomCode: string;
    phase: GamePhase;
    settings: RoomSettings;
    turnNumber: number;
    currentPlayerIndex: number;
    playsRemaining: number;
    playsUsed: number;
    skipActionPhase: boolean;
    skipToEndTurn: boolean;
    extraTurnPlayerId: string | null;
    lassoReturns: Array<{ cardUid: string; returnToPlayerId: string }>;
    deck: CardInstance[];
    discard: CardInstance[];
    nursery: CardInstance[];
    players: PlayerGameState[];
    neighStack: NeighStackEntry[];
    neighWindowExpiresAt: number | null;
    neighMinExpiresAt: number | null;
    neighPassedPlayerIds: string[];
    recentPlay: RecentPlayInfo | null;
    activeEffect: CardEffectEvent | null;
    lastActorId: string | null;
    pendingChoice: PendingChoice | null;
    taskQueue: EngineTask[];
    turnExpiresAt: number | null;
    winnerId: string | null;
    logs: ActionLogEntry[];
    lastSound: SoundKind | null;
    pendingSounds: SoundKind[];
    seq: number;
}

function nextUid(state: ServerGameState, prefix: string): string {
    state.seq += 1;
    return `${prefix}_${state.seq}_${Math.random().toString(36).slice(2, 6)}`;
}

function shuffle<T>(arr: T[]): T[] {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
}

function pushSound(state: ServerGameState, sound: SoundKind): void {
    state.lastSound = sound;
    state.pendingSounds.push(sound);
}

function clockwisePlayersFrom(state: ServerGameState, startPlayerId: string): PlayerGameState[] {
    const startIdx = Math.max(0, state.players.findIndex((p) => p.id === startPlayerId));
    const out: PlayerGameState[] = [];
    for (let i = 0; i < state.players.length; i += 1) {
        out.push(state.players[(startIdx + i) % state.players.length]);
    }
    return out;
}

export function addLog(
    state: ServerGameState,
    text: string,
    tone: ActionLogEntry['tone'] = 'info'
): void {
    state.logs.push({
        id: nextUid(state, 'log'),
        timestamp: Date.now(),
        text,
        tone,
    });
    if (state.logs.length > 80) {
        state.logs.splice(0, state.logs.length - 80);
    }
}

export function getPlayer(state: ServerGameState, playerId: string): PlayerGameState {
    const found = state.players.find((p) => p.id === playerId);
    if (!found) {
        throw new Error(`找不到玩家: ${playerId}`);
    }
    return found;
}

export function getCurrentPlayer(state: ServerGameState): PlayerGameState {
    return state.players[state.currentPlayerIndex] || state.players[0];
}

function setActionTimer(state: ServerGameState): void {
    if (state.settings.turnTimerSec > 0) {
        state.turnExpiresAt = Date.now() + state.settings.turnTimerSec * 1000;
    } else {
        state.turnExpiresAt = null;
    }
}

function findCardLocation(
    state: ServerGameState,
    cardUid: string
): { owner: PlayerGameState; zone: 'stable' | 'upgrades' | 'downgrades'; index: number; card: CardInstance } | null {
    for (const owner of state.players) {
        for (const zone of ['stable', 'upgrades', 'downgrades'] as const) {
            const index = owner[zone].findIndex((c) => c.uid === cardUid);
            if (index !== -1) {
                return { owner, zone, index, card: owner[zone][index] };
            }
        }
    }
    return null;
}

function matchesPileFilter(
    card: CardInstance,
    filterType?: 'unicorn' | 'magic' | 'instant' | 'upgrade' | 'downgrade' | 'narwhal'
): boolean {
    if (!filterType) return true;
    const def = getCardDef(card.cardId);
    switch (filterType) {
        case 'unicorn':
            return isUnicornType(def.type);
        case 'magic':
            return def.type === 'magic';
        case 'instant':
            return def.type === 'instant';
        case 'upgrade':
            return def.type === 'upgrade';
        case 'downgrade':
            return def.type === 'downgrade';
        case 'narwhal':
            return Boolean(def.tags?.includes('narwhal'));
    }
}

function collectBoardOptions(
    state: ServerGameState,
    actorId: string,
    scope: Extract<EngineTask, { kind: 'select_board_card' }>['scope'],
    restrictOwnerId?: string,
    byMagicCard = false
): ChoiceOptionBoardCard[] {
    const opts: ChoiceOptionBoardCard[] = [];
    for (const owner of state.players) {
        if (restrictOwnerId && owner.id !== restrictOwnerId) continue;
        const isSelf = owner.id === actorId;

        if (scope === 'all_unicorns' || scope === 'own_unicorns' || scope === 'opp_unicorns') {
            if (scope === 'own_unicorns' && !isSelf) continue;
            if (scope === 'opp_unicorns' && isSelf) continue;
            if (isPandaAffected(owner)) continue;
            for (const c of owner.stable) {
                if (byMagicCard && !canDestroyStableUnicorn(owner, c, true)) continue;
                opts.push({ ownerId: owner.id, zone: 'stable', cardUid: c.uid });
            }
            continue;
        }

        if (scope === 'all_board' || scope === 'own_board') {
            if (scope === 'own_board' && !isSelf) continue;
            for (const c of owner.stable) {
                if (byMagicCard && !canDestroyStableUnicorn(owner, c, true)) continue;
                opts.push({ ownerId: owner.id, zone: 'stable', cardUid: c.uid });
            }
            for (const c of owner.upgrades) {
                opts.push({ ownerId: owner.id, zone: 'upgrades', cardUid: c.uid });
            }
            for (const c of owner.downgrades) {
                opts.push({ ownerId: owner.id, zone: 'downgrades', cardUid: c.uid });
            }
            continue;
        }

        if (scope === 'all_upgrades' || scope === 'opp_upgrades') {
            if (scope === 'opp_upgrades' && isSelf) continue;
            for (const c of owner.upgrades) {
                opts.push({ ownerId: owner.id, zone: 'upgrades', cardUid: c.uid });
            }
            continue;
        }

        if (scope === 'upgrades_or_own_downgrades') {
            for (const c of owner.upgrades) {
                opts.push({ ownerId: owner.id, zone: 'upgrades', cardUid: c.uid });
            }
            if (isSelf) {
                for (const c of owner.downgrades) {
                    opts.push({ ownerId: owner.id, zone: 'downgrades', cardUid: c.uid });
                }
            }
            continue;
        }

        if (scope === 'all_upgrades_and_downgrades') {
            for (const c of owner.upgrades) {
                opts.push({ ownerId: owner.id, zone: 'upgrades', cardUid: c.uid });
            }
            for (const c of owner.downgrades) {
                opts.push({ ownerId: owner.id, zone: 'downgrades', cardUid: c.uid });
            }
        }
    }
    return opts;
}

function checkWinCondition(state: ServerGameState): boolean {
    if (state.phase === 'finished') return true;
    // 若有人中了迷你馬廄且超過上限，須先獻祭完畢才能判定獲勝
    const candidates = state.players.filter(
        (p) => !isTinyStableOverflow(p) && getEffectiveUnicornCount(p) >= WIN_UNICORN_COUNT
    );
    if (candidates.length === 0) return false;
    const winner = candidates.sort(
        (a, b) => getEffectiveUnicornCount(b) - getEffectiveUnicornCount(a)
    )[0];
    state.phase = 'finished';
    state.winnerId = winner.id;
    state.pendingChoice = null;
    state.taskQueue = [];
    state.turnExpiresAt = null;
    state.neighWindowExpiresAt = null;
    addLog(state, `👑 ${winner.name} 成功集滿 ${getEffectiveUnicornCount(winner)} 隻獨角獸，奪得勝利！`, 'win');
    pushSound(state, 'win');
    return true;
}

export function createInitialGameState(
    roomCode: string,
    players: PlayerSlot[],
    settings: RoomSettings
): ServerGameState {
    const state: ServerGameState = {
        roomCode,
        phase: 'lobby',
        settings: { ...settings },
        turnNumber: 1,
        currentPlayerIndex: 0,
        playsRemaining: 1,
        playsUsed: 0,
        skipActionPhase: false,
        skipToEndTurn: false,
        extraTurnPlayerId: null,
        lassoReturns: [],
        deck: [],
        discard: [],
        nursery: [],
        players: players.map((p) => ({
            ...p,
            hand: [],
            stable: [],
            upgrades: [],
            downgrades: [],
        })),
        neighStack: [],
        neighWindowExpiresAt: null,
        neighMinExpiresAt: null,
        neighPassedPlayerIds: [],
        recentPlay: null,
        activeEffect: null,
        lastActorId: null,
        pendingChoice: null,
        taskQueue: [],
        turnExpiresAt: null,
        winnerId: null,
        logs: [],
        lastSound: null,
        pendingSounds: [],
        seq: 0,
    };

    for (const def of CORE_CARDS) {
        for (let i = 0; i < def.copies; i += 1) {
            const inst: CardInstance = { uid: nextUid(state, def.id), cardId: def.id };
            if (def.type === 'baby') {
                state.nursery.push(inst);
            } else {
                state.deck.push(inst);
            }
        }
    }

    state.nursery = shuffle(state.nursery);
    state.deck = shuffle(state.deck);

    for (const p of state.players) {
        const baby = state.nursery.pop();
        if (baby) p.stable.push(baby);
        drawCards(state, p.id, 5);
    }

    state.currentPlayerIndex = Math.floor(Math.random() * state.players.length);
    addLog(state, `✨ 星空對局開始！共 ${state.deck.length} 張牌庫、${state.nursery.length} 隻托兒所寶寶。`, 'magic');
    startTurn(state);
    return state;
}

export function drawCards(state: ServerGameState, playerId: string, count: number): number {
    const player = getPlayer(state, playerId);
    let drawn = 0;
    for (let i = 0; i < count; i += 1) {
        if (state.deck.length === 0) {
            if (state.discard.length === 0) break;
            state.deck = shuffle(state.discard);
            state.discard = [];
            addLog(state, '🔄 牌庫已抽乾，自動將棄牌堆重洗成新牌庫！', 'info');
        }
        const card = state.deck.pop();
        if (!card) break;
        player.hand.push(card);
        drawn += 1;
    }
    if (drawn > 0) {
        pushSound(state, 'draw');
    }
    return drawn;
}

function enqueueUnicornEnterEffects(state: ServerGameState, owner: PlayerGameState, card: CardInstance): void {
    if (!hasActiveUnicornSkill(owner)) return;
    const tasks: EngineTask[] = [];
    const def = getCardDef(card.cardId);

    switch (card.cardId) {
        case 'magical_greedy_flying':
            tasks.push({ kind: 'draw_cards', playerId: owner.id, count: 1 });
            break;
        case 'magical_annoying_flying':
            tasks.push({
                kind: 'select_player',
                playerId: owner.id,
                handler: 'annoying_pick_player',
                prompt: '「討厭飛馬」：指定 1 名玩家棄 1 張手牌',
                includeSelf: true,
                requireHand: true,
            });
            break;
        case 'magical_majestic_flying':
            tasks.push({
                kind: 'select_pile_card',
                playerId: owner.id,
                pile: 'discard',
                filterType: 'unicorn',
                handler: 'discard_to_hand',
                prompt: '「威嚴飛馬」：從棄牌堆挑選 1 張獨角獸加入手牌',
                optional: true,
            });
            break;
        case 'magical_swift_flying':
            tasks.push({
                kind: 'select_pile_card',
                playerId: owner.id,
                pile: 'discard',
                filterType: 'instant',
                handler: 'discard_to_hand',
                prompt: '「迅捷飛馬」：從棄牌堆挑選 1 張即時卡加入手牌',
                optional: true,
            });
            break;
        case 'magical_magical_flying':
            tasks.push({
                kind: 'select_pile_card',
                playerId: owner.id,
                pile: 'discard',
                filterType: 'magic',
                handler: 'discard_to_hand',
                prompt: '「魔法飛馬」：從棄牌堆挑選 1 張魔法卡加入手牌',
                optional: true,
            });
            break;
        case 'magical_rainbow':
            tasks.push({
                kind: 'select_hand_basic_unicorn',
                playerId: owner.id,
                prompt: '「彩虹獨角獸」：可從手牌放 1 張基礎獨角獸進馬廄',
                optional: true,
            });
            break;
        case 'magical_cob':
            tasks.push({ kind: 'draw_cards', playerId: owner.id, count: 2 });
            tasks.push({ kind: 'discard_hand', playerId: owner.id, prompt: '「玉米獨角獸」：請棄掉 1 張手牌' });
            break;
        case 'magical_americorn':
            tasks.push({
                kind: 'select_player',
                playerId: owner.id,
                handler: 'americorn_pick_player',
                prompt: '「星條角獸」：選擇 1 名對手隨機偷取 1 張手牌',
                excludePlayerId: owner.id,
                requireHand: true,
            });
            break;
        case 'magical_llamacorn':
            for (const p of clockwisePlayersFrom(state, owner.id)) {
                tasks.push({
                    kind: 'discard_hand',
                    playerId: p.id,
                    prompt: `「羊駝角獸」：${p.name} 請棄掉 1 張手牌`,
                });
            }
            break;
        case 'magical_seductive':
            if (owner.hand.length > 0 && collectBoardOptions(state, owner.id, 'opp_unicorns').length > 0) {
                tasks.push({
                    kind: 'discard_hand',
                    playerId: owner.id,
                    optional: true,
                    followUp: 'steal_unicorn',
                    prompt: '「魅惑獨角獸」：可棄 1 張手牌來偷取對手 1 隻獨角獸',
                });
            }
            break;
        case 'magical_mermaid':
            tasks.push({
                kind: 'select_board_card',
                playerId: owner.id,
                handler: 'bounce_card',
                scope: 'all_board',
                optional: true,
                prompt: '「美人魚獨角獸」：可將任意 1 張場上的卡退回手牌',
            });
            break;
        case 'magical_destructive':
            for (const p of clockwisePlayersFrom(state, owner.id)) {
                if (!isPandaAffected(p) && p.stable.length > 0) {
                    tasks.push({
                        kind: 'select_board_card',
                        playerId: p.id,
                        handler: 'sacrifice_card',
                        scope: 'own_unicorns',
                        prompt: `「超毀滅獨角獸」：${p.name} 請獻祭 1 隻獨角獸`,
                    });
                }
            }
            break;
        case 'magical_classy_narwhal':
            tasks.push({
                kind: 'select_pile_card',
                playerId: owner.id,
                pile: 'deck',
                filterType: 'upgrade',
                handler: 'deck_to_hand',
                prompt: '「優雅獨角鯨」：從牌庫搜尋 1 張升級卡加入手牌',
                optional: true,
            });
            break;
        case 'magical_alluring_narwhal':
            tasks.push({
                kind: 'select_board_card',
                playerId: owner.id,
                handler: 'steal_upgrade',
                scope: 'opp_upgrades',
                optional: true,
                prompt: '「迷人獨角鯨」：可偷取對手 1 張升級卡',
            });
            break;
        case 'magical_shabby_narwhal':
            tasks.push({
                kind: 'select_pile_card',
                playerId: owner.id,
                pile: 'deck',
                filterType: 'downgrade',
                handler: 'deck_to_hand',
                prompt: '「邋遢獨角鯨」：從牌庫搜尋 1 張降級卡加入手牌',
                optional: true,
            });
            break;
        case 'magical_narwhal_torpedo':
            for (const dg of [...owner.downgrades]) {
                tasks.push({ kind: 'request_sacrifice', ownerId: owner.id, zone: 'downgrades', cardUid: dg.uid });
            }
            if (owner.downgrades.length > 0) {
                addLog(state, `🌊 「獨角鯨魚雷」獻祭了 ${owner.name} 的 ${owner.downgrades.length} 張降級卡！`, 'magic');
            }
            break;
        case 'magical_great_narwhal':
            tasks.push({
                kind: 'select_pile_card',
                playerId: owner.id,
                pile: 'deck',
                filterType: 'narwhal',
                handler: 'deck_to_hand',
                prompt: '「大獨角鯨」：從牌庫搜尋 1 張獨角鯨家族卡片加入手牌',
                optional: true,
            });
            break;
        case 'magical_chainsaw':
            tasks.push({
                kind: 'select_board_card',
                playerId: owner.id,
                handler: 'chainsaw_or_targeted',
                scope: 'upgrades_or_own_downgrades',
                optional: true,
                prompt: '「電鋸獨角獸」：可摧毀場上 1 張升級卡，或獻祭自己 1 張降級卡',
            });
            break;
        case 'magical_shark_with_horn':
            if (collectBoardOptions(state, owner.id, 'all_unicorns').length > 0) {
                tasks.push({
                    kind: 'confirm_optional',
                    playerId: owner.id,
                    handler: 'shark_self_sacrifice',
                    prompt: '是否獻祭「帶角鯊魚」，並摧毀場上任意 1 隻獨角獸？',
                    meta: { sharkUid: card.uid },
                });
            }
            break;
        case 'magical_dark_angel':
            tasks.push({
                kind: 'select_board_card',
                playerId: owner.id,
                handler: 'sacrifice_card',
                scope: 'own_unicorns',
                prompt: '「墮天使獨角獸」：請先獻祭自己 1 隻獨角獸',
                meta: { followUp: 'discard_to_stable', excludeCardUid: card.uid },
            });
            break;
        case 'magical_necromancer':
            if (owner.hand.length >= 2 && state.discard.some((c) => isUnicornType(getCardDef(c.cardId).type))) {
                tasks.push({
                    kind: 'discard_hand',
                    playerId: owner.id,
                    optional: true,
                    followUp: 'discard_then_follow',
                    nextFollowUp: 'discard_to_stable',
                    prompt: '「死靈法師」：可先棄第 1 張手牌（共需棄 2 張來復活獨角獸）',
                });
            }
            break;
        case 'magical_gambling':
            tasks.push({ kind: 'draw_cards', playerId: owner.id, count: 2 });
            tasks.push({ kind: 'discard_hand', playerId: owner.id, prompt: '「賭徒獨角獸」：請棄掉第 1 張手牌' });
            tasks.push({ kind: 'discard_hand', playerId: owner.id, prompt: '「賭徒獨角獸」：請棄掉第 2 張手牌' });
            break;
        case 'magical_wishing':
            tasks.push({
                kind: 'select_pile_card',
                playerId: owner.id,
                pile: 'deck',
                filterType: 'magic',
                handler: 'deck_to_hand',
                prompt: '「星願獨角獸」：從牌庫搜尋 1 張魔法卡加入手牌',
                optional: true,
            });
            break;
        default:
            if (def.type === 'magical') {
                // 被動或回合觸發型魔法獨角獸
            }
            break;
    }

    if (tasks.length > 0) {
        state.taskQueue.unshift(...tasks);
    }
}

export function startTurn(state: ServerGameState): void {
    if (state.phase === 'finished') return;
    const current = getCurrentPlayer(state);
    state.phase = 'beginning';
    state.playsUsed = 0;
    state.playsRemaining = getMaxPlaysPerTurn(current);
    state.skipActionPhase = false;
    state.skipToEndTurn = false;
    state.turnExpiresAt = null;
    state.pendingChoice = null;
    state.taskQueue = [];

    addLog(state, `🌙 輪到 ${current.name} 的第 ${state.turnNumber} 回合。`, 'info');

    // 1. 回合開始降級卡（必發）
    if (hasDowngrade(current, 'downgrade_sadistic_ritual')) {
        if (!isPandaAffected(current) && current.stable.length > 0) {
            state.taskQueue.push({
                kind: 'select_board_card',
                playerId: current.id,
                handler: 'sacrifice_card',
                scope: 'own_unicorns',
                prompt: '「殘酷儀式」：你必須獻祭自己 1 隻獨角獸，然後抽 1 張牌',
                meta: { followUp: 'draw_1' },
            });
        } else {
            state.taskQueue.push({ kind: 'draw_cards', playerId: current.id, count: 1 });
        }
    }

    // 2. 回合開始升級卡
    if (hasUpgrade(current, 'upgrade_extra_tail')) {
        addLog(state, `✨ ${current.name} 的「額外尾巴」觸發，額外抽 1 張牌！`, 'magic');
        state.taskQueue.push({ kind: 'draw_cards', playerId: current.id, count: 1 });
    }
    for (const up of current.upgrades) {
        if (up.cardId === 'upgrade_glitter_bomb') {
            state.taskQueue.push({
                kind: 'select_board_card',
                playerId: current.id,
                handler: 'sacrifice_card',
                scope: 'own_board',
                optional: true,
                prompt: '「閃光炸彈」：可獻祭自己 1 張卡，並摧毀場上任意 1 張卡',
                meta: { followUp: 'destroy_1' },
            });
        } else if (up.cardId === 'upgrade_unicorn_lasso') {
            if (collectBoardOptions(state, current.id, 'opp_unicorns').length > 0) {
                state.taskQueue.push({
                    kind: 'select_board_card',
                    playerId: current.id,
                    handler: 'lasso_steal_unicorn',
                    scope: 'opp_unicorns',
                    optional: true,
                    prompt: '「獨角獸套索」：可暫時偷取對手 1 隻獨角獸（回合結束歸還）',
                });
            }
        } else if (up.cardId === 'upgrade_rainbow_mane') {
            const hasBasicInStable = current.stable.some((c) => getCardDef(c.cardId).type === 'basic');
            const hasBasicInHand = current.hand.some((c) => getCardDef(c.cardId).type === 'basic');
            if (hasBasicInStable && hasBasicInHand) {
                state.taskQueue.push({
                    kind: 'select_hand_basic_unicorn',
                    playerId: current.id,
                    optional: true,
                    prompt: '「彩虹鬃毛」：可從手牌放 1 張基礎獨角獸進馬廄',
                });
            }
        } else if (up.cardId === 'upgrade_summoning_ritual') {
            const uniInHand = current.hand.filter((c) => isUnicornType(getCardDef(c.cardId).type)).length;
            const uniInDiscard = state.discard.some((c) => isUnicornType(getCardDef(c.cardId).type));
            if (uniInHand >= 2 && uniInDiscard) {
                state.taskQueue.push({
                    kind: 'discard_hand',
                    playerId: current.id,
                    optional: true,
                    filter: 'unicorn',
                    followUp: 'discard_then_follow_unicorn',
                    nextFollowUp: 'discard_to_stable',
                    prompt: '「召喚儀式」：可先棄第 1 張獨角獸手牌（共棄 2 張復活 1 隻）',
                });
            }
        } else if (up.cardId === 'upgrade_caffeine_overload') {
            state.taskQueue.push({
                kind: 'select_board_card',
                playerId: current.id,
                handler: 'sacrifice_card',
                scope: 'own_board',
                optional: true,
                prompt: '「咖啡因過量」：可獻祭自己 1 張卡，然後抽 2 張牌',
                meta: { followUp: 'draw_2' },
            });
        } else if (up.cardId === 'upgrade_claw_machine') {
            if (current.hand.length > 0) {
                state.taskQueue.push({
                    kind: 'discard_hand',
                    playerId: current.id,
                    optional: true,
                    followUp: 'draw_1',
                    prompt: '「夾娃娃機」：可棄 1 張手牌，然後重新抽 1 張牌',
                });
            }
        } else if (up.cardId === 'upgrade_stable_artillery') {
            if (current.hand.length >= 2 && collectBoardOptions(state, current.id, 'all_unicorns').length > 0) {
                state.taskQueue.push({
                    kind: 'discard_hand',
                    playerId: current.id,
                    optional: true,
                    followUp: 'discard_then_follow',
                    nextFollowUp: 'destroy_unicorn',
                    prompt: '「馬廄重砲」：可先棄第 1 張手牌（共棄 2 張摧毀 1 隻獨角獸）',
                });
            }
        }
    }

    // 3. 回合開始魔法獨角獸
    if (hasActiveUnicornSkill(current)) {
        for (const st of current.stable) {
            if (st.cardId === 'magical_rhinocorn') {
                if (collectBoardOptions(state, current.id, 'all_unicorns').length > 0) {
                    state.taskQueue.push({
                        kind: 'select_board_card',
                        playerId: current.id,
                        handler: 'destroy_card',
                        scope: 'all_unicorns',
                        optional: true,
                        prompt: '「犀牛角獸」：可摧毀場上 1 隻獨角獸，若這麼做將直接結束本回合',
                        meta: { setSkipToEndTurn: '1' },
                    });
                }
            } else if (st.cardId === 'magical_extremely_fertile') {
                if (current.hand.length > 0 && state.nursery.length > 0) {
                    state.taskQueue.push({
                        kind: 'discard_hand',
                        playerId: current.id,
                        optional: true,
                        followUp: 'nursery_to_stable',
                        prompt: '「超能生獨角獸」：可棄 1 張手牌，從托兒所領養 1 隻寶寶',
                    });
                }
            } else if (st.cardId === 'magical_angel') {
                if (state.discard.some((c) => isUnicornType(getCardDef(c.cardId).type))) {
                    state.taskQueue.push({
                        kind: 'confirm_optional',
                        playerId: current.id,
                        handler: 'angel_sacrifice',
                        prompt: '是否獻祭「天使獨角獸」，從棄牌堆復活 1 隻獨角獸？',
                        meta: { angelUid: st.uid },
                    });
                }
            } else if (st.cardId === 'magical_zombie') {
                const hasUniInHand = current.hand.some((c) => isUnicornType(getCardDef(c.cardId).type));
                const hasUniInDiscard = state.discard.some((c) => isUnicornType(getCardDef(c.cardId).type));
                if (hasUniInHand && hasUniInDiscard) {
                    state.taskQueue.push({
                        kind: 'discard_hand',
                        playerId: current.id,
                        optional: true,
                        filter: 'unicorn',
                        followUp: 'discard_to_stable_skip_action',
                        prompt: '「殭屍獨角獸」：可棄 1 張獨角獸手牌，從棄牌堆復活 1 隻並跳過行動階段',
                    });
                }
            }
        }
    }

    state.taskQueue.push({ kind: 'check_tiny_stable' });
    state.taskQueue.push({ kind: 'enter_draw_phase' });
    processTaskQueue(state);
}

function beginEndTurn(state: ServerGameState): void {
    if (state.phase === 'finished') return;
    state.phase = 'end_turn';
    state.turnExpiresAt = null;
    state.taskQueue.push(
        { kind: 'end_turn_effects' },
        { kind: 'check_hand_limit' },
        { kind: 'advance_turn' }
    );
    processTaskQueue(state);
}

export function handleActionDraw(state: ServerGameState, playerId: string): string | null {
    if (state.phase !== 'action') return '現在不是行動階段';
    const current = getCurrentPlayer(state);
    if (current.id !== playerId) return '尚未輪到你的回合';
    if (state.playsUsed > 0) return '你已經出過牌，不能再改為抽牌';

    drawCards(state, playerId, 1);
    addLog(state, `${current.name} 選擇多抽 1 張牌。`, 'info');
    beginEndTurn(state);
    return null;
}

export function handleActionPass(state: ServerGameState, playerId: string): string | null {
    if (state.phase !== 'action') return '現在不是行動階段';
    const current = getCurrentPlayer(state);
    if (current.id !== playerId) return '尚未輪到你的回合';
    if (state.playsUsed === 0) return '你本回合尚未行動，請選擇出牌或改為抽 1 張牌';

    addLog(state, `${current.name} 提前結束了出牌階段。`, 'info');
    beginEndTurn(state);
    return null;
}

export function handleActionPlay(
    state: ServerGameState,
    playerId: string,
    cardUid: string,
    targetPlayerId?: string
): string | null {
    if (state.phase !== 'action') return '現在不是行動階段';
    const current = getCurrentPlayer(state);
    if (current.id !== playerId) return '尚未輪到你的回合';
    if (state.playsRemaining <= 0) return '本回合出牌次數已用完';

    const cardIdx = current.hand.findIndex((c) => c.uid === cardUid);
    if (cardIdx === -1) return '手牌中找不到這張卡';
    const card = current.hand[cardIdx];
    const def = getCardDef(card.cardId);

    if (def.type === 'instant') {
        return '即時卡僅能在他人出牌的倒數視窗中使用';
    }
    if (def.type === 'basic' && !canPlayBasicUnicorn(state.players, current)) {
        return '對手場上有「蜂后獨角獸」，無法打出基礎獨角獸！';
    }
    if (def.type === 'upgrade' && !canPlayUpgradeCard(current)) {
        return '你場上有「破損馬廄」，無法打出升級卡！';
    }
    if (def.type === 'magic' && !canPlayMagicCard(current)) {
        return '你場上有「星光熄滅」，無法打出魔法卡！';
    }

    let resolvedTarget = playerId;
    if (def.type === 'upgrade' || def.type === 'downgrade') {
        if (targetPlayerId && state.players.some((p) => p.id === targetPlayerId)) {
            resolvedTarget = targetPlayerId;
        } else if (def.type === 'downgrade') {
            const opp = state.players.find((p) => p.id !== playerId);
            resolvedTarget = opp ? opp.id : playerId;
        }
    }

    current.hand.splice(cardIdx, 1);
    state.neighStack = [{ playerId, card, targetPlayerId: resolvedTarget }];
    state.neighPassedPlayerIds = [];
    state.recentPlay = {
        id: ++state.seq,
        playerId,
        cardId: card.cardId,
        targetPlayerId: resolvedTarget,
        status: 'pending',
        neighCount: 0,
        updatedAt: Date.now(),
    };
    state.phase = 'neigh_window';
    state.turnExpiresAt = null;

    const canBeNeighed = canCardBeNeighed(current);
    const anyoneCanNeigh =
        canBeNeighed &&
        state.players.some(
            (p) =>
                p.id !== playerId &&
                canPlayerPlayNeigh(p) &&
                p.hand.some((c) => getCardDef(c.cardId).type === 'instant')
        );

    const now = Date.now();
    state.neighMinExpiresAt = now + NEIGH_MIN_BUFFER_MS;
    state.neighWindowExpiresAt = now + (anyoneCanNeigh ? NEIGH_WINDOW_MS : NEIGH_MIN_BUFFER_MS);
    const targetName =
        resolvedTarget !== playerId ? `（目標：${getPlayer(state, resolvedTarget).name}）` : '';
    addLog(state, `${current.name} 打出了「${def.name}」${targetName}`, 'magic');
    pushSound(state, def.type === 'upgrade' ? 'upgrade' : def.type === 'downgrade' ? 'downgrade' : 'magic');
    return null;
}

export function handleNeighPlay(
    state: ServerGameState,
    playerId: string,
    cardUid: string
): string | null {
    if (state.phase !== 'neigh_window' || state.neighStack.length === 0) {
        return '目前不在嘶鳴倒數視窗內';
    }
    const top = state.neighStack[state.neighStack.length - 1];
    if (top.card.cardId === 'instant_super_neigh') {
        return '「超級嘶鳴」無法被其他嘶鳴反制！';
    }
    if (top.playerId === playerId) {
        return '不能嘶鳴自己剛打出的卡片';
    }

    const player = getPlayer(state, playerId);
    if (!canPlayerPlayNeigh(player)) {
        return '你的狀態目前無法打出「嘶鳴」卡';
    }
    const idx = player.hand.findIndex((c) => c.uid === cardUid);
    if (idx === -1) return '手牌中找不到這張即時卡';
    const inst = player.hand[idx];
    const def = getCardDef(inst.cardId);
    if (def.type !== 'instant') return '只能打出即時卡';

    // 若原始出牌者擁有「耶！」，不允許反制原始出牌（偶數層前）
    const orig = state.neighStack[0];
    if (state.neighStack.length === 1 && !canCardBeNeighed(getPlayer(state, orig.playerId))) {
        return '對方有「耶！」，打出的卡片無法被嘶鳴阻擋！';
    }

    player.hand.splice(idx, 1);
    state.neighStack.push({ playerId, card: inst });
    state.neighPassedPlayerIds = [];
    if (state.recentPlay) {
        state.recentPlay = {
            ...state.recentPlay,
            status: 'pending',
            neighByPlayerId: playerId,
            neighCount: state.neighStack.length - 1,
            updatedAt: Date.now(),
        };
    }

    const isSuper = def.id === 'instant_super_neigh';
    const anyoneCanCounter =
        !isSuper &&
        state.players.some(
            (p) =>
                p.id !== playerId &&
                canPlayerPlayNeigh(p) &&
                p.hand.some((c) => getCardDef(c.cardId).type === 'instant')
        );

    const now = Date.now();
    state.neighMinExpiresAt = now + NEIGH_MIN_BUFFER_MS;
    state.neighWindowExpiresAt =
        now + (anyoneCanCounter ? NEIGH_WINDOW_MS : NEIGH_MIN_BUFFER_MS);
    addLog(state, `🚫 ${player.name} 打出「${def.name}」！`, 'neigh');
    pushSound(state, 'neigh');
    return null;
}

export function handleNeighPass(state: ServerGameState, playerId: string): void {
    if (state.phase !== 'neigh_window') return;
    if (!state.neighPassedPlayerIds.includes(playerId)) {
        state.neighPassedPlayerIds.push(playerId);
    }
    if (areAllEligibleNeighsPassed(state)) {
        // 嚴格確保本張牌至少停滿 10 秒；若已超過 10 秒才全員略過，則留 600ms 順暢結算
        const now = Date.now();
        const minEnd = state.neighMinExpiresAt ?? now + NEIGH_MIN_BUFFER_MS;
        const shortened = Math.max(minEnd, now + 600);
        if (!state.neighWindowExpiresAt || state.neighWindowExpiresAt > shortened) {
            state.neighWindowExpiresAt = shortened;
        }
    }
}

export function areAllEligibleNeighsPassed(state: ServerGameState): boolean {
    if (state.phase !== 'neigh_window' || state.neighStack.length === 0) return true;
    const top = state.neighStack[state.neighStack.length - 1];
    if (top.card.cardId === 'instant_super_neigh') return true;
    const orig = state.neighStack[0];
    if (state.neighStack.length === 1 && !canCardBeNeighed(getPlayer(state, orig.playerId))) {
        return true;
    }

    return state.players.every((p) => {
        if (p.id === top.playerId) return true;
        if (!canPlayerPlayNeigh(p)) return true;
        const hasInstant = p.hand.some((c) => getCardDef(c.cardId).type === 'instant');
        if (!hasInstant) return true;
        return state.neighPassedPlayerIds.includes(p.id);
    });
}

export function getNeighRemainingMs(state: ServerGameState, now = Date.now()): number {
    if (state.phase !== 'neigh_window' || !state.neighWindowExpiresAt) return 0;
    const remaining = Math.max(0, state.neighWindowExpiresAt - now);
    return areAllEligibleNeighsPassed(state) ? Math.min(remaining, NEIGH_MIN_BUFFER_MS) : remaining;
}

export function resolveNeighStack(state: ServerGameState): void {
    if (state.neighStack.length === 0) return;

    const original = state.neighStack[0];
    const neighCards = state.neighStack.slice(1).map((e) => e.card);
    const willResolve = state.neighStack.length % 2 === 1;
    const caster = getPlayer(state, original.playerId);
    const origDef = getCardDef(original.card.cardId);

    // 所有使用過的嘶鳴卡皆進棄牌堆
    for (const nc of neighCards) {
        state.discard.push(nc);
    }
    const lastNeigh =
        state.neighStack.length > 1
            ? state.neighStack[state.neighStack.length - 1]
            : null;
    if (state.recentPlay) {
        state.recentPlay = {
            ...state.recentPlay,
            status: willResolve ? 'resolved' : 'neighed',
            neighByPlayerId: lastNeigh?.playerId ?? state.recentPlay.neighByPlayerId,
            neighCount: neighCards.length,
            updatedAt: Date.now(),
        };
    }
    state.neighStack = [];
    state.neighWindowExpiresAt = null;
    state.neighMinExpiresAt = null;
    state.neighPassedPlayerIds = [];

    state.playsUsed += 1;
    state.playsRemaining = Math.max(0, state.playsRemaining - 1);

    if (!willResolve) {
        state.discard.push(original.card);
        addLog(state, `❌ ${caster.name} 的「${origDef.name}」被嘶鳴阻擋，無效進入棄牌堆！`, 'danger');
        if (state.playsRemaining <= 0) {
            beginEndTurn(state);
        } else {
            state.phase = 'action';
            setActionTimer(state);
        }
        return;
    }

    const targetId = original.targetPlayerId || caster.id;
    const target = getPlayer(state, targetId);

    if (isUnicornType(origDef.type)) {
        state.taskQueue.push({
            kind: 'enter_stable',
            ownerId: caster.id,
            card: original.card,
            triggerEnter: true,
        });
    } else if (origDef.type === 'upgrade') {
        target.upgrades.push(original.card);
        if (target.id !== caster.id) {
            triggerEffect(state, {
                kind: 'move',
                actorPlayerId: caster.id,
                fromPlayerId: caster.id,
                toPlayerId: target.id,
                toZone: 'player',
                cardId: original.card.cardId,
                headline: `⭐ ${caster.name} 將「${origDef.name}」放進了 ${target.name} 的升級區`,
            });
        }
        addLog(state, `⭐ 「${origDef.name}」放進了 ${target.name} 的升級區！`, 'upgrade' as never);
        if (origDef.id === 'upgrade_double_dutch' && target.id === caster.id) {
            state.playsRemaining += 1;
            addLog(state, `🦘 「雙倍荷蘭跳繩」生效！本回合可多出 1 張牌。`, 'magic');
        }
    } else if (origDef.type === 'downgrade') {
        target.downgrades.push(original.card);
        if (target.id !== caster.id) {
            triggerEffect(state, {
                kind: 'move',
                actorPlayerId: caster.id,
                fromPlayerId: caster.id,
                toPlayerId: target.id,
                toZone: 'player',
                cardId: original.card.cardId,
                headline: `⚡ ${caster.name} 對 ${target.name} 施放降級卡「${origDef.name}」`,
            });
        }
        addLog(state, `⚡ 「${origDef.name}」被丟進了 ${target.name} 的降級區！`, 'danger');
        if (origDef.id === 'downgrade_tiny_stable') {
            state.taskQueue.push({ kind: 'check_tiny_stable', ownerId: target.id });
        }
    } else if (origDef.type === 'magic') {
        state.discard.push(original.card);
        resolveMagicCard(state, caster, original.card.cardId);
    }

    state.taskQueue.push({ kind: 'check_tiny_stable' });
    state.taskQueue.push({ kind: 'after_play_step' });
    processTaskQueue(state);
}

function resolveMagicCard(state: ServerGameState, caster: PlayerGameState, cardId: string): void {
    switch (cardId) {
        case 'magic_unicorn_poison':
            state.taskQueue.push({
                kind: 'select_board_card',
                playerId: caster.id,
                handler: 'destroy_card',
                scope: 'all_unicorns',
                byMagicCard: true,
                prompt: '「獨角獸毒藥」：選擇要摧毀的 1 隻獨角獸',
            });
            break;
        case 'magic_back_kick':
            state.taskQueue.push({
                kind: 'select_board_card',
                playerId: caster.id,
                handler: 'back_kick_bounce',
                scope: 'all_board',
                prompt: '「後踢」：將任意 1 張場上的卡退回手牌（對方須再棄 1 張）',
            });
            break;
        case 'magic_glitter_tornado':
            for (const p of clockwisePlayersFrom(state, caster.id)) {
                if (p.stable.length + p.upgrades.length + p.downgrades.length > 0) {
                    state.taskQueue.push({
                        kind: 'select_board_card',
                        playerId: p.id,
                        handler: 'bounce_card',
                        scope: 'all_board',
                        restrictOwnerId: p.id,
                        prompt: `「閃光龍捲風」：${p.name} 請選 1 張場上的卡退回手牌`,
                    });
                }
            }
            break;
        case 'magic_unicorn_swap':
            if (
                !isPandaAffected(caster) &&
                caster.stable.length > 0 &&
                collectBoardOptions(state, caster.id, 'opp_unicorns').length > 0
            ) {
                state.taskQueue.push({
                    kind: 'select_board_card',
                    playerId: caster.id,
                    handler: 'swap_pick_own',
                    scope: 'own_unicorns',
                    prompt: '「獨角獸交換」：先選擇自己要送出的 1 隻獨角獸',
                });
            } else {
                addLog(state, '「獨角獸交換」目前沒有合法交換目標。', 'info');
            }
            break;
        case 'magic_two_for_one':
            if (caster.stable.length + caster.upgrades.length + caster.downgrades.length > 0) {
                state.taskQueue.push({
                    kind: 'select_board_card',
                    playerId: caster.id,
                    handler: 'sacrifice_card',
                    scope: 'own_board',
                    prompt: '「二換一」：請先獻祭自己場上的 1 張卡',
                    meta: { followUp: 'destroy_2' },
                });
            }
            break;
        case 'magic_good_deal':
            state.taskQueue.push(
                { kind: 'draw_cards', playerId: caster.id, count: 3 },
                { kind: 'discard_hand', playerId: caster.id, prompt: '「好交易」：請棄掉 1 張手牌' }
            );
            break;
        case 'magic_blatant_thievery':
            state.taskQueue.push({
                kind: 'select_player',
                playerId: caster.id,
                handler: 'blatant_pick_player',
                prompt: '「明目張膽的偷竊」：選擇 1 名對手查看並偷走 1 張手牌',
                excludePlayerId: caster.id,
                requireHand: true,
            });
            break;
        case 'magic_reset_button': {
            let count = 0;
            for (const p of state.players) {
                count += p.upgrades.length + p.downgrades.length;
                state.discard.push(...p.upgrades, ...p.downgrades);
                p.upgrades = [];
                p.downgrades = [];
            }
            state.taskQueue.push({ kind: 'shuffle_discard_into_deck' });
            addLog(state, `🔁 「重置按鈕」獻祭了場上共 ${count} 張升級與降級卡，並重洗棄牌堆！`, 'danger');
            break;
        }
        case 'magic_change_of_luck':
            state.extraTurnPlayerId = caster.id;
            state.taskQueue.push(
                { kind: 'draw_cards', playerId: caster.id, count: 2 },
                { kind: 'discard_hand', playerId: caster.id, prompt: '「時來運轉」：請棄掉第 1 張手牌' },
                { kind: 'discard_hand', playerId: caster.id, prompt: '「時來運轉」：請棄掉第 2 張手牌' },
                { kind: 'discard_hand', playerId: caster.id, prompt: '「時來運轉」：請棄掉第 3 張手牌' }
            );
            addLog(state, `🌟 ${caster.name} 發動「時來運轉」，回合結束後將再獲額外回合！`, 'magic');
            break;
        case 'magic_re_target':
            state.taskQueue.push({
                kind: 'select_board_card',
                playerId: caster.id,
                handler: 'retarget_pick_card',
                scope: 'all_upgrades_and_downgrades',
                prompt: '「轉移目標」：選擇要移動的 1 張升級或降級卡',
            });
            break;
        case 'magic_unfair_bargain':
            state.taskQueue.push({
                kind: 'select_player',
                playerId: caster.id,
                handler: 'unfair_bargain_pick_player',
                prompt: '「不公平交易」：選擇 1 名對手互換彼此全部手牌',
                excludePlayerId: caster.id,
            });
            break;
        case 'magic_shake_up': {
            const pool = [...caster.hand, ...state.discard, ...state.deck];
            caster.hand = [];
            state.discard = [];
            state.deck = shuffle(pool);
            drawCards(state, caster.id, 5);
            addLog(state, `🌀 ${caster.name} 發動「大洗牌」！手牌、棄牌堆與牌庫重洗並重抽 5 張。`, 'magic');
            break;
        }
        case 'magic_targeted_destruction':
            state.taskQueue.push({
                kind: 'select_board_card',
                playerId: caster.id,
                handler: 'chainsaw_or_targeted',
                scope: 'upgrades_or_own_downgrades',
                prompt: '「精準破壞」：摧毀場上 1 張升級卡，或獻祭自己 1 張降級卡',
            });
            break;
        case 'magic_mystical_vortex':
            for (const p of clockwisePlayersFrom(state, caster.id)) {
                state.taskQueue.push({
                    kind: 'discard_hand',
                    playerId: p.id,
                    prompt: `「神秘漩渦」：${p.name} 請棄掉 1 張手牌`,
                });
            }
            state.taskQueue.push({ kind: 'shuffle_discard_into_deck' });
            break;
        case 'magic_unicorn_shrinkray':
            state.taskQueue.push({
                kind: 'select_player',
                playerId: caster.id,
                handler: 'shrinkray_pick_player',
                prompt: '「獨角獸縮小射線」：選擇 1 名對手將獨角獸全部縮小成寶寶',
                excludePlayerId: caster.id,
                excludePanda: true,
                requireNonBaby: true,
            });
            break;
        case 'magic_kiss_of_life':
            state.taskQueue.push({
                kind: 'select_pile_card',
                playerId: caster.id,
                pile: 'discard',
                filterType: 'unicorn',
                handler: 'discard_to_stable',
                prompt: '「生命之吻」：從棄牌堆挑選 1 隻獨角獸復活進馬廄',
            });
            break;
    }
}

function triggerEffect(
    state: ServerGameState,
    payload: Omit<CardEffectEvent, 'id' | 'expiresAt'> & { durationMs?: number }
): void {
    const { durationMs, ...rest } = payload;
    state.activeEffect = {
        ...rest,
        id: ++state.seq,
        expiresAt: Date.now() + (durationMs ?? EFFECT_ANIMATION_MS),
    };
}

export function resumeAfterEffect(state: ServerGameState): void {
    if (state.phase !== 'effect_showcase') return;
    state.activeEffect = null;
    if (state.taskQueue.length > 0) {
        processTaskQueue(state);
        return;
    }
    if (checkWinCondition(state)) return;
    if (state.skipToEndTurn || state.playsRemaining <= 0) {
        beginEndTurn(state);
        return;
    }
    state.phase = 'action';
    state.pendingChoice = null;
    setActionTimer(state);
}

export function processTaskQueue(state: ServerGameState): void {
    if (
        state.activeEffect &&
        state.activeEffect.expiresAt > Date.now() &&
        state.phase !== 'finished' &&
        !state.pendingChoice
    ) {
        state.phase = 'effect_showcase';
        state.turnExpiresAt = null;
        return;
    }

    while (state.taskQueue.length > 0) {
        if (state.phase === 'finished') return;
        const task = state.taskQueue.shift()!;

        switch (task.kind) {
            case 'draw_cards': {
                const count = drawCards(state, task.playerId, task.count);
                if (count > 0) {
                    addLog(state, `${getPlayer(state, task.playerId).name} 抽了 ${count} 張牌。`, 'info');
                }
                break;
            }

            case 'shuffle_discard_into_deck': {
                if (state.discard.length > 0) {
                    state.deck = shuffle([...state.deck, ...state.discard]);
                    state.discard = [];
                    addLog(state, '🔄 棄牌堆已洗回牌庫。', 'info');
                }
                break;
            }

            case 'enter_stable': {
                const owner = getPlayer(state, task.ownerId);
                const def = getCardDef(task.card.cardId);
                owner.stable.push(task.card);
                pushSound(state, 'unicorn');
                addLog(state, `🦄 「${def.name}」進入了 ${owner.name} 的馬廄！`, 'info');

                if (hasBarbedWire(owner) && owner.hand.length > 0) {
                    state.taskQueue.unshift({
                        kind: 'discard_hand',
                        playerId: owner.id,
                        prompt: '「鐵絲網」：有獨角獸進入馬廄，請棄掉 1 張手牌',
                    });
                }
                if (task.triggerEnter) {
                    enqueueUnicornEnterEffects(state, owner, task.card);
                }
                break;
            }

            case 'request_destroy': {
                const owner = getPlayer(state, task.ownerId);
                const inst = owner[task.zone].find((c) => c.uid === task.cardUid);
                if (!inst) break;
                if (task.zone === 'stable') {
                    if (!canDestroyStableUnicorn(owner, inst, task.byMagicCard)) {
                        addLog(state, `🛡️ ${owner.name} 的「${getCardDef(inst.cardId).name}」受保護，未被摧毀！`, 'info');
                        break;
                    }
                    if (
                        !task.skipPhoenix &&
                        inst.cardId === 'magical_phoenix' &&
                        hasActiveUnicornSkill(owner) &&
                        owner.hand.length > 0
                    ) {
                        state.phase = 'resolving_choice';
                        state.pendingChoice = {
                            id: nextUid(state, 'ch'),
                            playerId: owner.id,
                            kind: 'confirm_optional',
                            handler: 'phoenix_save',
                            optional: true,
                            prompt: '「鳳凰獨角獸」將被摧毀！是否棄 1 張手牌保住牠？',
                            meta: {
                                ownerId: owner.id,
                                zone: task.zone,
                                cardUid: task.cardUid,
                                reason: 'destroy',
                                byMagicCard: task.byMagicCard ? '1' : '0',
                            },
                        };
                        return;
                    }
                    if (!task.skipBlackKnight && hasActiveUnicornSkill(owner)) {
                        const knight = owner.stable.find(
                            (c) => c.cardId === 'magical_black_knight' && c.uid !== task.cardUid
                        );
                        if (knight) {
                            state.phase = 'resolving_choice';
                            state.pendingChoice = {
                                id: nextUid(state, 'ch'),
                                playerId: owner.id,
                                kind: 'confirm_optional',
                                handler: 'black_knight_save',
                                optional: true,
                                prompt: `是否獻祭「黑騎士獨角獸」，替「${getCardDef(inst.cardId).name}」擋下摧毀？`,
                                meta: {
                                    ownerId: owner.id,
                                    cardUid: task.cardUid,
                                    knightUid: knight.uid,
                                    byMagicCard: task.byMagicCard ? '1' : '0',
                                },
                            };
                            return;
                        }
                    }
                }
                state.taskQueue.unshift({
                    kind: 'execute_leave',
                    ownerId: task.ownerId,
                    zone: task.zone,
                    cardUid: task.cardUid,
                    reason: 'destroy',
                });
                break;
            }

            case 'request_sacrifice': {
                const owner = getPlayer(state, task.ownerId);
                const inst = owner[task.zone].find((c) => c.uid === task.cardUid);
                if (!inst) break;
                if (
                    !task.skipPhoenix &&
                    task.zone === 'stable' &&
                    inst.cardId === 'magical_phoenix' &&
                    hasActiveUnicornSkill(owner) &&
                    owner.hand.length > 0
                ) {
                    state.phase = 'resolving_choice';
                    state.pendingChoice = {
                        id: nextUid(state, 'ch'),
                        playerId: owner.id,
                        kind: 'confirm_optional',
                        handler: 'phoenix_save',
                        optional: true,
                        prompt: '「鳳凰獨角獸」將被獻祭！是否棄 1 張手牌保住牠？',
                        meta: {
                            ownerId: owner.id,
                            zone: task.zone,
                            cardUid: task.cardUid,
                            reason: 'sacrifice',
                            byMagicCard: '0',
                        },
                    };
                    return;
                }
                state.taskQueue.unshift({
                    kind: 'execute_leave',
                    ownerId: task.ownerId,
                    zone: task.zone,
                    cardUid: task.cardUid,
                    reason: 'sacrifice',
                });
                break;
            }

            case 'execute_leave': {
                const owner = getPlayer(state, task.ownerId);
                const idx = owner[task.zone].findIndex((c) => c.uid === task.cardUid);
                if (idx === -1) break;
                const [card] = owner[task.zone].splice(idx, 1);
                const def = getCardDef(card.cardId);
                const hadSkill = task.zone === 'stable' && hasActiveUnicornSkill(owner);
                state.lassoReturns = state.lassoReturns.filter((r) => r.cardUid !== card.uid);

                const effectActorId =
                    task.reason === 'sacrifice'
                        ? owner.id
                        : state.lastActorId || getCurrentPlayer(state).id;
                const effectActorName = getPlayer(state, effectActorId).name;

                if (def.type === 'baby') {
                    state.nursery.push(card);
                    addLog(state, `🍼 「${def.name}」回到了托兒所。`, 'info');
                    triggerEffect(state, {
                        kind:
                            task.reason === 'bounce'
                                ? 'bounce'
                                : task.reason === 'sacrifice'
                                    ? 'sacrifice'
                                    : 'destroy',
                        actorPlayerId: effectActorId,
                        fromPlayerId: owner.id,
                        toZone: 'nursery',
                        cardId: card.cardId,
                        headline:
                            task.reason === 'sacrifice'
                                ? `🍼 ${owner.name} 獻祭了「${def.name}」（回托兒所）`
                                : `💥 ${effectActorName} 讓 ${owner.name} 的「${def.name}」回到托兒所`,
                    });
                } else if (task.reason === 'bounce') {
                    owner.hand.push(card);
                    addLog(state, `↩️ 「${def.name}」退回 ${owner.name} 的手牌。`, 'info');
                    triggerEffect(state, {
                        kind: 'bounce',
                        actorPlayerId: effectActorId,
                        fromPlayerId: owner.id,
                        toPlayerId: owner.id,
                        toZone: 'hand',
                        cardId: card.cardId,
                        headline: `↩️ ${owner.name} 的「${def.name}」被退回手牌`,
                    });
                } else if (hadSkill && def.tags?.includes('flying')) {
                    owner.hand.push(card);
                    addLog(state, `🪽 「${def.name}」拍拍翅膀飛回 ${owner.name} 的手牌！`, 'magic');
                    triggerEffect(state, {
                        kind: 'bounce',
                        actorPlayerId: owner.id,
                        fromPlayerId: owner.id,
                        toPlayerId: owner.id,
                        toZone: 'hand',
                        cardId: card.cardId,
                        headline: `🪽 ${owner.name} 的「${def.name}」飛回手牌躲過一劫`,
                    });
                } else {
                    state.discard.push(card);
                    const act = task.reason === 'sacrifice' ? '獻祭' : '摧毀';
                    addLog(state, `💥 ${owner.name} 的「${def.name}」被${act}進入棄牌堆。`, 'danger');
                    triggerEffect(state, {
                        kind: task.reason === 'sacrifice' ? 'sacrifice' : 'destroy',
                        actorPlayerId: effectActorId,
                        fromPlayerId: owner.id,
                        toZone: 'discard',
                        cardId: card.cardId,
                        headline:
                            task.reason === 'sacrifice'
                                ? `🔥 ${owner.name} 獻祭了「${def.name}」`
                                : `💥 ${effectActorName} 摧毀了 ${owner.name} 的「${def.name}」`,
                    });
                }

                if (task.zone === 'stable') {
                    if (hasBarbedWire(owner) && owner.hand.length > 0) {
                        state.taskQueue.unshift({
                            kind: 'discard_hand',
                            playerId: owner.id,
                            prompt: '「鐵絲網」：有獨角獸離開馬廄，請棄掉 1 張手牌',
                        });
                    }
                    if (
                        task.reason !== 'bounce' &&
                        hadSkill &&
                        card.cardId === 'magical_stabby' &&
                        collectBoardOptions(state, owner.id, 'all_unicorns').length > 0
                    ) {
                        state.taskQueue.unshift({
                            kind: 'select_board_card',
                            playerId: owner.id,
                            handler: 'destroy_card',
                            scope: 'all_unicorns',
                            optional: true,
                            prompt: '「刺刺獨角獸」離場反擊！可摧毀場上任意 1 隻獨角獸',
                        });
                    }
                }
                break;
            }

            case 'check_tiny_stable': {
                const list = task.ownerId ? [getPlayer(state, task.ownerId)] : state.players;
                const overflowing = list.find((p) => isTinyStableOverflow(p));
                if (overflowing) {
                    state.taskQueue.unshift({
                        kind: 'check_tiny_stable',
                        ownerId: overflowing.id,
                    });
                    state.taskQueue.unshift({
                        kind: 'select_board_card',
                        playerId: overflowing.id,
                        handler: 'sacrifice_card',
                        scope: 'own_unicorns',
                        prompt: `「迷你馬廄」上限 5 隻！${overflowing.name} 請獻祭 1 隻獨角獸`,
                    });
                }
                break;
            }

            case 'discard_hand': {
                const player = getPlayer(state, task.playerId);
                if (player.hand.length === 0) break;
                const allowed = task.filter
                    ? player.hand.filter((c) => {
                        const t = getCardDef(c.cardId).type;
                        return task.filter === 'unicorn' ? isUnicornType(t) : t === 'basic';
                    })
                    : player.hand;
                if (allowed.length === 0) break;

                state.phase = 'resolving_choice';
                state.pendingChoice = {
                    id: nextUid(state, 'ch'),
                    playerId: player.id,
                    kind: 'discard_hand',
                    handler: 'discard_hand',
                    prompt: task.prompt,
                    optional: task.optional,
                    handCardUids: allowed.map((c) => c.uid),
                    meta: {
                        ...(task.followUp ? { followUp: task.followUp } : {}),
                        ...(task.nextFollowUp ? { nextFollowUp: task.nextFollowUp } : {}),
                    },
                };
                return;
            }

            case 'select_hand_basic_unicorn': {
                const player = getPlayer(state, task.playerId);
                const basics = player.hand.filter((c) => getCardDef(c.cardId).type === 'basic');
                if (basics.length === 0) break;
                state.phase = 'resolving_choice';
                state.pendingChoice = {
                    id: nextUid(state, 'ch'),
                    playerId: player.id,
                    kind: 'select_hand_basic_unicorn',
                    handler: 'rainbow_put_basic',
                    prompt: task.prompt,
                    optional: task.optional,
                    handCardUids: basics.map((c) => c.uid),
                };
                return;
            }

            case 'select_player': {
                const valid = state.players
                    .filter((p) => {
                        if (!task.includeSelf && p.id === task.playerId) return false;
                        if (task.excludePlayerId && p.id === task.excludePlayerId) return false;
                        if (task.excludePanda && isPandaAffected(p)) return false;
                        if (task.requireHand && p.hand.length === 0) return false;
                        if (task.requireNonBaby && !p.stable.some((c) => getCardDef(c.cardId).type !== 'baby')) {
                            return false;
                        }
                        return true;
                    })
                    .map((p) => p.id);

                if (valid.length === 0) break;
                state.phase = 'resolving_choice';
                state.pendingChoice = {
                    id: nextUid(state, 'ch'),
                    playerId: task.playerId,
                    kind: 'select_player',
                    handler: task.handler,
                    prompt: task.prompt,
                    playerOptions: valid,
                    meta: task.meta,
                };
                return;
            }

            case 'select_board_card': {
                const opts = collectBoardOptions(
                    state,
                    task.playerId,
                    task.scope,
                    task.restrictOwnerId,
                    task.byMagicCard
                );
                if (opts.length === 0) break;
                state.phase = 'resolving_choice';
                state.pendingChoice = {
                    id: nextUid(state, 'ch'),
                    playerId: task.playerId,
                    kind: 'select_board_card',
                    handler: task.handler,
                    prompt: task.prompt,
                    optional: task.optional,
                    boardOptions: opts,
                    meta: {
                        ...(task.byMagicCard ? { byMagicCard: '1' } : {}),
                        ...(task.meta || {}),
                    },
                };
                return;
            }

            case 'select_pile_card': {
                const source =
                    task.pile === 'deck'
                        ? state.deck
                        : task.pile === 'discard'
                            ? state.discard
                            : state.nursery;
                const filtered = source.filter(
                    (c) =>
                        c.uid !== task.excludeCardUid &&
                        matchesPileFilter(c, task.filterType)
                );
                if (filtered.length === 0) break;

                const label =
                    task.pile === 'deck' ? '牌庫' : task.pile === 'discard' ? '棄牌堆' : '托兒所';
                state.phase = 'resolving_choice';
                state.pendingChoice = {
                    id: nextUid(state, 'ch'),
                    playerId: task.playerId,
                    kind: 'select_pile_card',
                    handler: task.handler,
                    prompt: task.prompt,
                    optional: task.optional,
                    pileCards: { label, cards: [...filtered] },
                    meta: { pile: task.pile, ...(task.meta || {}) },
                };
                return;
            }

            case 'confirm_optional': {
                state.phase = 'resolving_choice';
                state.pendingChoice = {
                    id: nextUid(state, 'ch'),
                    playerId: task.playerId,
                    kind: 'confirm_optional',
                    handler: task.handler,
                    prompt: task.prompt,
                    optional: true,
                    meta: task.meta,
                };
                return;
            }

            case 'enter_draw_phase': {
                if (checkWinCondition(state)) return;
                if (state.skipToEndTurn) {
                    addLog(state, `${getCurrentPlayer(state).name} 直接進入回合結束階段。`, 'info');
                    beginEndTurn(state);
                    return;
                }
                const current = getCurrentPlayer(state);
                drawCards(state, current.id, 1);
                if (state.skipActionPhase) {
                    addLog(state, `🧟 ${current.name} 本回合跳過行動階段。`, 'info');
                    beginEndTurn(state);
                    return;
                }
                state.phase = 'action';
                state.pendingChoice = null;
                setActionTimer(state);
                return;
            }

            case 'after_play_step': {
                if (checkWinCondition(state)) return;
                if (state.skipToEndTurn || state.playsRemaining <= 0) {
                    beginEndTurn(state);
                    return;
                }
                state.phase = 'action';
                state.pendingChoice = null;
                setActionTimer(state);
                return;
            }

            case 'end_turn_effects': {
                const current = getCurrentPlayer(state);
                const returnedUids = new Set<string>();

                // 1. 獨角獸套索歸還
                const pendingReturns = [...state.lassoReturns];
                state.lassoReturns = [];
                for (const ret of pendingReturns) {
                    const idx = current.stable.findIndex((c) => c.uid === ret.cardUid);
                    if (idx === -1) continue;
                    const [card] = current.stable.splice(idx, 1);
                    returnedUids.add(card.uid);
                    const origin = getPlayer(state, ret.returnToPlayerId);
                    origin.stable.push(card);
                    addLog(
                        state,
                        `🤠 「獨角獸套索」將「${getCardDef(card.cardId).name}」歸還給 ${origin.name}！`,
                        'info'
                    );
                    triggerEffect(state, {
                        kind: 'move',
                        actorPlayerId: current.id,
                        fromPlayerId: current.id,
                        toPlayerId: origin.id,
                        toZone: 'player',
                        cardId: card.cardId,
                        headline: `🤠 套索到期！「${getCardDef(card.cardId).name}」歸還給 ${origin.name}`,
                    });
                    if (hasBarbedWire(current) && current.hand.length > 0) {
                        state.taskQueue.unshift({
                            kind: 'discard_hand',
                            playerId: current.id,
                            prompt: '「鐵絲網」：獨角獸離開馬廄，請棄掉 1 張手牌',
                        });
                    }
                    if (hasBarbedWire(origin) && origin.hand.length > 0) {
                        state.taskQueue.unshift({
                            kind: 'discard_hand',
                            playerId: origin.id,
                            prompt: '「鐵絲網」：獨角獸回到馬廄，請棄掉 1 張手牌',
                        });
                    }
                }

                // 2. 狗狗獨角獸自動跑到下一位玩家馬廄
                if (hasActiveUnicornSkill(current) && state.players.length > 1) {
                    const pupIdx = current.stable.findIndex(
                        (c) => c.cardId === 'magical_puppicorn' && !returnedUids.has(c.uid)
                    );
                    if (pupIdx !== -1) {
                        const [pup] = current.stable.splice(pupIdx, 1);
                        const nextOwner = state.players[(state.currentPlayerIndex + 1) % state.players.length];
                        nextOwner.stable.push(pup);
                        addLog(state, `🐶 「狗狗獨角獸」開心地跑進了 ${nextOwner.name} 的馬廄！`, 'info');
                        if (hasBarbedWire(current) && current.hand.length > 0) {
                            state.taskQueue.unshift({
                                kind: 'discard_hand',
                                playerId: current.id,
                                prompt: '「鐵絲網」：狗狗獨角獸離開馬廄，請棄掉 1 張手牌',
                            });
                        }
                        if (hasBarbedWire(nextOwner) && nextOwner.hand.length > 0) {
                            state.taskQueue.unshift({
                                kind: 'discard_hand',
                                playerId: nextOwner.id,
                                prompt: '「鐵絲網」：狗狗獨角獸跑進馬廄，請棄掉 1 張手牌',
                            });
                        }
                        state.taskQueue.unshift({ kind: 'check_tiny_stable', ownerId: nextOwner.id });
                    }
                }
                break;
            }

            case 'check_hand_limit': {
                if (checkWinCondition(state)) return;
                const current = getCurrentPlayer(state);
                const limit = getHandLimit(current);
                if (current.hand.length > limit) {
                    state.taskQueue.unshift({ kind: 'check_hand_limit' });
                    state.taskQueue.unshift({
                        kind: 'discard_hand',
                        playerId: current.id,
                        prompt: `回合結束手牌上限 ${limit} 張，請再棄掉 1 張（目前 ${current.hand.length} 張）`,
                    });
                }
                break;
            }

            case 'advance_turn': {
                if (checkWinCondition(state)) return;
                const current = getCurrentPlayer(state);
                state.turnNumber += 1;
                if (state.extraTurnPlayerId === current.id) {
                    state.extraTurnPlayerId = null;
                    addLog(state, `🌈 「時來運轉」發動！${current.name} 獲得額外回合！`, 'magic');
                } else {
                    state.currentPlayerIndex = (state.currentPlayerIndex + 1) % state.players.length;
                }
                startTurn(state);
                return;
            }
        }

        if (
            state.activeEffect &&
            state.activeEffect.expiresAt > Date.now() &&
            (state.phase as string) !== 'finished' &&
            !state.pendingChoice
        ) {
            state.phase = 'effect_showcase';
            state.turnExpiresAt = null;
            return;
        }
    }

    // 佇列清空時的保底收尾
    state.pendingChoice = null;
    if (checkWinCondition(state)) return;
    if (state.phase === 'resolving_choice' || state.phase === 'beginning') {
        state.phase = 'action';
        setActionTimer(state);
    }
}

function applyFollowUp(
    state: ServerGameState,
    playerId: string,
    followUp?: string,
    nextFollowUp?: string,
    excludeCardUid?: string
): void {
    if (!followUp) return;
    switch (followUp) {
        case 'steal_unicorn':
            state.taskQueue.unshift({
                kind: 'select_board_card',
                playerId,
                handler: 'steal_unicorn',
                scope: 'opp_unicorns',
                prompt: '選擇要偷取的 1 隻對手獨角獸',
            });
            break;
        case 'destroy_1':
            state.taskQueue.unshift({
                kind: 'select_board_card',
                playerId,
                handler: 'destroy_card',
                scope: 'all_board',
                prompt: '選擇要摧毀的 1 張場上卡片',
            });
            break;
        case 'destroy_2':
            state.taskQueue.unshift(
                {
                    kind: 'select_board_card',
                    playerId,
                    handler: 'destroy_card',
                    scope: 'all_board',
                    prompt: '「二換一」：選擇要摧毀的第 1 張場上卡片',
                },
                {
                    kind: 'select_board_card',
                    playerId,
                    handler: 'destroy_card',
                    scope: 'all_board',
                    prompt: '「二換一」：選擇要摧毀的第 2 張場上卡片',
                }
            );
            break;
        case 'destroy_unicorn':
            state.taskQueue.unshift({
                kind: 'select_board_card',
                playerId,
                handler: 'destroy_card',
                scope: 'all_unicorns',
                prompt: '選擇要摧毀的 1 隻獨角獸',
            });
            break;
        case 'draw_1':
            state.taskQueue.unshift({ kind: 'draw_cards', playerId, count: 1 });
            break;
        case 'draw_2':
            state.taskQueue.unshift({ kind: 'draw_cards', playerId, count: 2 });
            break;
        case 'nursery_to_stable':
            state.taskQueue.unshift({
                kind: 'select_pile_card',
                playerId,
                pile: 'nursery',
                handler: 'nursery_to_stable',
                prompt: '選擇要領養進馬廄的 1 隻獨角獸寶寶',
            });
            break;
        case 'discard_to_stable':
            state.taskQueue.unshift({
                kind: 'select_pile_card',
                playerId,
                pile: 'discard',
                filterType: 'unicorn',
                excludeCardUid,
                handler: 'discard_to_stable',
                prompt: '從棄牌堆挑選 1 隻獨角獸直接復活進馬廄',
            });
            break;
        case 'discard_to_stable_skip_action':
            state.skipActionPhase = true;
            state.taskQueue.unshift({
                kind: 'select_pile_card',
                playerId,
                pile: 'discard',
                filterType: 'unicorn',
                handler: 'discard_to_stable',
                prompt: '「殭屍獨角獸」：從棄牌堆挑選 1 隻獨角獸復活進馬廄',
            });
            break;
        case 'discard_then_follow':
            state.taskQueue.unshift({
                kind: 'discard_hand',
                playerId,
                prompt: '請再棄掉第 2 張手牌',
                followUp: nextFollowUp,
            });
            break;
        case 'discard_then_follow_unicorn':
            state.taskQueue.unshift({
                kind: 'discard_hand',
                playerId,
                filter: 'unicorn',
                prompt: '請再棄掉第 2 張獨角獸手牌',
                followUp: nextFollowUp,
            });
            break;
    }
}

export function handleSubmitChoice(
    state: ServerGameState,
    playerId: string,
    choiceId: string,
    skipped = false,
    value?: string
): string | null {
    if (state.phase !== 'resolving_choice' || !state.pendingChoice) {
        return '目前沒有待處理的選擇';
    }
    const choice = state.pendingChoice;
    if (choice.id !== choiceId) return '選擇項目已過期';
    if (choice.playerId !== playerId) return '不是你的選擇項目';

    const actor = getPlayer(state, playerId);
    state.lastActorId = actor.id;
    const meta = choice.meta || {};
    state.pendingChoice = null;

    if (skipped) {
        if (choice.handler === 'phoenix_save') {
            const ownerId = meta.ownerId;
            const zone = meta.zone as 'stable' | 'upgrades' | 'downgrades';
            const cardUid = meta.cardUid;
            if (meta.reason === 'destroy') {
                state.taskQueue.unshift({
                    kind: 'request_destroy',
                    ownerId,
                    zone,
                    cardUid,
                    byMagicCard: meta.byMagicCard === '1',
                    skipPhoenix: true,
                });
            } else {
                state.taskQueue.unshift({
                    kind: 'request_sacrifice',
                    ownerId,
                    zone,
                    cardUid,
                    skipPhoenix: true,
                });
            }
        } else if (choice.handler === 'black_knight_save') {
            state.taskQueue.unshift({
                kind: 'execute_leave',
                ownerId: meta.ownerId,
                zone: 'stable',
                cardUid: meta.cardUid,
                reason: 'destroy',
            });
        } else if (!choice.optional) {
            // 非選發卻送 skipped 時放回
            state.pendingChoice = choice;
            return '此項目不可跳過';
        }
        processTaskQueue(state);
        return null;
    }

    if (!value) {
        state.pendingChoice = choice;
        return '請先選擇一個項目';
    }

    switch (choice.handler) {
        case 'phoenix_save': {
            addLog(state, `🔥 ${actor.name} 選擇棄 1 張手牌保住「鳳凰獨角獸」！`, 'magic');
            state.taskQueue.unshift({
                kind: 'discard_hand',
                playerId: actor.id,
                prompt: '「鳳凰獨角獸」：請棄掉 1 張手牌讓牠留在馬廄',
            });
            break;
        }

        case 'black_knight_save': {
            addLog(state, `🛡️ ${actor.name} 獻祭「黑騎士獨角獸」替夥伴擋下攻擊！`, 'magic');
            state.taskQueue.unshift({
                kind: 'execute_leave',
                ownerId: meta.ownerId,
                zone: 'stable',
                cardUid: meta.knightUid,
                reason: 'sacrifice',
            });
            break;
        }

        case 'shark_self_sacrifice': {
            const sharkUid = meta.sharkUid;
            state.taskQueue.unshift(
                {
                    kind: 'execute_leave',
                    ownerId: actor.id,
                    zone: 'stable',
                    cardUid: sharkUid,
                    reason: 'sacrifice',
                },
                {
                    kind: 'select_board_card',
                    playerId: actor.id,
                    handler: 'destroy_card',
                    scope: 'all_unicorns',
                    prompt: '「帶角鯊魚」：選擇要摧毀的 1 隻獨角獸',
                }
            );
            break;
        }

        case 'angel_sacrifice': {
            const angelUid = meta.angelUid;
            state.taskQueue.unshift(
                {
                    kind: 'execute_leave',
                    ownerId: actor.id,
                    zone: 'stable',
                    cardUid: angelUid,
                    reason: 'sacrifice',
                },
                {
                    kind: 'select_pile_card',
                    playerId: actor.id,
                    pile: 'discard',
                    filterType: 'unicorn',
                    excludeCardUid: angelUid,
                    handler: 'discard_to_stable',
                    prompt: '「天使獨角獸」：從棄牌堆挑選 1 隻獨角獸復活進馬廄',
                }
            );
            break;
        }

        case 'discard_hand': {
            const idx = actor.hand.findIndex((c) => c.uid === value);
            if (idx === -1) {
                state.pendingChoice = choice;
                return '找不到選擇的手牌';
            }
            const [card] = actor.hand.splice(idx, 1);
            state.discard.push(card);
            addLog(state, `${actor.name} 棄掉了「${getCardDef(card.cardId).name}」。`, 'info');
            applyFollowUp(state, actor.id, meta.followUp, meta.nextFollowUp);
            break;
        }

        case 'rainbow_put_basic': {
            const idx = actor.hand.findIndex((c) => c.uid === value);
            if (idx === -1) {
                state.pendingChoice = choice;
                return '找不到選擇的基礎獨角獸';
            }
            const [card] = actor.hand.splice(idx, 1);
            state.taskQueue.unshift({
                kind: 'enter_stable',
                ownerId: actor.id,
                card,
                triggerEnter: false,
            });
            break;
        }

        case 'annoying_pick_player': {
            const target = getPlayer(state, value);
            if (target.hand.length > 0) {
                state.taskQueue.unshift({
                    kind: 'discard_hand',
                    playerId: target.id,
                    prompt: `「討厭飛馬」：${target.name} 請棄掉 1 張手牌`,
                });
            }
            break;
        }

        case 'americorn_pick_player': {
            const target = getPlayer(state, value);
            if (target.hand.length > 0) {
                const randIdx = Math.floor(Math.random() * target.hand.length);
                const [stolen] = target.hand.splice(randIdx, 1);
                actor.hand.push(stolen);
                addLog(state, `🗽 ${actor.name} 用「星條角獸」從 ${target.name} 手中隨機偷走 1 張牌！`, 'magic');
            }
            break;
        }

        case 'blatant_pick_player': {
            const target = getPlayer(state, value);
            if (target.hand.length > 0) {
                state.phase = 'resolving_choice';
                state.pendingChoice = {
                    id: nextUid(state, 'ch'),
                    playerId: actor.id,
                    kind: 'select_opponent_hand_card',
                    handler: 'blatant_pick_card',
                    prompt: `查看 ${target.name} 的手牌，挑選 1 張偷走！`,
                    revealedCards: { ownerId: target.id, cards: [...target.hand] },
                    meta: { ownerId: target.id },
                };
                return null;
            }
            break;
        }

        case 'blatant_pick_card': {
            const target = getPlayer(state, meta.ownerId);
            const idx = target.hand.findIndex((c) => c.uid === value);
            if (idx !== -1) {
                const [stolen] = target.hand.splice(idx, 1);
                actor.hand.push(stolen);
                addLog(state, `🕵️ ${actor.name} 從 ${target.name} 的手牌偷走了 1 張牌！`, 'danger');
                triggerEffect(state, {
                    kind: 'hand_steal',
                    actorPlayerId: actor.id,
                    fromPlayerId: target.id,
                    toPlayerId: actor.id,
                    toZone: 'player',
                    headline: `🕵️ ${actor.name} 從 ${target.name} 手牌偷走了 1 張牌`,
                });
            }
            break;
        }

        case 'unfair_bargain_pick_player': {
            const target = getPlayer(state, value);
            const tmp = actor.hand;
            actor.hand = target.hand;
            target.hand = tmp;
            addLog(state, `🔄 「不公平交易」：${actor.name} 與 ${target.name} 互換了全部手牌！`, 'magic');
            triggerEffect(state, {
                kind: 'hand_swap',
                actorPlayerId: actor.id,
                fromPlayerId: actor.id,
                toPlayerId: target.id,
                toZone: 'player',
                headline: `🔄 ${actor.name} 與 ${target.name} 互換了全部手牌！`,
            });
            break;
        }

        case 'shrinkray_pick_player': {
            const target = getPlayer(state, value);
            const nonBabies = target.stable.filter((c) => getCardDef(c.cardId).type !== 'baby');
            if (nonBabies.length > 0) {
                target.stable = target.stable.filter((c) => getCardDef(c.cardId).type === 'baby');
                state.discard.push(...nonBabies);
                let replaced = 0;
                for (let i = 0; i < nonBabies.length; i += 1) {
                    const baby = state.nursery.pop();
                    if (!baby) break;
                    target.stable.push(baby);
                    replaced += 1;
                }
                addLog(
                    state,
                    `🔬 「獨角獸縮小射線」！${target.name} 的 ${nonBabies.length} 隻獨角獸變成了 ${replaced} 隻寶寶！`,
                    'danger'
                );
                triggerEffect(state, {
                    kind: 'shrink_ray',
                    actorPlayerId: actor.id,
                    fromPlayerId: actor.id,
                    toPlayerId: target.id,
                    toZone: 'player',
                    cardId: nonBabies[0]?.cardId,
                    headline: `🔬 ${actor.name} 對 ${target.name} 發射縮小射線！`,
                });
                if (hasBarbedWire(target) && target.hand.length > 0) {
                    state.taskQueue.unshift({
                        kind: 'discard_hand',
                        playerId: target.id,
                        prompt: '「鐵絲網」：獨角獸被縮小替換，請棄掉 1 張手牌',
                    });
                }
            }
            break;
        }

        case 'sacrifice_card': {
            const loc = findCardLocation(state, value);
            if (loc && loc.owner.id === actor.id) {
                applyFollowUp(state, actor.id, meta.followUp, meta.nextFollowUp, meta.excludeCardUid);
                state.taskQueue.unshift({
                    kind: 'request_sacrifice',
                    ownerId: loc.owner.id,
                    zone: loc.zone,
                    cardUid: loc.card.uid,
                });
            }
            break;
        }

        case 'destroy_card': {
            const loc = findCardLocation(state, value);
            if (loc) {
                if (meta.setSkipToEndTurn === '1') {
                    state.skipToEndTurn = true;
                }
                state.taskQueue.unshift({
                    kind: 'request_destroy',
                    ownerId: loc.owner.id,
                    zone: loc.zone,
                    cardUid: loc.card.uid,
                    byMagicCard: meta.byMagicCard === '1',
                });
            }
            break;
        }

        case 'chainsaw_or_targeted': {
            const loc = findCardLocation(state, value);
            if (loc) {
                if (loc.zone === 'downgrades' && loc.owner.id === actor.id) {
                    state.taskQueue.unshift({
                        kind: 'request_sacrifice',
                        ownerId: loc.owner.id,
                        zone: 'downgrades',
                        cardUid: loc.card.uid,
                    });
                } else {
                    state.taskQueue.unshift({
                        kind: 'request_destroy',
                        ownerId: loc.owner.id,
                        zone: loc.zone,
                        cardUid: loc.card.uid,
                        byMagicCard: false,
                    });
                }
            }
            break;
        }

        case 'bounce_card': {
            const loc = findCardLocation(state, value);
            if (loc) {
                state.taskQueue.unshift({
                    kind: 'execute_leave',
                    ownerId: loc.owner.id,
                    zone: loc.zone,
                    cardUid: loc.card.uid,
                    reason: 'bounce',
                });
            }
            break;
        }

        case 'back_kick_bounce': {
            const loc = findCardLocation(state, value);
            if (loc) {
                state.taskQueue.unshift(
                    {
                        kind: 'execute_leave',
                        ownerId: loc.owner.id,
                        zone: loc.zone,
                        cardUid: loc.card.uid,
                        reason: 'bounce',
                    },
                    {
                        kind: 'discard_hand',
                        playerId: loc.owner.id,
                        prompt: `「後踢」：${loc.owner.name} 請棄掉 1 張手牌`,
                    }
                );
            }
            break;
        }

        case 'steal_unicorn':
        case 'lasso_steal_unicorn': {
            const loc = findCardLocation(state, value);
            if (loc && loc.zone === 'stable') {
                loc.owner.stable.splice(loc.index, 1);
                addLog(
                    state,
                    `✨ ${actor.name} 偷取了 ${loc.owner.name} 的「${getCardDef(loc.card.cardId).name}」！`,
                    'danger'
                );
                triggerEffect(state, {
                    kind: 'steal',
                    actorPlayerId: actor.id,
                    fromPlayerId: loc.owner.id,
                    toPlayerId: actor.id,
                    toZone: 'player',
                    cardId: loc.card.cardId,
                    headline: `🕵️ ${actor.name} 偷走了 ${loc.owner.name} 的「${getCardDef(loc.card.cardId).name}」`,
                });
                if (choice.handler === 'lasso_steal_unicorn') {
                    state.lassoReturns.push({ cardUid: loc.card.uid, returnToPlayerId: loc.owner.id });
                }
                if (hasBarbedWire(loc.owner) && loc.owner.hand.length > 0) {
                    state.taskQueue.unshift({
                        kind: 'discard_hand',
                        playerId: loc.owner.id,
                        prompt: '「鐵絲網」：獨角獸被偷走離開馬廄，請棄掉 1 張手牌',
                    });
                }
                state.taskQueue.unshift({
                    kind: 'enter_stable',
                    ownerId: actor.id,
                    card: loc.card,
                    triggerEnter: true,
                });
            }
            break;
        }

        case 'steal_upgrade': {
            const loc = findCardLocation(state, value);
            if (loc && loc.zone === 'upgrades') {
                loc.owner.upgrades.splice(loc.index, 1);
                actor.upgrades.push(loc.card);
                addLog(
                    state,
                    `🦭 ${actor.name} 用「迷人獨角鯨」偷走了 ${loc.owner.name} 的「${getCardDef(loc.card.cardId).name}」！`,
                    'danger'
                );
                triggerEffect(state, {
                    kind: 'steal',
                    actorPlayerId: actor.id,
                    fromPlayerId: loc.owner.id,
                    toPlayerId: actor.id,
                    toZone: 'player',
                    cardId: loc.card.cardId,
                    headline: `🦭 ${actor.name} 偷走了 ${loc.owner.name} 的「${getCardDef(loc.card.cardId).name}」`,
                });
            }
            break;
        }

        case 'swap_pick_own': {
            state.taskQueue.unshift({
                kind: 'select_board_card',
                playerId: actor.id,
                handler: 'swap_pick_opp',
                scope: 'opp_unicorns',
                prompt: '「獨角獸交換」：選擇要換回來的 1 隻對手獨角獸',
                meta: { ownUid: value },
            });
            break;
        }

        case 'swap_pick_opp': {
            const ownLoc = findCardLocation(state, meta.ownUid);
            const oppLoc = findCardLocation(state, value);
            if (ownLoc && oppLoc && ownLoc.zone === 'stable' && oppLoc.zone === 'stable') {
                const ownOwner = ownLoc.owner;
                const oppOwner = oppLoc.owner;
                const ownCard = ownOwner.stable.splice(ownLoc.index, 1)[0];
                const oppCard = oppOwner.stable.splice(
                    oppOwner.stable.findIndex((c) => c.uid === value),
                    1
                )[0];
                if (ownCard && oppCard) {
                    addLog(
                        state,
                        `🔀 ${ownOwner.name} 的「${getCardDef(ownCard.cardId).name}」與 ${oppOwner.name} 的「${getCardDef(oppCard.cardId).name}」互換！`,
                        'magic'
                    );
                    triggerEffect(state, {
                        kind: 'swap',
                        actorPlayerId: actor.id,
                        fromPlayerId: ownOwner.id,
                        toPlayerId: oppOwner.id,
                        toZone: 'player',
                        cardId: ownCard.cardId,
                        secondaryCardId: oppCard.cardId,
                        headline: `🔀 ${ownOwner.name} 與 ${oppOwner.name} 互換了獨角獸！`,
                    });
                    state.taskQueue.unshift(
                        { kind: 'enter_stable', ownerId: ownOwner.id, card: oppCard, triggerEnter: true },
                        { kind: 'enter_stable', ownerId: oppOwner.id, card: ownCard, triggerEnter: true }
                    );
                }
            }
            break;
        }

        case 'retarget_pick_card': {
            const loc = findCardLocation(state, value);
            if (loc && (loc.zone === 'upgrades' || loc.zone === 'downgrades')) {
                state.taskQueue.unshift({
                    kind: 'select_player',
                    playerId: actor.id,
                    handler: 'retarget_pick_player',
                    includeSelf: true,
                    excludePlayerId: loc.owner.id,
                    prompt: `將「${getCardDef(loc.card.cardId).name}」移動給哪位玩家？`,
                    meta: { cardUid: loc.card.uid, ownerId: loc.owner.id, zone: loc.zone },
                });
            }
            break;
        }

        case 'retarget_pick_player': {
            const loc = findCardLocation(state, meta.cardUid);
            const newOwner = getPlayer(state, value);
            if (loc && (loc.zone === 'upgrades' || loc.zone === 'downgrades')) {
                const [card] = loc.owner[loc.zone].splice(loc.index, 1);
                newOwner[loc.zone].push(card);
                addLog(
                    state,
                    `↪️ 「${getCardDef(card.cardId).name}」從 ${loc.owner.name} 移動到了 ${newOwner.name}！`,
                    'magic'
                );
                triggerEffect(state, {
                    kind: 'move',
                    actorPlayerId: actor.id,
                    fromPlayerId: loc.owner.id,
                    toPlayerId: newOwner.id,
                    toZone: 'player',
                    cardId: card.cardId,
                    headline: `↪️ ${actor.name} 將「${getCardDef(card.cardId).name}」從 ${loc.owner.name} 移給了 ${newOwner.name}`,
                });
                if (card.cardId === 'downgrade_tiny_stable') {
                    state.taskQueue.unshift({ kind: 'check_tiny_stable', ownerId: newOwner.id });
                }
            }
            break;
        }

        case 'deck_to_hand': {
            const idx = state.deck.findIndex((c) => c.uid === value);
            if (idx !== -1) {
                const [card] = state.deck.splice(idx, 1);
                actor.hand.push(card);
                state.deck = shuffle(state.deck);
                addLog(state, `🔎 ${actor.name} 從牌庫搜尋 1 張牌加入手牌，並重洗牌庫。`, 'magic');
            }
            break;
        }

        case 'discard_to_hand': {
            const idx = state.discard.findIndex((c) => c.uid === value);
            if (idx !== -1) {
                const [card] = state.discard.splice(idx, 1);
                actor.hand.push(card);
                addLog(
                    state,
                    `♻️ ${actor.name} 從棄牌堆回收了「${getCardDef(card.cardId).name}」！`,
                    'magic'
                );
            }
            break;
        }

        case 'discard_to_stable': {
            const idx = state.discard.findIndex((c) => c.uid === value);
            if (idx !== -1) {
                const [card] = state.discard.splice(idx, 1);
                addLog(
                    state,
                    `💫 ${actor.name} 從棄牌堆復活了「${getCardDef(card.cardId).name}」！`,
                    'magic'
                );
                state.taskQueue.unshift({
                    kind: 'enter_stable',
                    ownerId: actor.id,
                    card,
                    triggerEnter: true,
                });
            }
            break;
        }

        case 'nursery_to_stable': {
            const idx = state.nursery.findIndex((c) => c.uid === value);
            if (idx !== -1) {
                const [baby] = state.nursery.splice(idx, 1);
                addLog(state, `🍼 ${actor.name} 從托兒所領養了「${getCardDef(baby.cardId).name}」！`, 'magic');
                state.taskQueue.unshift({
                    kind: 'enter_stable',
                    ownerId: actor.id,
                    card: baby,
                    triggerEnter: false,
                });
            }
            break;
        }
    }

    processTaskQueue(state);
    return null;
}

export function buildClientView(state: ServerGameState, viewerId: string): ClientGameView {
    const viewer = state.players.find((p) => p.id === viewerId);
    const topNeigh = state.neighStack[state.neighStack.length - 1];
    const origNeigh = state.neighStack[0];
    const canNeighNow = Boolean(
        state.phase === 'neigh_window' &&
        viewer &&
        topNeigh &&
        origNeigh &&
        topNeigh.playerId !== viewerId &&
        topNeigh.card.cardId !== 'instant_super_neigh' &&
        !(
            state.neighStack.length === 1 &&
            !canCardBeNeighed(getPlayer(state, origNeigh.playerId))
        ) &&
        canPlayerPlayNeigh(viewer) &&
        !state.neighPassedPlayerIds.includes(viewerId) &&
        viewer.hand.some((c) => getCardDef(c.cardId).type === 'instant')
    );

    let clientPendingChoice: PendingChoice | null = null;
    if (state.pendingChoice) {
        if (state.pendingChoice.playerId === viewerId) {
            clientPendingChoice = state.pendingChoice;
        } else {
            clientPendingChoice = {
                id: state.pendingChoice.id,
                playerId: state.pendingChoice.playerId,
                kind: state.pendingChoice.kind,
                prompt: state.pendingChoice.prompt,
                handler: state.pendingChoice.handler,
            };
        }
    }

    const players: ClientPlayerView[] = state.players.map((p) => {
        const revealed = isHandRevealed(p);
        const showHand = p.id === viewerId || revealed;
        return {
            id: p.id,
            name: p.name,
            isAI: p.isAI,
            isHost: p.isHost,
            connected: p.connected,
            avatarColor: p.avatarColor,
            handCount: p.hand.length,
            hand: showHand ? p.hand : null,
            handRevealed: revealed,
            stable: p.stable,
            upgrades: p.upgrades,
            downgrades: p.downgrades,
            effectiveUnicorns: getEffectiveUnicornCount(p),
            isPanda: isPandaAffected(p),
            recentPlay: state.recentPlay,
            activeEffect: state.activeEffect,
        };
    });

    return {
        roomCode: state.roomCode,
        phase: state.phase,
        settings: state.settings,
        turnNumber: state.turnNumber,
        currentPlayerId: getCurrentPlayer(state).id,
        playsRemaining: state.playsRemaining,
        playsUsed: state.playsUsed,
        deckCount: state.deck.length,
        discardCount: state.discard.length,
        topDiscard: state.discard.length > 0 ? state.discard[state.discard.length - 1] : null,
        discard: state.discard,
        nurseryCount: state.nursery.length,
        players,
        neighStack: state.neighStack,
        recentPlay: state.recentPlay,
        activeEffect: state.activeEffect,
        neighWindowExpiresAt: state.neighWindowExpiresAt,
        neighPassedPlayerIds: state.neighPassedPlayerIds,
        canCurrentUserNeigh: canNeighNow,
        pendingChoice: clientPendingChoice,
        turnExpiresAt: state.turnExpiresAt,
        winnerId: state.winnerId,
        logs: state.logs,
    };
}