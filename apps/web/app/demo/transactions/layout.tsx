import type { Metadata } from "@/lib/metadata";

export const metadata: Metadata = {
  title: "Transactions",
};

export default function DemoTransactionsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
