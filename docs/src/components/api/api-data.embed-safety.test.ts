import { describe, it, expect } from "vitest";
import { API_SECTIONS } from "./api-data";
import { MODULE_ORDER } from "./api-nav";
import en from "../../i18n/en.json";

/**
 * The "Embedding any URL safely" guide. Its body lives only in the bundles
 * (`api.embedSafety.<part>.body`). This file pins it, and pins the measured
 * claims a host acts on.
 */
type Bundle = Record<string, unknown>;

const at = (bundle: Bundle, key: string): string | undefined => {
  const found = key.split(".").reduce<unknown>(
    (node, part) => (node !== null && typeof node === "object" ? (node as Bundle)[part] : undefined),
    bundle,
  );

  return typeof found === "string" ? found : undefined;
};

const GUIDE_PARTS = ["whatBlokDoes", "frameSrc", "ownPages", "popups", "permissions", "uploads", "frameCheck", "measured"] as const;

const EN = en as Bundle;

const body = (bundle: Bundle, part: (typeof GUIDE_PARTS)[number]): string =>
  at(bundle, `api.embedSafety.${part}.body`) ?? "";

describe("embed safety guide", () => {
  it("is a guide page in the sidebar", () => {
    expect(API_SECTIONS.find((s) => s.id === "embed-safety")?.customType).toBe("embed-safety");
    expect(MODULE_ORDER).toContain("embed-safety");
  });

  it.each(GUIDE_PARTS)("carries the %s part", (part) => {
    for (const field of ["title", "body"]) {
      const key = `api.embedSafety.${part}.${field}`;

      expect(at(EN, key), key).toBeDefined();
    }
  });

  it("says only COOP same-origin stopped the Firefox popup", () => {
    const text = body(EN, "popups");

    expect(text).toContain("`Cross-Origin-Opener-Policy: same-origin`");
    expect(text).toContain("`same-origin-allow-popups`");
    expect(text).toContain("Firefox");
    expect(text).toContain("allow-popups-to-escape-sandbox");
  });

  it("names the CSP directives a host sets", () => {
    expect(body(EN, "frameSrc")).toContain("`frame-src`");
    expect(body(EN, "ownPages")).toContain("`frame-ancestors 'self'`");
    expect(body(EN, "permissions")).toContain("`Permissions-Policy`");
  });

  it("points at the server's frame check", () => {
    const text = body(EN, "frameCheck");

    expect(text).toContain("`GET /frame-check`");
    expect(text).toContain("`linkPaste.checkEmbed`");
  });

  it("says only media players let popups escape, and COOP still matters for them", () => {
    const text = body(EN, "popups");

    expect(text).toContain("YouTube");
    expect(text).toContain("CodePen");
    expect(text).toContain("`allow-popups-to-escape-sandbox`");
  });

  it("says a generic embed source must be an absolute https:// URL", () => {
    const text = body(EN, "whatBlokDoes");

    expect(text).toContain("`https://`");
    expect(text).toContain("`https:/x`");
  });

  it("says a no-uploader SVG image is a data: URL shown only in <img>", () => {
    expect(body(EN, "whatBlokDoes")).toContain("`data:image/svg+xml`");
    expect(body(EN, "uploads")).toContain("`data:image/svg+xml`");
    expect(body(EN, "measured")).toContain("SVG");
  });

  it("says a frame cannot take focus on its own, and names the Firefox gap", () => {
    const text = body(EN, "whatBlokDoes");

    expect(text).toContain("Tab");
    expect(text).toContain("Firefox");
  });

  it("gives the frame size limits and the default size", () => {
    const text = body(EN, "whatBlokDoes");

    expect(text).toContain("0.1 ");
    expect(text).toContain("580×320");
  });

  it("says exports trust the service name and player sandbox only for the provider", () => {
    const text = body(EN, "whatBlokDoes");

    expect(text).toContain("`blocksToHtml`");
    expect(text).toContain("`blocksToMarkdown`");
    expect(text).toContain("`transformUrl`");
  });

  it("says host lists match an IPv4 address written as IPv6, and hostless documents", () => {
    const text = body(EN, "ownPages");

    expect(text).toContain("`[::ffff:10.0.0.1]`");
    expect(text).toContain("`about:srcdoc`");
  });

  it("lists the host list entry forms on the linkPaste option", () => {
    const text = at(EN, "api.configuration.table.linkPaste.description") ?? "";

    expect(text).toContain("`https://good.com:8443`");
    expect(text).toContain("`bücher.de`");
    expect(text).toContain("`::1`");
  });
});
