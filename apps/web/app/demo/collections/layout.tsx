import type { Metadata } from "@/lib/metadata";

export const metadata: Metadata = {
  title: "Collection Sandbox",
};

export default function DemoCollectionsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
