import { getCardDef } from '../../shared/cards/coreDeck';
import type { CardInstance, PlayerGameState } from '../../shared/types';

export function hasUpgrade(player: PlayerGameState, cardId: string): boolean {
    return player.upgrades.some((c) => c.cardId === cardId);
}

export function hasDowngrade(player: PlayerGameState, cardId: string): boolean {
    return player.downgrades.some((c) => c.cardId === cardId);
}

export function isPandaAffected(player: PlayerGameState): boolean {
    return hasDowngrade(player, 'downgrade_pandamonium');
}

export function isBlindingLightActive(player: PlayerGameState): boolean {
    return hasDowngrade(player, 'downgrade_blinding_light');
}

export function hasActiveUnicornSkill(owner: PlayerGameState): boolean {
    return !isPandaAffected(owner) && !isBlindingLightActive(owner);
}

export function hasActiveStableCard(player: PlayerGameState, cardId: string): boolean {
    return hasActiveUnicornSkill(player) && player.stable.some((c) => c.cardId === cardId);
}

export function getEffectiveUnicornCount(player: PlayerGameState): number {
    if (isPandaAffected(player)) return 0;
    if (isBlindingLightActive(player)) return player.stable.length;
    return player.stable.reduce((sum, inst) => {
        const def = getCardDef(inst.cardId);
        return sum + (def.unicornValue ?? 1);
    }, 0);
}

export function canPlayerPlayNeigh(player: PlayerGameState): boolean {
    if (hasDowngrade(player, 'downgrade_slowdown')) return false;
    if (hasActiveStableCard(player, 'magical_ginormous')) return false;
    return true;
}

export function canCardBeNeighed(caster: PlayerGameState): boolean {
    return !hasUpgrade(caster, 'upgrade_yay');
}

export function canDestroyStableUnicorn(
    owner: PlayerGameState,
    card: CardInstance,
    byMagicCard = false
): boolean {
    if (hasUpgrade(owner, 'upgrade_rainbow_aura')) return false;
    if (byMagicCard && card.cardId === 'magical_kittencorn' && hasActiveUnicornSkill(owner)) {
        return false;
    }
    return true;
}

export function getMaxPlaysPerTurn(player: PlayerGameState): number {
    return hasUpgrade(player, 'upgrade_double_dutch') ? 2 : 1;
}

export function getHandLimit(player: PlayerGameState): number {
    return hasDowngrade(player, 'downgrade_tiny_hands') ? 5 : 7;
}

export function isHandRevealed(player: PlayerGameState): boolean {
    return hasDowngrade(player, 'downgrade_nanny_cam');
}

export function isTinyStableOverflow(player: PlayerGameState): boolean {
    return hasDowngrade(player, 'downgrade_tiny_stable') && !isPandaAffected(player) && player.stable.length > 5;
}

export function canPlayUpgradeCard(player: PlayerGameState): boolean {
    return !hasDowngrade(player, 'downgrade_broken_stable');
}

export function canPlayMagicCard(player: PlayerGameState): boolean {
    return !hasDowngrade(player, 'downgrade_blackout');
}

export function canPlayBasicUnicorn(allPlayers: PlayerGameState[], caster: PlayerGameState): boolean {
    return !allPlayers.some(
        (p) => p.id !== caster.id && hasActiveStableCard(p, 'magical_queen_bee')
    );
}

export function hasBarbedWire(player: PlayerGameState): boolean {
    return hasDowngrade(player, 'downgrade_barbed_wire');
}