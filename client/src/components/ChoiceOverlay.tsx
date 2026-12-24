import { useEffect, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { getCardDef } from '@shared/cards/coreDeck';
import type { CardDefinition, CardInstance, ClientGameView } from '@shared/types';
import { soundEngine } from '../audio/soundEngine';
import { CardView } from './CardView';

interface ChoiceOverlayProps {
    state: ClientGameView;
    myPlayerId: string;
    orderedHand?: CardInstance[];
    onSubmitChoice: (choiceId: string, skipped?: boolean, value?: string) => void;
}

interface PreviewSelection {
    value: string;
    card: CardDefinition;
    badgeText?: string;
    sourceLabel: string;
}

const ZONE_LABELS = {
    stable: '馬廄',
    upgrades: '升級區',
    downgrades: '降級區',
};

const CONFIRM_LABELS: Record<string, string> = {
    discard_hand: '確定棄掉這張牌',
    sacrifice_card: '確定獻祭這張牌',
    destroy_card: '確定摧毀這張牌',
    bounce_card: '確定退回這張牌',
    steal_unicorn: '確定偷取這隻獨角獸',
    steal_upgrade: '確定偷取這張升級卡',
    lasso_steal_unicorn: '確定套索暫偷這隻獨角獸',
    swap_pick_own: '確定送出這隻獨角獸',
    swap_pick_opp: '確定換回這隻獨角獸',
    blatant_pick_card: '確定偷走這張手牌',
    rainbow_put_basic: '確定放進馬廄',
    retarget_pick_card: '確定移動這張卡',
    chainsaw_or_targeted: '確定對這張卡發動效果',
    deck_to_hand: '確定加入手牌',
    discard_to_hand: '確定回收加入手牌',
    discard_to_stable: '確定復活進馬廄',
    nursery_to_stable: '確定領養這隻寶寶',
};

export function ChoiceOverlay({
    state,
    myPlayerId,
    orderedHand,
    onSubmitChoice,
}: ChoiceOverlayProps) {
    const [hidden, setHidden] = useState(false);
    const [preview, setPreview] = useState<PreviewSelection | null>(null);
    const choice = state.pendingChoice;

    // 每當進入新的選擇項目，自動展開視窗並清空上一次預覽
    useEffect(() => {
        setHidden(false);
        setPreview(null);
    }, [choice?.id]);

    if (state.phase !== 'resolving_choice' || !choice || choice.playerId !== myPlayerId) {
        return null;
    }

    const myPlayer = state.players.find((p) => p.id === myPlayerId);
    if (!myPlayer) return null;

    const displayHand = orderedHand ?? myPlayer.hand ?? [];

    const chooseValue = (value: string) => {
        soundEngine.play('click');
        setPreview(null);
        onSubmitChoice(choice.id, false, value);
    };

    const skipChoice = () => {
        soundEngine.play('click');
        setPreview(null);
        onSubmitChoice(choice.id, true);
    };

    const openPreview = (selection: PreviewSelection) => {
        soundEngine.play('click');
        setPreview(selection);
    };

    const confirmText = CONFIRM_LABELS[choice.handler] || '確定選擇這張牌';

    // 隱藏狀態：縮成頂部浮動膠囊，可自由檢視全場卡片
    if (hidden) {
        return (
            <div className="fixed top-14 left-1/2 z-40 flex max-w-[92vw] -translate-x-1/2 items-center gap-2 rounded-full border border-amber-300/70 bg-purple-950/92 px-3.5 py-2 shadow-2xl backdrop-blur-md">
                <span className="max-w-[180px] truncate text-xs font-bold text-amber-100 sm:max-w-xs">
                    {choice.prompt}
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
                    回到選擇
                </button>
            </div>
        );
    }

    // 步驟 2：已點選單張卡 → 放大顯示中文說明，按確定才執行
    if (preview) {
        return (
            <div
                onClick={() => {
                    soundEngine.play('click');
                    setPreview(null);
                }}
                className="fixed inset-0 z-40 flex items-center justify-center bg-purple-950/75 p-4 backdrop-blur-sm"
            >
                <div
                    onClick={(e) => e.stopPropagation()}
                    className="glass-panel relative flex max-h-[90vh] w-full max-w-sm flex-col items-center overflow-y-auto rounded-3xl p-5 pt-11 text-center"
                >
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

                    <p className="text-[11px] font-bold text-amber-300">{choice.prompt}</p>
                    <p className="mt-0.5 mb-3 text-xs font-bold text-pink-100">
                        目標來源：{preview.sourceLabel}
                    </p>

                    <CardView card={preview.card} size="lg" badgeText={preview.badgeText} />

                    <div className="mt-4 flex w-full gap-2">
                        <button
                            type="button"
                            onClick={() => chooseValue(preview.value)}
                            className="flex-1 rounded-2xl bg-gradient-to-r from-pink-400 via-fuchsia-400 to-amber-300 py-3 font-cute text-sm font-black text-purple-950 shadow-lg transition hover:brightness-105 active:scale-95 sm:text-base"
                        >
                            {confirmText}
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                soundEngine.play('click');
                                setPreview(null);
                            }}
                            className="rounded-2xl border border-white/25 bg-white/10 px-4 py-3 text-sm font-bold text-purple-100 hover:bg-white/20"
                        >
                            重選
                        </button>
                    </div>
                </div>
            </div>
        );
    }

    // 步驟 1：顯示候選清單
    const isCardSelection =
        choice.kind === 'discard_hand' ||
        choice.kind === 'select_hand_basic_unicorn' ||
        choice.kind === 'select_opponent_hand_card' ||
        choice.kind === 'select_board_card' ||
        choice.kind === 'select_pile_card';

    return (
        <div
            onClick={() => {
                soundEngine.play('click');
                setHidden(true);
            }}
            className="fixed inset-0 z-40 flex items-center justify-center bg-purple-950/70 p-4 backdrop-blur-sm"
        >
            <div
                onClick={(e) => e.stopPropagation()}
                className="glass-panel relative flex max-h-[88vh] w-full max-w-2xl flex-col rounded-3xl p-5"
            >
                {/* 右上角隱藏按鈕 */}
                <button
                    type="button"
                    onClick={() => {
                        soundEngine.play('click');
                        setHidden(true);
                    }}
                    className="absolute top-4 right-4 inline-flex items-center gap-1 rounded-full border border-white/25 bg-white/15 px-2.5 py-1 text-[11px] font-bold text-purple-100 transition hover:bg-white/25"
                >
                    <EyeOff className="h-3.5 w-3.5" />
                    看桌面
                </button>

                <div className="mb-3 border-b border-white/15 pt-5 pb-3 text-center sm:pt-0">
                    <p className="text-[11px] font-bold tracking-wider text-amber-300">✨ 輪到你做決定</p>
                    <h2 className="mt-1 font-cute text-lg font-black text-white">{choice.prompt}</h2>
                    {isCardSelection && (
                        <p className="mt-1 text-[11px] text-purple-200/80">
                            點選任意卡片可放大查看中文說明並確認
                        </p>
                    )}
                </div>

                <div className="flex-1 overflow-y-auto py-1">
                    {/* 1. 是否發動選發效果 */}
                    {choice.kind === 'confirm_optional' && (
                        <div className="flex flex-col gap-3 py-4 sm:flex-row">
                            <button
                                type="button"
                                onClick={() => chooseValue('yes')}
                                className="flex-1 rounded-2xl bg-gradient-to-r from-pink-400 via-fuchsia-400 to-amber-300 py-3.5 font-cute text-base font-black text-purple-950 shadow-lg transition hover:brightness-105 active:scale-95"
                            >
                                確定發動！
                            </button>
                            <button
                                type="button"
                                onClick={skipChoice}
                                className="flex-1 rounded-2xl border border-white/25 bg-white/15 py-3.5 font-cute text-base font-bold text-purple-100 hover:bg-white/25 active:scale-95"
                            >
                                先不用（跳過）
                            </button>
                        </div>
                    )}

                    {/* 2. 選擇手牌棄掉 或 挑選基礎獨角獸 */}
                    {(choice.kind === 'discard_hand' || choice.kind === 'select_hand_basic_unicorn') && (
                        <div className="flex flex-wrap justify-center gap-3">
                            {displayHand
                                .filter((c) => !choice.handCardUids || choice.handCardUids.includes(c.uid))
                                .map((inst) => {
                                    const def = getCardDef(inst.cardId);
                                    return (
                                        <CardView
                                            key={inst.uid}
                                            card={def}
                                            size="md"
                                            onClick={() =>
                                                openPreview({
                                                    value: inst.uid,
                                                    card: def,
                                                    sourceLabel: '你的手牌',
                                                })
                                            }
                                        />
                                    );
                                })}
                        </div>
                    )}

                    {/* 3. 選擇 1 名玩家 */}
                    {choice.kind === 'select_player' && (
                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                            {(choice.playerOptions || []).map((pid) => {
                                const target = state.players.find((p) => p.id === pid);
                                if (!target) return null;
                                return (
                                    <button
                                        key={pid}
                                        type="button"
                                        onClick={() => chooseValue(pid)}
                                        className="flex items-center justify-between rounded-2xl border border-pink-200/35 bg-white/12 px-4 py-3.5 text-left transition hover:bg-white/25 active:scale-95"
                                    >
                                        <div>
                                            <p className="font-cute text-base font-black text-white">{target.name}</p>
                                            <p className="text-xs text-purple-200">
                                                獨角獸 {target.effectiveUnicorns} 隻・手牌 {target.handCount} 張
                                            </p>
                                        </div>
                                        <span className="rounded-full bg-pink-400/80 px-2.5 py-1 text-xs font-bold text-white">
                                            選擇
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                    )}

                    {/* 4. 查看並偷取對手手牌 */}
                    {choice.kind === 'select_opponent_hand_card' && choice.revealedCards && (
                        <div className="flex flex-wrap justify-center gap-3">
                            {choice.revealedCards.cards.map((inst) => {
                                const def = getCardDef(inst.cardId);
                                const ownerName =
                                    state.players.find((p) => p.id === choice.revealedCards!.ownerId)?.name || '對手';
                                return (
                                    <CardView
                                        key={inst.uid}
                                        card={def}
                                        size="md"
                                        onClick={() =>
                                            openPreview({
                                                value: inst.uid,
                                                card: def,
                                                sourceLabel: `${ownerName} 的手牌`,
                                            })
                                        }
                                    />
                                );
                            })}
                        </div>
                    )}

                    {/* 5. 從牌庫、棄牌堆或托兒所挑選卡片 */}
                    {choice.kind === 'select_pile_card' && choice.pileCards && (
                        <div className="flex flex-wrap justify-center gap-2.5">
                            {choice.pileCards.cards.map((inst) => {
                                const def = getCardDef(inst.cardId);
                                return (
                                    <CardView
                                        key={inst.uid}
                                        card={def}
                                        size="sm"
                                        onClick={() =>
                                            openPreview({
                                                value: inst.uid,
                                                card: def,
                                                sourceLabel: choice.pileCards!.label,
                                            })
                                        }
                                    />
                                );
                            })}
                        </div>
                    )}

                    {/* 6. 選擇場上的卡片（依持有者分組） */}
                    {choice.kind === 'select_board_card' && choice.boardOptions && (
                        <div className="space-y-4">
                            {state.players.map((owner) => {
                                const ownerOpts = choice.boardOptions!.filter((o) => o.ownerId === owner.id);
                                if (ownerOpts.length === 0) return null;
                                const ownerLabel = owner.id === myPlayerId ? '你的馬廄' : `${owner.name} 的馬廄`;
                                return (
                                    <div
                                        key={owner.id}
                                        className="rounded-2xl border border-white/15 bg-white/10 p-3"
                                    >
                                        <p className="mb-2 font-cute text-sm font-bold text-pink-100">{ownerLabel}</p>
                                        <div className="flex flex-wrap gap-2.5">
                                            {ownerOpts.map((opt) => {
                                                const inst = owner[opt.zone].find((c) => c.uid === opt.cardUid);
                                                if (!inst) return null;
                                                const def = getCardDef(inst.cardId);
                                                const zoneLabel = ZONE_LABELS[opt.zone];
                                                return (
                                                    <CardView
                                                        key={opt.cardUid}
                                                        card={def}
                                                        size="sm"
                                                        badgeText={zoneLabel}
                                                        onClick={() =>
                                                            openPreview({
                                                                value: opt.cardUid,
                                                                card: def,
                                                                badgeText: zoneLabel,
                                                                sourceLabel: `${ownerLabel}・${zoneLabel}`,
                                                            })
                                                        }
                                                    />
                                                );
                                            })}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>

                {/* 若為選發，下方顯示跳過鍵 */}
                {choice.optional && choice.kind !== 'confirm_optional' && (
                    <button
                        type="button"
                        onClick={skipChoice}
                        className="mt-4 w-full rounded-2xl border border-white/25 bg-white/10 py-2.5 text-sm font-bold text-purple-100 hover:bg-white/20"
                    >
                        先不發動（跳過）
                    </button>
                )}
            </div>
        </div>
    );
}