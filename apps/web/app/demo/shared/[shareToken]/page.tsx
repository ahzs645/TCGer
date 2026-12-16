import { DemoSharedBinder } from "./demo-shared-binder";

export default function DemoSharedBinderPage({
  params,
}: {
  params: { shareToken: string };
}) {
  return <DemoSharedBinder shareToken={params.shareToken} />;
}
