# Shakherhat Control Panel — Design System

The panel's look comes from one set of design tokens in [`src/index.css`](src/index.css) and a small React UI kit in [`src/components/ui/`](src/components/ui/). Components use semantic tokens such as `bg-surface`, `text-primary`, `bg-brand` and `text-accent-fg`. Raw hex values appear only in theme previews.

## Brand colors (fixed)

| Role | Hex | Used for |
|---|---|---|
| Premium Purple | `#6F3E9E` | Primary buttons, active navigation, selection, links, chart series |
| Premium Orange | `#FF6B0B` | Special calls to action (Quick POS, Create order, Send to courier, Compose SMS), courier highlights |
| Soft Peach | `#F9C5BB` | Decorative only: empty-state icon wells, login ring |
| White | `#FFFFFF` | Light-mode surfaces |

## Semantic tokens

| Token | Light | Dark | Notes |
|---|---|---|---|
| `background` | `#F7F5FA` | `#17141C` | App canvas |
| `surface` | `#FFFFFF` | `#211D27` | Cards, modals |
| `surface-raised` | `#FFFFFF` | `#2B2532` | Menus, toasts |
| `surface-container(-low/-high/-highest)` | lavender steps | plum steps | Table headers, hovers, wells |
| `on-surface` / `on-surface-variant` / `on-surface-muted` | `#211A27` / `#6B6472` / `#756E7C` | `#F7F4FA` / `#B7ADBF` / `#9C92A4` | Text hierarchy (muted still ≥ 4.5:1) |
| `outline` / `outline-variant` | `#CDC4D6` / `#E8E2ED` | `#51475A` / `#39313F` | Inputs / card borders |
| `brand` (fill) | `#6F3E9E` | `#7C49AE` | Solid purple fills with white text |
| `primary` (ink) | `#6F3E9E` | `#C7A4EA` | Purple text, icons and focus rings |
| `primary-soft` | `#E9E2F0` | `#352640` | Muted purple surfaces |
| `accent` (fill) | `#FF6B0B` | `#FF6B0B` | Orange calls to action |
| `on-accent` | `#211A27` | `#211A27` | Text on orange. White on `#FF6B0B` is only 2.85:1; dark ink is 5.9:1 |
| `accent-fg` (ink) | `#B34A09` | `#FF9550` | Readable orange text (≥ 4.8:1 on white and `accent-soft`) |
| `accent-soft` | `#FFF1E8` | `#3B281D` | Soft orange surfaces |
| `success` / `warning` / `error` / `info` | `#15803D` / `#B45309` / `#DC2626` / `#2563EB` | `#4ADE80` / `#FBBF24` / `#F87171` / `#60A5FA` | Status. `warning-dot` = `#F59E0B` |

Status inks are slightly darker in light mode (and lighter in dark mode) than the reference status colors. This keeps small text readable. Status colors always appear with a label or icon, never as color alone.

## Color rules

- **Purple** marks selection and the main action on each screen. A page should have at most one filled purple button in view, and repeated per-row or per-card actions use `outline`.
- **Orange** is only for commit or dispatch moments: Quick POS, Create order, Send to courier, Compose and Send SMS. It never marks state.
- **Status colors** appear only for real state (order, courier, payment, low or out-of-stock). Identity labels such as courier names and expense categories use the `neutral` badge.
- **KPI icon wells** are neutral. Only the emphasised hero card uses purple.
- **No gradients or glows.** Depth comes from borders and the four shadow steps.
- **UI copy** never shows table or database names (`products.current_stock`, SQLite, MySQL).

In dark mode, purple splits into a fill (`brand`) and an ink (`primary`): plain `#6F3E9E` is too dark to read as text on a plum background.

## Typography

- **UI:** Plus Jakarta Sans 400–700. **Bangla:** Hind Siliguri, used as a fallback automatically and through `lang="bn"` / `.font-bangla`, with a 1.65 line height. **IDs and codes:** JetBrains Mono (`.ui-kbd-id`).
- **Money and counts:** `tabular-nums`, so columns line up.
- **Scale:** page title 22–24px bold; card title 15px semibold; body 14px; table text 13px; labels and captions 12–13px.

## Shape, spacing and elevation

- **Spacing:** the Tailwind 4px scale (`p-4` = 16px). Cards use 20px padding and sections are separated by 24px.
- **Radius:** `md` 8px (buttons, small controls); `lg` 10px (inputs); `2xl` 16px (cards); `3xl` 20px (modals).
- **Shadows:** `shadow-xs` on cards; `shadow-lg` only on floating layers (menus, modals, toasts). Separation comes mainly from 1px borders.

## Components (`src/components/ui`)

- `Button`: variants `primary`, `accent`, `secondary`, `outline`, `ghost`, `danger`/`destructive`, `success`, `warning`, `info`, `link`; sizes `xs`–`lg`; supports `isLoading`, `iconLeft`/`iconRight` and `iconOnly` (its `title` becomes the accessible name).
- `Icon`: lucide icons, 1.75 stroke; names follow the old Material Symbols names.
- `primitives.tsx`:
  - Page structure: `PageHeader`, `Card`, `CardHeader`, `KeyValue`.
  - Status and data display: `Badge`, `StatusBadge` (maps order, courier and payment text to a tone), `StatCard`.
  - Navigation and form controls: `SegmentedControl`, `Tabs`, `Field`, `SearchInput`, `Switch`.
  - States: `Skeleton`, `TableSkeleton`, `EmptyState`, `InlineAlert`.
  - Overlays and people: `Modal` (Escape closes it, focus stays inside, bottom sheet on mobile), `Avatar`.
- `feedback.tsx`: `FeedbackProvider` → `useFeedback()` → `toast(message, tone?)` and `confirm({...})`, a promise-based confirmation dialog.
- `inputs.tsx`: `MoneyField` (৳ prefix), `QtyStepper`.
- CSS components: `.ui-input`, `.ui-label`, `.ui-hint`, `.ui-card`, `.ui-table` (with `.num` for right-aligned figures), `.ui-code`.

## Theme

- **Preference:** `light`, `dark` or `system`, stored in `localStorage.theme`. An inline script in `index.html` applies it before first paint, so the page never flashes the wrong theme. `system` follows the OS setting live.
- **Theme changes** fade for 200ms, and animations respect `prefers-reduced-motion`.
- **Settings → Appearance** has the theme picker and an **Advanced: custom colors** editor. Saved overrides are written as CSS variables only for fields that differ from the brand defaults. **Reset to brand defaults** restores the palette above.

## Layout

- **Desktop (≥1024px):** a 256px sidebar with grouped navigation, and a sticky blurred header with breadcrumb, Quick POS, theme menu and account menu. Content is capped at 1440px.
- **Mobile and tablet:** a slide-in drawer, a bottom tab bar (Home, Orders, POS, P&L, More), card lists in place of wide tables, and modals that open as bottom sheets.
