// @tcger-feature {"id":"packOpening.browse","platform":"web","status":"implemented"}

import type { Metadata } from "@/lib/metadata";

import { AppShell } from "@/components/layout/app-shell";
import { PackOpening } from "@/components/packs/pack-opening";

export const metadata: Metadata = {
  title: "Pack Opening",
  description:
    "Choose a booster, tear it open in 3D, and reveal your cards one by one.",
};

export default function PackOpeningPage() {
  return (
    <AppShell fullBleed>
      <PackOpening />
    </AppShell>
  );
}
