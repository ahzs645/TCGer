import { notFound } from "next/navigation";

import { AppShell } from "@/components/layout/app-shell";
import { SetDetail } from "@/components/sets/set-detail";
import { getStaticSetParams } from "@/lib/sets/static-params";
import type { TcgCode } from "@tcg/api-types";

const SUPPORTED_GAMES = new Set<TcgCode>([
  "yugioh",
  "magic",
  "pokemon",
  "onepiece",
  "lorcana",
  "dragonball",
]);

// An empty array enables on-demand static generation. The server layout
// needs the current request's session headers, so only export a generator
// for the static demo build.
export const generateStaticParams =
  process.env.DEMO_EXPORT === "true" ? getStaticSetParams : undefined;

interface DemoSetDetailPageProps {
  params: Promise<{
    tcg: string;
    setCode: string;
  }>;
}

export default async function DemoSetDetailPage({
  params,
}: DemoSetDetailPageProps) {
  const { tcg, setCode } = await params;
  if (!SUPPORTED_GAMES.has(tcg as TcgCode)) notFound();

  return (
    <AppShell>
      <SetDetail tcg={tcg as TcgCode} setCode={setCode} />
    </AppShell>
  );
}
