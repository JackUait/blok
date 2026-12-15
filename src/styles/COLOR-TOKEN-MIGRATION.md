# Color token migration

Blok paints every part with the Notion token Notion uses for that job. The old component color variables are removed.

- If you set or read one of the old names in your CSS, use the new name.
- Set a token with a rule on `[data-blok-interface]` (Blok's own rules have zero specificity, so yours wins). A value set on an outer element does not reach in: Blok declares every token on its own root. `--blok-placeholder-color` was the one name that worked from an outer element; set `--blok-text-off-overlay` on `[data-blok-interface]` instead.
- Where one old name now paints several jobs, the new names are listed in order of use. Pick the one for your part.
- "computed" means the part computes its hover or press from its own token. There is no variable to set.
- "internal" means the value is a private `--_blok-*` variable now. Set the token it is computed from instead.
- Saved documents keep working. Colors saved as `var(--blok-color-<name>-text|bg)` still load, and are rewritten to the new names.

| Old | New | Note |
| --- | --- | --- |
| `--blok-accent` | removed | nothing read it |
| `--blok-active-icon` | `--blok-blue-fill-accent`, `--blok-blue-line-accent`, `--blok-blue-icon-accent` | depends on the part |
| `--blok-ai-aura-1` | `--blok-pink-text-accent` |  |
| `--blok-ai-aura-2` | `--blok-orange-icon-soft` |  |
| `--blok-ai-aura-3` | `--blok-green-icon-soft` |  |
| `--blok-ai-aura-4` | `--blok-purple-text-accent` |  |
| `--blok-ai-hue-1` | `--blok-pink-text-accent` |  |
| `--blok-ai-hue-2` | `--blok-orange-icon-soft` |  |
| `--blok-ai-hue-3` | `--blok-green-icon-soft` |  |
| `--blok-ai-hue-4` | `--blok-purple-text-accent` |  |
| `--blok-ai-slot-base` | `--blok-purple-fill-soft` |  |
| `--blok-ai-slot-shine` | `--blok-purple-fill-strong-overlay` |  |
| `--blok-ai-tail` | `--blok-purple-text-accent` |  |
| `--blok-audio-bar` | `--blok-line-strong-overlay` |  |
| `--blok-audio-bar-head` | removed | nothing read it |
| `--blok-audio-bar-played` | `--blok-icon` |  |
| `--blok-audio-cover-scrim` | `--blok-popup-overlay-fill` |  |
| `--blok-audio-ink` | `--blok-icon` |  |
| `--blok-audio-ink-glint` | `--blok-text-on-accent` |  |
| `--blok-audio-ink-sheen` | `--blok-fill-strong` |  |
| `--blok-audio-ridge-fill` | `--blok-fill-page` |  |
| `--blok-audio-scene-card` | `--blok-fill-page` |  |
| `--blok-audio-scene-ink` | `--blok-icon` |  |
| `--blok-audio-scene-muted` | `--blok-icon-faint` |  |
| `--blok-audio-speed-bead-shadow` | `--blok-shadow-color` |  |
| `--blok-audio-speed-step-hover` | computed | from the part's own token |
| `--blok-audio-thumb-shadow` | `--blok-shadow-base-sm` |  |
| `--blok-audio-well-edge` | `--blok-shadow-color` |  |
| `--blok-audio-well-ink` | `--blok-fill-accent`, `--blok-shadow-color` | depends on the part |
| `--blok-audio-well-paper` | `--blok-text-on-accent` |  |
| `--blok-audio-well-sheen` | `--blok-fill-strong` |  |
| `--blok-bg-hover` | `--blok-fill-strong-overlay` |  |
| `--blok-bg-light` | internal: no longer a token |  |
| `--blok-bg-primary` | `--blok-fill-page`, `--blok-fill-raised`, `--blok-popover-fill`, `--blok-text-on-accent` | depends on the part |
| `--blok-bg-secondary` | `--blok-fill-soft`, `--blok-fill-strong`, `--blok-embed-placeholder-fill`, `--blok-purple-fill-strong-overlay` | depends on the part |
| `--blok-bg-tertiary` | `--blok-fill-hover-overlay`, `--blok-table-header-row-column-fill`, `--blok-code-block-fill`, `--blok-gray-fill-page-overlay` | depends on the part |
| `--blok-block-control` | `--blok-icon-soft` |  |
| `--blok-block-menu-field-bg` | `--blok-fill-soft-overlay` |  |
| `--blok-block-menu-hint` | `--blok-text-faint`, `--blok-icon-soft` | depends on the part |
| `--blok-block-menu-label` | `--blok-text`, `--blok-icon`, `--blok-line-strong-overlay` | depends on the part |
| `--blok-border-primary` | `--blok-line`, `--blok-line-overlay`, `--blok-line-soft-overlay`, `--blok-line-soft` | depends on the part |
| `--blok-border-secondary` | `--blok-line-code`, `--blok-line-soft`, `--blok-line` | depends on the part |
| `--blok-border-strong` | `--blok-line-strong` |  |
| `--blok-border-subtle` | `--blok-line`, `--blok-line-soft`, `--blok-line-overlay`, `--blok-shadow-outline-md` | depends on the part |
| `--blok-brand-mark-color` | internal: no longer a token |  |
| `--blok-breadcrumb-separator` | `--blok-line` |  |
| `--blok-button-focus-bg-hover` | computed | from the part's own token |
| `--blok-callout-blue-bg` | removed | nothing read it |
| `--blok-callout-brown-bg` | removed | nothing read it |
| `--blok-callout-default-border` | `--blok-line-overlay` |  |
| `--blok-callout-gray-bg` | removed | nothing read it |
| `--blok-callout-green-bg` | removed | nothing read it |
| `--blok-callout-orange-bg` | removed | nothing read it |
| `--blok-callout-pink-bg` | removed | nothing read it |
| `--blok-callout-purple-bg` | removed | nothing read it |
| `--blok-callout-red-bg` | removed | nothing read it |
| `--blok-callout-yellow-bg` | removed | nothing read it |
| `--blok-checklist-border` | `--blok-icon` |  |
| `--blok-checklist-hover-ring` | removed | nothing read it |
| `--blok-checklist-readonly-fill` | `--blok-fill-accent-soft` |  |
| `--blok-checklist-shadow` | `--blok-shadow-base-sm` |  |
| `--blok-code-bg` | `--blok-fill-code` |  |
| `--blok-code-builtin` | `--blok-text-code-builtin` |  |
| `--blok-code-comment` | `--blok-text-code-comment` |  |
| `--blok-code-function` | `--blok-text-code-function` |  |
| `--blok-code-keyword` | `--blok-text-code-keyword` |  |
| `--blok-code-mermaid-id` | `--blok-text-code-mermaid-id` |  |
| `--blok-code-mermaid-label` | `--blok-text-code-mermaid-label` |  |
| `--blok-code-mermaid-node` | `--blok-text-code-mermaid-node` |  |
| `--blok-code-number` | `--blok-text-code-number` |  |
| `--blok-code-plain` | `--blok-text-code-plain` |  |
| `--blok-code-property` | `--blok-text-code-property` |  |
| `--blok-code-punctuation` | `--blok-text-code-punctuation` |  |
| `--blok-code-string` | `--blok-text-code-string` |  |
| `--blok-color-` | `--blok-${name}-text-soft | --blok-${name}-fill-soft-overlay`, `--blok-${name}-text-deep` | depends on the part |
| `--blok-color-accent` | `--blok-blue-icon-accent`, `--blok-blue-line-accent`, `--blok-blue-text-link`, `--blok-blue-fill-button` | depends on the part |
| `--blok-color-blue-bg` | `--blok-blue-fill-soft-overlay`, `--blok-blue-fill-soft` | depends on the part |
| `--blok-color-blue-text` | `--blok-blue-text-soft` |  |
| `--blok-color-blue-text-on-fill` | removed | nothing read it |
| `--blok-color-brown-bg` | removed | nothing read it |
| `--blok-color-brown-text` | `--blok-brown-text-soft` |  |
| `--blok-color-brown-text-on-fill` | removed | nothing read it |
| `--blok-color-danger` | `--blok-red-text-destructive`, `--blok-red-line-accent`, `--blok-red-icon-accent`, `--blok-red-fill-soft-overlay` | depends on the part |
| `--blok-color-gray-bg` | `--blok-gray-fill-strong-overlay`, `--blok-gray-fill-soft-overlay` | depends on the part |
| `--blok-color-gray-text` | `--blok-gray-text-main`, `--blok-gray-text-soft` | depends on the part |
| `--blok-color-gray-text-on-fill` | removed | nothing read it |
| `--blok-color-green-bg` | `--blok-green-fill-strong-overlay`, `--blok-green-fill-soft-overlay` | depends on the part |
| `--blok-color-green-text` | `--blok-green-text-soft`, `--blok-green-text` | depends on the part |
| `--blok-color-green-text-on-fill` | removed | nothing read it |
| `--blok-color-grey-bg` | `--blok-gray-fill-soft-overlay` |  |
| `--blok-color-orange-bg` | removed | nothing read it |
| `--blok-color-orange-text` | `--blok-orange-text-soft` |  |
| `--blok-color-orange-text-on-fill` | removed | nothing read it |
| `--blok-color-pink-bg` | removed | nothing read it |
| `--blok-color-pink-text` | `--blok-pink-text-soft` |  |
| `--blok-color-pink-text-on-fill` | removed | nothing read it |
| `--blok-color-purple-bg` | `--blok-purple-fill-strong-overlay`, `--blok-purple-fill-soft-overlay` | depends on the part |
| `--blok-color-purple-text` | `--blok-purple-text-soft`, `--blok-purple-text` | depends on the part |
| `--blok-color-purple-text-on-fill` | removed | nothing read it |
| `--blok-color-red-bg` | `--blok-red-fill-soft-overlay` |  |
| `--blok-color-red-text` | `--blok-red-text-soft`, `--blok-red-text-destructive`, `--blok-red-line-accent`, `--blok-red-fill-page-overlay` | depends on the part |
| `--blok-color-red-text-on-fill` | removed | nothing read it |
| `--blok-color-teal-bg` | removed | nothing read it |
| `--blok-color-teal-text` | `--blok-teal-text-soft` |  |
| `--blok-color-yellow-bg` | `--blok-yellow-fill-strong-overlay`, `--blok-yellow-fill-soft-overlay` | depends on the part |
| `--blok-color-yellow-text` | `--blok-yellow-text-soft`, `--blok-yellow-text` | depends on the part |
| `--blok-color-yellow-text-on-fill` | removed | nothing read it |
| `--blok-crop-handle-edge-drop-hover` | removed | nothing read it |
| `--blok-crop-handle-edge-drop-shadow` | removed | nothing read it |
| `--blok-crop-handle-edge-halo` | removed | nothing read it |
| `--blok-crop-modal-btn-shadow` | removed | nothing read it |
| `--blok-crop-pill-fg` | removed | nothing read it |
| `--blok-crop-rect-drop-shadow` | removed | nothing read it |
| `--blok-dark` | `--blok-fill-page`, `--blok-fill-accent`, `--blok-line-overlay`, `--blok-popup-overlay-fill` | depends on the part |
| `--blok-darkroom-bg-center` | `--blok-fill-page` |  |
| `--blok-darkroom-bg-edge` | `--blok-fill-stage` |  |
| `--blok-darkroom-btn-hover-bg` | `--blok-line-soft-overlay` |  |
| `--blok-darkroom-chip-ink` | removed | nothing read it |
| `--blok-darkroom-dim` | `--blok-popup-overlay-fill` |  |
| `--blok-darkroom-dim-off` | `--blok-popup-overlay-fill` |  |
| `--blok-darkroom-done-bg` | `--blok-icon` |  |
| `--blok-darkroom-done-ink` | `--blok-fill-page` |  |
| `--blok-darkroom-grid-line` | `--blok-line-strong-overlay` |  |
| `--blok-darkroom-grip-edge` | `--blok-shadow-color` |  |
| `--blok-darkroom-ink` | `--blok-text`, `--blok-icon` | depends on the part |
| `--blok-darkroom-ink-faint` | `--blok-text-soft` |  |
| `--blok-darkroom-ink-muted` | `--blok-text-soft` |  |
| `--blok-darkroom-knob-shadow` | `--blok-shadow-base-sm` |  |
| `--blok-darkroom-notch` | `--blok-line-strong-overlay` |  |
| `--blok-darkroom-paper` | `--blok-popover-fill` |  |
| `--blok-darkroom-paper-edge` | `--blok-line` |  |
| `--blok-darkroom-paper-line` | `--blok-line-soft` |  |
| `--blok-darkroom-pill-bg` | `--blok-embed-placeholder-fill` |  |
| `--blok-darkroom-pill-edge` | `--blok-line` |  |
| `--blok-darkroom-pill-shadow` | `--blok-shadow-color` |  |
| `--blok-darkroom-rail` | `--blok-line` |  |
| `--blok-darkroom-row` | `--blok-fill-hover-overlay` |  |
| `--blok-darkroom-row-on` | `--blok-line-overlay` |  |
| `--blok-darkroom-scroll` | removed | nothing read it |
| `--blok-darkroom-scroll-hover` | removed | nothing read it |
| `--blok-darkroom-shade` | `--blok-shadow-color` |  |
| `--blok-darkroom-soft` | `--blok-text-soft`, `--blok-icon-soft` | depends on the part |
| `--blok-darkroom-studio-shadow` | `--blok-shadow-base-lg` |  |
| `--blok-darkroom-tag-edge` | `--blok-line` |  |
| `--blok-darkroom-thumb-bg` | `--blok-fill-stage` |  |
| `--blok-database-add-border` | `--blok-line-overlay` |  |
| `--blok-database-add-group-icon` | `--blok-icon-faint` |  |
| `--blok-database-add-hover-bg` | computed | from the part's own token |
| `--blok-database-add-text` | `--blok-text-faint`, `--blok-text-off-overlay`, `--blok-icon-faint` | depends on the part |
| `--blok-database-ai-prompt-placeholder` | `--blok-text-off-overlay` |  |
| `--blok-database-arrow-ink` | internal: no longer a token |  |
| `--blok-database-avatar-ring` | removed | nothing read it |
| `--blok-database-builder-backdrop` | `--blok-fill-soft` |  |
| `--blok-database-builder-canvas-bg` | `--blok-fill-page` |  |
| `--blok-database-builder-canvas-ring` | `--blok-line-soft-overlay` |  |
| `--blok-database-builder-split-line` | `--blok-line-overlay` |  |
| `--blok-database-builder-tile-bg` | `--blok-fill-raised` |  |
| `--blok-database-builder-tile-ring` | `--blok-line` |  |
| `--blok-database-builder-tile-text` | `--blok-text-faint` |  |
| `--blok-database-builder-tile-text-active` | `--blok-text` |  |
| `--blok-database-button-pressed-bg` | computed | from the part's own token |
| `--blok-database-calendar-add-bg` | `--blok-fill-raised` |  |
| `--blok-database-calendar-border` | `--blok-line` |  |
| `--blok-database-calendar-day-text` | `--blok-text` |  |
| `--blok-database-calendar-day-today-text` | `--blok-white` |  |
| `--blok-database-calendar-event-bg` | `--blok-calendar-item-fill` |  |
| `--blok-database-calendar-event-hover-bg` | computed | from the part's own token |
| `--blok-database-calendar-event-shadow` | `--blok-shadow-outline-sm` |  |
| `--blok-database-calendar-muted-text` | `--blok-text-faint`, `--blok-text-off-overlay` | depends on the part |
| `--blok-database-calendar-nav-icon` | `--blok-icon-soft` |  |
| `--blok-database-calendar-today-text` | `--blok-white` |  |
| `--blok-database-calendar-weekend-bg` | `--blok-fill-soft` |  |
| `--blok-database-card-actions-bg` | `--blok-popover-fill` |  |
| `--blok-database-card-actions-divider` | removed | nothing read it |
| `--blok-database-card-actions-icon` | `--blok-icon-faint` |  |
| `--blok-database-card-actions-shadow` | `--blok-shadow-outline-md` |  |
| `--blok-database-card-bg` | `--blok-fill-raised` |  |
| `--blok-database-card-bg-hover` | computed | from the part's own token |
| `--blok-database-card-border` | removed | nothing read it |
| `--blok-database-card-border-active` | `--blok-line-strong-overlay` |  |
| `--blok-database-card-colored-border` | `--blok-line-soft-overlay` |  |
| `--blok-database-card-colored-overlay` | removed | nothing read it |
| `--blok-database-card-colored-overlay-hover` | removed | nothing read it |
| `--blok-database-card-drag-source-bg` | `--blok-fill-strong-overlay` |  |
| `--blok-database-card-glyph` | `--blok-icon-soft` |  |
| `--blok-database-card-lift` | `--blok-shadow-base-sm` |  |
| `--blok-database-card-menu-hover-bg` | computed | from the part's own token |
| `--blok-database-card-menu-press-bg` | computed | from the part's own token |
| `--blok-database-card-placeholder` | removed | nothing read it |
| `--blok-database-card-ring` | `--blok-line-soft-overlay` |  |
| `--blok-database-card-shadow` | removed | nothing read it |
| `--blok-database-card-shadow-hover` | `--blok-shadow-sm-thicker-outline`, `--blok-shadow-outline-md` | depends on the part |
| `--blok-database-cell-editor-shadow` | `--blok-shadow-outline-lg` |  |
| `--blok-database-cell-empty-text` | `--blok-text-faint` |  |
| `--blok-database-cell-link-underline` | `--blok-line-overlay` |  |
| `--blok-database-chart-blue` | removed | nothing read it |
| `--blok-database-chart-gray` | removed | nothing read it |
| `--blok-database-chart-green` | removed | nothing read it |
| `--blok-database-chart-orange` | removed | nothing read it |
| `--blok-database-chart-pink` | removed | nothing read it |
| `--blok-database-chart-purple` | removed | nothing read it |
| `--blok-database-chart-red` | removed | nothing read it |
| `--blok-database-chart-teal` | removed | nothing read it |
| `--blok-database-chart-yellow` | removed | nothing read it |
| `--blok-database-checkbox-border` | `--blok-line-strong-overlay` |  |
| `--blok-database-checkbox-check` | `--blok-icon-on-accent` |  |
| `--blok-database-checkbox-checked-bg` | `--blok-blue-fill-accent` |  |
| `--blok-database-checkbox-hover-bg` | computed | from the part's own token |
| `--blok-database-chip-active-hover-bg` | computed | from the part's own token |
| `--blok-database-chip-remove-ink` | `--blok-icon-soft` |  |
| `--blok-database-color-rule-bg` | `--blok-fill-soft` |  |
| `--blok-database-column-accent` | `--blok-text-accent`, `--blok-icon-accent` | depends on the part |
| `--blok-database-column-bg` | `--blok-fill-soft-overlay` |  |
| `--blok-database-column-blue-accent` | removed | nothing read it |
| `--blok-database-column-blue-bg` | removed | nothing read it |
| `--blok-database-column-blue-card-bg` | removed | nothing read it |
| `--blok-database-column-blue-card-hover-bg` | removed | nothing read it |
| `--blok-database-column-blue-ring` | removed | nothing read it |
| `--blok-database-column-brown-accent` | removed | nothing read it |
| `--blok-database-column-brown-bg` | removed | nothing read it |
| `--blok-database-column-brown-card-bg` | removed | nothing read it |
| `--blok-database-column-brown-card-hover-bg` | removed | nothing read it |
| `--blok-database-column-brown-ring` | removed | nothing read it |
| `--blok-database-column-default-accent` | removed | nothing read it |
| `--blok-database-column-default-add-hover-bg` | removed | nothing read it |
| `--blok-database-column-default-bg` | removed | nothing read it |
| `--blok-database-column-default-glyph` | removed | nothing read it |
| `--blok-database-column-default-ring` | removed | nothing read it |
| `--blok-database-column-glyph-off` | `--blok-icon-faint` |  |
| `--blok-database-column-gray-accent` | removed | nothing read it |
| `--blok-database-column-gray-add-hover-bg` | removed | nothing read it |
| `--blok-database-column-gray-bg` | removed | nothing read it |
| `--blok-database-column-gray-card-bg` | removed | nothing read it |
| `--blok-database-column-gray-card-hover-bg` | removed | nothing read it |
| `--blok-database-column-gray-ring` | removed | nothing read it |
| `--blok-database-column-green-accent` | removed | nothing read it |
| `--blok-database-column-green-add-hover-bg` | removed | nothing read it |
| `--blok-database-column-green-bg` | removed | nothing read it |
| `--blok-database-column-green-card-bg` | removed | nothing read it |
| `--blok-database-column-green-card-hover-bg` | removed | nothing read it |
| `--blok-database-column-green-ring` | removed | nothing read it |
| `--blok-database-column-orange-accent` | removed | nothing read it |
| `--blok-database-column-orange-bg` | removed | nothing read it |
| `--blok-database-column-orange-card-bg` | removed | nothing read it |
| `--blok-database-column-orange-card-hover-bg` | removed | nothing read it |
| `--blok-database-column-orange-ring` | removed | nothing read it |
| `--blok-database-column-pill-text` | `--blok-text` |  |
| `--blok-database-column-pink-accent` | removed | nothing read it |
| `--blok-database-column-pink-bg` | removed | nothing read it |
| `--blok-database-column-pink-card-bg` | removed | nothing read it |
| `--blok-database-column-pink-card-hover-bg` | removed | nothing read it |
| `--blok-database-column-pink-ring` | removed | nothing read it |
| `--blok-database-column-purple-accent` | removed | nothing read it |
| `--blok-database-column-purple-bg` | removed | nothing read it |
| `--blok-database-column-purple-card-bg` | removed | nothing read it |
| `--blok-database-column-purple-card-hover-bg` | removed | nothing read it |
| `--blok-database-column-purple-ring` | removed | nothing read it |
| `--blok-database-column-red-accent` | removed | nothing read it |
| `--blok-database-column-red-add-hover-bg` | removed | nothing read it |
| `--blok-database-column-red-bg` | removed | nothing read it |
| `--blok-database-column-red-card-bg` | removed | nothing read it |
| `--blok-database-column-red-card-hover-bg` | removed | nothing read it |
| `--blok-database-column-red-ring` | removed | nothing read it |
| `--blok-database-column-yellow-accent` | removed | nothing read it |
| `--blok-database-column-yellow-bg` | removed | nothing read it |
| `--blok-database-column-yellow-card-bg` | removed | nothing read it |
| `--blok-database-column-yellow-card-hover-bg` | removed | nothing read it |
| `--blok-database-column-yellow-ring` | removed | nothing read it |
| `--blok-database-comment-badge-icon` | `--blok-icon-soft` |  |
| `--blok-database-comment-badge-text` | `--blok-text` |  |
| `--blok-database-comment-send-on` | `--blok-blue-icon-accent` |  |
| `--blok-database-confirm-backdrop` | `--blok-modal-underlay-fill` |  |
| `--blok-database-confirm-bg` | `--blok-fill-raised` |  |
| `--blok-database-confirm-choice-border` | `--blok-line` |  |
| `--blok-database-confirm-choice-dot` | `--blok-icon-on-accent` |  |
| `--blok-database-confirm-choice-ring` | `--blok-red-line-accent` |  |
| `--blok-database-confirm-close-bg` | `--blok-fill-strong-overlay` |  |
| `--blok-database-confirm-destructive-border` | `--blok-red-line-accent` |  |
| `--blok-database-confirm-destructive-fill` | `--blok-fill-page-overlay` |  |
| `--blok-database-confirm-destructive-fill-text` | `--blok-red-text-destructive` |  |
| `--blok-database-confirm-destructive-hover-bg` | `--blok-red-fill-soft-overlay` |  |
| `--blok-database-confirm-destructive-text` | `--blok-red-text-destructive` |  |
| `--blok-database-confirm-divider` | `--blok-line-soft-overlay` |  |
| `--blok-database-confirm-radio-bg` | `--blok-popover-fill` |  |
| `--blok-database-confirm-radio-border` | `--blok-line-strong-overlay` |  |
| `--blok-database-confirm-shadow` | `--blok-shadow-outline-scrim` |  |
| `--blok-database-confirm-small-close-bg` | `--blok-gray-fill-soft-overlay` |  |
| `--blok-database-confirm-small-close-hover-bg` | computed | from the part's own token |
| `--blok-database-confirm-small-close-icon` | `--blok-icon-soft` |  |
| `--blok-database-confirm-small-fill-text` | `--blok-red-text-destructive` |  |
| `--blok-database-csv-help-icon` | `--blok-gray-icon-accent` |  |
| `--blok-database-csv-help-text` | `--blok-text-faint` |  |
| `--blok-database-date-arrow` | `--blok-icon-soft` |  |
| `--blok-database-date-help-text` | `--blok-text-soft` |  |
| `--blok-database-date-outside-text` | `--blok-text-faint` |  |
| `--blok-database-date-setting-value-text` | `--blok-text-soft` |  |
| `--blok-database-date-today-hover-bg` | computed | from the part's own token |
| `--blok-database-date-today-text` | `--blok-gray-text-accent` |  |
| `--blok-database-date-weekday-text` | `--blok-text-faint` |  |
| `--blok-database-delete-hover-text` | removed | nothing read it |
| `--blok-database-delete-text` | removed | nothing read it |
| `--blok-database-dependency-conflict` | `--blok-red-line-accent` |  |
| `--blok-database-dependency-line` | `--blok-line-accent` |  |
| `--blok-database-drawer-border` | `--blok-line` |  |
| `--blok-database-drop-line` | `--blok-blue-line-drop` |  |
| `--blok-database-favorite-star` | `--blok-yellow-icon-accent` |  |
| `--blok-database-feed-actions-bg` | `--blok-button-group-fill` |  |
| `--blok-database-feed-actions-border` | `--blok-line-soft` |  |
| `--blok-database-feed-actions-shadow` | `--blok-shadow-base-md` |  |
| `--blok-database-feed-card-bg` | `--blok-fill-raised` |  |
| `--blok-database-feed-card-hover-shadow` | `--blok-shadow-outline-diffuse` |  |
| `--blok-database-feed-card-shadow` | `--blok-shadow-outline-diffuse` |  |
| `--blok-database-feed-fade` | `--blok-fill-raised` |  |
| `--blok-database-feed-reaction-bg` | `--blok-fill-soft` |  |
| `--blok-database-feed-see-more-shadow` | `--blok-shadow-base-md` |  |
| `--blok-database-fill-handle-bg` | `--blok-fill-page` |  |
| `--blok-database-filter-add-text` | `--blok-text-faint` |  |
| `--blok-database-form-answer-border` | `--blok-line-soft` |  |
| `--blok-database-form-answer-mark-ring` | removed | nothing read it |
| `--blok-database-form-mark-ring` | `--blok-line-strong-overlay` |  |
| `--blok-database-form-question-bg` | `--blok-fill-page` |  |
| `--blok-database-form-question-ring` | `--blok-blue-line-accent` |  |
| `--blok-database-form-respondent-bg` | `--blok-fill-soft-overlay` |  |
| `--blok-database-form-type-bg` | `--blok-fill-raised` |  |
| `--blok-database-form-type-frame` | `--blok-line-overlay` |  |
| `--blok-database-formula-example-border` | `--blok-line-soft` |  |
| `--blok-database-formula-function` | `--blok-text-formula-function` |  |
| `--blok-database-formula-keyword` | `--blok-text-formula-keyword` |  |
| `--blok-database-formula-number` | `--blok-text-formula-number` |  |
| `--blok-database-formula-operator` | `--blok-text-formula-operator` |  |
| `--blok-database-formula-punctuation` | `--blok-text-formula-punctuation` |  |
| `--blok-database-formula-return-ink` | `--blok-icon-soft` |  |
| `--blok-database-formula-string` | `--blok-text-formula-string` |  |
| `--blok-database-formula-token-bg` | `--blok-fill-strong` |  |
| `--blok-database-formula-type-bg` | `--blok-fill-strong` |  |
| `--blok-database-frozen-shadow` | internal: no longer a token |  |
| `--blok-database-gallery-card-active-bg` | computed | from the part's own token |
| `--blok-database-gallery-card-bg` | `--blok-board-item-default-fill` |  |
| `--blok-database-gallery-card-hover-bg` | computed | from the part's own token |
| `--blok-database-gallery-card-shadow` | `--blok-shadow-base-sm` |  |
| `--blok-database-gallery-muted-text` | `--blok-icon-faint`, `--blok-text-off-overlay` | depends on the part |
| `--blok-database-gallery-new-hover-bg` | computed | from the part's own token |
| `--blok-database-gallery-new-ring` | `--blok-line-soft-overlay` |  |
| `--blok-database-gallery-preview-bg` | `--blok-fill-soft-overlay` |  |
| `--blok-database-gallery-preview-border` | `--blok-line-soft-overlay` |  |
| `--blok-database-gallery-preview-text` | `--blok-text-soft` |  |
| `--blok-database-gallery-title-text` | `--blok-text` |  |
| `--blok-database-gauge-box-bg` | `--blok-fill-soft-overlay` |  |
| `--blok-database-glyph` | `--blok-icon` |  |
| `--blok-database-group-action-icon` | `--blok-icon-soft` |  |
| `--blok-database-header-tint` | internal: no longer a token |  |
| `--blok-database-hover-bg` | computed | from the part's own token |
| `--blok-database-ink` | `--blok-text`, `--blok-icon` | depends on the part |
| `--blok-database-ink-secondary` | `--blok-text-soft`, `--blok-icon-soft`, `--blok-text-off-overlay`, `--blok-fill-strong` | depends on the part |
| `--blok-database-ink-tertiary` | `--blok-text-faint`, `--blok-icon-faint`, `--blok-text-off-overlay`, `--blok-line-accent` | depends on the part |
| `--blok-database-landed-tint` | internal: no longer a token |  |
| `--blok-database-layout-tile-ring` | `--blok-line` |  |
| `--blok-database-list-row-icon` | `--blok-icon-faint` |  |
| `--blok-database-list-row-ring` | `--blok-blue-line-focus` |  |
| `--blok-database-list-row-ring-gap` | `--blok-fill-page` |  |
| `--blok-database-list-row-ring-halo` | `--blok-fill-page` |  |
| `--blok-database-map-add-pin-icon` | `--blok-icon-soft` |  |
| `--blok-database-map-pin-fill` | `--blok-blue-icon-accent` |  |
| `--blok-database-map-pin-shadow` | `--blok-shadow-color` |  |
| `--blok-database-menu-row-ring-gap` | `--blok-popover-fill` |  |
| `--blok-database-menu-row-ring-halo` | `--blok-popover-fill` |  |
| `--blok-database-menu-separator` | `--blok-line-soft-overlay` |  |
| `--blok-database-menu-value-text` | `--blok-text-faint` |  |
| `--blok-database-name-field-bg` | `--blok-fill-soft-overlay` |  |
| `--blok-database-name-field-ring` | `--blok-line-overlay` |  |
| `--blok-database-new-active-bg` | computed | from the part's own token |
| `--blok-database-new-bg` | `--blok-blue-fill-button` |  |
| `--blok-database-new-divider` | `--blok-line-overlay` |  |
| `--blok-database-new-hover-bg` | computed | from the part's own token |
| `--blok-database-new-text` | `--blok-blue-text-on-accent` |  |
| `--blok-database-number-default` | `--blok-icon` |  |
| `--blok-database-number-ink` | internal: no longer a token |  |
| `--blok-database-number-track` | `--blok-gray-fill-soft-overlay` |  |
| `--blok-database-number-yellow` | `--blok-yellow-icon-accent` |  |
| `--blok-database-option-blue-bg` | `--blok-blue-fill-strong-overlay`, `--blok-blue-line-overlay` | depends on the part |
| `--blok-database-option-blue-ring` | `--blok-blue-line-overlay` |  |
| `--blok-database-option-blue-text` | `--blok-blue-text` |  |
| `--blok-database-option-brown-bg` | `--blok-brown-fill-strong-overlay`, `--blok-brown-line-overlay` | depends on the part |
| `--blok-database-option-brown-ring` | `--blok-brown-line-overlay` |  |
| `--blok-database-option-brown-text` | `--blok-brown-text` |  |
| `--blok-database-option-default-bg` | `--blok-fill-strong-overlay` |  |
| `--blok-database-option-default-ring` | `--blok-line-overlay` |  |
| `--blok-database-option-default-text` | `--blok-text` |  |
| `--blok-database-option-gray-bg` | `--blok-gray-fill-strong-overlay`, `--blok-line-overlay`, `--blok-gray-line-overlay` | depends on the part |
| `--blok-database-option-gray-ring` | `--blok-gray-line-overlay` |  |
| `--blok-database-option-gray-text` | `--blok-gray-text-main` |  |
| `--blok-database-option-green-bg` | `--blok-green-fill-strong-overlay`, `--blok-green-line-overlay` | depends on the part |
| `--blok-database-option-green-ring` | `--blok-green-line-overlay` |  |
| `--blok-database-option-green-text` | `--blok-green-text` |  |
| `--blok-database-option-orange-bg` | `--blok-orange-fill-strong-overlay`, `--blok-orange-line-overlay` | depends on the part |
| `--blok-database-option-orange-ring` | `--blok-orange-line-overlay` |  |
| `--blok-database-option-orange-text` | `--blok-orange-text` |  |
| `--blok-database-option-pink-bg` | `--blok-pink-fill-strong-overlay`, `--blok-pink-line-overlay` | depends on the part |
| `--blok-database-option-pink-ring` | `--blok-pink-line-overlay` |  |
| `--blok-database-option-pink-text` | `--blok-pink-text` |  |
| `--blok-database-option-purple-bg` | `--blok-purple-fill-strong-overlay`, `--blok-purple-line-overlay` | depends on the part |
| `--blok-database-option-purple-ring` | `--blok-purple-line-overlay` |  |
| `--blok-database-option-purple-text` | `--blok-purple-text` |  |
| `--blok-database-option-red-bg` | `--blok-red-fill-strong-overlay`, `--blok-red-line-overlay` | depends on the part |
| `--blok-database-option-red-ring` | `--blok-red-line-overlay` |  |
| `--blok-database-option-red-text` | `--blok-red-text` |  |
| `--blok-database-option-yellow-bg` | `--blok-yellow-fill-strong-overlay`, `--blok-yellow-line-overlay` | depends on the part |
| `--blok-database-option-yellow-ring` | `--blok-yellow-line-overlay` |  |
| `--blok-database-option-yellow-text` | `--blok-yellow-text` |  |
| `--blok-database-page-divider` | `--blok-line-soft-overlay` |  |
| `--blok-database-panel-close-active-bg` | computed | from the part's own token |
| `--blok-database-panel-close-bg` | `--blok-gray-fill-soft-overlay` |  |
| `--blok-database-panel-close-hover-bg` | computed | from the part's own token |
| `--blok-database-panel-input-bg` | `--blok-fill-soft-overlay` |  |
| `--blok-database-panel-muted-text` | `--blok-text-soft` |  |
| `--blok-database-panel-row-active-bg` | computed | from the part's own token |
| `--blok-database-panel-value-text` | `--blok-text-faint` |  |
| `--blok-database-peek-add-icon` | `--blok-icon-faint` |  |
| `--blok-database-peek-backdrop` | `--blok-modal-underlay-fill` |  |
| `--blok-database-peek-bg` | `--blok-fill-raised` |  |
| `--blok-database-peek-details-border` | `--blok-line-soft` |  |
| `--blok-database-peek-glyph` | `--blok-icon-soft` |  |
| `--blok-database-peek-glyph-strong` | `--blok-icon` |  |
| `--blok-database-peek-hover-bg` | computed | from the part's own token |
| `--blok-database-peek-label` | `--blok-text-soft` |  |
| `--blok-database-peek-label-icon` | `--blok-icon-soft` |  |
| `--blok-database-peek-separator` | `--blok-line-overlay` |  |
| `--blok-database-peek-shadow` | `--blok-shadow-outline-md` |  |
| `--blok-database-peek-title` | `--blok-text` |  |
| `--blok-database-peek-value-hover-bg` | computed | from the part's own token |
| `--blok-database-person-initial-bg` | `--blok-fill-strong-overlay` |  |
| `--blok-database-person-initial-shadow` | `--blok-ui-user-avatar-inner-outline` |  |
| `--blok-database-place-map-link-bg` | `--blok-fill-page` |  |
| `--blok-database-place-map-link-hover-bg` | computed | from the part's own token |
| `--blok-database-place-map-link-icon` | `--blok-icon-soft` |  |
| `--blok-database-place-map-link-shadow` | `--blok-shadow-outline-md` |  |
| `--blok-database-place-view-head-bg` | `--blok-fill-soft` |  |
| `--blok-database-popover-bg` | `--blok-popover-fill` |  |
| `--blok-database-popover-hover` | computed | from the part's own token |
| `--blok-database-popover-shadow` | `--blok-shadow-outline-lg` |  |
| `--blok-database-pressed-bg` | computed | from the part's own token |
| `--blok-database-property-icon-button-hover-bg` | `--blok-fill-soft-overlay` |  |
| `--blok-database-property-icon-button-ink` | `--blok-icon` |  |
| `--blok-database-property-menu-name-bg` | `--blok-fill-soft-overlay` |  |
| `--blok-database-property-menu-name-ring` | `--blok-line-overlay` |  |
| `--blok-database-relation-toggle-shadow` | `--blok-shadow-outline-md` |  |
| `--blok-database-reminder-text` | `--blok-blue-text-accent` |  |
| `--blok-database-row-menu-heading-ink` | `--blok-text-soft` |  |
| `--blok-database-rule-blue-bg` | `--blok-blue-fill-soft` |  |
| `--blok-database-rule-brown-bg` | `--blok-brown-fill-soft` |  |
| `--blok-database-rule-default-bg` | `--blok-fill-page-overlay` |  |
| `--blok-database-rule-gray-bg` | `--blok-fill-strong` |  |
| `--blok-database-rule-green-bg` | `--blok-green-fill-soft` |  |
| `--blok-database-rule-orange-bg` | `--blok-orange-fill-soft` |  |
| `--blok-database-rule-pink-bg` | `--blok-pink-fill-soft` |  |
| `--blok-database-rule-purple-bg` | `--blok-purple-fill-soft` |  |
| `--blok-database-rule-red-bg` | `--blok-red-fill-soft` |  |
| `--blok-database-rule-yellow-bg` | `--blok-yellow-fill-soft` |  |
| `--blok-database-search-match-bg` | `--blok-find-highlight-match-unselected-fill` |  |
| `--blok-database-select-head-bg` | `--blok-token-input-menu-item-fill` |  |
| `--blok-database-show-as-tile-text` | `--blok-text-faint` |  |
| `--blok-database-sort-button-bg` | `--blok-fill-page` |  |
| `--blok-database-sort-button-hover-bg` | computed | from the part's own token |
| `--blok-database-sort-handle-ink` | `--blok-icon-soft` |  |
| `--blok-database-source-picker-border` | `--blok-line-soft-overlay` |  |
| `--blok-database-starter-tile-blue-bg` | `--blok-blue-fill-soft` |  |
| `--blok-database-starter-tile-blue-ink` | `--blok-blue-text-soft`, `--blok-blue-icon-accent` | depends on the part |
| `--blok-database-starter-tile-gray-bg` | `--blok-fill-strong` |  |
| `--blok-database-starter-tile-gray-ink` | `--blok-gray-text-main`, `--blok-gray-icon` | depends on the part |
| `--blok-database-starter-tile-green-bg` | `--blok-green-fill-soft` |  |
| `--blok-database-starter-tile-green-ink` | `--blok-green-text-soft`, `--blok-green-icon-accent` | depends on the part |
| `--blok-database-starter-tile-orange-bg` | `--blok-orange-fill-soft` |  |
| `--blok-database-starter-tile-orange-ink` | `--blok-orange-icon-accent`, `--blok-orange-text-soft` | depends on the part |
| `--blok-database-starter-tile-pink-bg` | `--blok-pink-fill-soft` |  |
| `--blok-database-starter-tile-pink-ink` | `--blok-pink-icon-accent`, `--blok-pink-text-soft` | depends on the part |
| `--blok-database-starter-tile-purple-bg` | `--blok-purple-fill-soft` |  |
| `--blok-database-starter-tile-purple-ink` | `--blok-purple-icon-accent`, `--blok-purple-text-soft` | depends on the part |
| `--blok-database-starter-tile-red-bg` | `--blok-red-fill-soft` |  |
| `--blok-database-starter-tile-red-ink` | `--blok-red-icon-accent`, `--blok-red-text-soft` | depends on the part |
| `--blok-database-starter-tile-yellow-bg` | `--blok-yellow-fill-soft` |  |
| `--blok-database-starter-tile-yellow-ink` | `--blok-yellow-icon-accent`, `--blok-yellow-text-soft` | depends on the part |
| `--blok-database-status-dot-blue` | `--blok-blue-icon-accent` |  |
| `--blok-database-status-dot-brown` | `--blok-brown-icon-accent` |  |
| `--blok-database-status-dot-gray` | `--blok-gray-icon-accent` |  |
| `--blok-database-status-dot-green` | `--blok-green-icon-accent` |  |
| `--blok-database-status-dot-orange` | `--blok-orange-icon-accent` |  |
| `--blok-database-status-dot-pink` | `--blok-pink-icon-accent` |  |
| `--blok-database-status-dot-purple` | `--blok-purple-icon-accent` |  |
| `--blok-database-status-dot-red` | `--blok-red-icon-accent` |  |
| `--blok-database-status-dot-yellow` | `--blok-yellow-icon-accent` |  |
| `--blok-database-switch-knob-bg` | `--blok-icon-on-accent` |  |
| `--blok-database-switch-off-bg` | `--blok-switcher-toggle-desktop-track-bg` |  |
| `--blok-database-switch-on-bg` | `--blok-blue-fill-switch` |  |
| `--blok-database-tab-bg` | `--blok-fill-page-overlay` |  |
| `--blok-database-tab-bg-active` | `--blok-fill-hover-overlay` |  |
| `--blok-database-tab-bg-hover` | computed | from the part's own token |
| `--blok-database-tab-text` | `--blok-text-soft`, `--blok-icon-soft` | depends on the part |
| `--blok-database-tab-text-active` | `--blok-text` |  |
| `--blok-database-table-bg` | `--blok-fill-page` |  |
| `--blok-database-table-border` | `--blok-line-soft-overlay` |  |
| `--blok-database-table-calc-value` | `--blok-text-soft` |  |
| `--blok-database-table-cell-ring` | `--blok-blue-line-accent` |  |
| `--blok-database-table-cell-text` | `--blok-text`, `--blok-icon`, `--blok-fill-accent` | depends on the part |
| `--blok-database-table-control-border` | `--blok-line-overlay` |  |
| `--blok-database-table-drop-line` | `--blok-blue-line-drop` |  |
| `--blok-database-table-gutter-icon` | `--blok-icon-faint` |  |
| `--blok-database-table-header-hover-bg` | computed | from the part's own token |
| `--blok-database-table-header-icon` | `--blok-icon-soft`, `--blok-icon-faint` | depends on the part |
| `--blok-database-table-header-text` | `--blok-text-soft` |  |
| `--blok-database-table-load-more-hover-bg` | computed | from the part's own token |
| `--blok-database-table-muted-text` | `--blok-text-faint`, `--blok-text-off-overlay` | depends on the part |
| `--blok-database-table-open-bg` | `--blok-fill-raised` |  |
| `--blok-database-table-open-button-bg` | `--blok-white-button-fill` |  |
| `--blok-database-table-open-button-shadow` | `--blok-shadow-outline-sm` |  |
| `--blok-database-table-open-hover-bg` | computed | from the part's own token |
| `--blok-database-table-open-icon` | `--blok-icon-soft` |  |
| `--blok-database-table-open-shadow` | `--blok-shadow-outline-md` |  |
| `--blok-database-table-resize` | `--blok-blue-fill-accent` |  |
| `--blok-database-table-selection-shadow` | `--blok-shadow-outline-md` |  |
| `--blok-database-table-title-icon` | `--blok-icon-faint` |  |
| `--blok-database-timeline-arrow-bg` | `--blok-gray-fill-accent` |  |
| `--blok-database-timeline-arrow-border` | `--blok-fill-page` |  |
| `--blok-database-timeline-arrow-hover-bg` | computed | from the part's own token |
| `--blok-database-timeline-arrow-icon` | `--blok-gray-icon-on-accent` |  |
| `--blok-database-timeline-bar-bg` | `--blok-popover-fill` |  |
| `--blok-database-timeline-bar-shadow` | `--blok-shadow-outline-sm` |  |
| `--blok-database-timeline-canvas-bg` | `--blok-timeline-fill` |  |
| `--blok-database-timeline-closed-toggle-ink` | `--blok-icon-faint` |  |
| `--blok-database-timeline-control-text` | `--blok-icon-soft` |  |
| `--blok-database-timeline-fade-end` | `--blok-content-fill-clear` |  |
| `--blok-database-timeline-grid-line` | `--blok-line-soft-overlay` |  |
| `--blok-database-timeline-header-line` | `--blok-line` |  |
| `--blok-database-timeline-header-text` | `--blok-text-soft` |  |
| `--blok-database-timeline-link-ring` | `--blok-icon-faint` |  |
| `--blok-database-timeline-muted-text` | `--blok-text-faint`, `--blok-text-off-overlay`, `--blok-icon-faint` | depends on the part |
| `--blok-database-timeline-now-text` | `--blok-red-text-accent` |  |
| `--blok-database-timeline-panel-bg` | `--blok-fill-page` |  |
| `--blok-database-timeline-panel-shadow` | `--blok-shadow-base-sm` |  |
| `--blok-database-timeline-period-text` | `--blok-text-faint` |  |
| `--blok-database-timeline-text` | `--blok-text`, `--blok-icon`, `--blok-text-off-overlay` | depends on the part |
| `--blok-database-timeline-weekend-bg` | `--blok-timeline-darker-fill` |  |
| `--blok-database-timeline-zoom-chevron` | `--blok-gray-icon-accent` |  |
| `--blok-database-title-placeholder` | `--blok-text-off-overlay` |  |
| `--blok-database-today` | `--blok-red-fill-accent` |  |
| `--blok-database-toolbar-expand-ink` | `--blok-icon-soft` |  |
| `--blok-database-tpl-border` | `--blok-line` |  |
| `--blok-database-tpl-card-tint` | internal: no longer a token |  |
| `--blok-database-tpl-gallery-bg` | `--blok-fill-soft` |  |
| `--blok-database-tpl-gallery-card-bg` | `--blok-fill-soft-overlay` |  |
| `--blok-database-type-icon` | `--blok-icon` |  |
| `--blok-database-value-chevron` | `--blok-icon-faint` |  |
| `--blok-dnd-drop-indicator-bg` | `--blok-blue-line-drop` |  |
| `--blok-dnd-drop-indicator-lead-bg` | `--blok-line-strong` |  |
| `--blok-dnd-drop-into-bg` | `--blok-blue-fill-selection-overlay` |  |
| `--blok-dnd-drop-parent-bg` | `--blok-blue-fill-hover-overlay`, `--blok-blue-fill-selection-overlay` | depends on the part |
| `--blok-docx-ink` | `--blok-fill-accent` |  |
| `--blok-docx-paper` | `--blok-text-on-accent` |  |
| `--blok-embed-window-tone` | internal: no longer a token |  |
| `--blok-file-badge` | internal: no longer a token |  |
| `--blok-file-badge-color` | internal: no longer a token |  |
| `--blok-file-badge-wash` | `--blok-fill-strong` |  |
| `--blok-file-chip` | `--blok-shadow-color` |  |
| `--blok-file-ed-bg` | `--blok-fill-accent` |  |
| `--blok-file-ed-dim` | `--blok-line-on-accent` |  |
| `--blok-file-ed-ink` | `--blok-text-on-accent` |  |
| `--blok-file-ed-keyword` | `--blok-text-on-accent-soft` |  |
| `--blok-file-ed-string` | `--blok-green-text-on-accent-soft` |  |
| `--blok-file-ed-tab` | `--blok-fill-accent` |  |
| `--blok-file-frame-1` | `--blok-fill-accent` |  |
| `--blok-file-frame-2` | `--blok-fill-accent` |  |
| `--blok-file-glare` | `--blok-text-on-accent` |  |
| `--blok-file-glass` | `--blok-popover-fill` |  |
| `--blok-file-grid-chrome` | `--blok-table-header-row-column-fill` |  |
| `--blok-file-hue` | internal: no longer a token |  |
| `--blok-file-icon-archive` | `--blok-yellow-icon-accent`, `--blok-yellow-fill-strong-overlay` | depends on the part |
| `--blok-file-icon-audio` | `--blok-pink-icon-accent`, `--blok-pink-fill-strong-overlay` | depends on the part |
| `--blok-file-icon-code` | `--blok-purple-icon-accent`, `--blok-purple-fill-strong-overlay` | depends on the part |
| `--blok-file-icon-document` | `--blok-blue-icon-accent`, `--blok-blue-fill-strong-overlay` | depends on the part |
| `--blok-file-icon-image` | `--blok-teal-icon-accent`, `--blok-teal-fill-strong-overlay` | depends on the part |
| `--blok-file-icon-pdf` | `--blok-red-icon-accent`, `--blok-red-fill-strong-overlay` | depends on the part |
| `--blok-file-icon-presentation` | `--blok-orange-icon-accent`, `--blok-orange-fill-strong-overlay` | depends on the part |
| `--blok-file-icon-spreadsheet` | `--blok-green-icon-accent`, `--blok-green-fill-strong-overlay` | depends on the part |
| `--blok-file-icon-video` | `--blok-purple-icon-accent`, `--blok-purple-fill-strong-overlay` | depends on the part |
| `--blok-file-ink-1` | `--blok-fill-accent` |  |
| `--blok-file-ink-2` | `--blok-icon-off` |  |
| `--blok-file-ink-3` | `--blok-fill-accent-soft` |  |
| `--blok-file-ink-mid` | `--blok-fill-accent` |  |
| `--blok-file-metal` | removed | nothing read it |
| `--blok-file-on-frame` | `--blok-text-on-accent` |  |
| `--blok-file-paper` | `--blok-text-on-accent` |  |
| `--blok-file-paper-edge` | `--blok-shadow-color` |  |
| `--blok-file-paper-shadow` | `--blok-shadow-color` |  |
| `--blok-file-sheet-mark` | internal: no longer a token |  |
| `--blok-file-stock` | `--blok-orange-text-on-accent-soft` |  |
| `--blok-file-stock-ink` | `--blok-brown-fill-accent` |  |
| `--blok-find-hop-land-color` | internal: no longer a token |  |
| `--blok-find-icon` | `--blok-icon-find` |  |
| `--blok-find-match-active-bg` | `--blok-find-highlight-match-selected-fill` |  |
| `--blok-find-match-active-text` | `--blok-text-find-match` |  |
| `--blok-find-match-active-tint` | `--blok-orange-fill-strong-overlay`, `--blok-find-highlight-match-selected-fill` | depends on the part |
| `--blok-find-match-bg` | `--blok-find-highlight-match-unselected-fill` |  |
| `--blok-find-match-seam` | `--blok-yellow-line-accent` |  |
| `--blok-find-primary-bg` | `--blok-blue-fill-button` |  |
| `--blok-find-primary-bg-hover` | computed | from the part's own token |
| `--blok-find-primary-text` | `--blok-blue-text-on-accent` |  |
| `--blok-focus-ring` | `--blok-blue-line-focus` |  |
| `--blok-gray-text` | `--blok-text-soft`, `--blok-icon-soft`, `--blok-text-off-overlay`, `--blok-text-faint` | depends on the part |
| `--blok-handle-bg-active` | computed | from the part's own token |
| `--blok-handle-bg-default` | `--blok-embed-block-resizer-inner-bg` |  |
| `--blok-handle-bg-hover` | computed | from the part's own token |
| `--blok-handle-fg-default` | `--blok-icon-on-accent` |  |
| `--blok-haze-color` | internal: no longer a token |  |
| `--blok-icon-active-bg` | `--blok-fill-strong-overlay`, `--blok-fill-hover-overlay`, `--blok-line`, `--blok-blue-fill-selection-overlay` | depends on the part |
| `--blok-icon-active-text` | `--blok-icon`, `--blok-text`, `--blok-line-accent` | depends on the part |
| `--blok-icon-bg` | `--blok-fill-soft-overlay`, `--blok-fill-strong` | depends on the part |
| `--blok-image-embed-submit-fg` | `--blok-blue-text-on-accent` |  |
| `--blok-image-fill-ink` | internal: no longer a token |  |
| `--blok-image-handle-shadow` | `--blok-shadow-base-sm` |  |
| `--blok-image-lightbox-backdrop` | `--blok-modal-underlay-fill` |  |
| `--blok-image-lightbox-btn-active-bg` | `--blok-line-soft` |  |
| `--blok-image-lightbox-btn-hover-bg` | `--blok-fill-hover-overlay` |  |
| `--blok-image-lightbox-caption-fg` | `--blok-text-soft` |  |
| `--blok-image-lightbox-divider-bg` | `--blok-line-overlay` |  |
| `--blok-image-lightbox-shortcut-fg` | `--blok-text-soft` |  |
| `--blok-image-lightbox-toolbar-bg` | `--blok-popover-fill` |  |
| `--blok-image-lightbox-toolbar-fg` | `--blok-icon` |  |
| `--blok-image-lightbox-toolbar-ring` | `--blok-line-overlay` |  |
| `--blok-image-lightbox-toolbar-shadow-ambient` | `--blok-shadow-color` |  |
| `--blok-image-lightbox-toolbar-shadow-main` | `--blok-shadow-color` |  |
| `--blok-image-mend-danger` | `--blok-red-fill-page-overlay` |  |
| `--blok-image-mend-ink` | `--blok-icon-soft` |  |
| `--blok-image-mend-neutral` | `--blok-fill-soft` |  |
| `--blok-image-mend-surface` | internal: no longer a token |  |
| `--blok-image-shadow-popover` | `--blok-shadow-outline-lg` |  |
| `--blok-image-shadow-resting` | `--blok-shadow-outline-sm`, `--blok-shadow-base-md`, `--blok-shadow-base-sm`, `--blok-shadow-outline-scrim` | depends on the part |
| `--blok-image-shadow-toolbar` | `--blok-shadow-outline-lg`, `--blok-shadow-base-md` | depends on the part |
| `--blok-inline-code-bg` | `--blok-fill-hover-overlay` |  |
| `--blok-inline-code-text` | `--blok-red-text-soft` |  |
| `--blok-inline-toolbar-shadow` | `--blok-shadow-outline-lg` |  |
| `--blok-item-confirm-bg` | `--blok-red-fill-button` |  |
| `--blok-item-confirm-hover-bg` | computed | from the part's own token |
| `--blok-item-destructive-hover-bg` | `--blok-fill-hover-overlay`, `--blok-red-fill-soft-overlay` | depends on the part |
| `--blok-item-destructive-text` | `--blok-red-text-destructive` |  |
| `--blok-item-focus-bg` | `--blok-fill-hover-overlay` |  |
| `--blok-item-focus-shadow` | `--blok-line-soft-overlay` |  |
| `--blok-item-hover-bg` | `--blok-fill-hover-overlay`, `--blok-fill-soft-overlay`, `--blok-fill-strong-overlay` | depends on the part |
| `--blok-line-gray` | `--blok-line-soft` |  |
| `--blok-link` | `--blok-blue-text-link` |  |
| `--blok-link-input-border` | `--blok-line-soft-overlay` |  |
| `--blok-link-picker-ink` | removed | nothing read it |
| `--blok-link-picker-ink-secondary` | removed | nothing read it |
| `--blok-markup-box-ink` | `--blok-icon` |  |
| `--blok-markup-box-shade` | `--blok-shadow-color` |  |
| `--blok-markup-color` | internal: no longer a token |  |
| `--blok-markup-edge` | `--blok-line-strong` |  |
| `--blok-markup-halo` | `--blok-icon` |  |
| `--blok-markup-halo-glow` | `--blok-line-accent` |  |
| `--blok-markup-handle-fill` | `--blok-icon` |  |
| `--blok-markup-handle-shadow` | `--blok-shadow-base-sm` |  |
| `--blok-markup-ink` | internal: no longer a token |  |
| `--blok-markup-lens-rim` | `--blok-shadow-color` |  |
| `--blok-markup-lens-ring` | `--blok-icon` |  |
| `--blok-markup-lens-shadow` | `--blok-shadow-color` |  |
| `--blok-markup-lip-bottom` | `--blok-fill-hover` |  |
| `--blok-markup-lip-edge` | `--blok-line-overlay` |  |
| `--blok-markup-lip-top` | `--blok-line-overlay` |  |
| `--blok-markup-marquee-fill` | `--blok-line-soft-overlay` |  |
| `--blok-markup-pen-color` | internal: no longer a token |  |
| `--blok-markup-rim` | `--blok-icon-faint` |  |
| `--blok-markup-spot-dim` | `--blok-popup-overlay-fill` |  |
| `--blok-markup-spot-edge` | `--blok-icon` |  |
| `--blok-markup-swatch` | internal: no longer a token |  |
| `--blok-markup-swatch-ink` | internal: no longer a token |  |
| `--blok-markup-tool-body` | `--blok-icon` |  |
| `--blok-markup-tool-cone` | `--blok-icon` |  |
| `--blok-markup-tool-dark` | `--blok-shadow-color` |  |
| `--blok-markup-tool-ink` | internal: no longer a token |  |
| `--blok-markup-tool-light` | `--blok-icon` |  |
| `--blok-markup-tool-neck` | `--blok-fill-accent-soft` |  |
| `--blok-markup-tool-rubber` | `--blok-orange-icon-soft` |  |
| `--blok-markup-tool-seam` | `--blok-popup-overlay-fill` |  |
| `--blok-markup-tool-shadow` | `--blok-shadow-color` |  |
| `--blok-markup-tray-bottom` | `--blok-fill-page` |  |
| `--blok-markup-tray-edge` | `--blok-fill-hover` |  |
| `--blok-markup-tray-shade` | `--blok-shadow-color` |  |
| `--blok-markup-tray-top` | `--blok-popup-overlay-fill` |  |
| `--blok-media-preview-ink` | internal: no longer a token |  |
| `--blok-media-preview-shadow` | `--blok-shadow-color` |  |
| `--blok-media-preview-tone` | internal: no longer a token |  |
| `--blok-mention-hover-bg` | `--blok-fill-mention-hover-overlay` |  |
| `--blok-menu-section-label` | `--blok-text-soft` |  |
| `--blok-mobile-border` | `--blok-line` |  |
| `--blok-notify-btn-cancel-bg` | `--blok-fill-strong` |  |
| `--blok-notify-btn-cancel-text` | `--blok-text-soft` |  |
| `--blok-notify-btn-confirm-bg` | `--blok-green-fill-accent` |  |
| `--blok-notify-error-bar` | `--blok-red-icon-accent` |  |
| `--blok-notify-error-bg` | `--blok-red-fill-page` |  |
| `--blok-notify-success-bar` | `--blok-green-icon-accent` |  |
| `--blok-notify-success-bg` | `--blok-green-fill-page` |  |
| `--blok-overlay-danger-bg` | computed | from the part's own token |
| `--blok-overlay-danger-fg` | `--blok-red-icon-accent` |  |
| `--blok-overlay-dark` | `--blok-fill-accent`, `--blok-modal-underlay-fill` | depends on the part |
| `--blok-overlay-divider` | `--blok-line-soft-overlay` |  |
| `--blok-overlay-fg` | `--blok-icon`, `--blok-embed-block-resizer-inner-bg`, `--blok-text-soft` | depends on the part |
| `--blok-overlay-fg-hover` | computed | from the part's own token |
| `--blok-overlay-fg-pressed` | `--blok-fill-strong-overlay` |  |
| `--blok-overlay-fg-strong` | `--blok-icon`, `--blok-text` | depends on the part |
| `--blok-overlay-handle-ring` | removed | nothing read it |
| `--blok-overlay-ring` | `--blok-shadow-outline-lg`, `--blok-line-soft-overlay`, `--blok-line-overlay` | depends on the part |
| `--blok-overlay-shimmer` | removed | nothing read it |
| `--blok-overlay-surface` | `--blok-popover-fill`, `--blok-fill-raised` | depends on the part |
| `--blok-page-cover-blue` | `--blok-blue-fill-accent` |  |
| `--blok-page-cover-controls-shadow` | `--blok-shadow-base-md` |  |
| `--blok-page-cover-gray` | `--blok-gray-fill-accent` |  |
| `--blok-page-cover-green` | `--blok-green-fill-accent` |  |
| `--blok-page-cover-hint-bg` | `--blok-popup-overlay-fill` |  |
| `--blok-page-cover-hint-fg` | `--blok-text-on-accent` |  |
| `--blok-page-cover-orange` | `--blok-orange-fill-accent-soft` |  |
| `--blok-page-cover-picker-shadow` | `--blok-shadow-base-lg` |  |
| `--blok-page-cover-pink` | `--blok-pink-fill-accent` |  |
| `--blok-page-cover-purple` | `--blok-purple-fill-accent` |  |
| `--blok-page-cover-red` | `--blok-red-fill-accent` |  |
| `--blok-page-cover-yellow` | `--blok-yellow-fill-accent-soft` |  |
| `--blok-pdf-paper` | `--blok-text-on-accent` |  |
| `--blok-placeholder-color` | `--blok-text-off-overlay` |  |
| `--blok-popover-bg` | `--blok-popover-fill`, `--blok-blue-text-on-accent`, `--blok-fill-raised`, `--blok-fill-page` | depends on the part |
| `--blok-popover-border` | `--blok-line-soft-overlay`, `--blok-line-overlay`, `--blok-line`, `--blok-line-strong-overlay` | depends on the part |
| `--blok-popover-border-icon` | `--blok-line` |  |
| `--blok-popover-border-icon-disabled` | `--blok-line-soft` |  |
| `--blok-popover-box-shadow` | `--blok-shadow-outline-lg` |  |
| `--blok-popover-icon-active-bg` | `--blok-fill-strong-overlay` |  |
| `--blok-popover-icon-bg` | `--blok-fill-soft-overlay` |  |
| `--blok-popover-item-label-text` | `--blok-text` |  |
| `--blok-popover-search-suffix-text` | `--blok-text-faint` |  |
| `--blok-popover-shadow` | computed | from the part's own token |
| `--blok-pptx-paper` | `--blok-text-on-accent` |  |
| `--blok-presence-color` | internal: no longer a token |  |
| `--blok-presence-paper` | `--blok-fill-page` |  |
| `--blok-preview-card-shadow` | `--blok-shadow-outline-md` |  |
| `--blok-preview-lift-shadow-color` | computed | from the part's own token |
| `--blok-preview-paper-edge` | `--blok-line-soft-overlay` |  |
| `--blok-search-input-bg` | internal: no longer a token |  |
| `--blok-search-input-border` | internal: no longer a token |  |
| `--blok-search-input-focus-border` | `--blok-blue-line-focus` |  |
| `--blok-search-input-placeholder` | `--blok-text-off-overlay` |  |
| `--blok-selection` | `--blok-blue-fill-selection-overlay`, `--blok-blue-fill-text-selection-overlay` | depends on the part |
| `--blok-selection-` | `--blok-blue-fill-text-selection-overlay` |  |
| `--blok-selection-highlight` | `--blok-blue-fill-selection-overlay` |  |
| `--blok-selection-inactive` | `--blok-fill-selection-inactive-overlay` |  |
| `--blok-selection-inline` | `--blok-blue-fill-text-selection-overlay` |  |
| `--blok-shadow-drawer-side` | removed | nothing read it |
| `--blok-shadow-tab-ghost` | `--blok-shadow-base-md` |  |
| `--blok-skeleton-bar` | `--blok-fill-strong-overlay`, `--blok-fill-strong` | depends on the part |
| `--blok-skeleton-sheen` | `--blok-fill-strong-overlay` |  |
| `--blok-spotlight-flash` | internal: no longer a token |  |
| `--blok-spotlight-tint` | internal: no longer a token |  |
| `--blok-stub-hatch` | `--blok-fill-strong-overlay` |  |
| `--blok-swatch-neutral-bg` | `--blok-fill-strong` |  |
| `--blok-swatch-ring-active` | `--blok-line-strong-overlay` |  |
| `--blok-swatch-ring-hover` | `--blok-fill-hover-overlay` |  |
| `--blok-table-accent` | `--blok-blue-line-accent`, `--blok-blue-fill-accent` | depends on the part |
| `--blok-table-add-pill-bg` | `--blok-fill-raised` |  |
| `--blok-table-add-pill-bg-hover` | computed | from the part's own token |
| `--blok-table-add-pill-border` | `--blok-line-soft` |  |
| `--blok-table-add-pill-icon` | `--blok-icon-faint` |  |
| `--blok-table-border` | `--blok-line` |  |
| `--blok-table-drag-source-bg` | `--blok-fill-hover` |  |
| `--blok-table-fullscreen-backdrop` | `--blok-modal-underlay-fill` |  |
| `--blok-table-fullscreen-shadow` | `--blok-shadow-color` |  |
| `--blok-table-grip-bg` | `--blok-icon-faint` |  |
| `--blok-table-grip-dot` | `--blok-icon-faint` |  |
| `--blok-table-grip-hover-bg` | `--blok-fill-raised` |  |
| `--blok-table-grip-hover-border` | `--blok-line` |  |
| `--blok-table-grip-outline` | internal: no longer a token |  |
| `--blok-table-heading-bg` | `--blok-table-header-row-column-fill`, `--blok-fill-soft-overlay` | depends on the part |
| `--blok-table-text` | `--blok-text`, `--blok-text-faint`, `--blok-icon-soft` | depends on the part |
| `--blok-table-thumb` | `--blok-line-strong-overlay` |  |
| `--blok-table-thumb-active` | computed | from the part's own token |
| `--blok-tabs-edge` | internal: no longer a token |  |
| `--blok-tabs-sheet` | `--blok-fill-page` |  |
| `--blok-tabs-tray-shade` | computed | from the part's own token |
| `--blok-text-on-dark` | `--blok-text-on-accent`, `--blok-icon-on-accent` | depends on the part |
| `--blok-text-primary` | `--blok-text`, `--blok-icon`, `--blok-fill-strong-overlay`, `--blok-fill-accent` | depends on the part |
| `--blok-text-secondary` | `--blok-text-soft`, `--blok-icon-soft`, `--blok-text-faint`, `--blok-text-off` | depends on the part |
| `--blok-text-tertiary` | `--blok-text-faint`, `--blok-icon-faint`, `--blok-text-off-overlay`, `--blok-text-off` | depends on the part |
| `--blok-toast-clear-bg` | `--blok-fill-accent` |  |
| `--blok-toast-clear-hover` | computed | from the part's own token |
| `--blok-toast-clear-ink` | `--blok-text-on-accent` |  |
| `--blok-toast-clear-ink-muted` | `--blok-text-on-accent-soft` |  |
| `--blok-toast-clear-shadow` | `--blok-shadow-outline-md` |  |
| `--blok-toast-compact-action-hover` | computed | from the part's own token |
| `--blok-toast-compact-bg` | `--blok-fill-accent` |  |
| `--blok-toast-compact-ink` | `--blok-text-on-accent` |  |
| `--blok-toast-compact-shadow` | `--blok-shadow-outline-md` |  |
| `--blok-toast-cutout` | `--blok-fill-accent` |  |
| `--blok-toast-dust-body` | `--blok-fill-accent` |  |
| `--blok-toast-dust-glint` | `--blok-text-on-accent` |  |
| `--blok-toast-dust-shade` | internal: no longer a token |  |
| `--blok-toast-dust-solid` | internal: no longer a token |  |
| `--blok-toast-hover` | computed | from the part's own token |
| `--blok-toast-ink` | `--blok-text-on-accent` |  |
| `--blok-toast-ink-muted` | `--blok-text-on-accent-soft` |  |
| `--blok-toast-ink-on-light` | `--blok-fill-accent` |  |
| `--blok-toast-ink-soft` | `--blok-text-on-accent` |  |
| `--blok-toast-launch-sheen` | `--blok-fill-strong-overlay` |  |
| `--blok-toast-peek-far` | `--blok-fill-accent` |  |
| `--blok-toast-peek-near` | `--blok-fill-accent` |  |
| `--blok-toast-peek-shadow` | `--blok-shadow-outline-md` |  |
| `--blok-toast-primary-hover` | computed | from the part's own token |
| `--blok-toast-primary-shadow` | `--blok-shadow-outline-md` |  |
| `--blok-toast-spinner-track` | `--blok-line-overlay` |  |
| `--blok-toast-spinner-track-light` | `--blok-line-on-accent` |  |
| `--blok-toast-success` | `--blok-green-icon-accent` |  |
| `--blok-toast-success-edge` | `--blok-green-line-accent` |  |
| `--blok-toast-success-sweep` | `--blok-green-fill-soft-overlay` |  |
| `--blok-toast-success-wash` | `--blok-green-fill-strong-overlay` |  |
| `--blok-toast-tile-bg` | `--blok-line-on-accent` |  |
| `--blok-toast-tile-shadow` | `--blok-shadow-outline-md` |  |
| `--blok-toggle-off-bg` | `--blok-switcher-toggle-desktop-track-bg` |  |
| `--blok-toggle-on-bg` | `--blok-blue-fill-switch` |  |
| `--blok-toggle-thumb-on-bg` | `--blok-white-button-fill`, `--blok-fill-raised` | depends on the part |
| `--blok-toolbar-hover-bg` | `--blok-fill-hover-overlay` |  |
| `--blok-toolbar-icon` | `--blok-icon-faint` |  |
| `--blok-tooltip-bg` | `--blok-fill-accent` |  |
| `--blok-tooltip-font` | `--blok-text-on-accent` |  |
| `--blok-video-accent` | `--blok-icon`, `--blok-blue-fill-switch` | depends on the part |
| `--blok-video-buffered` | `--blok-line-strong-overlay`, `--blok-icon-faint`, `--blok-fill-strong-overlay` | depends on the part |
| `--blok-video-burst-bg` | `--blok-popup-overlay-fill` |  |
| `--blok-video-burst-fg` | `--blok-text` |  |
| `--blok-video-burst-ring` | removed | nothing read it |
| `--blok-video-burst-shadow` | `--blok-shadow-base-md` |  |
| `--blok-video-control-bg-active` | `--blok-fill-strong-overlay` |  |
| `--blok-video-control-bg-hover` | `--blok-line-overlay`, `--blok-fill-hover-overlay` | depends on the part |
| `--blok-video-control-fg` | `--blok-text`, `--blok-icon`, `--blok-text-soft` | depends on the part |
| `--blok-video-error-bar-1` | removed | nothing read it |
| `--blok-video-error-bar-2` | removed | nothing read it |
| `--blok-video-error-bar-3` | removed | nothing read it |
| `--blok-video-error-bar-4` | removed | nothing read it |
| `--blok-video-error-bar-5` | removed | nothing read it |
| `--blok-video-error-bar-6` | removed | nothing read it |
| `--blok-video-error-bar-7` | removed | nothing read it |
| `--blok-video-error-card-shadow` | `--blok-shadow-base-lg` |  |
| `--blok-video-error-ink` | `--blok-red-icon-accent` |  |
| `--blok-video-error-shade` | `--blok-popup-overlay-fill` |  |
| `--blok-video-error-vignette` | `--blok-popup-overlay-fill` |  |
| `--blok-video-focus-ring` | `--blok-blue-line-focus` |  |
| `--blok-video-island-bg` | removed | nothing read it |
| `--blok-video-island-play-bg` | `--blok-white-button-fill` |  |
| `--blok-video-island-play-bg-hover` | removed | nothing read it |
| `--blok-video-island-play-fg` | removed | nothing read it |
| `--blok-video-island-shadow` | removed | nothing read it |
| `--blok-video-menu-bg` | `--blok-fill-page` |  |
| `--blok-video-menu-border` | `--blok-line-overlay`, `--blok-line-soft-overlay` | depends on the part |
| `--blok-video-menu-icon` | `--blok-icon` |  |
| `--blok-video-menu-row-active` | removed | nothing read it |
| `--blok-video-menu-shadow` | removed | nothing read it |
| `--blok-video-menu-value-fg` | `--blok-text-faint` |  |
| `--blok-video-paper-menu-shadow` | `--blok-shadow-outline-lg` |  |
| `--blok-video-paper-shadow` | `--blok-shadow-outline-lg` |  |
| `--blok-video-scrim-mid` | `--blok-popup-overlay-fill` |  |
| `--blok-video-scrim-strong` | `--blok-popup-overlay-fill` |  |
| `--blok-video-shadow-hover` | removed | nothing read it |
| `--blok-video-stage` | `--blok-fill-stage`, `--blok-fill-page`, `--blok-white-button-fill` | depends on the part |
| `--blok-video-theater-scrim` | `--blok-modal-underlay-fill` |  |
| `--blok-video-theater-shadow` | `--blok-shadow-base-scrim` |  |
| `--blok-video-thumb` | `--blok-icon`, `--blok-white-button-fill` | depends on the part |
| `--blok-video-thumb-shadow` | `--blok-shadow-base-sm` |  |
| `--blok-video-time-fg` | `--blok-text-soft` |  |
| `--blok-video-track` | `--blok-line`, `--blok-line-strong-overlay`, `--blok-switcher-toggle-desktop-track-bg` | depends on the part |
| `--blok-video-volume-track` | `--blok-line-strong-overlay` |  |
| `--blok-video-wire-peg` | removed | nothing read it |
| `--blok-video-wire-shadow` | removed | nothing read it |
