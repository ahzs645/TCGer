import {
  tierRank,
  type PulledCard,
} from "../../pack-core/src/experience/pack-data";
import {
  rollPackClass,
  generatePackForClass,
} from "../../pack-core/src/experience/pack-events";
export {
  packOddsReference,
  possiblePackCards,
  PACK_VARIANTS,
  type PulledCard,
} from "../../pack-core/src/experience/pack-data";
export const sets: Record<string, string> = {
  swsh7: "Evolving Skies",
  me5: "Pitch Black",
  base1: "Base Set",
};
export function simulate(
  pool: string,
  count: number,
  id: string,
  random = Math.random,
) {
  if (!Object.hasOwn(sets, pool) || ![1, 5, 10].includes(count))
    throw new Error("Choose a supported pack and quantity.");
  const packClasses = Array.from({ length: count }, () =>
    rollPackClass(pool, random),
  );
  const packs = packClasses.map((kind) =>
    generatePackForClass(kind, false, pool, random).map((c) => ({
      ...c,
      cardId: c.id,
      collectorNumber: c.localId,
    })),
  );
  return {
    id,
    pool,
    packLabel: sets[pool],
    openedAt: new Date().toISOString(),
    packClasses,
    packs,
  };
}
export type Opening = ReturnType<typeof simulate>;
export const bestPull = (cards: PulledCard[]) =>
  cards.reduce((a, b) => (tierRank(b.tier) > tierRank(a.tier) ? b : a));
export function printing({
  id,
  name,
  tcg,
  setName,
  setCode,
  rarity,
  imageUrl,
  imageUrlSmall,
  localId,
}: PulledCard) {
  return {
    id,
    name,
    tcg,
    setName,
    setCode,
    rarity,
    imageUrl,
    imageUrlSmall,
    collectorNumber: localId,
  };
}
