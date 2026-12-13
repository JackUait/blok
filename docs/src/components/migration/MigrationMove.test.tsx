import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { I18nProvider } from "../../contexts/I18nContext";
import { MigrationMove } from "./MigrationMove";
import { CODEMOD_DRY_RUN_COMMAND } from "./migration-data";
import en from "../../i18n/en.json";

const renderMove = () =>
  render(
    <MemoryRouter>
      <I18nProvider>
        <MigrationMove />
      </I18nProvider>
    </MemoryRouter>
  );

describe("MigrationMove", () => {
  it("renders the codemod dry-run command", () => {
    renderMove();
    expect(screen.getByText(CODEMOD_DRY_RUN_COMMAND)).toBeInTheDocument();
  });

  it("shows the command in a dark terminal with a Copy key", () => {
    renderMove();
    const term = screen.getByText(CODEMOD_DRY_RUN_COMMAND).closest(".t-inst");
    expect(term).not.toBeNull();
    expect(screen.getByRole("button", { name: en.common.copy })).toHaveClass("in-key");
  });

  it("renders all three steps", () => {
    renderMove();
    for (const step of [en.migration.moveStep1, en.migration.moveStep2, en.migration.moveStep3]) {
      expect(screen.getByText(step)).toBeInTheDocument();
    }
  });

  it("links to the reference page", () => {
    renderMove();
    expect(screen.getByRole("link", { name: new RegExp(en.migration.moveReferenceLink) })).toHaveAttribute("href", "/migration/reference/");
  });
});
