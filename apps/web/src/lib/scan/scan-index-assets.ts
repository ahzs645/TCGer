export const PRODUCTION_SCAN_INDEX_ROOT =
  "https://assets.tcger.ahmadjalil.com/scan-index";

function trimTrailingSlash(value: string): string {
  return value.replace(/\/+$/, "");
}

// The Docker gateway reserves /api/ for Express. Its default CDN URL also
// appears on self-hosted builds, where the publisher does not grant CORS.
export function workspaceIndexRoot(
  origin: string,
  configured = process.env.NEXT_PUBLIC_SCAN_INDEX_BASE_URL?.trim(),
) {
  const root = configured && trimTrailingSlash(configured);
  if (root && root !== PRODUCTION_SCAN_INDEX_ROOT) return root;
  return origin === "https://tcger.ahmadjalil.com"
    ? PRODUCTION_SCAN_INDEX_ROOT
    : "/workspace/scan-index";
}

/**
 * Where this page loads recognition data. Development without a configured
 * root keeps reading a locally built index from public/scan-index.
 */
export const SCAN_INDEX_ROOT =
  process.env.NODE_ENV !== "production" &&
  !process.env.NEXT_PUBLIC_SCAN_INDEX_BASE_URL?.trim()
    ? "/scan-index"
    : workspaceIndexRoot(
        typeof window === "undefined"
          ? "https://tcger.ahmadjalil.com"
          : window.location.origin,
      );

/**
 * Resolve one publisher-controlled scan artifact against the configured CDN.
 * Legacy `/scan-index/...` model URLs remain valid when an old local artifact
 * is opened by a production build that now reads its index from R2.
 */
export function scanIndexAssetUrl(
  value: string,
  root: string = SCAN_INDEX_ROOT,
): string {
  const trimmed = value.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;

  const relative = trimmed.replace(/^\/scan-index\//, "").replace(/^\/+/, "");
  const parts = relative.split("/");
  if (
    !relative ||
    parts.some(
      (part) => !part || part === "." || part === ".." || part.includes("\\"),
    )
  ) {
    throw new Error(`Invalid scan-index artifact path: ${value}`);
  }

  return `${trimTrailingSlash(root)}/${parts
    .map((part) => encodeURIComponent(part))
    .join("/")}`;
}
