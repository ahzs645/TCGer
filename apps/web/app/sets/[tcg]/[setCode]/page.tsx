import type { Metadata } from "@/lib/metadata";
import { notFound } from "@/lib/navigation";

import { AppShell } from "@/components/layout/app-shell";
import { SetDetail } from "@/components/sets/set-detail";
import type { TcgCode } from "@tcg/api-types";

const SUPPORTED_GAMES = new Set<TcgCode>([
  "yugioh",
  "magic",
  "pokemon",
  "onepiece",
  "lorcana",
  "dragonball",
]);

interface SetDetailPageProps {
  params: {
    tcg: string;
    setCode: string;
  };
}

export const metadata: Metadata = {
  title: "Set Explorer",
};

export default function SetDetailPage({ params }: SetDetailPageProps) {
  const { tcg, setCode } = params;
  if (!SUPPORTED_GAMES.has(tcg as TcgCode)) notFound();

  return (
    <AppShell>
      <SetDetail tcg={tcg as TcgCode} setCode={setCode} />
    </AppShell>
  );
}
