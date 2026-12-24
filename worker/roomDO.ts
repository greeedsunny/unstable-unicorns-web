import type {
    DurableObjectState,
    Request as CfRequest,
    WebSocket as CfWebSocket,
} from '@cloudflare/workers-types';
import { MAX_PLAYERS, MIN_PLAYERS } from '../shared/constants';
import type {
    CardColor,
    ClientMessage,
    PlayerSlot,
    RoomOverview,
    RoomSettings,
    ServerMessage,
} from '../shared/types';
import { decideAIAction, decideAIChoice, decideAINeigh } from './engine/aiPlayer';
import {
    addLog,
    areAllEligibleNeighsPassed,
    buildClientView,
    createInitialGameState,
    getCurrentPlayer,
    getNeighRemainingMs,
    handleActionDraw,
    handleActionPass,
    handleActionPlay,
    handleNeighPass,
    handleNeighPlay,
    handleSubmitChoice,
    resolveNeighStack,
    type ServerGameState,
    resumeAfterEffect,
} from './engine/gameEngine';

declare const WebSocketPair: {
    new(): { 0: CfWebSocket; 1: CfWebSocket };
};

const AI_NAMES = ['星月兔 AI', '棉花糖 AI', '小精靈 AI', '布丁貓 AI'];
const AVATAR_COLORS: CardColor[] = ['pink', 'sky', 'mint', 'peach', 'lavender'];

export class GameRoom {
    private roomCode = 'STAR';
    private settings: RoomSettings = { turnTimerSec: 0 };
    private slots: PlayerSlot[] = [];
    private game: ServerGameState | null = null;
    private sockets = new Map<string, CfWebSocket>();

    private neighTimer: ReturnType<typeof setTimeout> | null = null;
    private aiTimer: ReturnType<typeof setTimeout> | null = null;
    private turnTimer: ReturnType<typeof setTimeout> | null = null; private effectTimer: ReturnType<typeof setTimeout> | null = null;

    constructor(private readonly state: DurableObjectState) { }

    async fetch(request: Request): Promise<Response> {
        const url = new URL(request.url);
        const codeParam = url.searchParams.get('code');
        if (codeParam) this.roomCode = codeParam.toUpperCase();

        if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
            return new Response(JSON.stringify(this.getOverview()), {
                headers: { 'content-type': 'application/json' },
            });
        }

        const pair = new WebSocketPair();
        const client = pair[0];
        const server = pair[1];
        server.accept();

        let boundPlayerId: string | null = null;

        server.addEventListener('message', (evt) => {
            try {
                const data = typeof evt.data === 'string' ? evt.data : '';
                const msg = JSON.parse(data) as ClientMessage;

                if (msg.type === 'join_room') {
                    boundPlayerId = this.handleJoin(server, msg.name, msg.playerId);
                    return;
                }
                if (!boundPlayerId) {
                    this.send(server, { type: 'error', message: '請先加入房間' });
                    return;
                }
                this.handleMessage(boundPlayerId, msg);
            } catch {
                this.send(server, { type: 'error', message: '指令格式不正確' });
            }
        });

        server.addEventListener('close', () => {
            if (boundPlayerId) {
                this.handleDisconnect(boundPlayerId, server);
            }
        });

        return new Response(null, {
            status: 101,
            webSocket: client,
        } as unknown as ResponseInit);
    }

    private getOverview(): RoomOverview {
        return {
            roomCode: this.roomCode,
            status: !this.game ? 'waiting' : this.game.phase === 'finished' ? 'finished' : 'playing',
            settings: this.settings,
            players: this.slots,
        };
    }

    private send(ws: CfWebSocket, msg: ServerMessage): void {
        try {
            ws.send(JSON.stringify(msg));
        } catch {
            // 忽略已關閉連線
        }
    }

    private broadcastAll(): void {
        const overview = this.getOverview();
        const sound = this.game?.lastSound ?? null;
        if (this.game) this.game.lastSound = null;

        for (const [playerId, ws] of this.sockets.entries()) {
            this.send(ws, { type: 'room_overview', overview });
            if (this.game) {
                this.send(ws, { type: 'game_state', state: buildClientView(this.game, playerId) });
                if (sound) {
                    this.send(ws, { type: 'sound_event', sound });
                }
            }
        }
    }

    private handleJoin(ws: CfWebSocket, rawName: string, requestedPlayerId?: string): string | null {
        const cleanName = rawName.trim().slice(0, 12) || '星光旅人';

        // 1. 檢查是否為斷線重連回原座位
        if (requestedPlayerId) {
            const existing = this.slots.find((s) => s.id === requestedPlayerId && !s.isAI);
            if (existing) {
                const oldWs = this.sockets.get(existing.id);
                if (oldWs && oldWs !== ws) {
                    try {
                        oldWs.close(1000, 'Reconnected elsewhere');
                    } catch {
                        // ignore
                    }
                }
                existing.connected = true;
                if (this.game) {
                    const gp = this.game.players.find((p) => p.id === existing.id);
                    if (gp) gp.connected = true;
                    addLog(this.game, `🌟 ${existing.name} 重新連回房間！`, 'info');
                }
                this.sockets.set(existing.id, ws);
                this.send(ws, { type: 'welcome', playerId: existing.id, roomCode: this.roomCode });
                this.broadcastAll();
                return existing.id;
            }
        }

        // 2. 遊戲進行中不允許新玩家插隊
        if (this.game && this.game.phase !== 'finished') {
            this.send(ws, { type: 'error', message: '此房間遊戲已開始，無法加入新席次' });
            ws.close(1008, 'Game already started');
            return null;
        }

        if (this.slots.length >= MAX_PLAYERS) {
            this.send(ws, { type: 'error', message: '房間已滿（最多 5 人）' });
            ws.close(1008, 'Room full');
            return null;
        }

        const playerId = `p_${crypto.randomUUID().slice(0, 8)}`;
        const isHost = !this.slots.some((s) => s.isHost && !s.isAI);
        const slot: PlayerSlot = {
            id: playerId,
            name: cleanName,
            isAI: false,
            isHost,
            connected: true,
            avatarColor: AVATAR_COLORS[this.slots.length % AVATAR_COLORS.length],
        };

        this.slots.push(slot);
        this.sockets.set(playerId, ws);
        this.send(ws, { type: 'welcome', playerId, roomCode: this.roomCode });
        this.broadcastAll();
        return playerId;
    }

    private handleDisconnect(playerId: string, ws: CfWebSocket): void {
        if (this.sockets.get(playerId) !== ws) return;
        this.sockets.delete(playerId);

        const slot = this.slots.find((s) => s.id === playerId);
        if (!slot) return;

        if (!this.game) {
            // 大廳中離線：直接移除席次並順延房主
            this.slots = this.slots.filter((s) => s.id !== playerId);
            if (slot.isHost) {
                const nextHuman = this.slots.find((s) => !s.isAI);
                if (nextHuman) nextHuman.isHost = true;
            }
        } else {
            // 對戰中離線：保留座位方便重連，房主也可一鍵轉 AI
            slot.connected = false;
            const gp = this.game.players.find((p) => p.id === playerId);
            if (gp) gp.connected = false;
            addLog(this.game, `📡 ${slot.name} 暫時離線（等待重連，或由房主轉為 AI 接手）`, 'info');
        }

        this.broadcastAll();
    }

    private isHost(playerId: string): boolean {
        return this.slots.some((s) => s.id === playerId && s.isHost);
    }

    private handleMessage(playerId: string, msg: ClientMessage): void {
        const ws = this.sockets.get(playerId);

        switch (msg.type) {
            case 'update_settings': {
                if (!this.isHost(playerId) || this.game) return;
                this.settings = {
                    turnTimerSec: msg.settings.turnTimerSec === 60 ? 60 : 0,
                };
                this.broadcastAll();
                return;
            }

            case 'add_ai': {
                if (!this.isHost(playerId) || this.game) return;
                if (this.slots.length >= MAX_PLAYERS) return;
                const aiCount = this.slots.filter((s) => s.isAI).length;
                this.slots.push({
                    id: `ai_${crypto.randomUUID().slice(0, 6)}`,
                    name: AI_NAMES[aiCount % AI_NAMES.length],
                    isAI: true,
                    isHost: false,
                    connected: true,
                    avatarColor: AVATAR_COLORS[this.slots.length % AVATAR_COLORS.length],
                });
                this.broadcastAll();
                return;
            }

            case 'remove_ai': {
                if (!this.isHost(playerId) || this.game) return;
                this.slots = this.slots.filter((s) => !(s.id === msg.playerId && s.isAI));
                this.broadcastAll();
                return;
            }

            case 'convert_to_ai': {
                if (!this.isHost(playerId)) return;
                const slot = this.slots.find((s) => s.id === msg.playerId && !s.isAI && !s.isHost);
                if (!slot) return;
                slot.isAI = true;
                slot.connected = true;
                if (!slot.name.endsWith(' (AI)')) {
                    slot.name = `${slot.name} (AI)`;
                }
                if (this.game) {
                    const gp = this.game.players.find((p) => p.id === slot.id);
                    if (gp) {
                        gp.isAI = true;
                        gp.connected = true;
                        gp.name = slot.name;
                    }
                    addLog(this.game, `🤖 房主已將 ${slot.name} 交由中階策略電腦接手！`, 'magic');
                }
                this.broadcastAll();
                this.scheduleTimersAndAI();
                return;
            }

            case 'start_game':
            case 'restart_game': {
                if (!this.isHost(playerId)) return;
                if (this.slots.length < MIN_PLAYERS) {
                    if (ws) this.send(ws, { type: 'error', message: '至少需要 2 位玩家（或加入電腦）才能開始' });
                    return;
                }
                this.clearAllTimers();
                if (this.effectTimer) {
                    clearTimeout(this.effectTimer);
                    this.effectTimer = null;
                }
                this.game = createInitialGameState(this.roomCode, this.slots, this.settings);
                this.broadcastAll();
                this.scheduleTimersAndAI();
                return;
            }
        }

        if (!this.game || this.game.phase === 'finished') return;

        let err: string | null = null;
        switch (msg.type) {
            case 'action_draw':
                err = handleActionDraw(this.game, playerId);
                break;
            case 'action_pass':
                err = handleActionPass(this.game, playerId);
                break;
            case 'action_play':
                err = handleActionPlay(this.game, playerId, msg.cardUid, msg.targetPlayerId);
                break;
            case 'neigh_play':
                err = handleNeighPlay(this.game, playerId, msg.cardUid);
                break;
            case 'neigh_pass':
                handleNeighPass(this.game, playerId);
                this.broadcastAll();
                this.scheduleTimersAndAI();
                break;
            case 'submit_choice':
                err = handleSubmitChoice(this.game, playerId, msg.choiceId, msg.skipped, msg.value);
                break;
        }

        if (err && ws) {
            this.send(ws, { type: 'error', message: err });
            return;
        }

        this.broadcastAll();
        this.scheduleTimersAndAI();
    }

    private clearAllTimers(): void {
        if (this.neighTimer) {
            clearTimeout(this.neighTimer);
            this.neighTimer = null;
        }
        if (this.aiTimer) {
            clearTimeout(this.aiTimer);
            this.aiTimer = null;
        }
        if (this.turnTimer) {
            clearTimeout(this.turnTimer);
            this.turnTimer = null;
        }
    }

    private scheduleTimersAndAI(): void {
        this.clearAllTimers();
        if (!this.game || this.game.phase === 'finished') return;

        const game = this.game;
        // 0. 特效動畫鎖：等所有玩家看完飛行／摧毀特效後才推進下一步
        if (game.phase === 'effect_showcase') {
            const remaining = game.activeEffect
                ? Math.max(50, game.activeEffect.expiresAt - Date.now())
                : 50;
            this.effectTimer = setTimeout(() => {
                if (!this.game || this.game.phase !== 'effect_showcase') return;
                resumeAfterEffect(this.game);
                this.broadcastAll();
                this.scheduleTimersAndAI();
            }, remaining);
            return;
        }

        // 1. 嘶鳴倒數視窗（方案 B：最長 4 秒，全員略過保留 1.2 秒展示緩衝）
        if (game.phase === 'neigh_window') {
            const remaining = getNeighRemainingMs(game);
            this.neighTimer = setTimeout(() => {
                if (!this.game || this.game.phase !== 'neigh_window') return;
                resolveNeighStack(this.game);
                this.broadcastAll();
                this.scheduleTimersAndAI();
            }, Math.max(50, remaining));

            // 讓有嘶鳴的 AI 在 0.7–1.2 秒間自然表態
            const top = game.neighStack[game.neighStack.length - 1];
            const pendingAIs = game.players.filter(
                (p) =>
                    p.isAI &&
                    p.id !== top?.playerId &&
                    !game.neighPassedPlayerIds.includes(p.id)
            );

            if (pendingAIs.length > 0 && !areAllEligibleNeighsPassed(game)) {
                this.aiTimer = setTimeout(() => {
                    if (!this.game || this.game.phase !== 'neigh_window') return;
                    for (const ai of pendingAIs) {
                        const decision = decideAINeigh(this.game, ai.id);
                        if (decision.action === 'neigh') {
                            handleNeighPlay(this.game, ai.id, decision.cardUid);
                            break;
                        } else {
                            handleNeighPass(this.game, ai.id);
                        }
                    }
                    this.broadcastAll();
                    this.scheduleTimersAndAI();
                }, 850);
            }
            return;
        }

        // 2. 等待某位玩家選擇目標
        if (game.phase === 'resolving_choice' && game.pendingChoice) {
            const actor = game.players.find((p) => p.id === game.pendingChoice!.playerId);
            if (actor?.isAI) {
                this.aiTimer = setTimeout(() => {
                    if (!this.game || this.game.phase !== 'resolving_choice') return;
                    const decision = decideAIChoice(this.game, actor.id);
                    if (decision) {
                        handleSubmitChoice(
                            this.game,
                            actor.id,
                            decision.choiceId,
                            decision.skipped,
                            decision.value
                        );
                        this.broadcastAll();
                        this.scheduleTimersAndAI();
                    }
                }, 900);
            }
            return;
        }

        // 3. 行動階段：AI 出牌 或 60 秒回合思考倒數
        if (game.phase === 'action') {
            const current = getCurrentPlayer(game);
            if (current.isAI) {
                this.aiTimer = setTimeout(() => {
                    if (!this.game || this.game.phase !== 'action') return;
                    const act = decideAIAction(this.game, current.id);
                    if (act.type === 'play') {
                        handleActionPlay(this.game, current.id, act.cardUid, act.targetPlayerId);
                    } else if (act.type === 'pass') {
                        handleActionPass(this.game, current.id);
                    } else {
                        handleActionDraw(this.game, current.id);
                    }
                    this.broadcastAll();
                    this.scheduleTimersAndAI();
                }, 1050);
                return;
            }

            if (game.turnExpiresAt) {
                const ms = Math.max(100, game.turnExpiresAt - Date.now());
                this.turnTimer = setTimeout(() => {
                    if (!this.game || this.game.phase !== 'action') return;
                    const cur = getCurrentPlayer(this.game);
                    addLog(this.game, `⏰ ${cur.name} 思考超時，自動改為結束本回合行動。`, 'info');
                    if (this.game.playsUsed > 0) {
                        handleActionPass(this.game, cur.id);
                    } else {
                        handleActionDraw(this.game, cur.id);
                    }
                    this.broadcastAll();
                    this.scheduleTimersAndAI();
                }, ms);
            }
        }
    }
}

export type { CfRequest };