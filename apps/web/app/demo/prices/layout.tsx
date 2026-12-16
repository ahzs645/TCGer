import type { Metadata } from "@/lib/metadata";

export const metadata: Metadata = {
  title: "Price Tracker",
};

export default function DemoPricesLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
