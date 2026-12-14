import {
  CacheableResponsePlugin,
  ExpirationPlugin,
  NetworkFirst,
  type RouteMatchCallbackOptions,
  type RuntimeCaching,
} from "serwist";

/**
 * /pos debe abrir sin conexión (venta sin internet). Solo la navegación a /pos
 * exacta: /api/*, /probador y /api/probador/* nunca se cachean aquí.
 */
export const isPosNavigation = ({ request, url }: RouteMatchCallbackOptions): boolean =>
  request.mode === "navigate" && url.pathname === "/pos";

export const posRuntimeCaching: RuntimeCaching[] = [
  {
    matcher: isPosNavigation,
    handler: new NetworkFirst({
      cacheName: "pos-page",
      networkTimeoutSeconds: 4,
      plugins: [
        new CacheableResponsePlugin({ statuses: [200] }),
        new ExpirationPlugin({ maxEntries: 1 }),
      ],
    }),
  },
];

/** Nuestras reglas primero: Serwist usa la primera que coincide. */
export const buildRuntimeCaching = (defaults: RuntimeCaching[]): RuntimeCaching[] => [
  ...posRuntimeCaching,
  ...defaults,
];
