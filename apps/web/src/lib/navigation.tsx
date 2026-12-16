// Navigation primitives for the app. Pages and components import these rather
// than the router library directly, so hrefs stay plain strings ("/path?x=1").
import { forwardRef, useMemo, type AnchorHTMLAttributes, type ReactNode } from "react";
import { Link as RouterLink, useLocation, useNavigate } from "react-router";

export interface NavigateOptions {
  /** Keep the current scroll position instead of returning to the top. */
  scroll?: boolean;
}

export interface AppRouter {
  push(href: string, options?: NavigateOptions): void;
  replace(href: string, options?: NavigateOptions): void;
  back(): void;
  forward(): void;
  refresh(): void;
  prefetch(href: string): void;
}

const isExternal = (href: string) => /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(href);

export interface LinkProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> {
  href: string;
  replace?: boolean;
  scroll?: boolean;
  /** Accepted for compatibility; routes load on demand. */
  prefetch?: boolean | null;
  children?: ReactNode;
}

export const Link = forwardRef<HTMLAnchorElement, LinkProps>(function Link(
  { href, replace, scroll, prefetch: _prefetch, children, ...rest },
  ref,
) {
  if (isExternal(href) || href.startsWith("#")) {
    return (
      <a ref={ref} href={href} {...rest}>
        {children}
      </a>
    );
  }
  return (
    <RouterLink ref={ref} to={href} replace={replace} preventScrollReset={scroll === false} {...rest}>
      {children}
    </RouterLink>
  );
});

export function useRouter(): AppRouter {
  const navigate = useNavigate();
  return useMemo<AppRouter>(
    () => ({
      push: (href, options) => {
        if (isExternal(href)) window.location.assign(href);
        else void navigate(href, { preventScrollReset: options?.scroll === false });
      },
      replace: (href, options) => {
        if (isExternal(href)) window.location.replace(href);
        else void navigate(href, { replace: true, preventScrollReset: options?.scroll === false });
      },
      back: () => void navigate(-1),
      forward: () => void navigate(1),
      refresh: () => void navigate(0),
      prefetch: () => {},
    }),
    [navigate],
  );
}

/** Current path without the deployment base path or a trailing slash. */
export function usePathname(): string {
  const { pathname } = useLocation();
  return pathname.length > 1 ? pathname.replace(/\/+$/, "") || "/" : pathname;
}

export function useSearchParams(): URLSearchParams {
  const { search } = useLocation();
  return useMemo(() => new URLSearchParams(search), [search]);
}

export class NotFoundError extends Error {
  constructor() {
    super("Not found");
    this.name = "NotFoundError";
  }
}

/** Render the not-found page in place of the current route. */
export function notFound(): never {
  throw new NotFoundError();
}
