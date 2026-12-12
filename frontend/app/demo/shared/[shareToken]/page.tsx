import { DemoSharedBinder } from "./demo-shared-binder";

const STATIC_EXPORT_SHARE_TOKEN = "__static-export-placeholder__";

// Empty params would cache a route that needs session headers at runtime.
export const generateStaticParams =
  process.env.DEMO_EXPORT === "true"
    ? () => [{ shareToken: STATIC_EXPORT_SHARE_TOKEN }]
    : undefined;

export default async function DemoSharedBinderPage({
  params,
}: {
  params: Promise<{ shareToken: string }>;
}) {
  const { shareToken } = await params;
  return <DemoSharedBinder shareToken={shareToken} />;
}
