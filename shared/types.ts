export type CardType =
    | 'baby'
    | 'basic'
    | 'magical'
    | 'magic'
    | 'instant'
    | 'upgrade'
    | 'downgrade';

export type CardColor =
    | 'pink'
    | 'lavender'
    | 'sky'
    | 'mint'
    | 'peach'
    | 'gold'
    | 'rainbow'
    | 'midnight';

export interface CardDefinition {
    /** 固定編號，也作為自動讀取 /cards/{id}.webp、.png 或 .jpg 的檔名 */
    id: string;
    name: string;
    type: CardType;
    color: CardColor;
    description: string;
    copies: number;
    unicornValue?: number;
    tags?: string[];
    /** 是否允許打到對手馬廄（升級卡與降級卡可指定任意玩家） */
    canTargetAnyStable?: boolean;
}

export interface CardInstance {
    uid: string;
    cardId: string;
}

export type TurnTimerOption = 0 | 60;

export interface RoomSettings {
    turnTimerSec: TurnTimerOption;
}

export interface PlayerSlot {
    id: string;
    name: string;
    isAI: boolean;
    isHost: boolean;
    connected: boolean;
    avatarColor: CardColor;
}

export type GamePhase =
    | 'lobby'
    | 'beginning'
    | 'draw'
    | 'action'
    | 'neigh_window'
    | 'resolving_choice'
    | 'end_turn'
    | 'effect_showcase'
    | 'finished';

export interface RoomOverview {
    roomCode: string;
    status: 'waiting' | 'playing' | 'finished';
    settings: RoomSettings;
    players: PlayerSlot[];
}

export interface PlayerGameState {
    id: string;
    name: string;
    isAI: boolean;
    isHost: boolean;
    connected: boolean;
    avatarColor: CardColor;
    hand: CardInstance[];
    stable: CardInstance[];
    upgrades: CardInstance[];
    downgrades: CardInstance[];
}

export interface NeighStackEntry {
    playerId: string;
    card: CardInstance;
    targetPlayerId?: string;
}

export type ChoiceKind =
    | 'discard_hand'
    | 'select_board_card'
    | 'select_player'
    | 'select_opponent_hand_card'
    | 'select_hand_basic_unicorn'
    | 'select_pile_card'
    | 'confirm_optional';

export interface ChoiceOptionBoardCard {
    ownerId: string;
    zone: 'stable' | 'upgrades' | 'downgrades';
    cardUid: string;
}

export interface PendingChoice {
    id: string;
    playerId: string;
    kind: ChoiceKind;
    prompt: string;
    optional?: boolean;
    /** 用於 select_board_card */
    boardOptions?: ChoiceOptionBoardCard[];
    /** 用於 select_player */
    playerOptions?: string[];
    /** 用於 select_opponent_hand_card（偷看對手手牌） */
    revealedCards?: { ownerId: string; cards: CardInstance[] };
    /** 用於 select_pile_card（搜尋牌庫、棄牌堆、托兒所） */
    pileCards?: { label: string; cards: CardInstance[] };
    /** 用於 discard_hand 或 select_hand_basic_unicorn */
    handCardUids?: string[];
    /** 內部處理器標籤 */
    handler: string;
    meta?: Record<string, string>;
}

export interface ActionLogEntry {
    id: string;
    timestamp: number;
    text: string;
    tone?: 'info' | 'magic' | 'neigh' | 'danger' | 'win';
}

export interface ClientPlayerView {
    id: string;
    name: string;
    isAI: boolean;
    isHost: boolean;
    connected: boolean;
    avatarColor: CardColor;
    handCount: number;
    /** 自己、或中了「保母攝影機」的玩家會顯示完整手牌 */
    hand: CardInstance[] | null;
    handRevealed: boolean;
    stable: CardInstance[];
    upgrades: CardInstance[];
    downgrades: CardInstance[];
    effectiveUnicorns: number;
    isPanda: boolean;
}

export interface RecentPlayInfo {
    id: number;
    playerId: string;
    cardId: string;
    targetPlayerId?: string;
    status: 'pending' | 'resolved' | 'neighed';
    neighByPlayerId?: string;
    neighCount: number;
    updatedAt: number;
}

export type CardEffectKind =
    | 'destroy'
    | 'sacrifice'
    | 'bounce'
    | 'steal'
    | 'move'
    | 'swap'
    | 'hand_steal'
    | 'hand_swap'
    | 'shrink_ray';

export interface CardEffectEvent {
    id: number;
    kind: CardEffectKind;
    actorPlayerId: string;
    fromPlayerId?: string;
    toPlayerId?: string;
    toZone?: 'player' | 'hand' | 'discard' | 'nursery';
    cardId?: string;
    secondaryCardId?: string;
    headline: string;
    expiresAt: number;
}

export interface ClientGameView {
    roomCode: string;
    phase: GamePhase;
    settings: RoomSettings;
    turnNumber: number;
    currentPlayerId: string;
    playsRemaining: number;
    playsUsed: number;
    deckCount: number;
    discardCount: number;
    topDiscard: CardInstance | null;
    discard: CardInstance[];
    nurseryCount: number;
    players: ClientPlayerView[];
    neighStack: NeighStackEntry[];
    recentPlay: RecentPlayInfo | null;
    activeEffect: CardEffectEvent | null;
    neighWindowExpiresAt: number | null;
    neighPassedPlayerIds: string[];
    canCurrentUserNeigh: boolean;
    pendingChoice: PendingChoice | null;
    turnExpiresAt: number | null;
    winnerId: string | null;
    logs: ActionLogEntry[];
}

export type ClientMessage =
    | { type: 'join_room'; playerId?: string; name: string }
    | { type: 'update_settings'; settings: RoomSettings }
    | { type: 'add_ai' }
    | { type: 'remove_ai'; playerId: string }
    | { type: 'convert_to_ai'; playerId: string }
    | { type: 'start_game' }
    | { type: 'restart_game' }
    | { type: 'action_draw' }
    | { type: 'action_play'; cardUid: string; targetPlayerId?: string }
    | { type: 'action_pass' }
    | { type: 'neigh_play'; cardUid: string }
    | { type: 'neigh_pass' }
    | { type: 'submit_choice'; choiceId: string; skipped?: boolean; value?: string };

export type ServerMessage =
    | { type: 'welcome'; playerId: string; roomCode: string }
    | { type: 'room_overview'; overview: RoomOverview }
    | { type: 'game_state'; state: ClientGameView }
    | { type: 'sound_event'; sound: 'draw' | 'unicorn' | 'magic' | 'neigh' | 'upgrade' | 'downgrade' | 'win' }
    | { type: 'error'; message: string };