import { useEffect, useState } from 'react';
import { CARD_TYPE_META } from '@shared/constants';
import type { CardDefinition } from '@shared/types';
import { CardArtSvg } from './CardArtSvg';

interface CardViewProps {
    card: CardDefinition;
    size?: 'xs' | 'sm' | 'md' | 'lg';
    selected?: boolean;
    disabled?: boolean;
    badgeText?: string;
    onClick?: () => void;
}

const FULL_IMAGE_SIZE_CLASSES = {
    xs: 'w-[74px] sm:w-[86px] rounded-xl',
    sm: 'w-28 rounded-2xl',
    md: 'w-36 sm:w-44 rounded-2xl',
    lg: 'w-[216px] sm:w-[244px] rounded-3xl',
};

const FALLBACK_SIZE_CLASSES = {
    xs: 'w-[76px] sm:w-[88px] p-1 rounded-xl',
    sm: 'w-28 p-2 rounded-2xl',
    md: 'w-36 sm:w-44 p-2.5 rounded-2xl',
    lg: 'w-64 sm:w-72 p-4 rounded-3xl',
};

// 優先順序配合實際圖檔分布（.jpg 最多，其次 .png，最後 .webp）
const ART_EXTENSIONS = ['jpg', 'png', 'webp'] as const;
const MAX_CONCURRENT_PROBES = 6;

const resolvedArtCache = new Map<string, string>();
const inFlightArt = new Map<string, Promise<string | null>>();
const artListeners = new Map<string, Set<(src: string) => void>>();

let activeProbes = 0;
const probeQueue: Array<() => void> = [];

function runWithLimit<T>(task: () => Promise<T>): Promise<T> {
    return new Promise((resolve, reject) => {
        const execute = () => {
            activeProbes += 1;
            task()
                .then(resolve, reject)
                .finally(() => {
                    activeProbes -= 1;
                    const next = probeQueue.shift();
                    if (next) next();
                });
        };
        if (activeProbes < MAX_CONCURRENT_PROBES) {
            execute();
        } else {
            probeQueue.push(execute);
        }
    });
}

function testImageUrl(url: string): Promise<boolean> {
    return new Promise((resolve) => {
        const img = new Image();
        let settled = false;
        const timer = window.setTimeout(() => done(false), 12000);

        const done = (ok: boolean) => {
            if (settled) return;
            settled = true;
            window.clearTimeout(timer);
            img.onload = null;
            img.onerror = null;
            resolve(ok);
        };

        img.onload = () => done(img.naturalWidth > 0);
        img.onerror = () => done(false);
        img.src = url;

        if (img.complete && img.naturalWidth > 0) {
            done(true);
        }
    });
}

function resolveCardArt(cardId: string): Promise<string | null> {
    const cached = resolvedArtCache.get(cardId);
    if (cached) return Promise.resolve(cached);

    const existing = inFlightArt.get(cardId);
    if (existing) return existing;

    const promise = runWithLimit(async () => {
        for (const ext of ART_EXTENSIONS) {
            const url = `/cards/${cardId}.${ext}`;
            const ok = await testImageUrl(url);
            if (ok) {
                resolvedArtCache.set(cardId, url);
                const listeners = artListeners.get(cardId);
                if (listeners) {
                    listeners.forEach((cb) => cb(url));
                }
                return url;
            }
        }
        return null;
    }).finally(() => {
        inFlightArt.delete(cardId);
    });

    inFlightArt.set(cardId, promise);
    return promise;
}

export function CardView({
    card,
    size = 'md',
    selected = false,
    disabled = false,
    badgeText,
    onClick,
}: CardViewProps) {
    const meta = CARD_TYPE_META[card.type];
    const [loadedSrc, setLoadedSrc] = useState<string | null>(
        () => resolvedArtCache.get(card.id) ?? null
    );

    useEffect(() => {
        const cached = resolvedArtCache.get(card.id);
        if (cached) {
            setLoadedSrc(cached);
            return;
        }

        setLoadedSrc(null);
        let active = true;

        const onResolved = (src: string) => {
            if (active) setLoadedSrc(src);
        };

        let listeners = artListeners.get(card.id);
        if (!listeners) {
            listeners = new Set();
            artListeners.set(card.id, listeners);
        }
        listeners.add(onResolved);

        resolveCardArt(card.id).then((src) => {
            if (active && src) {
                setLoadedSrc(src);
            }
        });

        return () => {
            active = false;
            const current = artListeners.get(card.id);
            if (current) {
                current.delete(onResolved);
                if (current.size === 0) {
                    artListeners.delete(card.id);
                }
            }
        };
    }, [card.id]);

    // 有對應卡圖時：滿版直式整張卡片模式（標準 63×88 比例）
    if (loadedSrc) {
        // 放大檢視（lg）：在卡圖下方附上清楚的繁體中文名稱與效果說明
        if (size === 'lg') {
            return (
                <div className="flex w-[272px] flex-col items-center gap-3 sm:w-[304px]">
                    <button
                        type="button"
                        disabled={disabled}
                        onClick={onClick}
                        aria-label={`${card.name}：${card.description}`}
                        className={`group relative flex aspect-[63/88] shrink-0 items-center justify-center overflow-hidden border-2 bg-purple-950/40 shadow-lg transition-all duration-200 ${meta.border
                            } ${FULL_IMAGE_SIZE_CLASSES.lg} ${disabled ? 'cursor-default opacity-90' : 'hover:shadow-xl active:scale-[0.98]'
                            }`}
                    >
                        <img
                            src={loadedSrc}
                            alt={card.name}
                            draggable={false}
                            decoding="async"
                            className="h-full w-full object-contain"
                        />
                        {badgeText && (
                            <span
                                className={`pointer-events-none absolute top-2 left-2 rounded-full px-2.5 py-0.5 font-cute text-xs font-bold shadow ${meta.badgeBg}`}
                            >
                                {badgeText}
                            </span>
                        )}
                    </button>

                    <div className="w-full rounded-2xl border border-purple-200/60 bg-white/95 px-3.5 py-2.5 text-left shadow-lg">
                        <div className="flex flex-wrap items-center gap-1.5">
                            <span
                                className={`inline-block rounded-full px-2 py-0.5 font-cute text-[10px] font-bold ${meta.badgeBg}`}
                            >
                                {badgeText || meta.label}
                            </span>
                            {card.unicornValue === 2 && (
                                <span className="rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] font-black text-amber-950">
                                    ×2
                                </span>
                            )}
                            <h3 className="font-cute text-sm font-black text-purple-950 sm:text-base">
                                {card.name}
                            </h3>
                        </div>
                        <p className="mt-1.5 text-xs leading-relaxed text-purple-900/90 sm:text-sm">
                            {card.description}
                        </p>
                    </div>
                </div>
            );
        }

        // 桌面／手牌小中尺寸：維持純滿版卡圖
        return (
            <button
                type="button"
                disabled={disabled}
                onClick={onClick}
                aria-label={`${card.name}：${card.description}`}
                className={`group relative flex aspect-[63/88] shrink-0 items-center justify-center overflow-hidden border-2 bg-purple-950/40 shadow-lg transition-all duration-200 ${meta.border
                    } ${FULL_IMAGE_SIZE_CLASSES[size]} ${disabled
                        ? 'cursor-default opacity-75'
                        : selected
                            ? '-translate-y-2 shadow-pink-400/40 ring-4 ring-pink-300/80'
                            : 'hover:-translate-y-1 hover:shadow-xl active:scale-95'
                    }`}
            >
                <img
                    src={loadedSrc}
                    alt={card.name}
                    draggable={false}
                    decoding="async"
                    className="h-full w-full object-contain"
                />

                {badgeText && (
                    <span
                        className={`pointer-events-none absolute top-1.5 left-1.5 rounded-full font-cute font-bold shadow ${size === 'xs' ? 'px-1.5 py-0 text-[9px]' : 'px-2 py-0.5 text-[10px]'
                            } ${meta.badgeBg}`}
                    >
                        {badgeText}
                    </span>
                )}
            </button>
        );
    }

    // 載入中或尚未放圖時：維持星空向量卡面
    return (
        <button
            type="button"
            disabled={disabled}
            onClick={onClick}
            className={`card-surface group relative flex shrink-0 flex-col border-2 text-left transition-all duration-200 ${meta.border
                } ${FALLBACK_SIZE_CLASSES[size]} ${disabled
                    ? 'cursor-default opacity-65'
                    : selected
                        ? '-translate-y-2 shadow-pink-400/40 ring-4 ring-pink-300/80'
                        : 'hover:-translate-y-1 hover:shadow-xl active:scale-95'
                }`}
        >
            {/* 類別標籤 */}
            <div className={`${size === 'xs' ? 'mb-0.5' : 'mb-1.5'} flex items-center justify-between gap-1`}>
                <span
                    className={`inline-block truncate rounded-full font-cute font-bold tracking-wide ${size === 'xs'
                        ? 'px-1.5 py-0 text-[9px]'
                        : size === 'sm'
                            ? 'px-2 py-0.5 text-[10px]'
                            : size === 'lg'
                                ? 'px-2.5 py-0.5 text-xs'
                                : 'px-2 py-0.5 text-[11px]'
                        } ${meta.badgeBg}`}
                >
                    {badgeText || (size === 'xs' ? meta.label.replace('獨角獸', '') : meta.label)}
                </span>
                {card.unicornValue === 2 && (
                    <span
                        className={`shrink-0 rounded-full bg-amber-400 font-black text-amber-950 ${size === 'xs' ? 'px-1 text-[8px]' : 'px-1.5 py-0.5 text-[10px]'
                            }`}
                    >
                        ×2
                    </span>
                )}
            </div>

            {/* 預設向量插畫區 */}
            <div
                className={`relative w-full overflow-hidden rounded-lg border border-purple-200/70 bg-purple-50 ${size === 'xs'
                    ? 'h-10'
                    : size === 'sm'
                        ? 'h-16'
                        : size === 'lg'
                            ? 'h-40 rounded-xl'
                            : 'h-24 rounded-xl'
                    }`}
            >
                <CardArtSvg type={card.type} color={card.color} />
            </div>

            {/* 名稱 */}
            <h3
                className={`font-cute font-black leading-tight text-purple-950 ${size === 'xs'
                    ? 'mt-1 line-clamp-1 text-[10px]'
                    : size === 'sm'
                        ? 'mt-1.5 line-clamp-1 text-xs'
                        : size === 'lg'
                            ? 'mt-2.5 text-xl'
                            : 'mt-2 line-clamp-1 text-sm'
                    }`}
            >
                {card.name}
            </h3>

            {/* 效果說明 */}
            {size !== 'xs' && (
                <p
                    className={`mt-1 leading-snug text-purple-900/80 ${size === 'sm'
                        ? 'line-clamp-2 text-[10px]'
                        : size === 'lg'
                            ? 'mt-2 text-sm leading-relaxed'
                            : 'line-clamp-3 text-xs'
                        }`}
                >
                    {card.description}
                </p>
            )}
        </button>
    );
}