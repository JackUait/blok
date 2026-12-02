import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HalftoneDots } from "./HalftoneDots";

describe("HalftoneDots", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders a decorative, non-interactive canvas", () => {
    const { container } = render(<HalftoneDots />);
    const canvas = container.querySelector("canvas");
    expect(canvas).not.toBeNull();
    // Purely decorative — must be hidden from assistive tech and never swallow
    // pointer events from the controls underneath it.
    expect(canvas).toHaveAttribute("aria-hidden", "true");
    expect(canvas).toHaveClass("pointer-events-none");
  });

  it("forwards a className so the dot colour can be themed", () => {
    const { container } = render(<HalftoneDots className="text-foreground/[0.08]" />);
    expect(container.querySelector("canvas")).toHaveClass("text-foreground/[0.08]");
  });

  // jsdom gives a real context only when @napi-rs/canvas resolves, so each
  // branch forces its own answer instead of trusting the install.
  it("renders without a 2D context instead of throwing", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    expect(() => render(<HalftoneDots />)).not.toThrow();
  });

  it("mounts and unmounts with a 2D context without throwing", () => {
    const ctx = new Proxy({}, { get: () => () => undefined });
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      ctx as CanvasRenderingContext2D,
    );
    expect(() => render(<HalftoneDots />).unmount()).not.toThrow();
  });

  it("accepts a custom shape mix without throwing", () => {
    expect(() =>
      render(<HalftoneDots shapes={["ring", "plus", "diamond"]} />),
    ).not.toThrow();
  });
});
