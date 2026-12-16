// @tcger-feature {"id":"codes.vault","platform":"web","status":"implemented"}

import type { Metadata } from "@/lib/metadata";
import { OnlineCodesContent } from "@/components/online-codes/online-codes-content";

export const metadata: Metadata = {
  title: "Code Vault",
};

export default function OnlineCodesPage() {
  return <OnlineCodesContent />;
}
