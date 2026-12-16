import type { Metadata } from "@/lib/metadata";

export const metadata: Metadata = {
  title: "Activity",
};

export default function DemoActivityLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
