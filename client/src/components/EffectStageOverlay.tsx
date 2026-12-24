import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getCardDef } from '@shared/cards/coreDeck';
import type { CardEffectEvent, ClientGameView } from '@shared/types';
import { CardView } from './CardView';

interface EffectStageOverlayProps {
    state: ClientGameView;
    myPlayerId: string;
}

interface Point {
    x: number;
    y: number;
}

interface StageGeometry {
    from: Point;
    to: Point;
    vw: number;
    vh: number;
}

function getZonePoint(zoneId: string | null): Point | null {
    if (!zoneId) return null;
    const el = document.querySelector(`[data-effect-zone="${zoneId}"]`);
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    return {
        x: Math.max(60, Math.min(vw - 60, rect.left + rect.width / 2)),
        y: Math.max(88, Math.min(vh - 88, rect.top + rect.height / 2)),
    };
}

function resolvePoints(effect: CardEffectEvent, myPlayerId: string): StageGeometry {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const center: Point = { x: vw / 2, y: vh / 2 };

    const fromZone = effect.fromPlayerId ? `player-${effect.fromPlayerId}` : null;
    let toZone: string | null = null;
    if (effect.toZone === 'discard') {
        toZone = 'discard';
    } else if (effect.toZone === 'nursery') {
        toZone = 'nursery';
    } else if (effect.toZone === 'hand') {
        toZone =
            effect.toPlayerId === myPlayerId
                ? `hand-${myPlayerId}`
                : effect.toPlayerId
                    ? `player-${effect.toPlayerId}`
                    : null;
    } else if (effect.toPlayerId) {
        toZone = `player-${effect.toPlayerId}`;
    }

    const from = getZonePoint(fromZone) ?? center;
    const to = getZonePoint(toZone) ?? center;
    return { from, to, vw, vh };
}

function MysteryCardBack({ label }: { label: string }) {
    return (
        <div className="flex aspect-[63/88] w-24 flex-col items-center justify-center rounded-2xl border-2 border-amber-200/90 bg-gradient-to-br from-fuchsia-600 via-purple-800 to-indigo-950 p-2 text-center shadow-2xl">
            <span className="text-2xl">🦄</span>
            <span className="mt-1 font-cute text-[11px] font-black text-amber-200">{label}</span>
        </div>
    );
}

const SHARD_VECTORS = [
    { x: -78, y: -64, r: -140 },
    { x: 0, y: -90, r: 95 },
    { x: 82, y: -58, r: 160 },
    { x: 96, y: 12, r: 120 },
    { x: 68, y: 78, r: -110 },
    { x: -12, y: 92, r: 130 },
    { x: -86, y: 66, r: -165 },
    { x: -98, y: -8, r: 85 },
];

export function EffectStageOverlay({ state, myPlayerId }: EffectStageOverlayProps) {
    const effect = state.activeEffect;
    const [geo, setGeo] = useState<StageGeometry | null>(null);
    const primaryCardRef = useRef<HTMLDivElement | null>(null);
    const secondaryCardRef = useRef<HTMLDivElement | null>(null);

    useLayoutEffect(() => {
        if (!effect) {
            setGeo(null);
            return;
        }
        setGeo(resolvePoints(effect, myPlayerId));
    }, [effect?.id, myPlayerId]);

    // 播放真實起終點座標動畫（支援手機與電腦任意捲動位置）
    useEffect(() => {
        if (!effect || !geo) return;
        const animations: Animation[] = [];

        const isDestroyLike = effect.kind === 'destroy' || effect.kind === 'sacrifice';
        const primaryEl = primaryCardRef.current;

        if (primaryEl) {
            if (isDestroyLike) {
                const { x, y } = geo.from;
                const anim = primaryEl.animate(
                    [
                        {
                            transform: `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%) scale(0.85)`,
                            opacity: 0,
                            filter: 'brightness(1)',
                        },
                        {
                            transform: `translate3d(${x}px, ${y - 16}px, 0) translate(-50%, -50%) scale(1.16)`,
                            opacity: 1,
                            offset: 0.22,
                        },
                        {
                            transform: `translate3d(${x - 10}px, ${y - 14}px, 0) translate(-50%, -50%) scale(1.18) rotate(-5deg)`,
                            filter: 'brightness(1.35) saturate(1.4)',
                            offset: 0.36,
                        },
                        {
                            transform: `translate3d(${x + 11}px, ${y - 18}px, 0) translate(-50%, -50%) scale(1.2) rotate(5deg)`,
                            filter: 'brightness(1.6) drop-shadow(0 0 24px rgba(244,63,94,0.95))',
                            offset: 0.48,
                        },
                        {
                            transform: `translate3d(${x - 8}px, ${y - 15}px, 0) translate(-50%, -50%) scale(1.22) rotate(-4deg)`,
                            opacity: 1,
                            filter: 'brightness(2) drop-shadow(0 0 32px rgba(251,113,133,1))',
                            offset: 0.6,
                        },
                        {
                            transform: `translate3d(${x}px, ${y - 6}px, 0) translate(-50%, -50%) scale(0.35) rotate(14deg)`,
                            opacity: 0,
                            filter: 'brightness(0.4) blur(6px)',
                        },
                    ],
                    { duration: 2050, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' }
                );
                animations.push(anim);
            } else if (effect.kind === 'shrink_ray') {
                const { x, y } = geo.to;
                const anim = primaryEl.animate(
                    [
                        {
                            transform: `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%) scale(1.25)`,
                            opacity: 0,
                        },
                        {
                            transform: `translate3d(${x}px, ${y - 10}px, 0) translate(-50%, -50%) scale(1.15)`,
                            opacity: 1,
                            offset: 0.25,
                        },
                        {
                            transform: `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%) scale(0.45) rotate(360deg)`,
                            opacity: 1,
                            offset: 0.72,
                        },
                        {
                            transform: `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%) scale(0.2) rotate(540deg)`,
                            opacity: 0,
                        },
                    ],
                    { duration: 2000, easing: 'ease-in-out', fill: 'forwards' }
                );
                animations.push(anim);
            } else {
                // 飛行移動（偷取、Re-target 轉移、套索歸還、降級施放、退回手牌、互換第 1 張）
                const midX = (geo.from.x + geo.to.x) / 2;
                const midY = Math.min(geo.from.y, geo.to.y) - 56;
                const anim = primaryEl.animate(
                    [
                        {
                            transform: `translate3d(${geo.from.x}px, ${geo.from.y}px, 0) translate(-50%, -50%) scale(0.82)`,
                            opacity: 0,
                        },
                        {
                            transform: `translate3d(${geo.from.x}px, ${geo.from.y - 12}px, 0) translate(-50%, -50%) scale(1.08)`,
                            opacity: 1,
                            offset: 0.16,
                        },
                        {
                            transform: `translate3d(${midX}px, ${Math.max(92, midY)}px, 0) translate(-50%, -50%) scale(1.18) rotate(-4deg)`,
                            opacity: 1,
                            offset: 0.52,
                        },
                        {
                            transform: `translate3d(${geo.to.x}px, ${geo.to.y}px, 0) translate(-50%, -50%) scale(1.04) rotate(0deg)`,
                            opacity: 1,
                            offset: 0.84,
                        },
                        {
                            transform: `translate3d(${geo.to.x}px, ${geo.to.y}px, 0) translate(-50%, -50%) scale(0.9)`,
                            opacity: 0,
                        },
                    ],
                    { duration: 2050, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' }
                );
                animations.push(anim);
            }
        }

        // 互換時的第 2 張牌（反向弧線 B → A）
        const secondaryEl = secondaryCardRef.current;
        if (secondaryEl && (effect.kind === 'swap' || effect.kind === 'hand_swap')) {
            const midX = (geo.from.x + geo.to.x) / 2;
            const midY = Math.max(geo.from.y, geo.to.y) + 52;
            const anim2 = secondaryEl.animate(
                [
                    {
                        transform: `translate3d(${geo.to.x}px, ${geo.to.y}px, 0) translate(-50%, -50%) scale(0.82)`,
                        opacity: 0,
                    },
                    {
                        transform: `translate3d(${geo.to.x}px, ${geo.to.y + 10}px, 0) translate(-50%, -50%) scale(1.08)`,
                        opacity: 1,
                        offset: 0.16,
                    },
                    {
                        transform: `translate3d(${midX}px, ${Math.min(geo.vh - 92, midY)}px, 0) translate(-50%, -50%) scale(1.18) rotate(4deg)`,
                        opacity: 1,
                        offset: 0.52,
                    },
                    {
                        transform: `translate3d(${geo.from.x}px, ${geo.from.y}px, 0) translate(-50%, -50%) scale(1.04) rotate(0deg)`,
                        opacity: 1,
                        offset: 0.84,
                    },
                    {
                        transform: `translate3d(${geo.from.x}px, ${geo.from.y}px, 0) translate(-50%, -50%) scale(0.9)`,
                        opacity: 0,
                    },
                ],
                { duration: 2050, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' }
            );
            animations.push(anim2);
        }

        return () => {
            animations.forEach((a) => a.cancel());
        };
    }, [effect?.id, geo]);

    if (!effect || !geo) return null;

    const isDestroyLike = effect.kind === 'destroy' || effect.kind === 'sacrifice';
    const isFlight = !isDestroyLike && effect.kind !== 'shrink_ray';
    const affectsMe =
        (effect.fromPlayerId === myPlayerId || effect.toPlayerId === myPlayerId) &&
        effect.actorPlayerId !== myPlayerId;

    const primaryDef = effect.cardId ? getCardDef(effect.cardId) : null;
    const secondaryDef = effect.secondaryCardId ? getCardDef(effect.secondaryCardId) : null;

    const ctrlX = (geo.from.x + geo.to.x) / 2;
    const ctrlY = Math.max(76, Math.min(geo.from.y, geo.to.y) - 64);

    return (
        <div className="pointer-events-none fixed inset-0 z-45 overflow-hidden">
            <style>{`
                @keyframes uuEffectShockwave {
                    0% { transform: translate(-50%, -50%) scale(0.2); opacity: 0; }
                    45% { opacity: 0; }
                    55% { transform: translate(-50%, -50%) scale(0.6); opacity: 0.95; }
                    100% { transform: translate(-50%, -50%) scale(2.4); opacity: 0; }
                }
                @keyframes uuEffectCrack {
                    0%, 35% { opacity: 0; transform: translate(-50%, -50%) scale(0.7); }
                    50% { opacity: 1; transform: translate(-50%, -50%) scale(1.1); }
                    75% { opacity: 0.9; }
                    100% { opacity: 0; transform: translate(-50%, -50%) scale(1.4); }
                }
                @keyframes uuEffectShard {
                    0%, 50% { opacity: 0; transform: translate(-50%, -50%) translate3d(0, 0, 0) scale(0.4) rotate(0deg); }
                    58% { opacity: 1; }
                    100% { opacity: 0; transform: translate(-50%, -50%) translate3d(var(--sx), var(--sy), 0) scale(1.1) rotate(var(--sr)); }
                }
                @keyframes uuTargetPulse {
                    0%, 100% { transform: translate(-50%, -50%) scale(0.85); opacity: 0.45; }
                    50% { transform: translate(-50%, -50%) scale(1.25); opacity: 0.95; }
                }
            `}</style>

            {/* 頂部方案 B 技能播報橫幅（若影響自己則亮起高對比紅金警示框） */}
            <div className="fixed top-14 left-1/2 z-50 w-[min(92vw,420px)] -translate-x-1/2">
                <div
                    className={`flex items-center justify-center gap-2 rounded-2xl border px-4 py-2.5 text-center font-cute text-xs font-black shadow-2xl sm:text-sm ${affectsMe
                            ? 'border-rose-300 bg-rose-950/95 text-rose-50 ring-2 ring-rose-400/80 shadow-[0_0_28px_rgba(244,63,94,0.75)]'
                            : isDestroyLike
                                ? 'border-amber-300/80 bg-purple-950/95 text-amber-100 ring-1 ring-rose-400/50'
                                : 'border-pink-300/80 bg-purple-950/95 text-pink-50 ring-1 ring-amber-300/60'
                        }`}
                >
                    <span>{effect.headline}</span>
                </div>
            </div>

            {/* 飛行發光弧線與落點光環 */}
            {isFlight && (
                <svg className="absolute inset-0 h-full w-full">
                    <defs>
                        <linearGradient id="uuFlightGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                            <stop offset="0%" stopColor="#f472b6" stopOpacity="0.85" />
                            <stop offset="100%" stopColor="#fcd34d" stopOpacity="0.95" />
                        </linearGradient>
                    </defs>
                    <path
                        d={`M ${geo.from.x} ${geo.from.y} Q ${ctrlX} ${ctrlY} ${geo.to.x} ${geo.to.y}`}
                        fill="none"
                        stroke="url(#uuFlightGrad)"
                        strokeWidth="3.5"
                        strokeDasharray="8 6"
                        strokeLinecap="round"
                        opacity="0.85"
                    />
                    <circle cx={geo.from.x} cy={geo.from.y} r="7" fill="#f472b6" opacity="0.85" />
                    <circle cx={geo.to.x} cy={geo.to.y} r="9" fill="#fcd34d" opacity="0.95" />
                </svg>
            )}

            {/* 落點脈衝光環 */}
            {isFlight && (
                <div
                    style={{
                        left: geo.to.x,
                        top: geo.to.y,
                        animation: 'uuTargetPulse 0.9s ease-in-out infinite',
                    }}
                    className="absolute h-20 w-20 rounded-full border-2 border-amber-300/85 bg-amber-300/15 shadow-[0_0_24px_rgba(251,191,36,0.75)]"
                />
            )}

            {/* 摧毀／獻祭時的爆裂光波、閃電裂痕與飛散碎片 */}
            {isDestroyLike && (
                <>
                    <div
                        style={{
                            left: geo.from.x,
                            top: geo.from.y - 12,
                            animation: 'uuEffectShockwave 2.05s ease-out forwards',
                        }}
                        className="absolute h-28 w-28 rounded-full border-4 border-rose-400 bg-rose-500/25 shadow-[0_0_36px_rgba(244,63,94,0.95)]"
                    />
                    <svg
                        viewBox="0 0 100 100"
                        style={{
                            left: geo.from.x,
                            top: geo.from.y - 14,
                            animation: 'uuEffectCrack 2.05s ease-out forwards',
                        }}
                        className="absolute z-20 h-32 w-32 drop-shadow-[0_0_12px_rgba(251,113,133,1)]"
                    >
                        <path
                            d="M52 6 L40 34 L58 44 L36 74 L54 94 M20 26 L44 48 L78 30 M24 72 L52 54 L82 76"
                            fill="none"
                            stroke="#fff1f2"
                            strokeWidth="4.5"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                        />
                    </svg>
                    {SHARD_VECTORS.map((v, i) => (
                        <div
                            key={i}
                            style={
                                {
                                    left: geo.from.x,
                                    top: geo.from.y - 12,
                                    '--sx': `${v.x}px`,
                                    '--sy': `${v.y}px`,
                                    '--sr': `${v.r}deg`,
                                    animation: 'uuEffectShard 2.05s ease-out forwards',
                                } as React.CSSProperties
                            }
                            className={`absolute z-20 h-3.5 w-3.5 rounded-sm shadow-lg ${i % 2 === 0
                                    ? 'bg-gradient-to-br from-rose-400 to-amber-300'
                                    : 'bg-gradient-to-br from-fuchsia-400 to-pink-200'
                                }`}
                        />
                    ))}
                </>
            )}

            {/* 主卡片實體（飛行或原地碎裂） */}
            <div
                ref={primaryCardRef}
                className="fixed top-0 left-0 z-10 rounded-2xl shadow-[0_14px_36px_rgba(244,114,182,0.75)] will-change-transform"
            >
                {primaryDef ? (
                    <CardView card={primaryDef} size="sm" disabled />
                ) : (
                    <MysteryCardBack
                        label={
                            effect.kind === 'hand_swap'
                                ? '互換手牌'
                                : effect.kind === 'hand_steal'
                                    ? '偷取手牌'
                                    : '魔法效果'
                        }
                    />
                )}
            </div>

            {/* 互換時的第 2 張牌（反向飛回） */}
            {(effect.kind === 'swap' || effect.kind === 'hand_swap') && (
                <div
                    ref={secondaryCardRef}
                    className="fixed top-0 left-0 z-10 rounded-2xl shadow-[0_14px_36px_rgba(251,191,36,0.75)] will-change-transform"
                >
                    {secondaryDef ? (
                        <CardView card={secondaryDef} size="sm" disabled />
                    ) : (
                        <MysteryCardBack label="互換手牌" />
                    )}
                </div>
            )}
        </div>
    );
}