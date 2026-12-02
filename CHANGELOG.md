# Changelog

All notable changes to **Passable Pet Card** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.1.0] - 2026-12-01

### Changed
- **Material 3 Expressive (M3E) Design Overhaul**: Adopted full M3E `--m3-*` surface hierarchy, accent roles, harmonized semantic colors, shape scale, spring motion curves, `:focus-visible` focus rings, `tabular-nums` telemetry, and `@media (prefers-reduced-motion: reduce)` support.
- **Inner Tile Surface Hierarchy**: Replaced `--secondary-background-color` overuse across all inner tiles (`.place-banner`, `.control-card`, `.stat-tile`, `.segmented-control`, `.goal-ring-card`, `.metric-summary-card`, `.sleep-ratio-card`, `.history-card`, `.location-card`, `.connection-status-card`, `.base-card`, and editor fields) with adaptive `--m3-surface` / `--m3-surface-high` / `--m3-surface-highest` containers.
- **M3 Basic Confirmation Dialog**: Upgraded `.modal-box` lost-mode confirmation dialog to `28px` corner radius on `--m3-surface-high`, pill Cancel/Confirm buttons with press morph, removed hardcoded backdrop blur, and added `Escape` key dismissal.
- **Resilient Lit Extraction & Grid Options**: Upgraded to 4-element Lit prototype extraction and added `getGridOptions()` for Home Assistant Sections view compatibility.

## [1.0.3] - 2026-10-03

### Fixed
- Guarded `customElements.define` for `passable-pet-card` and `passable-pet-card-editor`.

## [1.0.2] - 2026-10-02

### Changed
- **Design System Alignment**: Standardized card border radius to 12px (`var(--ha-card-border-radius, 12px)`) matching the Passable card design package.
- **Header Alignment**: Normalized header padding and divider bottom margin to 16px.
- **Registry Metadata**: Added `documentationURL` linking directly to repository in `window.customCards` registry.
- **Startup Banner**: Normalized console startup logging banner.

## [1.0.1] - 2026-09-15

### Fixed
- Improve auto-discovery to infer prefix from title and scan unique collar entities.

## [1.0.0] - 2026-09-14

### Added
- Initial release of Passable Pet Card for TryFi smart dog collars.
