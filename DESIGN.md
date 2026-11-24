---
colors:
  surface: '#031427'
  surface-dim: '#031427'
  surface-bright: '#2a3a4f'
  surface-container-lowest: '#000f21'
  surface-container-low: '#0b1c30'
  surface-container: '#102034'
  surface-container-high: '#1b2b3f'
  surface-container-highest: '#26364a'
  on-surface: '#d3e4fe'
  on-surface-variant: '#becabb'
  inverse-surface: '#d3e4fe'
  inverse-on-surface: '#213145'
  outline: '#889487'
  outline-variant: '#3f4a3f'
  surface-tint: '#79db8c'
  primary: '#79db8c'
  on-primary: '#003915'
  primary-container: '#15803c'
  on-primary-container: '#d3ffd4'
  inverse-primary: '#006d2f'
  secondary: '#bec6e0'
  on-secondary: '#283044'
  secondary-container: '#3f465c'
  on-secondary-container: '#adb4ce'
  tertiary: '#c4c7c9'
  on-tertiary: '#2d3133'
  tertiary-container: '#6d7072'
  on-tertiary-container: '#f2f4f6'
  error: '#ffb4ab'
  on-error: '#690005'
  error-container: '#93000a'
  on-error-container: '#ffdad6'
  primary-fixed: '#95f8a5'
  primary-fixed-dim: '#79db8c'
  on-primary-fixed: '#00210a'
  on-primary-fixed-variant: '#005322'
  secondary-fixed: '#dae2fd'
  secondary-fixed-dim: '#bec6e0'
  on-secondary-fixed: '#131b2e'
  on-secondary-fixed-variant: '#3f465c'
  tertiary-fixed: '#e0e3e5'
  tertiary-fixed-dim: '#c4c7c9'
  on-tertiary-fixed: '#191c1e'
  on-tertiary-fixed-variant: '#444749'
  background: '#031427'
  on-background: '#d3e4fe'
  surface-variant: '#26364a'
typography:
  headline-xl:
    fontFamily: Hanken Grotesk
    fontSize: 48px
    fontWeight: '700'
    lineHeight: 56px
    letterSpacing: -0.02em
  headline-lg:
    fontFamily: Hanken Grotesk
    fontSize: 32px
    fontWeight: '600'
    lineHeight: 40px
    letterSpacing: -0.01em
  headline-md:
    fontFamily: Hanken Grotesk
    fontSize: 24px
    fontWeight: '600'
    lineHeight: 32px
  title-lg:
    fontFamily: Hanken Grotesk
    fontSize: 20px
    fontWeight: '600'
    lineHeight: 28px
  body-lg:
    fontFamily: Hanken Grotesk
    fontSize: 18px
    fontWeight: '400'
    lineHeight: 28px
  body-md:
    fontFamily: Hanken Grotesk
    fontSize: 16px
    fontWeight: '400'
    lineHeight: 24px
  label-md:
    fontFamily: Hanken Grotesk
    fontSize: 14px
    fontWeight: '500'
    lineHeight: 20px
    letterSpacing: 0.01em
  label-sm:
    fontFamily: Hanken Grotesk
    fontSize: 12px
    fontWeight: '600'
    lineHeight: 16px
    letterSpacing: 0.05em
  headline-lg-mobile:
    fontFamily: Hanken Grotesk
    fontSize: 28px
    fontWeight: '600'
    lineHeight: 36px
rounded:
  sm: 0.25rem
  DEFAULT: 0.5rem
  md: 0.75rem
  lg: 1rem
  xl: 1.5rem
  full: 9999px
spacing:
  unit: 8px
  xs: 4px
  sm: 8px
  md: 16px
  lg: 24px
  xl: 32px
  xxl: 48px
  container-max: 1440px
  gutter: 24px
  margin-mobile: 16px
---

## Brand & Style
The design system is engineered for an enterprise logistics and helper platform, balancing utility with a premium, trustworthy aesthetic. The brand personality is efficient, reliable, and authoritative, targeting logistics managers and administrative power users.

The visual direction follows a **Modern Corporate** style. It utilizes a structured grid, ample whitespace for clarity in data-dense environments, and subtle gradients that add a sense of technological polish without compromising readability. The system emphasizes "functional elegance"—where every shadow and stroke serves to clarify the user journey and information hierarchy.

## Colors
The palette is rooted in a professional "Enterprise Green" and a deep "Slate Navy," optimized for high-performance dark mode usage.

- **Primary:** A signature green (#15803c) represents growth, safety, and movement. It is used for primary actions, success states, and brand-identifying elements, standing out vibrantly against dark backgrounds.
- **Surface & Background:** In dark mode, the base background is a deep Slate Navy (#0F172A). Layered surfaces and containers use the neutral palette (#64748b) to provide depth and clear content separation.
- **Accents:** Tertiary highlights utilize a crisp off-white (#F8FAFC). Functional colors (Red for alerts, Amber for warnings) are tuned for visibility on dark surfaces while remaining professional.

## Typography
This design system uses **Hanken Grotesk** across all roles to maintain a clean, contemporary, and highly legible interface. 

- **Scale:** A modular scale is used to ensure hierarchy. Headlines use tighter letter spacing and heavier weights to command attention.
- **Body & Data:** Standard body text is set at 16px for optimal readability. Labels for data tables and small captions use a 12px semi-bold uppercase style to differentiate from interactive text.
- **Adaptability:** On mobile devices, headline sizes are scaled down by approximately 15-20% to prevent awkward line breaks while maintaining visual weight.

## Layout & Spacing
The layout relies on a **Fluid 12-Column Grid** for desktop and tablet, transitioning to a single-column stack on mobile.

- **Rhythm:** An 8px base unit (Enterprise-grade) dictates all spacing decisions. This ensures a consistent vertical and horizontal rhythm.
- **Density:** The design maintains a "spacious and clean" feel. Elements are given room to breathe, reducing cognitive load in complex administrative tasks.
- **Safe Zones:** Mobile layouts utilize 16px side margins, while desktop views cap content width at 1440px to prevent excessive line lengths on ultra-wide monitors.

## Elevation & Depth
Visual hierarchy is established through a combination of **Tonal Layering** and **Soft Ambient Shadows**, adapted for dark mode.

- **Surface Layering:** Depth is achieved primarily through color steps. While the base background is #0F172A, elevated surfaces (cards, modals) use lighter tones from the neutral palette to lift them from the background.
- **Dark Mode Shadows:** Shadows in dark mode are heavier but less opaque, using deep tints to maintain richness and define boundaries without looking harsh against the dark interface.
- **Interactive States:** Hovering over an element should slightly increase the surface brightness and move the element 1px up on the Y-axis to simulate physical lift.

## Shapes
The shape language is defined by a balanced rounded principle. A standard 8px (0.5rem) radius is applied to all primary UI containers, creating a balanced look that is professional and modern.

- **Small elements:** Checkboxes and small tags use a 4px radius.
- **Standard elements:** Buttons, input fields, and cards use the 8px radius.
- **Large elements:** Modals and large feature banners may scale up to 16px (rounded-lg) to maintain visual proportion.

## Components
- **Buttons:** Primary buttons utilize the signature green (#15803c) with white text. Secondary buttons use a transparent background with a neutral or slate border. All buttons have an 8px radius.
- **Input Fields:** Fields use a deep background to contrast against the dark page background. Borders only appear on focus, using the primary green.
- **Cards:** Cards are the primary container for data. They feature 16px of internal padding and an 8px corner radius. In this dark theme, card surfaces are tiered to stand out from the #0F172A background.
- **Chips & Tags:** Used for status indicators (e.g., "Active," "Pending"). These use low-saturation background tints of the status color with high-contrast text.
- **Lists:** List items feature a subtle separator line and generous 12px vertical padding to ensure legibility in data-heavy administrative views.