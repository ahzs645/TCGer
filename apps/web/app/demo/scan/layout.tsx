import type { Metadata } from "@/lib/metadata";

export const metadata: Metadata = {
  title: "Card Scan",
};

export default function DemoScanLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
