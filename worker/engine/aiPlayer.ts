import { getCardDef, isUnicornType } from '../../shared/cards/coreDeck';
import { WIN_UNICORN_COUNT } from '../../shared/constants';
import type { ChoiceOptionBoardCard, PlayerGameState } from '../../shared/types';
import type { ServerGameState } from './gameEngine';
import {
    canCardBeNeighed,
    canDestroyStableUnicorn,
    canPlayBasicUnicorn,
    canPlayMagicCard,
    canPlayUpgradeCard,
    canPlayerPlayNeigh,
    getEffectiveUnicornCount,
    isPandaAffected,
} from './modifiers';

function getCardValue(cardId: string): number {
    const def = getCardDef(cardId);
    switch (cardId) {
        case 'instant_super_neigh':
            return 100;
        case 'magical_ginormous':
            return 96;
        case 'upgrade_yay':
            return 92;
        case 'upgrade_rainbow_aura':
            return 88;
        case 'upgrade_double_dutch':
            return 85;
        case 'magic_change_of_luck':
            return 84;
        case 'instant_neigh':
            return 80;
        case 'magical_rainbow':
            return 78;
        case 'magical_kittencorn':
            return 76;
        case 'magical_phoenix':
            return 75;
        case 'magical_black_knight':
            return 73;
        case 'magical_queen_bee':
            return 72;
        case 'magical_seductive':
            return 70;
        case 'magic_kiss_of_life':
            return 68;
        case 'upgrade_unicorn_lasso':
            return 67;
        case 'magical_angel':
        case 'magical_dark_angel':
            return 65;
        default:
            break;
    }
    if (def.type === 'magical') return 60;
    if (def.type === 'upgrade') return 55;
    if (def.type === 'magic') return 50;
    if (def.type === 'downgrade') return 45;
    if (def.type === 'basic') return 35;
    if (def.type === 'baby') return 20;
    return 30;
}

function getLeader(state: ServerGameState, excludeId?: string): PlayerGameState | null {
    const candidates = state.players.filter((p) => p.id !== excludeId);
    if (candidates.length === 0) return null;
    return [...candidates].sort((a, b) => {
        const diff = getEffectiveUnicornCount(b) - getEffectiveUnicornCount(a);
        return diff !== 0 ? diff : b.hand.length - a.hand.length;
    })[0];
}

function getPlayableUnicornsInHand(state: ServerGameState, me: PlayerGameState) {
    const canBasic = canPlayBasicUnicorn(state.players, me);
    return me.hand.filter((c) => {
        const def = getCardDef(c.cardId);
        if (!isUnicornType(def.type)) return false;
        if (def.type === 'basic' && !canBasic) return false;
        return true;
    });
}

function canWinWithHandThisTurn(state: ServerGameState, me: PlayerGameState): boolean {
    if (isPandaAffected(me)) return false;
    const current = getEffectiveUnicornCount(me);
    return getPlayableUnicornsInHand(state, me).some((c) => {
        const adds = getCardDef(c.cardId).unicornValue ?? 1;
        return current + adds >= WIN_UNICORN_COUNT;
    });
}

export function decideAINeigh(
    state: ServerGameState,
    playerId: string
): { action: 'neigh'; cardUid: string } | { action: 'pass' } {
    if (state.phase !== 'neigh_window' || state.neighStack.length === 0) {
        return { action: 'pass' };
    }
    const top = state.neighStack[state.neighStack.length - 1];
    const orig = state.neighStack[0];
    if (top.playerId === playerId) return { action: 'pass' };
    if (top.card.cardId === 'instant_super_neigh') return { action: 'pass' };

    const me = state.players.find((p) => p.id === playerId);
    if (!me || !canPlayerPlayNeigh(me)) return { action: 'pass' };
    if (state.neighPassedPlayerIds.includes(playerId)) return { action: 'pass' };

    const origCaster = state.players.find((p) => p.id === orig.playerId);
    if (state.neighStack.length === 1 && origCaster && !canCardBeNeighed(origCaster)) {
        return { action: 'pass' };
    }

    const normalNeigh = me.hand.find((c) => c.cardId === 'instant_neigh');
    const superNeigh = me.hand.find((c) => c.cardId === 'instant_super_neigh');
    if (!normalNeigh && !superNeigh) return { action: 'pass' };

    const preferNormal = normalNeigh ?? superNeigh!;
    const preferSuper = superNeigh ?? normalNeigh!;

    const origDef = getCardDef(orig.card.cardId);
    const willResolve = state.neighStack.length % 2 === 1;
    const origUnicorns = origCaster ? getEffectiveUnicornCount(origCaster) : 0;
    const myUnicorns = getEffectiveUnicornCount(me);

    // 自己打出的關鍵牌被阻擋時，反制嘶鳴
    if (!willResolve && orig.playerId === playerId) {
        if (myUnicorns >= WIN_UNICORN_COUNT - 2 && isUnicornType(origDef.type)) {
            return { action: 'neigh', cardUid: preferNormal.uid };
        }
        if (Math.random() < 0.45 && normalNeigh) {
            return { action: 'neigh', cardUid: normalNeigh.uid };
        }
        return { action: 'pass' };
    }

    // 對手出牌將生效時評估威脅
    if (willResolve && orig.playerId !== playerId) {
        const addsValue = origDef.unicornValue ?? 1;
        const aboutToWin =
            isUnicornType(origDef.type) && origUnicorns + addsValue >= WIN_UNICORN_COUNT;
        if (aboutToWin) {
            return { action: 'neigh', cardUid: preferSuper.uid };
        }
        const targetsMe = orig.targetPlayerId === playerId && origDef.type === 'downgrade';
        if (targetsMe && normalNeigh && Math.random() < 0.7) {
            return { action: 'neigh', cardUid: normalNeigh.uid };
        }
        if (
            (orig.card.cardId === 'magic_unicorn_shrinkray' ||
                orig.card.cardId === 'magic_change_of_luck' ||
                orig.card.cardId === 'upgrade_yay' ||
                orig.card.cardId === 'upgrade_rainbow_aura') &&
            normalNeigh &&
            Math.random() < 0.55
        ) {
            return { action: 'neigh', cardUid: normalNeigh.uid };
        }
    }

    return { action: 'pass' };
}

export function decideAIAction(
    state: ServerGameState,
    playerId: string
):
    | { type: 'draw' }
    | { type: 'pass' }
    | { type: 'play'; cardUid: string; targetPlayerId?: string } {
    const me = state.players.find((p) => p.id === playerId);
    if (!me || me.hand.length === 0) {
        return state.playsUsed > 0 ? { type: 'pass' } : { type: 'draw' };
    }

    const leader = getLeader(state, playerId);
    const canBasic = canPlayBasicUnicorn(state.players, me);
    const canUpgrade = canPlayUpgradeCard(me);
    const canMagic = canPlayMagicCard(me);

    const playable = me.hand.filter((c) => {
        const def = getCardDef(c.cardId);
        if (def.type === 'instant') return false;
        if (def.type === 'basic' && !canBasic) return false;
        if (def.type === 'upgrade' && !canUpgrade) return false;
        if (def.type === 'magic' && !canMagic) return false;
        if (c.cardId === 'magic_kiss_of_life') {
            return state.discard.some((d) => isUnicornType(getCardDef(d.cardId).type));
        }
        if (c.cardId === 'magic_unicorn_shrinkray') {
            return state.players.some(
                (p) =>
                    p.id !== playerId &&
                    !isPandaAffected(p) &&
                    p.stable.some((u) => getCardDef(u.cardId).type !== 'baby')
            );
        }
        if (c.cardId === 'magic_unfair_bargain') {
            return state.players.some((p) => p.id !== playerId && p.hand.length > me.hand.length);
        }
        if (c.cardId === 'magic_unicorn_poison') {
            return state.players.some(
                (p) =>
                    p.id !== playerId &&
                    !isPandaAffected(p) &&
                    p.stable.some((u) => canDestroyStableUnicorn(p, u, true))
            );
        }
        if (c.cardId === 'magic_change_of_luck') {
            return me.hand.length >= 2;
        }
        if (c.cardId === 'magic_unicorn_swap') {
            return (
                !isPandaAffected(me) &&
                me.stable.length > 0 &&
                state.players.some((p) => p.id !== playerId && !isPandaAffected(p) && p.stable.length > 0)
            );
        }
        return true;
    });

    if (playable.length === 0) {
        return state.playsUsed > 0 ? { type: 'pass' } : { type: 'draw' };
    }

    // 只有在手上沒有可出獨角獸且手牌偏少時，才偶爾改抽牌補強
    const hasUnicornPlay = playable.some((c) => isUnicornType(getCardDef(c.cardId).type));
    if (state.playsUsed === 0 && !hasUnicornPlay && me.hand.length <= 2 && Math.random() < 0.35) {
        return { type: 'draw' };
    }

    const scored = playable.map((c) => {
        const def = getCardDef(c.cardId);
        let score = getCardValue(c.cardId);
        let targetPlayerId: string | undefined = playerId;

        if (def.type === 'downgrade') {
            const target = leader;
            targetPlayerId = target ? target.id : playerId;
            if (target && target.downgrades.some((d) => d.cardId === c.cardId)) {
                score -= 40;
            } else if (target && getEffectiveUnicornCount(target) >= 4) {
                score += 35;
            }
        } else if (def.type === 'upgrade') {
            if (me.upgrades.some((u) => u.cardId === c.cardId)) score -= 25;
            else score += 15;
        } else if (isUnicornType(def.type)) {
            const adds = def.unicornValue ?? 1;
            if (!isPandaAffected(me) && getEffectiveUnicornCount(me) + adds >= WIN_UNICORN_COUNT) {
                score += 200;
            } else {
                score += 20;
            }
        }

        return { card: c, score, targetPlayerId };
    });

    scored.sort((a, b) => b.score - a.score);
    const pick = scored[0];
    return {
        type: 'play',
        cardUid: pick.card.uid,
        targetPlayerId: pick.targetPlayerId,
    };
}

function pickBestBoardOption(
    state: ServerGameState,
    playerId: string,
    options: ChoiceOptionBoardCard[],
    mode: 'harm' | 'own_worst'
): string | undefined {
    if (options.length === 0) return undefined;

    if (mode === 'own_worst') {
        const scored = options.map((opt) => {
            const owner = state.players.find((p) => p.id === opt.ownerId)!;
            const inst = owner[opt.zone].find((c) => c.uid === opt.cardUid)!;
            let badness = 0;
            if (opt.zone === 'downgrades') badness = -100;
            else if (opt.zone === 'upgrades') badness = getCardValue(inst.cardId);
            else if (inst.cardId === 'magical_puppicorn') badness = 5;
            else badness = getCardValue(inst.cardId);
            return { opt, badness };
        });
        scored.sort((a, b) => a.badness - b.badness);
        return scored[0].opt.cardUid;
    }

    const oppOpts = options.filter((o) => o.ownerId !== playerId);
    const pool = oppOpts.length > 0 ? oppOpts : options;
    const scored = pool.map((opt) => {
        const owner = state.players.find((p) => p.id === opt.ownerId)!;
        const inst = owner[opt.zone].find((c) => c.uid === opt.cardUid)!;
        const leaderBonus = getEffectiveUnicornCount(owner) * 12;
        const zoneBonus = opt.zone === 'upgrades' ? 10 : opt.zone === 'downgrades' ? -80 : 0;
        return {
            opt,
            value: getCardValue(inst.cardId) + leaderBonus + zoneBonus,
        };
    });
    scored.sort((a, b) => b.value - a.value);
    return scored[0].opt.cardUid;
}

export function decideAIChoice(
    state: ServerGameState,
    playerId: string
): { choiceId: string; skipped?: boolean; value?: string } | null {
    const choice = state.pendingChoice;
    if (!choice || choice.playerId !== playerId) return null;
    const me = state.players.find((p) => p.id === playerId);
    if (!me) return null;

    const reply = (skipped: boolean, value?: string) => ({
        choiceId: choice.id,
        skipped,
        value,
    });

    switch (choice.kind) {
        case 'confirm_optional': {
            if (choice.handler === 'phoenix_save') {
                return me.hand.length > 0 ? reply(false, 'yes') : reply(true);
            }
            if (choice.handler === 'black_knight_save') {
                return reply(false, 'yes');
            }
            if (choice.handler === 'angel_sacrifice') {
                const hasGoodRevive = state.discard.some(
                    (c) => c.uid !== choice.meta?.angelUid && isUnicornType(getCardDef(c.cardId).type)
                );
                return hasGoodRevive ? reply(false, 'yes') : reply(true);
            }
            if (choice.handler === 'shark_self_sacrifice') {
                const hasOpp = state.players.some(
                    (p) =>
                        p.id !== playerId &&
                        !isPandaAffected(p) &&
                        p.stable.some((u) => canDestroyStableUnicorn(p, u, false))
                );
                return hasOpp ? reply(false, 'yes') : reply(true);
            }
            return reply(false, 'yes');
        }

        case 'discard_hand': {
            const uids = choice.handCardUids || me.hand.map((c) => c.uid);
            if (uids.length === 0) return reply(true);
            if (choice.optional && me.hand.length <= 2) return reply(true);
            const sorted = uids
                .map((uid) => me.hand.find((c) => c.uid === uid)!)
                .filter(Boolean)
                .sort((a, b) => getCardValue(a.cardId) - getCardValue(b.cardId));
            return reply(false, sorted[0]?.uid);
        }

        case 'select_hand_basic_unicorn': {
            const uids = choice.handCardUids || [];
            return uids.length > 0 ? reply(false, uids[0]) : reply(true);
        }

        case 'select_player': {
            const opts = choice.playerOptions || [];
            if (opts.length === 0) return reply(true);
            if (choice.handler === 'retarget_pick_player') {
                const cardUid = choice.meta?.cardUid;
                const zone = choice.meta?.zone;
                if (zone === 'downgrades') {
                    const bestOpp = opts
                        .map((id) => state.players.find((p) => p.id === id)!)
                        .sort((a, b) => getEffectiveUnicornCount(b) - getEffectiveUnicornCount(a))[0];
                    return reply(false, bestOpp?.id || opts[0]);
                }
                if (cardUid && opts.includes(playerId)) {
                    return reply(false, playerId);
                }
            }
            const best = opts
                .filter((id) => id !== playerId)
                .map((id) => state.players.find((p) => p.id === id)!)
                .sort((a, b) => {
                    if (choice.handler === 'unfair_bargain_pick_player') {
                        return b.hand.length - a.hand.length;
                    }
                    return getEffectiveUnicornCount(b) - getEffectiveUnicornCount(a);
                })[0];
            return reply(false, best?.id || opts[0]);
        }

        case 'select_opponent_hand_card': {
            const cards = choice.revealedCards?.cards || [];
            if (cards.length === 0) return reply(true);
            const best = [...cards].sort((a, b) => getCardValue(b.cardId) - getCardValue(a.cardId))[0];
            return reply(false, best.uid);
        }

        case 'select_pile_card': {
            const cards = choice.pileCards?.cards || [];
            if (cards.length === 0) return reply(true);
            const sorted = [...cards].sort((a, b) => getCardValue(b.cardId) - getCardValue(a.cardId));
            const nonLoop = sorted.filter((c) => c.cardId !== 'magical_dark_angel');
            const pick =
                choice.handler === 'discard_to_stable' && me.stable.length <= 1 && nonLoop.length > 0
                    ? nonLoop[0]
                    : sorted[0];
            return reply(false, pick.uid);
        }

        case 'select_board_card': {
            const opts = choice.boardOptions || [];
            if (opts.length === 0) return reply(true);

            if (choice.handler === 'chainsaw_or_targeted') {
                const ownDowngrade = opts.find((o) => o.ownerId === playerId && o.zone === 'downgrades');
                if (ownDowngrade) return reply(false, ownDowngrade.cardUid);
                const oppUpgrade = pickBestBoardOption(
                    state,
                    playerId,
                    opts.filter((o) => o.ownerId !== playerId && o.zone === 'upgrades'),
                    'harm'
                );
                if (oppUpgrade) return reply(false, oppUpgrade);
                return choice.optional ? reply(true) : reply(false, opts[0].cardUid);
            }

            if (choice.handler === 'retarget_pick_card') {
                const ownDg = opts.find((o) => o.ownerId === playerId && o.zone === 'downgrades');
                if (ownDg) return reply(false, ownDg.cardUid);
                const oppUp = opts.filter((o) => o.ownerId !== playerId && o.zone === 'upgrades');
                if (oppUp.length > 0) {
                    return reply(false, pickBestBoardOption(state, playerId, oppUp, 'harm') ?? opts[0].cardUid);
                }
                return reply(false, opts[0].cardUid);
            }

            if (choice.handler === 'sacrifice_card' || choice.handler === 'swap_pick_own') {
                if (choice.optional && opts.every((o) => o.zone === 'stable')) {
                    return reply(true);
                }
                return reply(false, pickBestBoardOption(state, playerId, opts, 'own_worst') ?? opts[0].cardUid);
            }

            if (choice.handler === 'destroy_card') {
                const byMagic = choice.meta?.byMagicCard === '1';
                const destroyableOppOpts = opts.filter((o) => {
                    if (o.ownerId === playerId) return false;
                    if (o.zone !== 'stable') return true;
                    const owner = state.players.find((p) => p.id === o.ownerId);
                    const inst = owner?.stable.find((c) => c.uid === o.cardUid);
                    return Boolean(owner && inst && canDestroyStableUnicorn(owner, inst, byMagic));
                });

                // 犀牛角獸：會直接跳過本回合抽牌與出牌，不可無腦發動
                if (choice.meta?.setSkipToEndTurn === '1') {
                    if (destroyableOppOpts.length === 0 || canWinWithHandThisTurn(state, me)) {
                        return reply(true);
                    }
                    const hasThreateningLeader = destroyableOppOpts.some((o) => {
                        const owner = state.players.find((p) => p.id === o.ownerId);
                        return Boolean(owner && getEffectiveUnicornCount(owner) >= WIN_UNICORN_COUNT - 2);
                    });
                    const bestHighValue = destroyableOppOpts.some((o) => {
                        const owner = state.players.find((p) => p.id === o.ownerId);
                        const inst = owner?.[o.zone].find((c) => c.uid === o.cardUid);
                        return Boolean(inst && getCardValue(inst.cardId) >= 70);
                    });
                    const hasUnicornInHand = getPlayableUnicornsInHand(state, me).length > 0;

                    if (!hasThreateningLeader && !(bestHighValue && !hasUnicornInHand)) {
                        return reply(true);
                    }
                    return reply(
                        false,
                        pickBestBoardOption(state, playerId, destroyableOppOpts, 'harm') ??
                        destroyableOppOpts[0].cardUid
                    );
                }

                if (choice.optional && destroyableOppOpts.length === 0) {
                    return reply(true);
                }
                const pool = destroyableOppOpts.length > 0 ? destroyableOppOpts : opts;
                return reply(false, pickBestBoardOption(state, playerId, pool, 'harm') ?? pool[0].cardUid);
            }

            if (
                choice.handler === 'back_kick_bounce' ||
                choice.handler === 'bounce_card' ||
                choice.handler === 'steal_unicorn' ||
                choice.handler === 'steal_upgrade' ||
                choice.handler === 'lasso_steal_unicorn' ||
                choice.handler === 'swap_pick_opp'
            ) {
                if (choice.optional && opts.every((o) => o.ownerId === playerId)) {
                    return reply(true);
                }
                return reply(false, pickBestBoardOption(state, playerId, opts, 'harm') ?? opts[0].cardUid);
            }

            return reply(false, opts[0].cardUid);
        }
    }
}