// Route titles. A page or layout module may export `metadata`; the router
// resolves the document title from the layouts above a page and the page itself.
export interface Metadata {
  title?: string | { default: string; template?: string; absolute?: string };
  description?: string;
}

const ROOT: Metadata = {
  // A template so every route can set a short title and still read as
  // "<page> · TCGer" in the tab, history and shared links.
  title: { default: "TCGer", template: "%s · TCGer" },
};

export interface SegmentMetadata {
  /** Number of path segments between app/ and the file's directory. */
  depth: number;
  metadata?: Metadata;
}

/**
 * A title is formatted by the nearest template from a layout in a shallower
 * segment. A layout's template never applies to its own default, nor to the
 * page that sits in the same directory as that layout.
 */
export function resolveTitle(layouts: SegmentMetadata[], page?: SegmentMetadata): string {
  const templates: Array<{ depth: number; template: string }> = [];
  let title = "TCGer";
  const entries = [{ depth: 0, metadata: ROOT }, ...layouts, ...(page ? [page] : [])];
  for (const { depth, metadata } of entries) {
    const next = metadata?.title;
    if (next === undefined) continue;
    const template = templates.findLast((entry) => entry.depth < depth)?.template;
    const format = (value: string) => (template ? template.replace(/%s/g, value) : value);
    if (typeof next === "string") {
      title = format(next);
      continue;
    }
    title = next.absolute ?? format(next.default);
    if (next.template !== undefined) templates.push({ depth, template: next.template });
  }
  return title;
}
