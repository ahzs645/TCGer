import type { NativeActions, ScanChoice } from "./operations";

// Luminance profiles of the six existing frontend/public/card-backs assets.
// A 12 x 12 grid with the outer ring removed ignores the sleeve and border.
// Each pair of hex digits is one cell's mean luma, in row-major order.
// The web test checks these against the original assets, including rotations.
const profiles = [
  "0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c378d332c88400c0c0c0c3c8b3e338a4b0c0c13808216798417708619126063155d6a155b71170c0c45a9483ba5520c0c0c0c2b642c2865370c0c0c0c0c0c0c0c0c0c0c0c101010100f110f110f10", // dragonball.jpg
  "15354f3725211b2c250f1a550f0f1f2c10275b3e5b12278b5c6897411d2e2d2f7c558b98487721322c0f4f944b4ca13f0a4948400d29585d4f19053e1d62483b372312260632082b0b19231d2613161b132018273c2b1c12300e37222211080608513a28", // lorcana.png
  "352e3c54605e594a4e5330495759565953574e4e38586156575d58595e4b47605b5d5f626261615554626260666661626359556262626261606061584a616062635e6064625036616063615f626162392b436162656361614d3733304052615f53443e3e", // magic.png
  "313234353c3d34353231333546554d4f5d5535343543564d48565f554832355a444b604e4e485c32344b4f61824f4e4c5031313a5774545650533c3332343a3d40423f363533498976764f72726a6d4736584856524d605a4d3f31333433333435333133", // onepiece.jpg
  "5d837a8286748e8c889b558b848a7a7780858e915e6aa8bcb791724b485b70a1dc8a706c9590584aa7ccc28655bab295a74851abcfb996b9caa8d497454c94af9fafb2c6a96f5348435a78afc8b45e5497877e7c7780817e8a4ba5979b92738581737e5b", // pokemon.png
  "0f23302314100b0f18140d121c131517140e1b0e1011100c0604110e071f12060d0500000108131a100b070100000003171318160403000000041414201107030000030c1b12220b0b0b0403040d0c162611100a0910100d1d2214100c160f0b0f44734b", // yugioh.png
];

function normalize(values: number[]) {
  const mean = values.reduce((sum, n) => sum + n, 0) / values.length;
  const centered = values.map((n) => n - mean);
  const length = Math.hypot(...centered);
  return length ? centered.map((v) => v / length) : [];
}

// Precompute all four orientations. Mirrored scans and upside-down cards
// should be rejected before any collector-number or set-code confirmation.
const templates = profiles.flatMap((hex) => {
  let row = normalize(hex.match(/../g)!.map((s) => parseInt(s, 16)));
  const variants: number[][] = [];
  for (let i = 0; i < 4; i++) {
    variants.push(
      row,
      row.map((_, j) => row[j + 9 - 2 * (j % 10)]),
    );
    row = row.map((_, j) => row[(9 - (j % 10)) * 10 + Math.floor(j / 10)]);
  }
  return variants;
});

export function isCardBack(sample: number[]) {
  if (sample.length !== 100) return false;
  const query = normalize(sample);
  if (!query.length) return false;
  // Normalized correlation ignores uniform brightness and gain changes.
  // Require close spatial agreement across the interior of the card.
  return templates.some((template) => {
    let score = 0;
    for (let i = 0; i < 100; i++) score += query[i] * template[i];
    return score >= 0.91;
  });
}

export function rejectedBack(): ScanChoice {
  return {
    cards: [],
    confidence: 0,
    reviewRequired: true,
    clearFrame: false,
    diagnostics: { reason: "card-back" },
  };
}

// Native adapters reuse the thumbnail already decoded for contrast. Strip
// the local sample here so it never travels to a recording or a saved card.
export function filterCardBack({
  backSample,
  ...choice
}: NativeActions["recognize"]): ScanChoice {
  return backSample && isCardBack(backSample) ? rejectedBack() : choice;
}
