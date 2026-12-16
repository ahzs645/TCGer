import type { Metadata } from "@/lib/metadata";

export const metadata: Metadata = {
  title: "Collection Guides",
};

export default function GuidesLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
