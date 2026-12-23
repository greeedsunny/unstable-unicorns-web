import { useEffect, useState } from 'react';
import {
    Bot,
    Check,
    Clock,
    Copy,
    Crown,
    Link2,
    Plus,
    Sparkles,
    Trash2,
    Users,
    X,
} from 'lucide-react';
import { MAX_PLAYERS, MIN_PLAYERS, TURN_TIMER_OPTIONS } from '@shared/constants';
import type { CardDefinition, RoomOverview, RoomSettings } from '@shared/types';
import { soundEngine, type SoundEffect } from '../audio/soundEngine';
import type { ConnectionStatus } from '../hooks/useGameSocket';
import { CardView } from './CardView';

interface LobbyProps {
    status: ConnectionStatus;
    myPlayerId: string | null;
    overview: RoomOverview | null;
    onConnectRoom: (roomCode: string, name: string) => void;
    onLeaveRoom: () => void;
    onUpdateSettings: (settings: RoomSettings) => void;
    onAddAI: () => void;
    onRemoveAI: (playerId: string) => void;
    onStartGame: () => void;
}

const PREVIEW_CARDS: (CardDefinition & { sound: SoundEffect })[] = [
    {
        id: 'baby_pink',
        name: '粉紅獨角獸寶寶',
        type: 'baby',
        color: 'pink',
        description: '若是此卡被獻祭、摧毀或退回手牌，一律改為放回托兒所。',
        copies: 1,
        sound: 'unicorn',
    },
    {
        id: 'basic_lavender',
        name: '紫羅蘭基礎獨角獸',
        type: 'basic',
        color: 'lavender',
        description: '純真無邪的星空夥伴，沒有特殊效果，但一樣算 1 隻勝利獨角獸！',
        copies: 3,
        sound: 'unicorn',
    },
    {
        id: 'magical_kittencorn',
        name: '魔法貓咪角獸',
        type: 'magical',
        color: 'rainbow',
        description: '只要這張牌待在你的馬廄中，牠就不會被魔法卡摧毀。',
        copies: 1,
        sound: 'unicorn',
    },
    {
        id: 'magic_unicorn_poison',
        name: '獨角獸毒藥',
        type: 'magic',
        color: 'mint',
        description: '摧毀場上任意 1 隻獨角獸。',
        copies: 3,
        sound: 'magic',
    },
    {
        id: 'instant_neigh',
        name: '嘶鳴！不准！',
        type: 'instant',
        color: 'peach',
        description: '當其他玩家打出一張牌時使用，令該牌無效並直接送進棄牌堆。',
        copies: 14,
        sound: 'neigh',
    },
    {
        id: 'upgrade_rainbow_aura',
        name: '彩虹光環',
        type: 'upgrade',
        color: 'gold',
        description: '只要這張牌待在你的馬廄中，你所有的獨角獸都不會被摧毀。',
        copies: 1,
        sound: 'upgrade',
    },
    {
        id: 'downgrade_pandamonium',
        name: '熊貓大亂',
        type: 'downgrade',
        color: 'midnight',
        description: '你馬廄中所有獨角獸都視為「熊貓」而非獨角獸，無法因此獲勝。',
        copies: 1,
        sound: 'downgrade',
    },
];

function generateRoomCode(): string {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    return Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
}

export function Lobby({
    status,
    myPlayerId,
    overview,
    onConnectRoom,
    onLeaveRoom,
    onUpdateSettings,
    onAddAI,
    onRemoveAI,
    onStartGame,
}: LobbyProps) {
    const [nickname, setNickname] = useState('');
    const [joinCode, setJoinCode] = useState('');
    const [copiedMode, setCopiedMode] = useState<'code' | 'link' | null>(null);
    const [showGallery, setShowGallery] = useState(false);
    const [zoomCard, setZoomCard] = useState<CardDefinition | null>(null);

    // 若透過邀請連結 ?room=XXXX 開啟，自動填入房號
    useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        const roomParam = params.get('room');
        if (roomParam) {
            setJoinCode(roomParam.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4));
        }
    }, []);

    const handleCreateRoom = () => {
        soundEngine.play('unicorn');
        onConnectRoom(generateRoomCode(), nickname.trim() || '星光旅人');
    };

    const handleJoinRoom = () => {
        if (joinCode.trim().length !== 4) return;
        soundEngine.play('magic');
        onConnectRoom(joinCode.trim().toUpperCase(), nickname.trim() || '星光旅人');
    };

    const handleCopy = async (mode: 'code' | 'link') => {
        if (!overview) return;
        soundEngine.play('click');
        const text =
            mode === 'code'
                ? overview.roomCode
                : `${window.location.origin}/?room=${overview.roomCode}`;
        await navigator.clipboard?.writeText(text);
        setCopiedMode(mode);
        window.setTimeout(() => setCopiedMode(null), 1800);
    };

    const amIHost = Boolean(overview?.players.some((p) => p.id === myPlayerId && p.isHost));
    const canStart = Boolean(overview && overview.players.length >= MIN_PLAYERS && amIHost);
    const isBusy = status === 'connecting';

    return (
        <div className="relative z-10 mx-auto flex min-h-full max-w-4xl flex-col items-center justify-center px-4 py-10">
            {/* 標題區 */}
            <div className="mb-8 text-center">
                <div className="animate-float mx-auto mb-3 inline-flex items-center gap-2 rounded-full border border-pink-200/40 bg-pink-400/20 px-4 py-1.5 text-xs font-bold tracking-wider text-pink-100">
                    <Sparkles className="h-3.5 w-3.5 text-amber-300" />
                    夢幻星空桌遊・支援 1–5 人與電腦對戰
                </div>
                <h1 className="font-cute bg-gradient-to-r from-pink-200 via-white to-amber-200 bg-clip-text text-4xl font-black tracking-wide text-transparent drop-shadow sm:text-5xl">
                    獨角獸大亂鬥
                </h1>
                <p className="mt-2 text-sm text-purple-200/85">
                    收集 7 隻獨角獸，用魔法與「嘶鳴！」在星空馬廄裡展開可愛大混戰
                </p>
            </div>

            {/* 尚未進房：免登入入口 */}
            {!overview ? (
                <div className="glass-panel w-full max-w-md rounded-3xl p-6 sm:p-8">
                    <label className="block text-sm font-bold text-pink-100">你的玩家暱稱</label>
                    <input
                        type="text"
                        maxLength={12}
                        value={nickname}
                        onChange={(e) => setNickname(e.target.value)}
                        placeholder="例如：草莓獨角獸"
                        className="mt-2 w-full rounded-2xl border border-pink-200/35 bg-white/15 px-4 py-3 text-base text-white placeholder-purple-200/60 outline-none transition focus:border-pink-300 focus:bg-white/20"
                    />

                    <button
                        type="button"
                        disabled={isBusy}
                        onClick={handleCreateRoom}
                        className="mt-5 flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-pink-400 via-fuchsia-400 to-indigo-400 px-5 py-3.5 font-cute text-lg font-black text-white shadow-lg shadow-pink-500/30 transition hover:brightness-110 active:scale-[0.98] disabled:opacity-50"
                    >
                        <Sparkles className="h-5 w-5" />
                        {isBusy ? '正在建立星空房間…' : '建立新房間'}
                    </button>

                    <div className="my-5 flex items-center gap-3 text-xs text-purple-200/70">
                        <div className="h-px flex-1 bg-purple-200/25" />
                        或輸入房號加入朋友
                        <div className="h-px flex-1 bg-purple-200/25" />
                    </div>

                    <div className="flex gap-2">
                        <input
                            type="text"
                            maxLength={4}
                            value={joinCode}
                            onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                            placeholder="4 碼房號"
                            className="w-full rounded-2xl border border-purple-200/35 bg-white/15 px-4 py-3 text-center font-cute text-lg font-bold tracking-[0.25em] text-white uppercase placeholder-purple-200/50 outline-none focus:border-indigo-300"
                        />
                        <button
                            type="button"
                            disabled={isBusy || joinCode.length !== 4}
                            onClick={handleJoinRoom}
                            className="shrink-0 rounded-2xl border border-pink-200/40 bg-white/15 px-5 py-3 font-cute font-bold text-pink-100 transition hover:bg-white/25 active:scale-95 disabled:opacity-40"
                        >
                            加入
                        </button>
                    </div>

                    <button
                        type="button"
                        onClick={() => {
                            soundEngine.play('click');
                            setShowGallery(true);
                        }}
                        className="mt-5 w-full rounded-2xl border border-amber-200/35 bg-amber-300/15 py-2.5 text-sm font-bold text-amber-100 transition hover:bg-amber-300/25"
                    >
                        預覽 7 類星空卡片與音效
                    </button>
                </div>
            ) : (
                /* 已進房：即時連線房間等待室 */
                <div className="glass-panel w-full max-w-2xl rounded-3xl p-5 sm:p-7">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/15 pb-4">
                        <div>
                            <p className="text-xs text-purple-200/80">房間代碼（可複製房號或邀請連結）</p>
                            <div className="mt-1 flex flex-wrap items-center gap-2">
                                <button
                                    type="button"
                                    onClick={() => void handleCopy('code')}
                                    className="flex items-center gap-1.5 font-cute text-3xl font-black tracking-[0.2em] text-amber-200 transition hover:text-amber-100"
                                >
                                    {overview.roomCode}
                                    {copiedMode === 'code' ? (
                                        <Check className="h-5 w-5 text-emerald-300" />
                                    ) : (
                                        <Copy className="h-5 w-5 text-purple-200" />
                                    )}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => void handleCopy('link')}
                                    className="inline-flex items-center gap-1 rounded-xl border border-pink-200/35 bg-white/10 px-2.5 py-1.5 text-xs font-bold text-pink-100 hover:bg-white/20"
                                >
                                    {copiedMode === 'link' ? (
                                        <>
                                            <Check className="h-3.5 w-3.5 text-emerald-300" />
                                            已複製連結
                                        </>
                                    ) : (
                                        <>
                                            <Link2 className="h-3.5 w-3.5" />
                                            複製邀請連結
                                        </>
                                    )}
                                </button>
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={() => {
                                soundEngine.play('click');
                                onLeaveRoom();
                            }}
                            className="rounded-xl border border-white/20 bg-white/10 px-3.5 py-2 text-xs font-bold text-purple-100 hover:bg-white/20"
                        >
                            離開房間
                        </button>
                    </div>

                    {/* 房間規則設定：回合思考限時開關 */}
                    <div className="mt-5 rounded-2xl border border-white/15 bg-white/10 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-center gap-2">
                                <Clock className="h-4 w-4 text-amber-300" />
                                <span className="font-cute text-sm font-bold text-white">回合思考限時</span>
                            </div>
                            <div className="flex rounded-xl bg-purple-950/50 p-1">
                                {TURN_TIMER_OPTIONS.map((opt) => {
                                    const active = overview.settings.turnTimerSec === opt.value;
                                    return (
                                        <button
                                            key={opt.value}
                                            type="button"
                                            disabled={!amIHost}
                                            onClick={() => {
                                                soundEngine.play('click');
                                                onUpdateSettings({ turnTimerSec: opt.value });
                                            }}
                                            className={`rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${active
                                                    ? 'bg-gradient-to-r from-pink-400 to-fuchsia-400 text-white shadow'
                                                    : 'text-purple-200 hover:text-white'
                                                } disabled:cursor-default`}
                                        >
                                            {opt.label}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    </div>

                    {/* 玩家與電腦清單 */}
                    <div className="mt-5">
                        <div className="mb-3 flex items-center justify-between">
                            <div className="flex items-center gap-2 text-sm font-bold text-pink-100">
                                <Users className="h-4 w-4" />
                                玩家席次（{overview.players.length} / {MAX_PLAYERS}）
                            </div>
                            {amIHost && (
                                <button
                                    type="button"
                                    disabled={overview.players.length >= MAX_PLAYERS}
                                    onClick={() => {
                                        soundEngine.play('click');
                                        onAddAI();
                                    }}
                                    className="flex items-center gap-1.5 rounded-xl bg-indigo-400/85 px-3.5 py-1.5 text-xs font-bold text-white shadow transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                    <Plus className="h-3.5 w-3.5" />
                                    加入電腦
                                </button>
                            )}
                        </div>

                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                            {overview.players.map((p) => (
                                <div
                                    key={p.id}
                                    className={`flex items-center justify-between rounded-2xl border bg-white/12 px-4 py-3 ${p.id === myPlayerId ? 'border-pink-300/70' : 'border-white/20'
                                        }`}
                                >
                                    <div className="flex items-center gap-3">
                                        <div className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-pink-300 to-indigo-400 text-purple-950 shadow">
                                            {p.isAI ? <Bot className="h-5 w-5" /> : <Crown className="h-4 w-4" />}
                                        </div>
                                        <div>
                                            <p className="font-cute text-sm font-bold text-white">
                                                {p.name}
                                                {p.id === myPlayerId && (
                                                    <span className="ml-1.5 rounded-full bg-pink-400/50 px-1.5 py-0.5 text-[10px]">
                                                        你
                                                    </span>
                                                )}
                                            </p>
                                            <p className="text-[11px] text-purple-200/80">
                                                {p.isHost ? '房主' : p.isAI ? '中階策略電腦' : '連線玩家'}
                                            </p>
                                        </div>
                                    </div>
                                    {amIHost && p.isAI && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                soundEngine.play('click');
                                                onRemoveAI(p.id);
                                            }}
                                            className="rounded-lg p-1.5 text-purple-200 hover:bg-white/15 hover:text-rose-200"
                                            title="移除電腦"
                                        >
                                            <Trash2 className="h-4 w-4" />
                                        </button>
                                    )}
                                </div>
                            ))}
                        </div>
                    </div>

                    <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
                        {amIHost ? (
                            <button
                                type="button"
                                disabled={!canStart}
                                onClick={() => {
                                    soundEngine.play('unicorn');
                                    onStartGame();
                                }}
                                className="flex-1 rounded-2xl bg-gradient-to-r from-pink-400 via-fuchsia-400 to-amber-300 py-3.5 font-cute text-base font-black text-purple-950 shadow-lg transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-45"
                            >
                                {canStart ? '開始對戰！' : '請至少再加入 1 位玩家或電腦'}
                            </button>
                        ) : (
                            <div className="flex flex-1 items-center justify-center rounded-2xl bg-white/10 py-3.5 text-sm font-bold text-purple-100">
                                等待房主開始遊戲…
                            </div>
                        )}
                        <button
                            type="button"
                            onClick={() => {
                                soundEngine.play('click');
                                setShowGallery(true);
                            }}
                            className="rounded-2xl border border-white/25 bg-white/10 px-4 py-3 text-sm font-bold text-pink-100 hover:bg-white/20"
                        >
                            預覽卡片
                        </button>
                    </div>
                </div>
            )}

            {/* 7 類卡片風格與音效預覽抽屜 */}
            {showGallery && (
                <div className="fixed inset-0 z-40 flex items-center justify-center bg-purple-950/75 p-4 backdrop-blur-sm">
                    <div className="glass-panel flex max-h-[88vh] w-full max-w-4xl flex-col rounded-3xl p-5 sm:p-6">
                        <div className="mb-4 flex items-center justify-between">
                            <div>
                                <h2 className="font-cute text-xl font-black text-white">星空卡片風格與音效試聽</h2>
                                <p className="text-xs text-purple-200/80">
                                    點擊任意卡片可放大檢視並播放對應音效
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setShowGallery(false)}
                                className="rounded-full bg-white/15 p-2 text-white hover:bg-white/25"
                            >
                                <X className="h-5 w-5" />
                            </button>
                        </div>
                        <div className="grid grid-cols-2 place-items-center gap-3 overflow-y-auto py-2 sm:grid-cols-3 md:grid-cols-4">
                            {PREVIEW_CARDS.map((card) => (
                                <CardView
                                    key={card.id}
                                    card={card}
                                    size="md"
                                    onClick={() => {
                                        soundEngine.play(card.sound);
                                        setZoomCard(card);
                                    }}
                                />
                            ))}
                        </div>
                    </div>
                </div>
            )}

            {/* 點擊放大檢視單張卡 */}
            {zoomCard && (
                <div
                    onClick={() => setZoomCard(null)}
                    className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/65 p-6 backdrop-blur-sm"
                >
                    <div onClick={(e) => e.stopPropagation()}>
                        <CardView card={zoomCard} size="lg" />
                    </div>
                    <p className="mt-4 text-xs text-purple-200">
                        檔名編號：<span className="font-mono text-amber-200">{zoomCard.id}</span>（點擊空白處關閉）
                    </p>
                </div>
            )}
        </div>
    );
}