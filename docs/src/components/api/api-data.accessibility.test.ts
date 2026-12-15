import { describe, it, expect } from "vitest";
import { API_SECTIONS } from "./api-data";
import { MODULE_ORDER } from "./api-nav";
import en from "../../i18n/en.json";

/**
 * The accessibility guide. Its body lives only in the bundle
 * (`api.accessibility.<part>.body`). This file pins its parts and the names a
 * host acts on.
 */
type Bundle = Record<string, unknown>;

const at = (bundle: Bundle, key: string): string | undefined => {
  const found = key.split(".").reduce<unknown>(
    (node, part) => (node !== null && typeof node === "object" ? (node as Bundle)[part] : undefined),
    bundle,
  );

  return typeof found === "string" ? found : undefined;
};

const GUIDE_PARTS = ["overview", "keyboard", "announcements", "roles", "focus", "motion", "translate", "customTools", "gaps", "testing"] as const;

const EN = en as Bundle;

const body = (part: (typeof GUIDE_PARTS)[number]): string =>
  at(EN, `api.accessibility.${part}.body`) ?? "";

describe("accessibility guide", () => {
  it("is a guide page in the sidebar", () => {
    expect(API_SECTIONS.find((s) => s.id === "accessibility")?.customType).toBe("accessibility");
    expect(MODULE_ORDER).toContain("accessibility");
  });

  it.each(GUIDE_PARTS)("carries the %s part", (part) => {
    for (const field of ["title", "body"]) {
      const key = `api.accessibility.${part}.${field}`;

      expect(at(EN, key), key).toBeDefined();
    }
  });

  it("names the keyboard ways into the toolbar, the block menu and block moves", () => {
    const text = body("keyboard");

    expect(text).toContain("`Alt+F10`");
    expect(text).toContain("`Shift+F10`");
    expect(text).toContain("`Cmd+Shift+↑`");
    expect(text).toContain("`Escape`");
  });

  it("says how a host speaks through the announcer", () => {
    expect(body("announcements")).toContain("`announce`");
    expect(body("announcements")).toContain("`blocks.scrollToBlock(id)`");
  });

  it("names the i18n key prefix and the config key that overrides it", () => {
    const text = body("translate");

    expect(text).toContain("`a11y.`");
    expect(text).toContain("`i18n.messages`");
  });

  it("names the focus ring token and the keyboard owner attribute", () => {
    expect(body("focus")).toContain("`--blok-blue-line-focus`");
    expect(body("customTools")).toContain("`data-blok-keyboard-owner`");
  });

  it("states that forced colors mode has no support yet", () => {
    expect(body("gaps")).toContain("forced colors");
  });
});
