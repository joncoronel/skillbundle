import { lazy, Suspense, type ComponentType, type ReactNode } from "react";

// `next/dynamic` as React.lazy. `ssr: false` is honoured by rendering the
// loading fallback on the server.

type Options = { ssr?: boolean; loading?: () => ReactNode };

export default function dynamic<P extends object>(
  load: () => Promise<ComponentType<P> | { default: ComponentType<P> }>,
  options: Options = {},
) {
  const Lazy = lazy(async () => {
    const mod = await load();
    return "default" in mod ? mod : { default: mod };
  });
  const fallback = options.loading?.() ?? null;
  return function Dynamic(props: P) {
    if (options.ssr === false && typeof window === "undefined") return fallback;
    return (
      <Suspense fallback={fallback}>
        <Lazy {...props} />
      </Suspense>
    );
  };
}
