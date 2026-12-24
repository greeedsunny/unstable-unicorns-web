import type { CardType, TurnTimerOption } from './types';

export const WIN_UNICORN_COUNT = 7;
export const MAX_HAND_SIZE = 7;
export const STARTING_HAND_SIZE = 5;
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 5;

/** 嘶鳴最長等待 30 秒，全員略過後保留 1.2 秒出牌展示緩衝 */
export const NEIGH_WINDOW_MS = 30000;
export const NEIGH_MIN_BUFFER_MS = 5000;
export const EFFECT_ANIMATION_MS = 2300;

export const TURN_TIMER_OPTIONS: { value: TurnTimerOption; label: string; desc: string }[] = [
    { value: 0, label: '不限時', desc: '跟朋友輕鬆思考' },
    { value: 60, label: '60 秒', desc: '每回合限時 60 秒' },
];

export const CARD_TYPE_META: Record<
    CardType,
    { label: string; badgeBg: string; border: string; accent: string }
> = {
    baby: {
        label: '獨角獸寶寶',
        badgeBg: 'bg-pink-400/90 text-white',
        border: 'border-pink-300',
        accent: '#f472b6',
    },
    basic: {
        label: '基礎獨角獸',
        badgeBg: 'bg-indigo-400/90 text-white',
        border: 'border-indigo-300',
        accent: '#818cf8',
    },
    magical: {
        label: '魔法獨角獸',
        badgeBg: 'bg-fuchsia-500/90 text-white',
        border: 'border-fuchsia-300',
        accent: '#d946ef',
    },
    magic: {
        label: '魔法卡',
        badgeBg: 'bg-emerald-400/90 text-white',
        border: 'border-emerald-300',
        accent: '#34d399',
    },
    instant: {
        label: '即時卡',
        badgeBg: 'bg-rose-500/90 text-white',
        border: 'border-rose-300',
        accent: '#fb7185',
    },
    upgrade: {
        label: '升級卡',
        badgeBg: 'bg-amber-400/95 text-amber-950',
        border: 'border-amber-300',
        accent: '#fbbf24',
    },
    downgrade: {
        label: '降級卡',
        badgeBg: 'bg-violet-700/95 text-violet-100',
        border: 'border-violet-400',
        accent: '#8b5cf6',
    },
};