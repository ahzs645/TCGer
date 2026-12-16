import type { Metadata } from "@/lib/metadata";

export const metadata: Metadata = {
  title: "Set Explorer",
};

export default function DemoSetsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
