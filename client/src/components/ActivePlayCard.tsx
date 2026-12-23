import { useEffect, useState } from 'react';
import { ChevronUp, X } from 'lucide-react';
import { getCardDef } from '@shared/cards/coreDeck';
import type { CardDefinition, ClientGameView } from '@shared/types';
import { CardView } from './CardView';

interface ActivePlayCardProps {
    state: ClientGameView;
    myPlayerId: string;
    onInspectCard: (card: CardDefinition) => void;
}

export function ActivePlayCard({
    state,
    myPlayerId,
    onInspectCard,
}: ActivePlayCardProps) {
    const recent = state.recentPlay;
    const [minimized, setMinimized] = useState(false);

    // 每次有新出牌或狀態變動時自動展開；結算 5 秒後自動縮成右下角小膠囊避免遮擋手牌
    useEffect(() => {
        if (!recent) return;
        setMinimized(false);
        if (recent.status === 'pending' || state.phase === 'neigh_window') {
            return;
        }
        const timer = window.setTimeout(() => {
            setMinimized(true);
        }, 5000);
        return () => window.clearTimeout(timer);
    }, [recent?.id, recent?.status, recent?.neighCount, state.phase]);

    if (!recent) return null;

    const cardDef = getCardDef(recent.cardId);
    const actor = state.players.find((p) => p.id === recent.playerId);
    const target = recent.targetPlayerId
        ? state.players.find((p) => p.id === recent.targetPlayerId)
        : null;
    const neighActor = recent.neighByPlayerId
        ? state.players.find((p) => p.id === recent.neighByPlayerId)
        : null;

    const actorName = actor
        ? actor.id === myPlayerId
            ? '你'
            : actor.name
        : '玩家';
    const targetName =
        target && target.id !== recent.playerId
            ? target.id === myPlayerId
                ? '你'
                : target.name
            : null;
    const neighName = neighActor
        ? neighActor.id === myPlayerId
            ? '你'
            : neighActor.name
        : null;

    const isPending = recent.status === 'pending' || state.phase === 'neigh_window';
    const isNeighed = recent.status === 'neighed';

    const statusBadge = isPending
        ? recent.neighCount > 0
            ? {
                text: `嘶鳴交鋒 ×${recent.neighCount}`,
                cls: 'bg-rose-500/85 text-white animate-pulse',
            }
            : {
                text: '正在打出…',
                cls: 'bg-amber-300 text-purple-950 animate-pulse',
            }
        : isNeighed
            ? {
                text: neighName ? `被 ${neighName} 擋下` : '已被嘶鳴擋下',
                cls: 'bg-rose-500/80 text-white',
            }
            : {
                text: '已生效',
                cls: 'bg-emerald-400/90 text-emerald-950',
            };

    if (minimized) {
        return (
            <button
                type="button"
                onClick={() => setMinimized(false)}
                className="fixed right-2.5 bottom-2.5 z-30 flex max-w-[200px] items-center gap-1.5 rounded-full border border-pink-300/50 bg-purple-950/92 px-3 py-1.5 text-[11px] font-bold text-pink-100 shadow-xl transition hover:bg-purple-900 active:scale-95 sm:right-4 sm:bottom-4"
            >
                <ChevronUp className="h-3.5 w-3.5 shrink-0 text-amber-300" />
                <span className="truncate">
                    {actorName}：{cardDef.name}
                </span>
            </button>
        );
    }

    return (
        <div
            className={`fixed right-2.5 bottom-2.5 z-30 flex max-w-[min(86vw,270px)] items-center gap-2.5 rounded-2xl border bg-purple-950/95 p-2 shadow-2xl transition sm:right-4 sm:bottom-4 sm:max-w-[295px] sm:p-2.5 ${isPending
                    ? 'border-amber-300/85 ring-2 ring-amber-300/50 shadow-[0_0_22px_rgba(251,191,36,0.45)]'
                    : isNeighed
                        ? 'border-rose-400/70'
                        : 'border-pink-300/45'
                }`}
        >
            <div className="shrink-0">
                <CardView
                    card={cardDef}
                    size="xs"
                    onClick={() => onInspectCard(cardDef)}
                />
            </div>

            <div className="min-w-0 flex-1 pr-1">
                <div className="flex items-start justify-between gap-1">
                    <span
                        className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-black ${statusBadge.cls}`}
                    >
                        {statusBadge.text}
                    </span>
                    <button
                        type="button"
                        onClick={() => setMinimized(true)}
                        aria-label="收合正在使用的牌"
                        className="rounded-full bg-white/10 p-0.5 text-purple-200 hover:bg-white/25 hover:text-white"
                    >
                        <X className="h-3.5 w-3.5" />
                    </button>
                </div>

                <p className="mt-1 truncate font-cute text-xs font-black text-white sm:text-sm">
                    {cardDef.name}
                </p>
                <p className="mt-0.5 truncate text-[11px] text-purple-200/90">
                    {actorName} 打出
                    {targetName ? ` → ${targetName}` : ''}
                </p>
                <button
                    type="button"
                    onClick={() => onInspectCard(cardDef)}
                    className="mt-1 text-[10px] font-bold text-amber-200 underline decoration-amber-200/50 underline-offset-2 hover:text-amber-100"
                >
                    點卡圖查看效果
                </button>
            </div>
        </div>
    );
}