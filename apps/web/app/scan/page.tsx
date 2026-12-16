// @tcger-feature {"id":"scanner.identify","platform":"web","status":"partial","limitation":"Recognition engines and developer scenarios do not yet have equivalent coverage across all runtimes."}
// @tcger-feature {"id":"scanner.engine.automatic","platform":"web","status":"partial","limitation":"Automatic cross-engine and cross-game selection is not equivalent across runtimes."}

import type { Metadata } from "@/lib/metadata";
import { AppShell } from "@/components/layout/app-shell";
import { CardScanPanel } from "@/components/scan/card-scan-panel";
import { ScannerWorkbench } from "@/components/scan/scanner-workbench";
import { VideoScanLab } from "@/components/scan/video-scan-lab";
import { SharedScanSessionPanel } from "@/components/scan/shared-scan-session";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export const metadata: Metadata = {
  title: "Card Scan",
};

export default function ScanPage() {
  return (
    <AppShell data-oid="i0gp:l1">
      <div className="space-y-6" data-oid="0.mgr8_">
        <div className="space-y-2" data-oid="6cc9971">
          <div className="flex items-center gap-2" data-oid="3cd3c:j">
            <h1
              className="text-3xl font-heading font-semibold"
              data-oid="21-py.b"
            >
              Card Scan
            </h1>
          </div>
          <p
            className="max-w-3xl text-sm text-muted-foreground"
            data-oid="ce33h2j"
          >
            Scan a camera capture, single photo, or binder page. Precision
            (server) improves final card outlines when connected; choose On this
            device for local processing. Experimental video scanning runs
            locally.
          </p>
        </div>
        <Tabs defaultValue="camera" className="space-y-4">
          <TabsList className="grid w-full max-w-xl grid-cols-4">
            <TabsTrigger value="camera">Camera &amp; pages</TabsTrigger>
            <TabsTrigger value="video">Video Mode</TabsTrigger>
            <TabsTrigger value="image">Image Mode</TabsTrigger>
            <TabsTrigger value="shared">Shared Session</TabsTrigger>
          </TabsList>

          <TabsContent value="camera">
            <ScannerWorkbench />
          </TabsContent>
          <TabsContent value="video" className="space-y-3">
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <h2 className="text-2xl font-heading font-semibold">
                  Video Scan
                </h2>
                <Badge variant="secondary">Experimental</Badge>
              </div>
              <p className="max-w-3xl text-sm text-muted-foreground">
                Browser-side scanner for local video files. By default it runs
                the on-device ArcFace embedding models — fully client-side, no
                sign-in — drawing live track overlays and the current best match
                without sending any frame to the server.
              </p>
            </div>
            <VideoScanLab />
          </TabsContent>

          <TabsContent value="image" className="space-y-3">
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <h2 className="text-2xl font-heading font-semibold">
                  Image Scan
                </h2>
                <Badge variant="outline">Single photo</Badge>
              </div>
              <p className="max-w-3xl text-sm text-muted-foreground">
                Upload one card photo, check its outline, and review its exact
                printing. This uses the same processing choice as Camera &amp;
                pages, including the on-device option.
              </p>
            </div>
            <CardScanPanel data-oid="ojjtkru" />
          </TabsContent>

          <TabsContent value="shared" className="space-y-3">
            <SharedScanSessionPanel />
          </TabsContent>
        </Tabs>
      </div>
    </AppShell>
  );
}
