import type { Metadata } from "@/lib/metadata";

export const metadata: Metadata = {
  title: "Trades",
};

export default function DemoTradesLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
