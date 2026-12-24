import { useEffect, useState } from 'react';
import { Eye, EyeOff, ShieldAlert, Sparkles, Zap } from 'lucide-react';
import { getCardDef } from '@shared/cards/coreDeck';
import { NEIGH_MIN_BUFFER_MS, NEIGH_WINDOW_MS } from '@shared/constants';
import type { CardInstance, ClientGameView } from '@shared/types';
import { soundEngine } from '../audio/soundEngine';
import { CardView } from './CardView';

interface NeighOverlayProps {
    state: ClientGameView;
    myPlayerId: string;
    onNeighPlay: (cardUid: string) => void;
    onNeighPass: () => void;
}

export function NeighOverlay({
    state,
    myPlayerId,
    onNeighPlay,
    onNeighPass,
}: NeighOverlayProps) {
    const [remainingMs, setRemainingMs] = useState(NEIGH_WINDOW_MS);
    const [barMaxMs, setBarMaxMs] = useState(NEIGH_WINDOW_MS);
    const [hidden, setHidden] = useState(false);

    const firstCardUid = state.neighStack[0]?.card.uid ?? null;

    // 只有「新出牌」或「有人打出新嘶鳴」時才自動展開；AI 略過縮短倒數時不會打斷「看桌面」
    useEffect(() => {
        setHidden(false);
    }, [firstCardUid, state.neighStack.length]);

    useEffect(() => {
        const expires = state.neighWindowExpiresAt;
        if (!expires) return;

        const initialLeft = Math.max(0, expires - Date.now());
        setBarMaxMs(initialLeft > NEIGH_MIN_BUFFER_MS + 500 ? NEIGH_WINDOW_MS : NEIGH_MIN_BUFFER_MS);

        const tick = () => {
            setRemainingMs(Math.max(0, expires - Date.now()));
        };
        tick();
        const id = window.setInterval(tick, 50);
        return () => window.clearInterval(id);
    }, [state.neighWindowExpiresAt]);

    if (state.phase !== 'neigh_window' || state.neighStack.length === 0) {
        return null;
    }

    const original = state.neighStack[0];
    const origCaster = state.players.find((p) => p.id === original.playerId);
    const origTarget = original.targetPlayerId
        ? state.players.find((p) => p.id === original.targetPlayerId)
        : null;
    const origDef = getCardDef(original.card.cardId);

    const neighEntries = state.neighStack.slice(1);
    const willResolve = state.neighStack.length % 2 === 1;
    const pct = Math.min(100, (remainingMs / Math.max(1, barMaxMs)) * 100);

    const myPlayer = state.players.find((p) => p.id === myPlayerId);
    const myInstantGroups = Array.from(
        (myPlayer?.hand || [])
            .filter((c) => getCardDef(c.cardId).type === 'instant')
            .reduce((map, card) => {
                const existing = map.get(card.cardId);
                if (existing) {
                    existing.count += 1;
                } else {
                    map.set(card.cardId, { card, count: 1 });
                }
                return map;
            }, new Map<string, { card: CardInstance; count: number }>())
            .values()
    ).sort(
        (a, b) =>
            Number(a.card.cardId === 'instant_super_neigh') -
            Number(b.card.cardId === 'instant_super_neigh')
    );
    const hasPassed = state.neighPassedPlayerIds.includes(myPlayerId);

    // 隱藏狀態：縮成頂部浮動膠囊，可直接查看與操作桌面
    if (hidden) {
        return (
            <div className="fixed top-14 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-full border border-pink-300/60 bg-purple-950/92 px-3.5 py-2 shadow-2xl backdrop-blur-md">
                <span className="max-w-[170px] truncate text-xs font-bold text-pink-100 sm:max-w-xs">
                    「{origDef.name}」倒數 {(remainingMs / 1000).toFixed(1)}s
                </span>
                <button
                    type="button"
                    onClick={() => {
                        soundEngine.play('click');
                        setHidden(false);
                    }}
                    className="inline-flex shrink-0 items-center gap-1 rounded-full bg-gradient-to-r from-pink-400 to-amber-300 px-3 py-1 font-cute text-xs font-black text-purple-950 shadow hover:brightness-105"
                >
                    <Eye className="h-3.5 w-3.5" />
                    顯示出牌視窗
                </button>
            </div>
        );
    }

    return (
        <div
            onClick={() => {
                soundEngine.play('click');
                setHidden(true);
            }}
            className="fixed inset-0 z-40 flex items-center justify-center bg-purple-950/65 p-4 backdrop-blur-sm"
        >
            <div
                onClick={(e) => e.stopPropagation()}
                className="glass-panel relative flex w-full max-w-md flex-col items-center rounded-3xl p-5 text-center shadow-2xl"
            >
                {/* 右上角隱藏按鈕 */}
                <button
                    type="button"
                    onClick={() => {
                        soundEngine.play('click');
                        setHidden(true);
                    }}
                    className="absolute top-3.5 right-3.5 inline-flex items-center gap-1 rounded-full border border-white/25 bg-white/15 px-2.5 py-1 text-[11px] font-bold text-purple-100 transition hover:bg-white/25"
                >
                    <EyeOff className="h-3.5 w-3.5" />
                    看桌面
                </button>

                {/* 狀態標題 */}
                <div
                    className={`mt-5 mb-2 inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-cute text-xs font-black sm:mt-0 ${willResolve
                            ? 'bg-emerald-400/25 text-emerald-100 ring-1 ring-emerald-300/50'
                            : 'bg-rose-500/30 text-rose-100 ring-1 ring-rose-300/60'
                        }`}
                >
                    {willResolve ? (
                        <Sparkles className="h-3.5 w-3.5" />
                    ) : (
                        <ShieldAlert className="h-3.5 w-3.5" />
                    )}
                    {willResolve ? '目前狀態：魔法將要生效' : '目前狀態：將被「嘶鳴」阻擋！'}
                </div>

                <p className="text-sm text-purple-100">
                    <span className="font-bold text-amber-200">{origCaster?.name}</span> 打出了
                    <span className="font-cute font-black text-white">「{origDef.name}」</span>
                    {origTarget && origTarget.id !== original.playerId && (
                        <>
                            {' '}→ 目標：<span className="font-bold text-pink-200">{origTarget.name}</span>
                        </>
                    )}
                </p>

                {/* 被討論的卡片 */}
                <div className="my-3.5">
                    <CardView card={origDef} size="md" disabled />
                </div>
                <div className="mb-3 w-full rounded-2xl border border-purple-200/30 bg-white/10 px-3 py-2 text-left text-xs leading-relaxed text-purple-50">
                    <span className="font-bold text-amber-200">中文效果：</span>
                    {origDef.description}
                </div>

                {/* 嘶鳴連鎖堆疊列表 */}
                {neighEntries.length > 0 && (
                    <div className="mb-3 flex w-full flex-col gap-1">
                        {neighEntries.map((entry, idx) => {
                            const p = state.players.find((x) => x.id === entry.playerId);
                            const d = getCardDef(entry.card.cardId);
                            return (
                                <div
                                    key={`${entry.card.uid}-${idx}`}
                                    className="flex items-center justify-center gap-1.5 rounded-xl bg-rose-500/25 px-3 py-1 text-xs font-bold text-rose-100"
                                >
                                    <Zap className="h-3.5 w-3.5 text-amber-300" />
                                    {p?.name} 打出「{d.name}」
                                </div>
                            );
                        })}
                    </div>
                )}

                {/* 倒數星軌條（至少 5 秒展示，可嘶鳴時最長 30 秒） */}
                <div className="w-full overflow-hidden rounded-full bg-white/15 p-0.5">
                    <div
                        style={{ width: `${pct}%` }}
                        className="h-2.5 rounded-full bg-gradient-to-r from-pink-400 via-amber-300 to-indigo-300 transition-[width] duration-75"
                    />
                </div>
                <p className="mt-1 text-[11px] text-purple-200/80">
                    剩餘 {(remainingMs / 1000).toFixed(1)} 秒
                </p>

                {/* 可反制時的操作按鈕（同種嘶鳴合併為一顆） */}
                {state.canCurrentUserNeigh && myInstantGroups.length > 0 ? (
                    <div className="mt-4 flex w-full flex-col gap-2">
                        <div className="flex flex-wrap justify-center gap-2">
                            {myInstantGroups.map(({ card: inst, count }) => {
                                const def = getCardDef(inst.cardId);
                                const isSuper = def.id === 'instant_super_neigh';
                                return (
                                    <button
                                        key={def.id}
                                        type="button"
                                        onClick={() => {
                                            soundEngine.play('neigh');
                                            onNeighPlay(inst.uid);
                                        }}
                                        className={`flex-1 rounded-2xl px-4 py-2.5 font-cute text-sm font-black shadow-lg transition hover:brightness-110 active:scale-95 ${isSuper
                                                ? 'bg-gradient-to-r from-amber-300 via-pink-400 to-rose-500 text-white'
                                                : 'bg-gradient-to-r from-rose-500 to-pink-500 text-white'
                                            }`}
                                    >
                                        🚫 {def.name}
                                        {count > 1 ? ` ×${count}` : ''}
                                    </button>
                                );
                            })}
                        </div>
                        <button
                            type="button"
                            onClick={() => {
                                soundEngine.play('click');
                                onNeighPass();
                            }}
                            className="w-full rounded-2xl border border-white/25 bg-white/10 py-2 text-xs font-bold text-purple-100 hover:bg-white/20"
                        >
                            略過（不阻擋）
                        </button>
                    </div>
                ) : (
                    <p className="mt-3 text-xs text-purple-200/85">
                        {hasPassed ? '已略過，展示卡片效果中…' : '展示卡片效果中，等待結算…'}
                    </p>
                )}
            </div>
        </div>
    );
}