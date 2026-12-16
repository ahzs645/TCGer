import { formatMoney } from "@/lib/format-money";

export const CONDITION_ORDER = ["MINT", "NM", "LP", "MP", "HP", "DMG"] as const;

export const CONDITION_COPY: Record<
  (typeof CONDITION_ORDER)[number],
  { label: string; color: string }
> = {
  MINT: { label: "Mint", color: "#10B981" },
  NM: { label: "Near Mint", color: "#22D3EE" },
  LP: { label: "Light Play", color: "#FACC15" },
  MP: { label: "Moderate Play", color: "#FB923C" },
  HP: { label: "Heavy Play", color: "#F87171" },
  DMG: { label: "Damaged", color: "#A855F7" },
};

export type ConditionCode = (typeof CONDITION_ORDER)[number];

// Stored conditions use any spelling the API accepts ("Near Mint", "LP",
// "Heavily Played"). These are the ones with an equivalent editor code.
const CONDITION_SPELLINGS: Record<string, ConditionCode> = {
  MINT: "MINT",
  M: "MINT",
  "NEAR MINT": "NM",
  NM: "NM",
  "LIGHTLY PLAYED": "LP",
  "LIGHT PLAYED": "LP",
  LP: "LP",
  "MODERATE PLAY": "MP",
  "MODERATELY PLAYED": "MP",
  MP: "MP",
  "HEAVY PLAY": "HP",
  "HEAVILY PLAYED": "HP",
  HP: "HP",
  DAMAGED: "DMG",
  DMG: "DMG",
};

/** The editor code for a stored condition, or null when it has no equivalent. */
export function conditionCode(value?: string | null): ConditionCode | null {
  return value ? (CONDITION_SPELLINGS[value.trim().toUpperCase()] ?? null) : null;
}

/**
 * What the condition control should show for a stored value. A spelling with
 * no equivalent code (such as "Excellent") is kept as written, so saving an
 * unrelated field never rewrites it.
 */
export function conditionDraft(value?: string | null): ConditionCode {
  return (conditionCode(value) ?? value?.trim() ?? "NM") as ConditionCode;
}

export function conditionScore(value?: string | null) {
  const code = conditionCode(value);
  return code ? CONDITION_ORDER.indexOf(code) : CONDITION_ORDER.length;
}

export function conditionRangeLabel(copies: { condition?: string | null }[]) {
  if (!copies.length) {
    return "No copies";
  }
  const filtered = copies
    .filter((copy) => copy.condition)
    .map((copy) => copy.condition!);
  if (!filtered.length) {
    return "Not specified";
  }
  const sorted = [...filtered].sort(
    (a, b) => conditionScore(a) - conditionScore(b),
  );
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  if (first === last) {
    return CONDITION_COPY[first as keyof typeof CONDITION_COPY]?.label ?? first;
  }
  const firstLabel =
    CONDITION_COPY[first as keyof typeof CONDITION_COPY]?.label ?? first;
  const lastLabel =
    CONDITION_COPY[last as keyof typeof CONDITION_COPY]?.label ?? last;
  return `${firstLabel} – ${lastLabel}`;
}

export function formatCurrency(value?: number) {
  if (value === undefined) {
    return "—";
  }
  return formatMoney(value);
}
