import type { Metadata } from "@/lib/metadata";

export const metadata: Metadata = {
  title: "Dashboard",
};

export default function DemoDashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
