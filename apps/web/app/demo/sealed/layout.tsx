import type { Metadata } from "@/lib/metadata";

export const metadata: Metadata = {
  title: "Sealed Products",
};

export default function DemoSealedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
