import { useEffect, useRef } from 'react';
import { ScrollText, X } from 'lucide-react';
import type { ActionLogEntry } from '@shared/types';

interface ActionLogProps {
    logs: ActionLogEntry[];
    mode: 'sidebar' | 'drawer';
    onClose?: () => void;
}

const TONE_CLASSES: Record<NonNullable<ActionLogEntry['tone']>, string> = {
    info: 'text-purple-100/90 border-white/10 bg-white/5',
    magic: 'text-pink-100 border-pink-300/30 bg-pink-400/15',
    neigh: 'text-rose-100 border-rose-300/40 bg-rose-500/20',
    danger: 'text-amber-100 border-amber-300/35 bg-amber-500/15',
    win: 'text-amber-200 border-amber-300/60 bg-amber-400/25 font-bold',
};

export function ActionLog({ logs, mode, onClose }: ActionLogProps) {
    const listRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        const el = listRef.current;
        if (el) {
            el.scrollTop = el.scrollHeight;
        }
    }, [logs.length]);

    const content = (
        <>
            <div className="mb-2 flex items-center justify-between border-b border-white/15 pb-1.5">
                <div className="flex items-center gap-1.5 font-cute text-xs font-bold text-pink-100 sm:text-sm">
                    <ScrollText className="h-3.5 w-3.5 text-amber-300" />
                    魔法戰況日誌
                </div>
                {mode === 'drawer' && onClose && (
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="關閉日誌"
                        className="rounded-full bg-white/15 p-1 text-white transition hover:bg-white/25"
                    >
                        <X className="h-3.5 w-3.5" />
                    </button>
                )}
            </div>

            <div
                ref={listRef}
                className="flex-1 space-y-1 overflow-y-auto pr-1 text-[11px] leading-relaxed sm:text-xs"
            >
                {logs.length === 0 ? (
                    <p className="py-4 text-center text-purple-200/60">尚無紀錄</p>
                ) : (
                    logs.map((entry) => (
                        <div
                            key={entry.id}
                            className={`rounded-xl border px-2 py-1 ${TONE_CLASSES[entry.tone || 'info']}`}
                        >
                            {entry.text}
                        </div>
                    ))
                )}
            </div>
        </>
    );

    if (mode === 'sidebar') {
        return (
            <aside className="glass-panel flex h-full w-64 shrink-0 flex-col rounded-3xl p-3.5 xl:w-72">
                {content}
            </aside>
        );
    }

    // 固定在右上角一小角，不遮罩也不模糊後方牌桌
    return (
        <aside className="fixed top-14 right-2 z-30 flex max-h-[38vh] w-[min(78vw,270px)] flex-col rounded-2xl border border-pink-200/35 bg-purple-950/92 p-2.5 shadow-2xl sm:top-16 sm:right-4 sm:max-h-[46vh] sm:w-72 sm:p-3">
            {content}
        </aside>
    );
}