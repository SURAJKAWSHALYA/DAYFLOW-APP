# DAYFLOW — Design System & UI Conventions

**Last Updated:** 2026-12-07  
**Location:** `frontend/src/app/globals.css`, `frontend/tailwind.config.ts`, `frontend/src/components/ui/`

---

## 1. Color Tokens (`globals.css` & `tailwind.config.ts`)

| Token | Light Theme (`:root`) | Dark Theme (`.dark`) | Tailwind Class |
|---|---|---|---|
| Background | `#F8FAFC` | `#0B1120` | `bg-df-bg` |
| Sidebar | `#FFFFFF` | `#111827` | `bg-df-sidebar` |
| Card / Surface | `#FFFFFF` | `#172033` | `bg-df-card` |
| Surface Hover | `#F1F5F9` | `#1E293B` | `hover:bg-df-hover` |
| Primary | `#16A34A` | `#22C55E` | `bg-df-primary` / `text-df-primary` |
| Secondary | `#0284C7` | `#38BDF8` | `bg-df-secondary` / `text-df-secondary` |
| Text | `#0F172A` | `#F8FAFC` | `text-df-text` |
| Muted Text | `#64748B` | `#94A3B8` | `text-df-muted` |
| Warning | `#D97706` | `#F59E0B` | `text-df-warning` |
| Error / Danger | `#DC2626` | `#EF4444` | `text-df-error` |
| Border | `#E2E8F0` | `#1E293B` | `border-df-border` |

Pre-hydration theme initialization runs via an inline script in `frontend/src/app/layout.tsx` to prevent theme flash (FOUC).

---

## 2. Typography, Spacing, Radii & Elevation

- **Font:** `Inter` loaded via `next/font/google` (`--font-inter`) in `layout.tsx`.
- **Hierarchy:** Page title `text-2xl font-bold tracking-tight`, Section title `text-base font-semibold`, Body `text-sm`, Form labels & metadata `text-xs font-medium text-df-muted`.
- **Layout & Breakpoints:** Responsive `AppShell` with fixed desktop sidebar (`lg:flex w-64`), sticky `h-16` top bar, mobile drawer (`< lg`), and mobile 5-tab bottom bar; grid layouts use `sm:` (640px), `md:` (768px), `lg:` (1024px) breakpoints with `gap-4` / `gap-6` and `space-y-6`.
- **Radii & Borders:** `rounded-lg` for buttons/inputs, `rounded-xl` for cards/alerts, `rounded-2xl` for modals, `border border-df-border`.
- **Elevation:** `shadow-df-sm` (cards/buttons), `shadow-df-md` (menus/toasts), `shadow-df-lg` (dialogs).
- **Icons:** `lucide-react` at `h-4 w-4` (inline/buttons) or `h-5 w-5` (mobile nav), with `aria-hidden="true"` on decorative icons.

---

## 3. Reusable UI Primitives (`frontend/src/components/ui/`)

| Component | Purpose & Accessibility |
|---|---|
| `Button` | `primary`, `secondary`, `outline`, `ghost`, `danger` variants; `sm`, `md`, `lg` sizes; `loading` spinner & `disabled` state |
| `Input` / `Select` | Automatic `useId()` `htmlFor`/`id` association, inline `role="alert"` error, `aria-invalid`, `aria-describedby` |
| `Dialog` / `ConfirmDialog` | `role="dialog"`, `aria-modal="true"`, `aria-labelledby`, `Escape` close, backdrop click close, focus restoration |
| `DropdownMenu` | `aria-haspopup="menu"`, `aria-expanded`, `Escape` and outside-click dismissal |
| `ToastProvider` / `useToast` | Global `aria-live="polite"` toast stack (`success`, `error`, `info`) with auto-dismiss and dismiss button |
| `LoadingSkeleton`, `EmptyState`, `ErrorState`, `PageHeader` | Consistent loading (`aria-busy`), empty, error (`role="alert"` + Retry), and header patterns |

---

## 4. Incremental Rollout Status

- **Applied:** `globals.css`, `tailwind.config.ts`, `layout.tsx` (`Inter` + theme init + `ToastProvider`), `AppShell.tsx` (accessible Quick Add `Dialog` + `Toast` + consistent nav active state), `login/page.tsx` (`tablist`/`tab`, `alert`/`status`), `dashboard/page.tsx` (`ErrorState`, `LoadingSkeleton`, `Toast`, `progressbar`), `tasks/page.tsx` (`PageHeader`, `ErrorState`, `ConfirmDialog`, `Toast`, `aria-label`s), and `settings/page.tsx` (`scroll-mt-20`).
- **Remaining Pages (Incremental):** `calendar`, `planner`, `focus`, `habits`, `goals`, `projects`, `analytics`, and `notes` can adopt `<PageHeader>`, `<LoadingSkeleton>`, `<ErrorState>`, `<EmptyState>`, `<ConfirmDialog>`, and `<Input>`/`<Select>`/`<Button>` incrementally without breaking existing routes.
