import { PRODUCTION_SCAN_INDEX_ROOT } from "@/lib/scan/scan-index-assets";

// The scanner CDN only permits specific browser origins. Stream public model
// files to local and self-hosted workspaces without forwarding user credentials.
export async function GET(
  request: Request,
  context: { params: Promise<{ path: string[] }> },
) {
  const file = (await context.params).path.join("/");
  if (
    file !== "manifest.json" &&
    !/^objects\/[a-f0-9]{64}\.(json|bin|onnx)$/.test(file)
  ) {
    return new Response(null, { status: 404 });
  }
  const upstream = await fetch(PRODUCTION_SCAN_INDEX_ROOT + "/" + file, {
    signal: request.signal,
    cache: "no-store",
    redirect: "error",
  });
  if (!upstream.ok) {
    await upstream.body?.cancel();
    return new Response(null, { status: upstream.status });
  }
  return new Response(upstream.body, {
    headers: {
      "Content-Type": !file.endsWith(".json")
        ? "application/octet-stream"
        : "application/json",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
