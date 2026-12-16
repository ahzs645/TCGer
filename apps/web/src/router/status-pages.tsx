import { useEffect } from "react";

export function NotFoundPage() {
  useEffect(() => {
    document.title = "Page not found · TCGer";
  }, []);
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-2 bg-background p-6 text-center text-foreground">
      <h1 className="font-heading text-3xl font-semibold">404</h1>
      <p className="text-muted-foreground">This page could not be found.</p>
      <a className="text-sm underline underline-offset-4" href={`${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/`}>
        Return to TCGer
      </a>
    </main>
  );
}

export function RouteErrorPage({ error }: { error: unknown }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-2 bg-background p-6 text-center text-foreground">
      <h1 className="font-heading text-2xl font-semibold">Something went wrong</h1>
      <p className="text-muted-foreground">This page failed to load. Reload to try again.</p>
      <button type="button" className="text-sm underline underline-offset-4" onClick={() => window.location.reload()}>
        Reload
      </button>
    </main>
  );
}
