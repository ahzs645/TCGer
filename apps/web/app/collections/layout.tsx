import type { Metadata } from "@/lib/metadata";

export const metadata: Metadata = {
  title: "Collections",
};

export default function CollectionsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
