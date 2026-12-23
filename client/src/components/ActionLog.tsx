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
            <div className="mb-2.5 flex items-center justify-between border-b border-white/15 pb-2">
                <div className="flex items-center gap-2 font-cute text-sm font-bold text-pink-100">
                    <ScrollText className="h-4 w-4 text-amber-300" />
                    魔法戰況日誌
                </div>
                {mode === 'drawer' && onClose && (
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded-full bg-white/15 p-1 text-white hover:bg-white/25"
                    >
                        <X className="h-4 w-4" />
                    </button>
                )}
            </div>

            <div
                ref={listRef}
                className="flex-1 space-y-1.5 overflow-y-auto pr-1 text-xs leading-relaxed"
            >
                {logs.length === 0 ? (
                    <p className="py-4 text-center text-purple-200/60">尚無紀錄</p>
                ) : (
                    logs.map((entry) => (
                        <div
                            key={entry.id}
                            className={`rounded-xl border px-2.5 py-1.5 ${TONE_CLASSES[entry.tone || 'info']}`}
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

    return (
        <div
            onClick={onClose}
            className="fixed inset-0 z-40 flex items-end justify-center bg-black/55 p-3 backdrop-blur-sm lg:items-stretch lg:justify-end"
        >
            <div
                onClick={(e) => e.stopPropagation()}
                className="glass-panel flex h-[65vh] w-full max-w-md flex-col rounded-3xl p-4 lg:h-full lg:max-w-sm"
            >
                {content}
            </div>
        </div>
    );
}