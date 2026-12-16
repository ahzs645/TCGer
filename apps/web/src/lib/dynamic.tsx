import { lazy, Suspense, type ComponentType, type JSX, type ReactNode } from "react";

interface DynamicOptions {
  loading?: () => ReactNode;
  /** Accepted for compatibility; the app renders in the browser only. */
  ssr?: boolean;
}

/** Load a component on first render, showing `loading` until it arrives. */
export default function dynamic<Props extends object>(
  loader: () => Promise<ComponentType<Props> | { default: ComponentType<Props> }>,
  options: DynamicOptions = {},
): ComponentType<Props> {
  const Lazy = lazy(async () => {
    const loaded = await loader();
    return typeof loaded === "function" ? { default: loaded } : loaded;
  });
  const Loading = options.loading;
  return function DynamicComponent(props: Props) {
    return (
      <Suspense fallback={Loading ? <Loading /> : null}>
        <Lazy {...(props as Props & JSX.IntrinsicAttributes)} />
      </Suspense>
    );
  };
}
