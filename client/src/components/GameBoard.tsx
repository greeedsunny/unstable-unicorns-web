import { useEffect, useMemo, useState, useLayoutEffect, useRef,} from 'react';
import {
    ArrowUpDown,
    Bot,
    Clock,
    Crown,
    Eye,
    EyeOff,
    Layers,
    LogOut,
    RotateCcw,
    ScrollText,
    Sparkles,
    WifiOff,
    X,
} from 'lucide-react';
import { getCardDef } from '@shared/cards/coreDeck';
import { WIN_UNICORN_COUNT } from '@shared/constants';
import type {
    CardColor,
    CardDefinition,
    CardInstance,
    ClientGameView,
    ClientMessage,
    ClientPlayerView,
} from '@shared/types';
import { soundEngine } from '../audio/soundEngine';
import { ActionLog } from './ActionLog';
import { CardView } from './CardView';
import { ChoiceOverlay } from './ChoiceOverlay';
import { NeighOverlay } from './NeighOverlay';
import { ActivePlayCard } from './ActivePlayCard';
import { EffectStageOverlay } from './EffectStageOverlay';

interface GameBoardProps {
    state: ClientGameView;
    myPlayerId: string;
    sendMessage: (msg: ClientMessage) => void;
    onConvertToAI: (playerId: string) => void;
    onRestart: () => void;
    onLeave: () => void;
}

const AVATAR_BG: Record<CardColor, string> = {
    pink: 'from-pink-300 to-rose-400',
    lavender: 'from-violet-300 to-purple-400',
    sky: 'from-sky-300 to-indigo-400',
    mint: 'from-emerald-300 to-teal-400',
    peach: 'from-orange-200 to-pink-300',
    gold: 'from-amber-200 to-yellow-400',
    rainbow: 'from-pink-300 via-amber-200 to-sky-300',
    midnight: 'from-indigo-400 to-purple-700',
};

const TYPE_SORT_ORDER: Record<CardDefinition['type'], number> = {
    magical: 1,
    basic: 2,
    baby: 3,
    upgrade: 4,
    downgrade: 5,
    magic: 6,
    instant: 7,
};

export function GameBoard({
    state,
    myPlayerId,
    sendMessage,
    onConvertToAI,
    onRestart,
    onLeave,
}: GameBoardProps) {
    const [selectedHandCard, setSelectedHandCard] = useState<CardInstance | null>(null);
    const [hidePlayModal, setHidePlayModal] = useState(false);
    const [targetPlayerId, setTargetPlayerId] = useState<string>(myPlayerId);
    const [zoomCard, setZoomCard] = useState<CardDefinition | null>(null);
    const [inspectOpponentId, setInspectOpponentId] = useState<string | null>(null);
    const [hideInspectModal, setHideInspectModal] = useState(false);
    const [hideWinnerModal, setHideWinnerModal] = useState(false);
    const [showLogDrawer, setShowLogDrawer] = useState(false);
    const [showDiscardModal, setShowDiscardModal] = useState(false);
    const [discardFilter, setDiscardFilter] = useState<'all' | 'unicorn' | 'magic' | 'instant' | 'modifier'>('all');
    const [turnSecLeft, setTurnSecLeft] = useState<number | null>(null);

    // 手牌自由排序狀態（隨時長按抬起左右拖曳，僅影響本機顯示）
    const [handOrder, setHandOrder] = useState<string[]>([]);
    const [draggingUid, setDraggingUid] = useState<string | null>(null);

    const handListRef = useRef<HTMLDivElement | null>(null);
    const handItemRefs = useRef(new Map<string, HTMLDivElement>());
    const handOrderRef = useRef<string[]>([]);
    const suppressClickUntilRef = useRef(0);
    const lastTouchAtRef = useRef(0);
    const lastSwapAtRef = useRef(0);
    const dragRef = useRef<{
        uid: string;
        mode: 'touch' | 'mouse';
        phase: 'pressing' | 'dragging';
        startClientX: number;
        startClientY: number;
        lastClientX: number;
        initialOffsetLeft: number;
        initialScrollLeft: number;
        timerId: number | null;
        rafId: number | null;
    } | null>(null);

    const me = state.players.find((p) => p.id === myPlayerId);
    const opponents = state.players.filter((p) => p.id !== myPlayerId);
    const currentActor = state.players.find((p) => p.id === state.currentPlayerId);
    const isMyTurn = state.phase === 'action' && state.currentPlayerId === myPlayerId;
    const amIHost = Boolean(me?.isHost);
    const inspectedOpponent = opponents.find((o) => o.id === inspectOpponentId) || null;
    const winner = state.winnerId ? state.players.find((p) => p.id === state.winnerId) : null;

    const rawHand = me?.hand ?? [];
    const rawHandKey = rawHand.map((c) => c.uid).join(',');

    // 同步手牌異動：保留原有排序，新抽到的牌接在最右側
    useEffect(() => {
        const currentUids = rawHand.map((c) => c.uid);
        setHandOrder((prev) => {
            const kept = prev.filter((uid) => currentUids.includes(uid));
            const added = currentUids.filter((uid) => !kept.includes(uid));
            return [...kept, ...added];
        });
    }, [rawHandKey]);

    const orderedHand = useMemo(() => {
        const byUid = new Map(rawHand.map((c) => [c.uid, c]));
        const result: CardInstance[] = [];
        for (const uid of handOrder) {
            const card = byUid.get(uid);
            if (card) result.push(card);
        }
        for (const card of rawHand) {
            if (!handOrder.includes(card.uid)) result.push(card);
        }
        return result;
    }, [rawHand, handOrder]);

    handOrderRef.current = orderedHand.map((c) => c.uid);

    const applyDragTransform = (session: NonNullable<typeof dragRef.current>) => {
        const container = handListRef.current;
        const el = handItemRefs.current.get(session.uid);
        if (!container || !el) return null;
        const tx =
            session.lastClientX -
            session.startClientX +
            (container.scrollLeft - session.initialScrollLeft) -
            (el.offsetLeft - session.initialOffsetLeft);
        el.style.transform = `translate3d(${tx}px, -16px, 0) scale(1.06)`;
        return { container, el, tx };
    };

    const updateDragAndSwap = (session: NonNullable<typeof dragRef.current>) => {
        const res = applyDragTransform(session);
        if (!res) return;
        const { container, el, tx } = res;

        const now = Date.now();
        if (now - lastSwapAtRef.current < 55) return;

        const containerRect = container.getBoundingClientRect();
        const visualCenterX =
            containerRect.left + el.offsetLeft - container.scrollLeft + tx + el.offsetWidth / 2;
        const order = handOrderRef.current;
        const idx = order.indexOf(session.uid);
        if (idx === -1) return;

        let targetIdx = -1;
        if (idx > 0) {
            const leftEl = handItemRefs.current.get(order[idx - 1]);
            if (leftEl) {
                const r = leftEl.getBoundingClientRect();
                if (visualCenterX < r.left + r.width * 0.5) {
                    targetIdx = idx - 1;
                }
            }
        }
        if (targetIdx === -1 && idx < order.length - 1) {
            const rightEl = handItemRefs.current.get(order[idx + 1]);
            if (rightEl) {
                const r = rightEl.getBoundingClientRect();
                if (visualCenterX > r.left + r.width * 0.5) {
                    targetIdx = idx + 1;
                }
            }
        }

        if (targetIdx !== -1) {
            lastSwapAtRef.current = now;
            soundEngine.play('click');
            const swapTo = targetIdx;
            setHandOrder((prev) => {
                const base = prev.length > 0 ? [...prev] : [...handOrderRef.current];
                const from = base.indexOf(session.uid);
                if (from === -1 || swapTo < 0 || swapTo >= base.length || from === swapTo) {
                    return base;
                }
                const [moved] = base.splice(from, 1);
                base.splice(swapTo, 0, moved);
                return base;
            });
        }
    };

    const finishHandDrag = () => {
        const session = dragRef.current;
        if (!session) return;
        if (session.timerId !== null) window.clearTimeout(session.timerId);
        if (session.rafId !== null) window.cancelAnimationFrame(session.rafId);

        const el = handItemRefs.current.get(session.uid);
        if (el) el.style.transform = '';

        if (session.phase === 'dragging') {
            suppressClickUntilRef.current = Date.now() + 380;
            setDraggingUid(null);
        }
        dragRef.current = null;
    };

    const activateHandDrag = (session: NonNullable<typeof dragRef.current>) => {
        if (dragRef.current !== session || session.phase !== 'pressing') return;
        const container = handListRef.current;
        const el = handItemRefs.current.get(session.uid);
        if (!container || !el) {
            finishHandDrag();
            return;
        }

        session.phase = 'dragging';
        session.timerId = null;
        session.startClientX = session.lastClientX;
        session.initialOffsetLeft = el.offsetLeft;
        session.initialScrollLeft = container.scrollLeft;
        suppressClickUntilRef.current = Date.now() + 600;

        soundEngine.play('click');
        if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
            navigator.vibrate(18);
        }
        setDraggingUid(session.uid);
        applyDragTransform(session);

        // 拖到最左／最右邊緣時自動平滑捲動手牌列
        const stepAutoScroll = () => {
            if (dragRef.current !== session || session.phase !== 'dragging') return;
            const box = handListRef.current;
            if (box) {
                const rect = box.getBoundingClientRect();
                const edge = 42;
                if (session.lastClientX < rect.left + edge && box.scrollLeft > 0) {
                    box.scrollLeft -= 7;
                    updateDragAndSwap(session);
                } else if (
                    session.lastClientX > rect.right - edge &&
                    box.scrollLeft < box.scrollWidth - box.clientWidth
                ) {
                    box.scrollLeft += 7;
                    updateDragAndSwap(session);
                }
            }
            session.rafId = window.requestAnimationFrame(stepAutoScroll);
        };
        session.rafId = window.requestAnimationFrame(stepAutoScroll);
    };

    // 換位重繪當下立即同步位移，避免卡片閃跳
    useLayoutEffect(() => {
        const session = dragRef.current;
        if (session && session.phase === 'dragging') {
            applyDragTransform(session);
        }
    }, [handOrder, draggingUid]);

    // 若拖曳中的牌被場上效果移出手牌，自動結束拖曳
    useEffect(() => {
        const session = dragRef.current;
        if (session && !rawHand.some((c) => c.uid === session.uid)) {
            finishHandDrag();
        }
    }, [rawHandKey]);

    // 綁定全域非 passive touchmove 與 mousemove，確保手機端拖曳時鎖住捲動
    useEffect(() => {
        const onTouchMove = (e: TouchEvent) => {
            const session = dragRef.current;
            if (!session || session.mode !== 'touch') return;
            const touch = e.touches[0];
            if (!touch) return;

            if (session.phase === 'pressing') {
                const dx = Math.abs(touch.clientX - session.startClientX);
                const dy = Math.abs(touch.clientY - session.startClientY);
                if (dx > 8 || dy > 8) {
                    finishHandDrag();
                } else {
                    session.lastClientX = touch.clientX;
                }
                return;
            }

            e.preventDefault();
            session.lastClientX = touch.clientX;
            updateDragAndSwap(session);
        };

        const onTouchEnd = () => {
            if (dragRef.current?.mode === 'touch') {
                finishHandDrag();
            }
        };

        const onMouseMove = (e: MouseEvent) => {
            const session = dragRef.current;
            if (!session || session.mode !== 'mouse') return;

            if (session.phase === 'pressing') {
                const dx = Math.abs(e.clientX - session.startClientX);
                const dy = Math.abs(e.clientY - session.startClientY);
                if (dx > 8 || dy > 8) {
                    finishHandDrag();
                } else {
                    session.lastClientX = e.clientX;
                }
                return;
            }

            e.preventDefault();
            session.lastClientX = e.clientX;
            updateDragAndSwap(session);
        };

        const onMouseUp = () => {
            if (dragRef.current?.mode === 'mouse') {
                finishHandDrag();
            }
        };

        window.addEventListener('touchmove', onTouchMove, { passive: false });
        window.addEventListener('touchend', onTouchEnd);
        window.addEventListener('touchcancel', onTouchEnd);
        window.addEventListener('mousemove', onMouseMove);
        window.addEventListener('mouseup', onMouseUp);

        return () => {
            window.removeEventListener('touchmove', onTouchMove);
            window.removeEventListener('touchend', onTouchEnd);
            window.removeEventListener('touchcancel', onTouchEnd);
            window.removeEventListener('mousemove', onMouseMove);
            window.removeEventListener('mouseup', onMouseUp);
            finishHandDrag();
        };
    }, []);

    useEffect(() => {
        if (!state.turnExpiresAt || state.phase !== 'action') {
            setTurnSecLeft(null);
            return;
        }
        const update = () => {
            const secs = Math.max(0, Math.ceil((state.turnExpiresAt! - Date.now()) / 1000));
            setTurnSecLeft(secs);
        };
        update();
        const id = window.setInterval(update, 250);
        return () => window.clearInterval(id);
    }, [state.turnExpiresAt, state.phase]);

    // 換回合或進入其他階段時關閉尚未打出的手牌彈窗
    useEffect(() => {
        if (!isMyTurn) {
            setSelectedHandCard(null);
            setHidePlayModal(false);
        }
    }, [isMyTurn]);

    useEffect(() => {
        if (state.phase === 'finished') {
            setHideWinnerModal(false);
        }
    }, [state.phase, state.winnerId]);

    if (!me) return null;

    const startHandTouch = (e: React.TouchEvent, uid: string) => {
        if (e.touches.length !== 1 || orderedHand.length < 2) return;
        lastTouchAtRef.current = Date.now();
        finishHandDrag();
        const touch = e.touches[0];
        const session: NonNullable<typeof dragRef.current> = {
            uid,
            mode: 'touch',
            phase: 'pressing',
            startClientX: touch.clientX,
            startClientY: touch.clientY,
            lastClientX: touch.clientX,
            initialOffsetLeft: 0,
            initialScrollLeft: 0,
            timerId: null,
            rafId: null,
        };
        dragRef.current = session;
        session.timerId = window.setTimeout(() => activateHandDrag(session), 240);
    };

    const startHandMouse = (e: React.MouseEvent, uid: string) => {
        if (e.button !== 0 || orderedHand.length < 2) return;
        if (Date.now() - lastTouchAtRef.current < 600) return;
        finishHandDrag();
        const session: NonNullable<typeof dragRef.current> = {
            uid,
            mode: 'mouse',
            phase: 'pressing',
            startClientX: e.clientX,
            startClientY: e.clientY,
            lastClientX: e.clientX,
            initialOffsetLeft: 0,
            initialScrollLeft: 0,
            timerId: null,
            rafId: null,
        };
        dragRef.current = session;
        session.timerId = window.setTimeout(() => activateHandDrag(session), 220);
    };

    const sortHandByType = () => {
        soundEngine.play('click');
        const sorted = [...orderedHand].sort((a, b) => {
            const defA = getCardDef(a.cardId);
            const defB = getCardDef(b.cardId);
            const diff = TYPE_SORT_ORDER[defA.type] - TYPE_SORT_ORDER[defB.type];
            return diff !== 0 ? diff : defA.name.localeCompare(defB.name, 'zh-Hant');
        });
        setHandOrder(sorted.map((c) => c.uid));
    };

    const openHandCard = (inst: CardInstance) => {
        if (Date.now() < suppressClickUntilRef.current) return;
        const def = getCardDef(inst.cardId);
        soundEngine.play('click');
        if (!isMyTurn) {
            setZoomCard(def);
            return;
        }
        if (def.type === 'downgrade' && opponents.length > 0) {
            const leader = [...opponents].sort((a, b) => b.effectiveUnicorns - a.effectiveUnicorns)[0];
            setTargetPlayerId(leader.id);
        } else {
            setTargetPlayerId(myPlayerId);
        }
        setSelectedHandCard(inst);
        setHidePlayModal(false);
    };

    const handleConfirmPlay = () => {
        if (!selectedHandCard) return;
        soundEngine.play('magic');
        sendMessage({
            type: 'action_play',
            cardUid: selectedHandCard.uid,
            targetPlayerId,
        });
        setSelectedHandCard(null);
        setHidePlayModal(false);
    };

    const selectedDef = selectedHandCard ? getCardDef(selectedHandCard.cardId) : null;
    const needsTargetChoice =
        selectedDef && (selectedDef.type === 'upgrade' || selectedDef.type === 'downgrade');

    const renderPlayerHeader = (player: ClientPlayerView, compact = false) => {
        const isTurn = state.currentPlayerId === player.id && state.phase !== 'finished';
        return (
            <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex min-w-0 items-center gap-2">
                    <div
                        className={`flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br text-purple-950 shadow ${AVATAR_BG[player.avatarColor]
                            } ${compact ? 'h-7 w-7' : 'h-8 w-8'} ${isTurn ? 'ring-2 ring-amber-200 shadow-[0_0_12px_rgba(251,191,36,0.8)]' : ''}`}
                    >
                        {player.isAI ? (
                            <Bot className="h-4 w-4" />
                        ) : player.isHost ? (
                            <Crown className="h-4 w-4" />
                        ) : (
                            <span className="font-cute text-xs font-black">{player.name.slice(0, 1)}</span>
                        )}
                    </div>
                    <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                            <span className="truncate font-cute text-xs font-black text-white sm:text-sm">
                                {player.name}
                            </span>
                            {isTurn && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-amber-300 px-1.5 py-0.5 text-[9px] font-black text-purple-950 shadow-[0_0_10px_rgba(251,191,36,0.9)]">
                                    <span className="relative flex h-1.5 w-1.5">
                                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-rose-500 opacity-80" />
                                        <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-rose-600" />
                                    </span>
                                    回合中
                                </span>
                            )}
                            {!player.connected && !player.isAI && (
                                <span className="inline-flex items-center gap-0.5 rounded-full bg-rose-500/80 px-1.5 py-0.5 text-[9px] font-bold text-white">
                                    <WifiOff className="h-2.5 w-2.5" />
                                    離線
                                </span>
                            )}
                        </div>
                        <div className="flex items-center gap-2 text-[10px] text-purple-200/90 sm:text-[11px]">
                            <span className={player.isPanda ? 'text-amber-200' : 'font-bold text-pink-200'}>
                                {player.isPanda
                                    ? `🐼 熊貓化（${player.stable.length}隻）`
                                    : `🦄 ${player.effectiveUnicorns} / ${WIN_UNICORN_COUNT}`}
                            </span>
                            <span>手牌 {player.handCount}</span>
                        </div>
                    </div>
                </div>

                {/* 房主可一鍵把離線玩家轉為 AI */}
                <div className="flex items-center gap-1">
                    {amIHost && !player.connected && !player.isAI && !player.isHost && (
                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                soundEngine.play('click');
                                onConvertToAI(player.id);
                            }}
                            className="rounded-lg bg-amber-300 px-2 py-1 text-[10px] font-black text-purple-950 shadow hover:bg-amber-200"
                        >
                            轉為 AI
                        </button>
                    )}
                    {player.handRevealed && player.hand && (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-sky-400/30 px-1.5 py-0.5 text-[9px] font-bold text-sky-100">
                            <Eye className="h-2.5 w-2.5" />
                            公開手牌
                        </span>
                    )}
                </div>
            </div>
        );
    };

    const renderModifierCards = (player: ClientPlayerView, size: 'xs' | 'sm') => {
        if (player.upgrades.length === 0 && player.downgrades.length === 0) return null;
        return (
            <>
                {player.stable.length > 0 && (
                    <div className="my-1 w-px shrink-0 bg-white/20" aria-hidden="true" />
                )}
                {player.upgrades.map((c) => {
                    const def = getCardDef(c.cardId);
                    return (
                        <CardView
                            key={c.uid}
                            card={def}
                            size={size}
                            badgeText="★ 升級"
                            onClick={() => {
                                soundEngine.play('click');
                                setZoomCard(def);
                            }}
                        />
                    );
                })}
                {player.downgrades.map((c) => {
                    const def = getCardDef(c.cardId);
                    return (
                        <CardView
                            key={c.uid}
                            card={def}
                            size={size}
                            badgeText="⚡ 降級"
                            onClick={() => {
                                soundEngine.play('click');
                                setZoomCard(def);
                            }}
                        />
                    );
                })}
            </>
        );
    };

    const waitingForOtherChoice =
        state.phase === 'resolving_choice' &&
        state.pendingChoice &&
        state.pendingChoice.playerId !== myPlayerId;

    const waitingActorName = waitingForOtherChoice
        ? state.players.find((p) => p.id === state.pendingChoice!.playerId)?.name
        : null;

    const isMyActiveTurn = state.currentPlayerId === myPlayerId && state.phase !== 'finished';

    return (
        <div className="relative z-10 flex h-full min-h-screen flex-col px-2 pt-2 pb-16 sm:px-4 sm:pt-3 sm:pb-4">
            {/* 頂部資訊列（右側預留空間給固定音效開關） */}
            <header className="glass-panel mb-2 flex items-center justify-between gap-1.5 rounded-2xl px-2.5 py-1.5 pr-24 sm:px-3 sm:py-2 sm:pr-28">
                <div className="flex min-w-0 items-center gap-1.5 sm:gap-3">
                    <span className="font-cute text-xs font-black tracking-wider text-amber-200 sm:text-base sm:tracking-widest">
                        {state.roomCode}
                    </span>
                    <span className="rounded-full bg-white/15 px-2 py-0.5 text-[10px] font-bold text-purple-100 sm:text-xs">
                        R{state.turnNumber}
                    </span>
                    <span className="rounded-full bg-pink-400/25 px-2 py-0.5 text-[10px] font-bold text-pink-100 sm:px-2.5 sm:text-xs">
                        🦄 {me.isPanda ? '熊貓化' : `${me.effectiveUnicorns}/${WIN_UNICORN_COUNT}`}
                    </span>
                </div>

                <div className="flex items-center gap-1.5">
                    <button
                        type="button"
                        onClick={() => {
                            soundEngine.play('click');
                            setShowLogDrawer((v) => !v);
                        }}
                        className={`flex items-center gap-1 rounded-xl border px-2 py-1 text-[11px] font-bold transition sm:px-2.5 sm:py-1.5 ${showLogDrawer
                                ? 'border-amber-300/80 bg-amber-300/25 text-amber-100 shadow-[0_0_12px_rgba(251,191,36,0.35)]'
                                : 'border-white/20 bg-white/10 text-pink-100 hover:bg-white/20'
                            }`}
                    >
                        <ScrollText className="h-3.5 w-3.5 text-amber-300" />
                        日誌
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            soundEngine.play('click');
                            onLeave();
                        }}
                        className="flex items-center gap-1 rounded-xl border border-white/20 bg-white/10 px-2 py-1 text-[11px] font-bold text-purple-100 hover:bg-white/20 sm:px-2.5 sm:py-1.5"
                    >
                        <LogOut className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">離開</span>
                    </button>
                </div>
            </header>

            {/* 主對戰區 */}
            <div className="flex min-h-0 flex-1 gap-3">
                <main className="flex min-w-0 flex-1 flex-col gap-2">
                    {/* 對手區 — 直向與橫向皆直接攤開馬廄＋升級／降級整張卡圖，不重複顯示 */}
                    <div
                        className={`grid grid-cols-1 gap-2 sm:grid-cols-2 ${opponents.length >= 3 ? 'xl:grid-cols-3' : 'lg:grid-cols-2'
                            }`}
                    >
                        {opponents.map((opp) => {
                            const isOppTurn =
                                state.currentPlayerId === opp.id && state.phase !== 'finished';
                            const isEffectTarget =
                                state.activeEffect?.fromPlayerId === opp.id ||
                                state.activeEffect?.toPlayerId === opp.id;
                            const hasAnyCards =
                                opp.stable.length > 0 ||
                                opp.upgrades.length > 0 ||
                                opp.downgrades.length > 0;
                            return (
                                <section
                                    key={opp.id}
                                    data-effect-zone={`player-${opp.id}`}
                                    className={`glass-panel rounded-2xl border p-2 transition-all duration-300 sm:p-2.5 ${isEffectTarget
                                            ? 'border-rose-300 ring-2 ring-rose-400 shadow-[0_0_28px_rgba(244,63,94,0.8)]'
                                            : isOppTurn
                                                ? 'border-amber-200/90 ring-2 ring-amber-300 shadow-[0_0_26px_rgba(251,191,36,0.65),inset_0_0_16px_rgba(251,191,36,0.18)]'
                                                : 'border-white/15'
                                        }`}
                                >
                                    <div className="flex items-start justify-between gap-2">
                                        <div className="min-w-0 flex-1">{renderPlayerHeader(opp, true)}</div>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                soundEngine.play('click');
                                                setInspectOpponentId(opp.id);
                                                setHideInspectModal(false);
                                            }}
                                            className="shrink-0 rounded-lg border border-white/15 bg-white/10 px-2 py-0.5 text-[10px] font-bold text-purple-100 hover:bg-white/20"
                                        >
                                            詳情
                                        </button>
                                    </div>
                                    <div className="mt-1.5 flex items-stretch gap-1.5 overflow-x-auto pb-1">
                                        {!hasAnyCards ? (
                                            <span className="py-2 text-xs text-purple-200/60">
                                                馬廄目前是空的
                                            </span>
                                        ) : (
                                            <>
                                                {opp.stable.map((c) => {
                                                    const def = getCardDef(c.cardId);
                                                    return (
                                                        <CardView
                                                            key={c.uid}
                                                            card={def}
                                                            size="xs"
                                                            onClick={() => {
                                                                soundEngine.play('click');
                                                                setZoomCard(def);
                                                            }}
                                                        />
                                                    );
                                                })}
                                                {renderModifierCards(opp, 'xs')}
                                            </>
                                        )}
                                    </div>
                                    {opp.handRevealed && opp.hand && opp.hand.length > 0 && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                soundEngine.play('click');
                                                setInspectOpponentId(opp.id);
                                                setHideInspectModal(false);
                                            }}
                                            className="mt-1 rounded-lg bg-sky-400/20 px-2 py-0.5 text-[10px] font-bold text-sky-100 hover:bg-sky-400/35"
                                        >
                                            查看公開的 {opp.hand.length} 張手牌
                                        </button>
                                    )}
                                </section>
                            );
                        })}
                    </div>

                    {/* 中央星空牌庫與回合提示舞台（直向自動上下分層對齊） */}
                    <section className="glass-panel flex flex-col gap-2 rounded-2xl px-3 py-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-3.5 sm:py-2.5">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold text-purple-100 sm:gap-2 sm:text-xs">
                            <div className="inline-flex items-center gap-1 rounded-xl bg-indigo-500/30 px-2 py-1 sm:gap-1.5 sm:px-2.5 sm:py-1.5">
                                <Layers className="h-3.5 w-3.5 text-amber-200 sm:h-4 sm:w-4" />
                                牌庫 {state.deckCount}
                            </div>
                            <div
                                data-effect-zone="nursery"
                                className="inline-flex items-center gap-1 rounded-xl bg-pink-500/25 px-2 py-1 sm:gap-1.5 sm:px-2.5 sm:py-1.5"
                            >
                                🍼 托兒所 {state.nurseryCount}
                            </div>
                            <button
                                type="button"
                                data-effect-zone="discard"
                                disabled={state.discardCount === 0}
                                onClick={() => {
                                    soundEngine.play('click');
                                    setShowDiscardModal(true);
                                }}
                                className="inline-flex items-center gap-1 rounded-xl bg-purple-900/45 px-2 py-1 hover:bg-purple-800/55 disabled:opacity-60 sm:gap-1.5 sm:px-2.5 sm:py-1.5"
                            >
                                棄牌堆 {state.discardCount}
                                {state.topDiscard && (
                                    <span className="max-w-[78px] truncate text-pink-200 sm:max-w-[96px]">
                                        （{getCardDef(state.topDiscard.cardId).name}）
                                    </span>
                                )}
                            </button>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-1.5 sm:justify-end sm:gap-2">
                            {turnSecLeft !== null && (
                                <div
                                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-cute text-xs font-black ${turnSecLeft <= 10
                                            ? 'animate-pulse bg-rose-500/80 text-white'
                                            : 'bg-white/15 text-amber-200'
                                        }`}
                                >
                                    <Clock className="h-3.5 w-3.5" />
                                    {turnSecLeft}s
                                </div>
                            )}

                            <div
                                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-cute text-[11px] font-black sm:px-3 sm:text-xs ${isMyTurn
                                        ? 'bg-gradient-to-r from-pink-400 to-amber-300 text-purple-950 shadow-[0_0_14px_rgba(251,191,36,0.5)]'
                                        : 'bg-white/15 text-purple-100'
                                    }`}
                            >
                                <Sparkles className="h-3.5 w-3.5 shrink-0" />
                                <span>
                                    {state.phase === 'effect_showcase'
                                        ? '✨ 技能效果發動中…'
                                        : waitingForOtherChoice
                                            ? `等待 ${waitingActorName} 做出選擇…`
                                            : isMyTurn
                                                ? state.playsUsed > 0
                                                    ? `雙倍跳繩：可再出 ${state.playsRemaining} 張牌`
                                                    : '輪到你！請選 1 張牌打出，或改為多抽 1 張'
                                                : `等待 ${currentActor?.name || '玩家'} 行動中…`}
                                </span>
                            </div>
                        </div>
                    </section>

                    {/* 自己的馬廄（含升級／降級整張卡圖與回合發光框） */}
                    <section
                        data-effect-zone={`player-${me.id}`}
                        className={`glass-panel rounded-2xl border p-2.5 transition-all duration-300 sm:p-3 ${state.activeEffect?.fromPlayerId === me.id ||
                                state.activeEffect?.toPlayerId === me.id
                                ? 'border-rose-300 ring-2 ring-rose-400 shadow-[0_0_30px_rgba(244,63,94,0.85)]'
                                : isMyActiveTurn
                                    ? 'border-pink-200/90 ring-2 ring-pink-300 shadow-[0_0_28px_rgba(244,114,182,0.7),inset_0_0_18px_rgba(251,191,36,0.2)]'
                                    : 'border-white/15'
                            }`}
                    >
                        {renderPlayerHeader(me)}
                        <div className="mt-2 flex items-stretch gap-2 overflow-x-auto pb-1">
                            {me.stable.length === 0 &&
                                me.upgrades.length === 0 &&
                                me.downgrades.length === 0 ? (
                                <div className="py-4 text-xs text-purple-200/70">
                                    你的馬廄目前空蕩蕩的
                                </div>
                            ) : (
                                <>
                                    {me.stable.map((c) => {
                                        const def = getCardDef(c.cardId);
                                        return (
                                            <CardView
                                                key={c.uid}
                                                card={def}
                                                size="sm"
                                                onClick={() => {
                                                    soundEngine.play('click');
                                                    setZoomCard(def);
                                                }}
                                            />
                                        );
                                    })}
                                    {renderModifierCards(me, 'sm')}
                                </>
                            )}
                        </div>
                    </section>

                    {/* 自己的手牌與長按拖曳排序／行動按鈕 */}
                    <section data-effect-zone={`hand-${myPlayerId}`} className="glass-panel rounded-3xl p-3">
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                                <span className="font-cute text-xs font-bold text-pink-100 sm:text-sm">
                                    我的手牌（{me.handCount} 張・長按拖曳排序）
                                </span>
                                {draggingUid && (
                                    <span className="rounded-full bg-amber-300 px-2 py-0.5 text-[10px] font-black text-purple-950 shadow">
                                        左右拖曳換位中
                                    </span>
                                )}
                                {orderedHand.length >= 2 && !draggingUid && (
                                    <button
                                        type="button"
                                        onClick={sortHandByType}
                                        className="inline-flex items-center gap-1 rounded-xl border border-pink-200/40 bg-pink-400/20 px-2.5 py-1 text-[11px] font-bold text-pink-100 transition hover:bg-pink-400/35"
                                    >
                                        <ArrowUpDown className="h-3 w-3" />
                                        依類別排序
                                    </button>
                                )}
                            </div>

                            {isMyTurn && (
                                <div className="flex gap-2">
                                    {state.playsUsed === 0 ? (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                soundEngine.play('draw');
                                                sendMessage({ type: 'action_draw' });
                                            }}
                                            className="rounded-xl border border-amber-200/50 bg-amber-300/20 px-3 py-1.5 font-cute text-xs font-black text-amber-100 transition hover:bg-amber-300/35 active:scale-95"
                                        >
                                            改為抽 1 張牌
                                        </button>
                                    ) : (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                soundEngine.play('click');
                                                sendMessage({ type: 'action_pass' });
                                            }}
                                            className="rounded-xl border border-pink-200/40 bg-white/15 px-3 py-1.5 font-cute text-xs font-bold text-pink-100 hover:bg-white/25"
                                        >
                                            結束出牌階段
                                        </button>
                                    )}
                                </div>
                            )}
                        </div>

                        <div
                            ref={handListRef}
                            className="relative -mt-4 flex gap-2.5 overflow-x-auto px-1.5 pt-6 pb-2"
                        >
                            {orderedHand.length === 0 ? (
                                <p className="py-6 text-xs text-purple-200/70">目前沒有手牌</p>
                            ) : (
                                orderedHand.map((inst) => {
                                    const def = getCardDef(inst.cardId);
                                    const isDragging = draggingUid === inst.uid;
                                    return (
                                        <div
                                            key={inst.uid}
                                            ref={(node) => {
                                                if (node) {
                                                    handItemRefs.current.set(inst.uid, node);
                                                } else {
                                                    handItemRefs.current.delete(inst.uid);
                                                }
                                            }}
                                            onTouchStart={(e) => startHandTouch(e, inst.uid)}
                                            onMouseDown={(e) => startHandMouse(e, inst.uid)}
                                            onContextMenu={(e) => e.preventDefault()}
                                            style={{
                                                WebkitTouchCallout: 'none',
                                                WebkitUserSelect: 'none',
                                            }}
                                            className={`relative flex shrink-0 select-none flex-col items-center rounded-2xl ${isDragging
                                                    ? 'z-30 cursor-grabbing ring-4 ring-amber-300/90 shadow-[0_18px_36px_rgba(251,191,36,0.55)] will-change-transform'
                                                    : 'cursor-grab transition-transform duration-150'
                                                }`}
                                        >
                                            <CardView
                                                card={def}
                                                size="md"
                                                selected={selectedHandCard?.uid === inst.uid}
                                                onClick={() => openHandCard(inst)}
                                            />
                                        </div>
                                    );
                                })
                            )}
                        </div>
                    </section>
                </main>
            </div>

            {/* 手牌放大確認打出彈窗（含顯示／隱藏看桌面） */}
            {selectedHandCard &&
                selectedDef &&
                (hidePlayModal ? (
                    <div className="fixed top-14 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-full border border-pink-300/60 bg-purple-950/92 px-3.5 py-2 shadow-2xl backdrop-blur-md">
                        <span className="max-w-[160px] truncate text-xs font-bold text-pink-100">
                            已選「{selectedDef.name}」
                        </span>
                        <button
                            type="button"
                            onClick={() => {
                                soundEngine.play('click');
                                setHidePlayModal(false);
                            }}
                            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-gradient-to-r from-pink-400 to-amber-300 px-3 py-1 font-cute text-xs font-black text-purple-950"
                        >
                            <Eye className="h-3.5 w-3.5" />
                            回到出牌
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setSelectedHandCard(null);
                                setHidePlayModal(false);
                            }}
                            className="rounded-full bg-white/15 p-1 text-purple-100 hover:bg-white/25"
                        >
                            <X className="h-3.5 w-3.5" />
                        </button>
                    </div>
                ) : (
                    <div
                        onClick={() => {
                            setSelectedHandCard(null);
                            setHidePlayModal(false);
                        }}
                        className="fixed inset-0 z-40 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
                    >
                        <div
                            onClick={(e) => e.stopPropagation()}
                            className="glass-panel relative flex w-full max-w-sm flex-col items-center rounded-3xl p-5 pt-11"
                        >
                            <button
                                type="button"
                                onClick={() => {
                                    soundEngine.play('click');
                                    setHidePlayModal(true);
                                }}
                                className="absolute top-3.5 right-3.5 inline-flex items-center gap-1 rounded-full border border-white/25 bg-white/15 px-2.5 py-1 text-[11px] font-bold text-purple-100 hover:bg-white/25"
                            >
                                <EyeOff className="h-3.5 w-3.5" />
                                看桌面
                            </button>

                            <CardView card={selectedDef} size="lg" />

                            {needsTargetChoice && (
                                <div className="mt-4 w-full">
                                    <p className="mb-1.5 text-center text-xs font-bold text-pink-100">
                                        選擇要放置的目標馬廄：
                                    </p>
                                    <div className="flex flex-wrap justify-center gap-1.5">
                                        {state.players.map((p) => {
                                            const active = targetPlayerId === p.id;
                                            return (
                                                <button
                                                    key={p.id}
                                                    type="button"
                                                    onClick={() => {
                                                        soundEngine.play('click');
                                                        setTargetPlayerId(p.id);
                                                    }}
                                                    className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${active
                                                            ? 'bg-gradient-to-r from-pink-400 to-fuchsia-400 text-white shadow'
                                                            : 'bg-white/15 text-purple-100 hover:bg-white/25'
                                                        }`}
                                                >
                                                    {p.id === myPlayerId ? '自己' : p.name}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}

                            <div className="mt-4 flex w-full gap-2">
                                {selectedDef.type === 'instant' ? (
                                    <div className="w-full rounded-2xl bg-white/10 py-2.5 text-center text-xs font-bold text-rose-200">
                                        即時卡僅能在他人出牌的倒數視窗中使用
                                    </div>
                                ) : (
                                    <button
                                        type="button"
                                        onClick={handleConfirmPlay}
                                        className="flex-1 rounded-2xl bg-gradient-to-r from-pink-400 via-fuchsia-400 to-amber-300 py-3 font-cute text-base font-black text-purple-950 shadow-lg transition hover:brightness-105 active:scale-95"
                                    >
                                        打出這張牌！
                                    </button>
                                )}
                                <button
                                    type="button"
                                    onClick={() => {
                                        setSelectedHandCard(null);
                                        setHidePlayModal(false);
                                    }}
                                    className="rounded-2xl border border-white/25 bg-white/10 px-4 py-3 text-sm font-bold text-purple-100 hover:bg-white/20"
                                >
                                    取消
                                </button>
                            </div>
                        </div>
                    </div>
                ))}

            {/* 查看對手完整馬廄（含顯示／隱藏看桌面） */}
            {inspectedOpponent &&
                (hideInspectModal ? (
                    <div className="fixed top-14 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-full border border-indigo-300/60 bg-purple-950/92 px-3.5 py-2 shadow-2xl backdrop-blur-md">
                        <span className="text-xs font-bold text-purple-100">
                            {inspectedOpponent.name} 的馬廄
                        </span>
                        <button
                            type="button"
                            onClick={() => {
                                soundEngine.play('click');
                                setHideInspectModal(false);
                            }}
                            className="inline-flex items-center gap-1 rounded-full bg-indigo-400 px-3 py-1 font-cute text-xs font-black text-white"
                        >
                            <Eye className="h-3.5 w-3.5" />
                            顯示
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setInspectOpponentId(null);
                                setHideInspectModal(false);
                            }}
                            className="rounded-full bg-white/15 p-1 text-purple-100 hover:bg-white/25"
                        >
                            <X className="h-3.5 w-3.5" />
                        </button>
                    </div>
                ) : (
                    <div
                        onClick={() => {
                            setInspectOpponentId(null);
                            setHideInspectModal(false);
                        }}
                        className="fixed inset-0 z-40 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
                    >
                        <div
                            onClick={(e) => e.stopPropagation()}
                            className="glass-panel flex max-h-[85vh] w-full max-w-xl flex-col rounded-3xl p-5"
                        >
                            <div className="mb-3 flex items-center justify-between gap-2 border-b border-white/15 pb-2.5">
                                <div className="min-w-0 flex-1">{renderPlayerHeader(inspectedOpponent)}</div>
                                <button
                                    type="button"
                                    onClick={() => {
                                        soundEngine.play('click');
                                        setHideInspectModal(true);
                                    }}
                                    className="inline-flex shrink-0 items-center gap-1 rounded-full border border-white/25 bg-white/15 px-2.5 py-1 text-[11px] font-bold text-purple-100 hover:bg-white/25"
                                >
                                    <EyeOff className="h-3.5 w-3.5" />
                                    看桌面
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setInspectOpponentId(null);
                                        setHideInspectModal(false);
                                    }}
                                    className="rounded-full bg-white/15 p-1.5 text-white hover:bg-white/25"
                                >
                                    <X className="h-4 w-4" />
                                </button>
                            </div>

                            <div className="space-y-4 overflow-y-auto py-1">
                                <div>
                                    <p className="mb-2 font-cute text-xs font-bold text-pink-200">
                                        馬廄獨角獸（{inspectedOpponent.stable.length}）
                                    </p>
                                    <div className="flex flex-wrap gap-2">
                                        {inspectedOpponent.stable.map((c) => {
                                            const def = getCardDef(c.cardId);
                                            return (
                                                <CardView
                                                    key={c.uid}
                                                    card={def}
                                                    size="sm"
                                                    onClick={() => setZoomCard(def)}
                                                />
                                            );
                                        })}
                                    </div>
                                </div>

                                {(inspectedOpponent.upgrades.length > 0 ||
                                    inspectedOpponent.downgrades.length > 0) && (
                                        <div>
                                            <p className="mb-2 font-cute text-xs font-bold text-amber-200">升級與降級卡</p>
                                            <div className="flex flex-wrap gap-2">
                                                {[...inspectedOpponent.upgrades, ...inspectedOpponent.downgrades].map((c) => {
                                                    const def = getCardDef(c.cardId);
                                                    return (
                                                        <CardView
                                                            key={c.uid}
                                                            card={def}
                                                            size="sm"
                                                            onClick={() => setZoomCard(def)}
                                                        />
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    )}

                                {inspectedOpponent.handRevealed && inspectedOpponent.hand && (
                                    <div>
                                        <p className="mb-2 font-cute text-xs font-bold text-sky-200">
                                            保母攝影機・公開手牌（{inspectedOpponent.hand.length}）
                                        </p>
                                        <div className="flex flex-wrap gap-2">
                                            {inspectedOpponent.hand.map((c) => {
                                                const def = getCardDef(c.cardId);
                                                return (
                                                    <CardView
                                                        key={c.uid}
                                                        card={def}
                                                        size="sm"
                                                        onClick={() => setZoomCard(def)}
                                                    />
                                                );
                                            })}
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                ))}

            {/* 純檢視卡片放大彈窗 */}
            {zoomCard && (
                <div
                    onClick={() => setZoomCard(null)}
                    className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/70 p-6 backdrop-blur-sm"
                >
                    <div onClick={(e) => e.stopPropagation()} className="relative">
                        <CardView card={zoomCard} size="lg" />
                    </div>
                    <button
                        type="button"
                        onClick={() => setZoomCard(null)}
                        className="mt-3 rounded-full border border-white/25 bg-white/15 px-4 py-1.5 text-xs font-bold text-purple-100 hover:bg-white/25"
                    >
                        關閉預覽
                    </button>
                </div>
            )}

            {/* 手機日誌抽屜 */}
            {showLogDrawer && (
                <ActionLog logs={state.logs} mode="drawer" onClose={() => setShowLogDrawer(false)} />
            )}

            {/* 右下角：目前正在打出／最近使用的牌 */}
            <ActivePlayCard
                state={state}
                myPlayerId={myPlayerId}
                onInspectCard={(def) => {
                    soundEngine.play('click');
                    setZoomCard(def);
                }}
            />

            {/* 棄牌堆瀏覽彈窗 */}
            {showDiscardModal && !zoomCard && (() => {
                const reversedDiscard = [...state.discard].reverse();
                const matchesFilter = (
                    cardId: string,
                    filter: 'all' | 'unicorn' | 'magic' | 'instant' | 'modifier'
                ) => {
                    if (filter === 'all') return true;
                    const t = getCardDef(cardId).type;
                    if (filter === 'unicorn') return t === 'baby' || t === 'basic' || t === 'magical';
                    if (filter === 'magic') return t === 'magic';
                    if (filter === 'instant') return t === 'instant';
                    return t === 'upgrade' || t === 'downgrade';
                };

                const filterTabs: Array<{
                    key: 'all' | 'unicorn' | 'magic' | 'instant' | 'modifier';
                    label: string;
                }> = [
                        { key: 'all', label: '全部' },
                        { key: 'unicorn', label: '獨角獸' },
                        { key: 'magic', label: '魔法' },
                        { key: 'instant', label: '即時卡' },
                        { key: 'modifier', label: '升級／降級' },
                    ];

                const filteredCards = reversedDiscard.filter((inst) =>
                    matchesFilter(inst.cardId, discardFilter)
                );

                const closeDiscardModal = () => {
                    setShowDiscardModal(false);
                    setDiscardFilter('all');
                };

                return (
                    <div
                        onClick={closeDiscardModal}
                        className="fixed inset-0 z-40 flex items-center justify-center bg-black/65 p-3 backdrop-blur-sm"
                    >
                        <div
                            onClick={(e) => e.stopPropagation()}
                            className="glass-panel flex max-h-[82vh] w-full max-w-3xl flex-col rounded-3xl p-4"
                        >
                            <div className="mb-2.5 flex items-center justify-between gap-2 border-b border-white/15 pb-2.5">
                                <div>
                                    <h3 className="font-cute text-base font-black text-pink-100">
                                        棄牌堆（共 {state.discardCount} 張）
                                    </h3>
                                    <p className="text-[11px] text-purple-200/75">
                                        最新棄掉的牌在最前面，點擊任意卡片可放大查看效果
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => {
                                        soundEngine.play('click');
                                        closeDiscardModal();
                                    }}
                                    className="shrink-0 rounded-full border border-white/25 bg-white/15 px-3.5 py-1 text-xs font-bold text-white hover:bg-white/25"
                                >
                                    關閉
                                </button>
                            </div>

                            {/* 分類篩選列 */}
                            <div className="mb-3 flex flex-wrap gap-1.5">
                                {filterTabs.map((tab) => {
                                    const count =
                                        tab.key === 'all'
                                            ? reversedDiscard.length
                                            : reversedDiscard.filter((inst) =>
                                                matchesFilter(inst.cardId, tab.key)
                                            ).length;
                                    const active = discardFilter === tab.key;
                                    return (
                                        <button
                                            key={tab.key}
                                            type="button"
                                            onClick={() => {
                                                soundEngine.play('click');
                                                setDiscardFilter(tab.key);
                                            }}
                                            className={`rounded-full border px-3 py-1 text-xs font-bold transition ${active
                                                    ? 'border-amber-200 bg-gradient-to-r from-pink-400 to-amber-300 text-purple-950 shadow'
                                                    : 'border-white/20 bg-white/10 text-purple-100 hover:bg-white/20'
                                                }`}
                                        >
                                            {tab.label}（{count}）
                                        </button>
                                    );
                                })}
                            </div>

                            <div className="flex-1 overflow-y-auto pr-1">
                                {filteredCards.length === 0 ? (
                                    <p className="py-10 text-center text-xs text-purple-200/60">
                                        {state.discard.length === 0
                                            ? '棄牌堆目前是空的'
                                            : '此分類目前沒有棄牌'}
                                    </p>
                                ) : (
                                    <div className="flex flex-wrap justify-center gap-2.5 pb-2 pt-1.5">
                                        {filteredCards.map((inst) => {
                                            const def = getCardDef(inst.cardId);
                                            const isLatest = state.topDiscard?.uid === inst.uid;
                                            return (
                                                <div key={inst.uid} className="relative">
                                                    {isLatest && (
                                                        <span className="pointer-events-none absolute -top-1.5 -right-1.5 z-10 rounded-full bg-amber-300 px-1.5 py-0.5 text-[10px] font-black text-purple-950 shadow">
                                                            最新
                                                        </span>
                                                    )}
                                                    <CardView
                                                        card={def}
                                                        size="sm"
                                                        onClick={() => {
                                                            soundEngine.play('click');
                                                            setZoomCard(def);
                                                        }}
                                                    />
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                );
            })()}

            {/* 30 秒嘶鳴倒數彈窗 */}
            <NeighOverlay
                state={state}
                myPlayerId={myPlayerId}
                onNeighPlay={(cardUid) => sendMessage({ type: 'neigh_play', cardUid })}
                onNeighPass={() => sendMessage({ type: 'neigh_pass' })}
            />

            {/* 互動目標選擇彈窗 */}
            <ChoiceOverlay
                state={state}
                myPlayerId={myPlayerId}
                orderedHand={orderedHand}
                onSubmitChoice={(choiceId, skipped, value) =>
                    sendMessage({ type: 'submit_choice', choiceId, skipped, value })
                }
            />

            {/* 勝利結算畫面（含顯示／隱藏看最終桌面） */}
            {state.phase === 'finished' &&
                winner &&
                (hideWinnerModal ? (
                    <div className="fixed top-14 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full border border-amber-300/70 bg-purple-950/92 px-3.5 py-2 shadow-2xl backdrop-blur-md">
                        <span className="text-xs font-bold text-amber-200">👑 冠軍：{winner.name}</span>
                        <button
                            type="button"
                            onClick={() => {
                                soundEngine.play('click');
                                setHideWinnerModal(false);
                            }}
                            className="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-pink-400 to-amber-300 px-3 py-1 font-cute text-xs font-black text-purple-950"
                        >
                            <Eye className="h-3.5 w-3.5" />
                            顯示結算
                        </button>
                    </div>
                ) : (
                    <div className="fixed inset-0 z-50 flex items-center justify-center bg-purple-950/80 p-4 backdrop-blur-md">
                        <div className="glass-panel relative flex w-full max-w-md flex-col items-center rounded-3xl p-6 text-center">
                            <button
                                type="button"
                                onClick={() => {
                                    soundEngine.play('click');
                                    setHideWinnerModal(true);
                                }}
                                className="absolute top-4 right-4 inline-flex items-center gap-1 rounded-full border border-white/25 bg-white/15 px-2.5 py-1 text-[11px] font-bold text-purple-100 hover:bg-white/25"
                            >
                                <EyeOff className="h-3.5 w-3.5" />
                                看桌面
                            </button>

                            <Crown className="mb-2 h-12 w-12 text-amber-300 drop-shadow" />
                            <p className="text-xs font-bold tracking-widest text-pink-200">星空馬廄冠軍</p>
                            <h2 className="mt-1 font-cute text-3xl font-black text-white">{winner.name}</h2>
                            <p className="mt-1 text-sm text-amber-200">
                                成功集滿 {winner.effectiveUnicorns} 隻獨角獸！
                            </p>

                            <div className="mt-4 w-full space-y-1.5 rounded-2xl bg-white/10 p-3 text-left text-xs">
                                {[...state.players]
                                    .sort((a, b) => b.effectiveUnicorns - a.effectiveUnicorns)
                                    .map((p, idx) => (
                                        <div key={p.id} className="flex items-center justify-between px-1 py-1">
                                            <span className="font-bold text-white">
                                                {idx + 1}. {p.name}
                                            </span>
                                            <span className="text-pink-200">
                                                {p.isPanda ? '熊貓化（0）' : `${p.effectiveUnicorns} 隻`}
                                            </span>
                                        </div>
                                    ))}
                            </div>

                            <div className="mt-5 flex w-full gap-2">
                                {amIHost ? (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            soundEngine.play('unicorn');
                                            onRestart();
                                        }}
                                        className="flex flex-1 items-center justify-center gap-1.5 rounded-2xl bg-gradient-to-r from-pink-400 via-fuchsia-400 to-amber-300 py-3 font-cute text-sm font-black text-purple-950 shadow-lg hover:brightness-105"
                                    >
                                        <RotateCcw className="h-4 w-4" />
                                        再來一局
                                    </button>
                                ) : (
                                    <div className="flex-1 rounded-2xl bg-white/10 py-3 text-xs font-bold text-purple-100">
                                        等待房主決定是否重開…
                                    </div>
                                )}
                                <button
                                    type="button"
                                    onClick={onLeave}
                                    className="rounded-2xl border border-white/25 bg-white/10 px-4 py-3 text-sm font-bold text-purple-100 hover:bg-white/20"
                                >
                                    返回大廳
                                </button>
                            </div>
                        </div>
                    </div>
                ))}
        </div>
    );
}