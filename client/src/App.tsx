import { useState } from 'react';
import { Volume2, VolumeX, WifiOff, X } from 'lucide-react';
import { soundEngine } from './audio/soundEngine';
import { GameBoard } from './components/GameBoard';
import { Lobby } from './components/Lobby';
import { useGameSocket } from './hooks/useGameSocket';

const STARS = [
    { top: '8%', left: '12%', size: 6, delay: '0s' },
    { top: '16%', left: '78%', size: 8, delay: '0.8s' },
    { top: '34%', left: '88%', size: 5, delay: '1.6s' },
    { top: '68%', left: '10%', size: 7, delay: '1.1s' },
    { top: '82%', left: '82%', size: 6, delay: '2.2s' },
    { top: '24%', left: '26%', size: 4, delay: '0.5s' },
    { top: '76%', left: '42%', size: 5, delay: '1.9s' },
];

export function App() {
    const [muted, setMuted] = useState(soundEngine.isMuted());
    const socket = useGameSocket();

    const handleToggleMute = () => {
        setMuted(soundEngine.toggleMute());
    };

    return (
        <div className="starry-bg relative min-h-full overflow-x-hidden">
            {/* 柔和星芒背景層 */}
            <div className="pointer-events-none fixed inset-0 overflow-hidden">
                {STARS.map((s, idx) => (
                    <span
                        key={idx}
                        style={{
                            top: s.top,
                            left: s.left,
                            width: s.size,
                            height: s.size,
                            animationDelay: s.delay,
                        }}
                        className="animate-twinkle absolute rounded-full bg-amber-100 shadow-[0_0_12px_rgba(255,244,214,0.9)]"
                    />
                ))}
            </div>

            {/* 右上角音效開關 */}
            <button
                type="button"
                onClick={handleToggleMute}
                aria-label={muted ? '開啟音效' : '靜音'}
                className="glass-panel fixed top-3 right-3 z-30 flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold text-pink-100 transition hover:bg-white/20 active:scale-95 sm:top-4 sm:right-4 sm:px-3.5 sm:py-2"
            >
                {muted ? (
                    <VolumeX className="h-4 w-4 text-rose-300" />
                ) : (
                    <Volume2 className="h-4 w-4 text-amber-200" />
                )}
                <span className="hidden sm:inline">{muted ? '靜音' : '音效開'}</span>
            </button>

            {/* 斷線自動重連提示 */}
            {socket.status === 'reconnecting' && (
                <div className="fixed top-14 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full border border-amber-300/60 bg-purple-950/90 px-4 py-1.5 text-xs font-bold text-amber-200 shadow-xl">
                    <WifiOff className="h-3.5 w-3.5" />
                    連線中斷，正在自動重連回原座位…
                </div>
            )}

            {/* 錯誤提示 Toast */}
            {socket.error && (
                <div className="fixed bottom-4 left-1/2 z-50 flex max-w-[90vw] -translate-x-1/2 items-center gap-2 rounded-2xl border border-rose-300/50 bg-rose-950/90 px-4 py-2.5 text-xs font-bold text-rose-100 shadow-xl">
                    <span>{socket.error}</span>
                    <button
                        type="button"
                        onClick={socket.clearError}
                        className="rounded-full p-0.5 hover:bg-white/15"
                    >
                        <X className="h-3.5 w-3.5" />
                    </button>
                </div>
            )}

            {/* 主畫面：未開局顯示大廳，開局後進入星空對戰桌面 */}
            {socket.gameState && socket.playerId ? (
                <GameBoard
                    state={socket.gameState}
                    myPlayerId={socket.playerId}
                    sendMessage={socket.sendMessage}
                    onConvertToAI={socket.convertToAI}
                    onRestart={socket.restartGame}
                    onLeave={socket.leaveRoom}
                />
            ) : (
                <Lobby
                    status={socket.status}
                    myPlayerId={socket.playerId}
                    overview={socket.overview}
                    onConnectRoom={socket.connectRoom}
                    onLeaveRoom={socket.leaveRoom}
                    onUpdateSettings={socket.updateSettings}
                    onAddAI={socket.addAI}
                    onRemoveAI={socket.removeAI}
                    onStartGame={socket.startGame}
                />
            )}
        </div>
    );
}