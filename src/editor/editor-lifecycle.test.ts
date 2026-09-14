import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MapSpriteEditor } from "./map-sprite-editor";
import { parseSvgText } from "../core";

const svg =
  '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="10"><rect width="20" height="10"/></svg>';
const editors: MapSpriteEditor[] = [];
const images: DeferredImage[] = [];
class DeferredImage {
  onload?: () => void;
  onerror?: () => void;
  set src(_value: string) {
    images.push(this);
  }
}

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy();
  images.length = 0;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setup() {
  const container = document.createElement("div");
  const onError = vi.fn();
  const onChange = vi.fn();
  const editor = new MapSpriteEditor({
    container,
    icons: [parseSvgText(svg, "a.svg"), parseSvgText(svg, "b.svg")],
    onError,
    onChange,
  });
  editors.push(editor);
  return { container, editor, onError, onChange };
}

function selectCanvasIcon(container: HTMLElement, editor: MapSpriteEditor, name: string) {
  const sprite = editor.getState().sprite;
  const icon = sprite.icons.find((icon) => icon.name === name)!;
  const canvas = container.querySelector("canvas")!;
  vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue({
    left: 0,
    top: 0,
    width: sprite.width,
    height: sprite.height,
  } as DOMRect);
  canvas.dispatchEvent(
    new MouseEvent("mousedown", { clientX: icon.x + 2, clientY: icon.y + 2, bubbles: true }),
  );
}

function startImport(container: HTMLElement) {
  let resolve!: (value: string) => void;
  let reject!: (error: Error) => void;
  const text = new Promise<string>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  const file = new File([svg], "late.svg", { type: "image/svg+xml" });
  Object.defineProperty(file, "text", { value: () => text });
  const event = new Event("drop", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "dataTransfer", { value: { files: [file] } });
  container.querySelector(".mse-stage")!.dispatchEvent(event);
  return { resolve, reject };
}

describe("editor selection and lifecycle", () => {
  it("keeps canvas selection, details and rotation target in sync without replacing the canvas", () => {
    const { container, editor } = setup();
    const canvas = container.querySelector("canvas");
    selectCanvasIcon(container, editor, "a");
    expect(container.querySelector("canvas")).toBe(canvas);
    expect(container.querySelector(".mse-details dd")?.textContent).toBe("a");
    container.querySelectorAll<HTMLButtonElement>(".mse-row")[1].click();
    const currentCanvas = container.querySelector("canvas");
    selectCanvasIcon(container, editor, "a");
    expect(container.querySelector("canvas")).toBe(currentCanvas);
    expect(container.querySelector(".mse-details dd")?.textContent).toBe("a");
    expect(container.querySelector(".mse-row.is-selected strong")?.textContent).toBe("a");
    container.querySelector<HTMLButtonElement>(".mse-rotate-right")!.click();
    expect(editor.getState().icons.map((icon) => icon.rotation ?? 0)).toEqual([90, 0]);
  });

  it.each([
    "destroy",
    "clear",
    "replace",
  ] as const)("ignores a pending import after %s", async (action) => {
    const { container, editor, onChange } = setup();
    const pending = startImport(container);
    if (action === "destroy") editor.destroy();
    else if (action === "clear") container.querySelector<HTMLButtonElement>(".mse-clear")!.click();
    else editor.setIcons([parseSvgText(svg, "replacement.svg")]);
    const expected = editor.getState().icons.map((icon) => icon.name);
    const calls = onChange.mock.calls.length;
    pending.resolve(svg);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(editor.getState().icons.map((icon) => icon.name)).toEqual(expected);
    expect(onChange).toHaveBeenCalledTimes(calls);
    if (action === "destroy") expect(container.innerHTML).toBe("");
  });

  it("does not report a stale import failure after destroy", async () => {
    const { container, editor, onError } = setup();
    const pending = startImport(container);
    editor.destroy();
    pending.reject(new Error("late failure"));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(onError).not.toHaveBeenCalled();
    expect(container.innerHTML).toBe("");
  });

  it("only paints the latest frame when image loading overlaps selection", async () => {
    const context = {
      setTransform: vi.fn(),
      clearRect: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      translate: vi.fn(),
      drawImage: vi.fn(),
      strokeRect: vi.fn(),
    };
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(
      context as unknown as CanvasRenderingContext2D,
    );
    vi.stubGlobal("Image", DeferredImage);
    const { container, editor } = setup();
    selectCanvasIcon(container, editor, "a");
    images[0].onload!();
    await vi.waitFor(() => expect(context.drawImage).toHaveBeenCalledTimes(2));
  });

  it("reports decode failure once without a redraw loop", async () => {
    const context = { setTransform: vi.fn(), clearRect: vi.fn() };
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(
      context as unknown as CanvasRenderingContext2D,
    );
    vi.stubGlobal("Image", DeferredImage);
    const { container, onError } = setup();
    images[0].onerror!();
    await vi.waitFor(() => expect(onError).toHaveBeenCalledOnce());
    expect(container.querySelector(".mse-message")?.textContent).toContain(
      "Unable to draw SVG preview",
    );
    expect(images).toHaveLength(1);
  });
});
