import type { Metadata } from "@/lib/metadata";

export const metadata: Metadata = {
  title: "Analytics",
};

export default function AnalyticsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
