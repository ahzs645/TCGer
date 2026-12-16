import type { Metadata } from "@/lib/metadata";

export const metadata: Metadata = {
  title: "Decks",
};

export default function DemoDecksLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
