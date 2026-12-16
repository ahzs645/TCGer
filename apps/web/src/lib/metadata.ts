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

/**
 * A string title is formatted by the nearest template above it. A layout's own
 * template applies to the segments below it, never to its own default.
 */
export function resolveTitle(chain: Array<Metadata | undefined>): string {
  let template: string | undefined;
  let title = "TCGer";
  for (const { title: next } of [ROOT, ...chain.filter((entry) => entry !== undefined)]) {
    if (next === undefined) continue;
    const format = (value: string) => (template ? template.replace(/%s/g, value) : value);
    if (typeof next === "string") {
      title = format(next);
      continue;
    }
    title = next.absolute ?? format(next.default);
    if (next.template !== undefined) template = next.template;
  }
  return title;
}
