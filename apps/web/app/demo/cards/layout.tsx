import type { Metadata } from "@/lib/metadata";

export const metadata: Metadata = {
  title: "Card Explorer",
};

export default function DemoCardsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
