# Onyx Dual-Theme Design System Reference

**Authoritative Stitch Reference:** `projects/8759331879929855366` (*Onyx — Resilience Supply Recovery Platform*)

## 1. Core Principles
- **Onyx Dark (`html.dark`)** is the default theme.
- **Onyx Light (`html.light`)** is an alternative color scheme of the exact same Onyx UI (identical layouts, typography, spacing, dimensions, navigation, and functionality).
- User selection is persisted in `localStorage` under `resilience-theme`; system `prefers-color-scheme` is respected only when no explicit user choice is saved.

## 2. Semantic Tokens (`frontend/src/index.css`)
- **Surfaces:** `--bg-canvas` (`#060606` / `#F6F5F5`), `--bg-card` (`#1B1919` / `#FFFFFF`), `--bg-elevated` (`#232020` / `#EFECEC`), `--border-subtle` (`#2D2929` / `#DFDADA`)
- **Typography (`Archivo`, `Geist`, `Geist Mono`):** `--text-primary` (`#FAF7F7` / `#171515`), `--text-secondary` (`#B2ACAD` / `#575152`), `--text-muted` (`#8A8384` / `#756E6F`)
- **Onyx Accents:** Rose Red `--brand-primary` (`#FF4571` / `#D92654`), Orange `--brand-secondary` (`#F27B00` / `#C96300`), Teal `--brand-tertiary` (`#28D5D1` / `#0E9E9B`), Soft Primary `--brand-soft` (`#461921` / `#FCE8EE`)
- **Semantic Status:** Success `--status-success` (`#61DF84` / `#168A3E`), Warning `--status-warning` (`#FFC047` / `#B87600`), Danger `--status-danger` (`#FF676F` / `#D6333F`)
- **Charts & Maps:** `--chart-grid`, `--chart-axis`, `--chart-tooltip-bg`, `--chart-tooltip-border`, `--graph-canvas`, `--graph-dot`, `--overlay-backdrop`
