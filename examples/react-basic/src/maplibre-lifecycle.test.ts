import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createSprite, parseSvgText } from "../../../src";
import { MapLibreSpriteTest } from "./MapLibreSpriteTest";

vi.mock("../../../src", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../src")>()),
  renderSpritePng: async () => new Blob(["png"], { type: "image/png" }),
}));

let root: Root | undefined;
afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  delete window.maplibregl;
  document.head
    .querySelectorAll("script[src*='maplibre-gl'],link[href*='maplibre-gl']")
    .forEach((node) => node.remove());
  vi.unstubAllGlobals();
});

describe("MapLibre sprite resource cleanup", () => {
  it.each([
    "unmount",
    "map-load-failure",
  ])("deletes a late publication after %s", async (scenario) => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const assets = new Set<string>();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let posted: string | undefined;
    vi.stubGlobal("fetch", async (url: string, options?: RequestInit) => {
      if (options?.method === "POST") {
        posted = url;
        await gate;
        assets.add(url);
      } else if (options?.method === "DELETE") {
        assets.delete(url);
      }
      return new Response(null, { status: 204 });
    });
    if (scenario === "unmount") {
      window.maplibregl = {
        Map: class {
          on() {}
          resize() {}
          remove() {}
        },
      };
    }
    const sprite = createSprite([parseSvgText('<svg width="16" height="16"/>', "icon.svg")]);
    root = createRoot(document.createElement("div"));
    await act(async () => root!.render(createElement(MapLibreSpriteTest, { sprite })));
    await act(async () => {
      await vi.waitFor(() => expect(posted).toBeDefined());
    });
    if (scenario === "unmount") {
      await act(async () => root!.unmount());
      root = undefined;
    } else {
      await act(async () =>
        document.head
          .querySelector<HTMLScriptElement>("script[src*='maplibre-gl']")!
          .dispatchEvent(new Event("error")),
      );
    }
    await act(async () => {
      release();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(assets.size).toBe(0);
  });
});
