import { describe, it, expect } from "vitest";
import { CacheableResponsePlugin, ExpirationPlugin, NetworkFirst } from "serwist";
import { buildRuntimeCaching, isPosNavigation, posRuntimeCaching } from "../runtime-caching";

const match = (mode: string, path: string) =>
  isPosNavigation({
    request: { mode } as Request,
    url: new URL(path, "https://loloshop.test"),
  } as Parameters<typeof isPosNavigation>[0]);

describe("runtime caching de /pos (Serwist)", () => {
  const rule = posRuntimeCaching[0];

  it("regla /pos: NetworkFirst en caché pos-page, timeout 4 s, solo 200, 1 entrada", () => {
    expect(posRuntimeCaching).toHaveLength(1);
    expect(rule.matcher).toBe(isPosNavigation);
    const handler = rule.handler as NetworkFirst;
    expect(handler).toBeInstanceOf(NetworkFirst);
    expect(handler.cacheName).toBe("pos-page");
    expect((handler as unknown as { _networkTimeoutSeconds: number })._networkTimeoutSeconds).toBe(4);
    expect(handler.plugins.some((p) => p instanceof CacheableResponsePlugin)).toBe(true);
    expect(handler.plugins.some((p) => p instanceof ExpirationPlugin)).toBe(true);
  });

  it("solo coincide con navegaciones a /pos (no /api ni /posx)", () => {
    expect(match("navigate", "/pos")).toBe(true);
    expect(match("cors", "/pos")).toBe(false);
    expect(match("navigate", "/posx")).toBe(false);
    expect(match("navigate", "/pos/otra")).toBe(false);
    expect(match("navigate", "/api/pos")).toBe(false);
    expect(match("navigate", "/api/probador/x")).toBe(false);
    expect(match("navigate", "/probador")).toBe(false);
  });

  it("nuestra regla va primero y las reglas por omisión después", () => {
    const defaults = [{ matcher: () => true, handler: new NetworkFirst() }];
    const all = buildRuntimeCaching(defaults);
    expect(all[0]).toBe(rule);
    expect(all.slice(1)).toEqual(defaults);
  });
});
