import { useCallback, useEffect, useRef, useState } from 'react';
import type {
    ClientGameView,
    ClientMessage,
    RoomOverview,
    RoomSettings,
    ServerMessage,
} from '@shared/types';
import { soundEngine } from '../audio/soundEngine';

const SESSION_KEY = 'uu_room_session';

interface SavedSession {
    roomCode: string;
    name: string;
    playerId?: string;
}

export type ConnectionStatus = 'idle' | 'connecting' | 'connected' | 'reconnecting';

function loadSession(): SavedSession | null {
    try {
        const raw = sessionStorage.getItem(SESSION_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as SavedSession;
        if (parsed.roomCode && parsed.name) return parsed;
    } catch {
        // 忽略讀取錯誤
    }
    return null;
}

function saveSession(session: SavedSession | null): void {
    try {
        if (!session) {
            sessionStorage.removeItem(SESSION_KEY);
        } else {
            sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
        }
    } catch {
        // 忽略儲存錯誤
    }
}

export function useGameSocket() {
    const [status, setStatus] = useState<ConnectionStatus>('idle');
    const [playerId, setPlayerId] = useState<string | null>(null);
    const [overview, setOverview] = useState<RoomOverview | null>(null);
    const [gameState, setGameState] = useState<ClientGameView | null>(null);
    const [error, setError] = useState<string | null>(null);

    const wsRef = useRef<WebSocket | null>(null);
    const sessionRef = useRef<SavedSession | null>(null);
    const intentionalCloseRef = useRef(false);
    const retryTimerRef = useRef<number | null>(null);
    const errorTimerRef = useRef<number | null>(null);
    const unmountedRef = useRef(false);

    const showError = useCallback((message: string) => {
        setError(message);
        if (errorTimerRef.current !== null) {
            window.clearTimeout(errorTimerRef.current);
        }
        errorTimerRef.current = window.setTimeout(() => {
            setError(null);
            errorTimerRef.current = null;
        }, 3500);
    }, []);

    const clearRetryTimer = useCallback(() => {
        if (retryTimerRef.current !== null) {
            window.clearTimeout(retryTimerRef.current);
            retryTimerRef.current = null;
        }
    }, []);

    const openSocket = useCallback(
        (session: SavedSession, isReconnect: boolean) => {
            clearRetryTimer();
            if (wsRef.current) {
                intentionalCloseRef.current = true;
                wsRef.current.close();
                wsRef.current = null;
            }

            intentionalCloseRef.current = false;
            sessionRef.current = session;
            saveSession(session);
            setStatus(isReconnect ? 'reconnecting' : 'connecting');

            const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
            const wsUrl = `${protocol}//${window.location.host}/ws/${session.roomCode.toUpperCase()}`;
            const ws = new WebSocket(wsUrl);
            wsRef.current = ws;

            ws.onopen = () => {
                if (unmountedRef.current || wsRef.current !== ws) return;
                setStatus('connected');
                const joinMsg: ClientMessage = {
                    type: 'join_room',
                    name: session.name,
                    playerId: session.playerId,
                };
                ws.send(JSON.stringify(joinMsg));
            };

            ws.onmessage = (evt) => {
                if (unmountedRef.current || wsRef.current !== ws) return;
                try {
                    const msg = JSON.parse(String(evt.data)) as ServerMessage;
                    switch (msg.type) {
                        case 'welcome': {
                            setPlayerId(msg.playerId);
                            const updated: SavedSession = {
                                roomCode: msg.roomCode,
                                name: sessionRef.current?.name || session.name,
                                playerId: msg.playerId,
                            };
                            sessionRef.current = updated;
                            saveSession(updated);
                            break;
                        }
                        case 'room_overview':
                            setOverview(msg.overview);
                            break;
                        case 'game_state':
                            setGameState(msg.state);
                            break;
                        case 'sound_event':
                            soundEngine.play(msg.sound);
                            break;
                        case 'error':
                            showError(msg.message);
                            break;
                    }
                } catch {
                    showError('收到無法解析的伺服器訊息');
                }
            };

            ws.onerror = () => {
                if (unmountedRef.current || wsRef.current !== ws) return;
                if (!isReconnect) {
                    showError('無法連線到房間伺服器，請確認後端已啟動');
                }
            };

            ws.onclose = (evt) => {
                if (unmountedRef.current || wsRef.current !== ws) return;
                wsRef.current = null;

                if (evt.code === 1008) {
                    saveSession(null);
                    sessionRef.current = null;
                    setStatus('idle');
                    setOverview(null);
                    setGameState(null);
                    setPlayerId(null);
                    return;
                }

                if (intentionalCloseRef.current || !sessionRef.current) {
                    setStatus('idle');
                    return;
                }

                setStatus('reconnecting');
                const activeSession = sessionRef.current;
                retryTimerRef.current = window.setTimeout(() => {
                    if (!unmountedRef.current && sessionRef.current) {
                        openSocket(activeSession, true);
                    }
                }, 1600);
            };
        },
        [clearRetryTimer, showError]
    );

    const connectRoom = useCallback(
        (roomCode: string, name: string) => {
            const cleanCode = roomCode.trim().toUpperCase();
            const cleanName = name.trim() || '星光旅人';
            if (cleanCode.length !== 4) {
                showError('房號必須為 4 碼英數');
                return;
            }
            setGameState(null);
            setOverview(null);
            openSocket({ roomCode: cleanCode, name: cleanName }, false);
        },
        [openSocket, showError]
    );

    const leaveRoom = useCallback(() => {
        intentionalCloseRef.current = true;
        clearRetryTimer();
        sessionRef.current = null;
        saveSession(null);
        if (wsRef.current) {
            wsRef.current.close();
            wsRef.current = null;
        }
        setStatus('idle');
        setPlayerId(null);
        setOverview(null);
        setGameState(null);
    }, [clearRetryTimer]);

    const sendMessage = useCallback(
        (msg: ClientMessage) => {
            const ws = wsRef.current;
            if (!ws || ws.readyState !== WebSocket.OPEN) {
                showError('連線中斷，正在嘗試自動重連…');
                return;
            }
            ws.send(JSON.stringify(msg));
        },
        [showError]
    );

    useEffect(() => {
        unmountedRef.current = false;
        const saved = loadSession();
        if (saved) {
            openSocket(saved, true);
        }
        return () => {
            unmountedRef.current = true;
            intentionalCloseRef.current = true;
            clearRetryTimer();
            if (errorTimerRef.current !== null) {
                window.clearTimeout(errorTimerRef.current);
            }
            if (wsRef.current) {
                wsRef.current.close();
                wsRef.current = null;
            }
        };
    }, [openSocket, clearRetryTimer]);

    return {
        status,
        playerId,
        overview,
        gameState,
        error,
        connectRoom,
        leaveRoom,
        sendMessage,
        clearError: () => setError(null),
        updateSettings: (settings: RoomSettings) => sendMessage({ type: 'update_settings', settings }),
        addAI: () => sendMessage({ type: 'add_ai' }),
        removeAI: (id: string) => sendMessage({ type: 'remove_ai', playerId: id }),
        convertToAI: (id: string) => sendMessage({ type: 'convert_to_ai', playerId: id }),
        startGame: () => sendMessage({ type: 'start_game' }),
        restartGame: () => sendMessage({ type: 'restart_game' }),
    };
}