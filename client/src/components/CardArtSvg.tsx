import type { CardColor, CardType } from '@shared/types';

interface CardArtSvgProps {
    type: CardType;
    color: CardColor;
}

const COLOR_PALETTE: Record<CardColor, { bg1: string; bg2: string; main: string; mane: string }> = {
    pink: { bg1: '#ffe4f2', bg2: '#f9c8e8', main: '#ffffff', mane: '#f472b6' },
    lavender: { bg1: '#f1e6ff', bg2: '#dcc7ff', main: '#ffffff', mane: '#a78bfa' },
    sky: { bg1: '#e0f4ff', bg2: '#c5e6ff', main: '#ffffff', mane: '#60a5fa' },
    mint: { bg1: '#dffcf0', bg2: '#bbf3dd', main: '#ffffff', mane: '#34d399' },
    peach: { bg1: '#ffece0', bg2: '#ffd4bc', main: '#ffffff', mane: '#fb923c' },
    gold: { bg1: '#fff6d6', bg2: '#fde59a', main: '#ffffff', mane: '#f59e0b' },
    rainbow: { bg1: '#ffe6f7', bg2: '#d9ecff', main: '#ffffff', mane: '#ec4899' },
    midnight: { bg1: '#35225c', bg2: '#563487', main: '#f3e8ff', mane: '#c084fc' },
};

export function CardArtSvg({ type, color }: CardArtSvgProps) {
    const p = COLOR_PALETTE[color];
    const isUnicorn = type === 'baby' || type === 'basic' || type === 'magical';

    return (
        <svg
            viewBox="0 0 160 112"
            className="h-full w-full"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
        >
            <defs>
                <linearGradient id={`bg-${type}-${color}`} x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor={p.bg1} />
                    <stop offset="100%" stopColor={p.bg2} />
                </linearGradient>
            </defs>

            <rect width="160" height="112" rx="12" fill={`url(#bg-${type}-${color})`} />

            {/* 星空點綴 */}
            <circle cx="24" cy="22" r="2.5" fill="#fff" opacity="0.85" />
            <circle cx="136" cy="28" r="2" fill="#fff" opacity="0.9" />
            <circle cx="122" cy="88" r="2.5" fill="#fff" opacity="0.75" />
            <path
                d="M32 76 L34 81 L39 83 L34 85 L32 90 L30 85 L25 83 L30 81 Z"
                fill="#fbbf24"
                opacity="0.85"
            />
            <path
                d="M132 16 L133.5 20 L137.5 21.5 L133.5 23 L132 27 L130.5 23 L126.5 21.5 L130.5 20 Z"
                fill="#fbbf24"
                opacity="0.9"
            />

            {isUnicorn && (
                <g transform="translate(80, 62)">
                    {/* 夢幻光環 */}
                    {type === 'magical' && (
                        <circle cx="0" cy="-4" r="38" fill="none" stroke="#fde047" strokeWidth="2.5" strokeDasharray="5 4" />
                    )}
                    {/* 鬃毛 */}
                    <path
                        d="M-22 -14 C-32 -4, -30 14, -18 22 C-24 12, -20 2, -12 -4 Z"
                        fill={p.mane}
                    />
                    <path
                        d="M-14 -24 C-26 -24, -32 -12, -22 -4 C-18 -10, -12 -14, -6 -16 Z"
                        fill={type === 'magical' ? '#f472b6' : p.mane}
                    />
                    {/* 圓滾滾獨角獸頭與身體 */}
                    <ellipse cx="0" cy="14" rx={type === 'baby' ? 18 : 22} ry={type === 'baby' ? 16 : 19} fill={p.main} />
                    <circle cx="2" cy="-6" r={type === 'baby' ? 17 : 20} fill={p.main} />
                    {/* 可愛耳朵 */}
                    <path d="M-12 -18 L-16 -32 L-3 -23 Z" fill={p.main} />
                    <path d="M-11 -20 L-13 -28 L-6 -23 Z" fill="#fbcfe8" />
                    <path d="M12 -18 L18 -31 L5 -23 Z" fill={p.main} />
                    <path d="M12 -20 L15 -27 L8 -23 Z" fill="#fbcfe8" />
                    {/* 金色獨角 */}
                    <path d="M-3 -24 L2 -44 L8 -24 Z" fill="#fbbf24" stroke="#f59e0b" strokeWidth="1" />
                    {/* 閃亮大眼與腮紅 */}
                    <circle cx="-5" cy="-7" r="3.2" fill="#3b1d5a" />
                    <circle cx="-6" cy="-8.2" r="1.1" fill="#ffffff" />
                    <circle cx="10" cy="-7" r="3.2" fill="#3b1d5a" />
                    <circle cx="9" cy="-8.2" r="1.1" fill="#ffffff" />
                    <ellipse cx="-10" cy="-1" rx="4" ry="2.2" fill="#fda4af" opacity="0.7" />
                    <ellipse cx="14" cy="-1" rx="4" ry="2.2" fill="#fda4af" opacity="0.7" />
                    {/* 微笑 */}
                    <path d="M-1 0 Q2.5 3.5 6 0" fill="none" stroke="#6b21a8" strokeWidth="1.6" strokeLinecap="round" />
                </g>
            )}

            {type === 'magic' && (
                <g transform="translate(80, 56)">
                    <circle cx="0" cy="0" r="30" fill="none" stroke="#10b981" strokeWidth="2.5" strokeDasharray="6 4" />
                    <path
                        d="M0 -24 L6 -6 L24 0 L6 6 L0 24 L-6 6 L-24 0 L-6 -6 Z"
                        fill="#ffffff"
                        stroke="#34d399"
                        strokeWidth="2.5"
                    />
                    <circle cx="0" cy="0" r="6" fill="#fde047" />
                </g>
            )}

            {type === 'instant' && (
                <g transform="translate(80, 56)">
                    <circle cx="0" cy="0" r="32" fill="#fff1f2" stroke="#fb7185" strokeWidth="3.5" />
                    <path d="M-18 -18 L18 18 M18 -18 L-18 18" stroke="#f43f5e" strokeWidth="6" strokeLinecap="round" />
                </g>
            )}

            {type === 'upgrade' && (
                <g transform="translate(80, 56)">
                    <polygon
                        points="0,-30 9,-10 31,-7 15,8 19,29 0,19 -19,29 -15,8 -31,-7 -9,-10"
                        fill="#fde047"
                        stroke="#f59e0b"
                        strokeWidth="2.5"
                        strokeLinejoin="round"
                    />
                    <path d="M0 -12 L0 10 M-8 -3 L0 -12 L8 -3" fill="none" stroke="#b45309" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
                </g>
            )}

            {type === 'downgrade' && (
                <g transform="translate(80, 56)">
                    {/* 烏雲與小閃電 */}
                    <path
                        d="M-24 8 C-34 8, -34 -8, -22 -10 C-20 -24, 2 -26, 10 -14 C24 -16, 32 -2, 22 8 Z"
                        fill="#6d28d9"
                        stroke="#c4b5fd"
                        strokeWidth="2"
                    />
                    <path d="M-2 8 L-8 22 L0 22 L-4 34 L10 17 L2 17 L6 8 Z" fill="#fde047" />
                </g>
            )}
        </svg>
    );
}