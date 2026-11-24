---
name: Modern Messenger
colors:
  surface: '#f7f9fc'
  surface-dim: '#d8dadd'
  surface-bright: '#f7f9fc'
  surface-container-lowest: '#ffffff'
  surface-container-low: '#f2f4f7'
  surface-container: '#eceef1'
  surface-container-high: '#e6e8eb'
  surface-container-highest: '#e0e3e6'
  on-surface: '#191c1e'
  on-surface-variant: '#424754'
  inverse-surface: '#2d3133'
  inverse-on-surface: '#eff1f4'
  outline: '#727785'
  outline-variant: '#c2c6d6'
  surface-tint: '#005ac3'
  primary: '#004fac'
  on-primary: '#ffffff'
  primary-container: '#0866d9'
  on-primary-container: '#e6ecff'
  inverse-primary: '#aec6ff'
  secondary: '#006b59'
  on-secondary: '#ffffff'
  secondary-container: '#7cf8da'
  on-secondary-container: '#00725f'
  tertiary: '#8f3700'
  on-tertiary: '#ffffff'
  tertiary-container: '#b64800'
  on-tertiary-container: '#ffe8df'
  error: '#ba1a1a'
  on-error: '#ffffff'
  error-container: '#ffdad6'
  on-error-container: '#93000a'
  primary-fixed: '#d8e2ff'
  primary-fixed-dim: '#aec6ff'
  on-primary-fixed: '#001a42'
  on-primary-fixed-variant: '#004395'
  secondary-fixed: '#7cf8da'
  secondary-fixed-dim: '#5ddbbe'
  on-secondary-fixed: '#00201a'
  on-secondary-fixed-variant: '#005143'
  tertiary-fixed: '#ffdbcc'
  tertiary-fixed-dim: '#ffb695'
  on-tertiary-fixed: '#351000'
  on-tertiary-fixed-variant: '#7b2e00'
  background: '#f7f9fc'
  on-background: '#191c1e'
  surface-variant: '#e0e3e6'
typography:
  headline-lg:
    fontFamily: Inter
    fontSize: 24px
    fontWeight: '700'
    lineHeight: 32px
    letterSpacing: -0.015em
  headline-md:
    fontFamily: Inter
    fontSize: 18px
    fontWeight: '600'
    lineHeight: 24px
    letterSpacing: -0.01em
  headline-sm:
    fontFamily: Inter
    fontSize: 16px
    fontWeight: '600'
    lineHeight: 22px
    letterSpacing: -0.005em
  body-lg:
    fontFamily: Inter
    fontSize: 15px
    fontWeight: '400'
    lineHeight: 22px
  body-md:
    fontFamily: Inter
    fontSize: 14px
    fontWeight: '400'
    lineHeight: 20px
  body-sm:
    fontFamily: Inter
    fontSize: 13px
    fontWeight: '400'
    lineHeight: 18px
  label-lg:
    fontFamily: Inter
    fontSize: 14px
    fontWeight: '600'
    lineHeight: 18px
  label-md:
    fontFamily: Inter
    fontSize: 12px
    fontWeight: '500'
    lineHeight: 16px
  label-sm:
    fontFamily: Inter
    fontSize: 11px
    fontWeight: '600'
    lineHeight: 14px
    letterSpacing: 0.02em
rounded:
  sm: 0.25rem
  DEFAULT: 0.5rem
  md: 0.75rem
  lg: 1rem
  xl: 1.5rem
  full: 9999px
spacing:
  gutter: 1rem
  margin: 1rem
  space-xs: 0.25rem
  space-sm: 0.5rem
  space-md: 0.75rem
  space-lg: 1rem
  space-xl: 1.5rem
---

## Brand & Style

This design system establishes an authentic, dependable, and swift messaging environment inspired by contemporary web chat platforms. The visual atmosphere emphasizes crisp utility, immediate legibility, and distraction-free communication. 

### Core Values & Emotional Response
- **Trust & Reliability:** Communication channels require unshakeable stability. Saturated primary blues paired with clean neutral surfaces evoke security and precision.
- **Clarity & Efficiency:** High contrast, strict typographic hierarchy, and purposeful whitespace allow users to scan message logs, contact lists, and thread details effortlessly.
- **Approachable Utility:** The interface favors clean surfaces, subtle boundary definitions, and tactile feedback states (hover, active, focus) over heavy decorative styling.

### Design Movement
**Modern Corporate & Digital Communication:** A clean, functional paradigm prioritizing low visual noise, deliberate typographic rhythm, and clear message affordance with tailored message bubble logic and structured navigation panes.

## Colors

The palette is engineered for prolonged daily messaging sessions without visual fatigue. Surfaces rely on bright whites and soft tinted slates, while accent tones clearly denote interactive focus and message states.

### Primary & Interaction Tokens
- **Primary (`#0866D9`):** Anchor brand color used for active tab indicators, outgoing message bubbles, primary action buttons, focused input rings, and active state highlights.
- **Primary Hover (`#0757BA`):** Darkened step for cursor hover and press interactions.
- **Primary Light Surface (`#E7F3FF`):** Low-saturation tint used for thread selection backgrounds, incoming file card accents, and tag highlights.

### Supporting & Neutral Tones
- **Canvas Base (`#FFFFFF`):** Primary background for the active conversation pane, input surfaces, and popover menus.
- **Canvas Muted (`#F0F2F5`):** Structural sidebar background, search bars, system message badges, and muted container frames.
- **Border Default (`#E4E6EB`):** Subtle dividers separating navigation rails, conversation lists, and message panels.
- **Secondary / Success (`#00A389`):** Online status indicators, successful delivery checks, and verified partner marks.
- **Error / Alert (`#DC2626`):** Failed transmission badges, deletion modals, error messages, and disconnected states. Error fill containers utilize `#FEF2F2` paired with `#B91C1C` text.
- **Text Hierarchy:**
  - **High-contrast Primary Text (`#050505`):** Contact names, incoming message bodies, modal titles.
  - **Secondary Supporting Text (`#65676B`):** Timestamps, last seen indicators, typing cues, snippet previews.
  - **Tertiary / Disabled Text (`#B0B3B8`):** Placeholder labels, inactive icons, disabled button labels.

## Typography

Inter powers the entire interface, chosen for its neutral personality, open aperture, tall x-height, and superior legibility across dense conversational lists.

### Typographic Hierarchy Rules
- **Conversation Titles & Headers (`headline-sm` / `headline-md`):** Used in the active chat top bar and modal headers, set in semi-bold weights with tight tracking to anchor the screen.
- **Message Content (`body-md` / `body-lg`):** Standard user messages utilize `body-md` (14px/20px) or `body-lg` (15px/22px) to optimize scanning velocity while maintaining generous line-height to prevent reading fatigue during lengthy exchanges.
- **Thread Previews & Metadata (`body-sm`, `label-md`):** Snippet text in the sidebar thread list uses `body-sm` with single-line truncation. Timestamps and counter badges strictly adhere to `label-md` and `label-sm` to ensure sharp contrast without competing with message content.

## Layout & Spacing

The layout employs a structured 3-pane responsive desktop architecture calibrated specifically for web-based communication workflows:
1. **Utility Navigation Rail:** Fixed 64px width for profile, chat, contacts, and global settings.
2. **Conversation & Search Pane:** 320px–360px width containing the global filter search input, pinned conversations, and active thread items.
3. **Active Messaging Canvas:** Dynamic fluid area housing the pinned thread header, virtualized message feed, attachment preview shelf, and multi-line composer.
4. **Contextual Info Drawer (Collapsible):** 300px fixed panel for media galleries, shared files, group member directories, and security controls.

### Spacing Cadence
- **Component Padding:** Message bubbles use `space-sm` (8px) vertically and `space-md` (12px) horizontally to balance tight chat cadence with generous click targets.
- **Vertical Feed Rhythm:** Consecutive messages from the same sender cluster at `space-xs` (4px). Switches between different senders enforce a `space-md` (12px) gutter.
- **Breakpoints:**
  - **Desktop (>= 1200px):** 3-4 pane visible simultaneously.
  - **Tablet / Medium (768px – 1199px):** Contextual info drawer collapses into an overlay panel. Navigation rail stays compact.
  - **Mobile (< 768px):** View transitions to a single active stack view (navigating from thread list directly into full-screen active chat with a back affordance).

## Elevation & Depth

To sustain a clean, clutter-free web messenger experience, depth is rendered through subtle surface tinting and crisp 1px hairpins rather than heavy drop shadows.

### Elevation Hierarchy
- **Level 0 (Flat / Inset):** The default chat feed canvas (`#FFFFFF`) and search input wells (`#F0F2F5`). Demarcated solely by border dividers (`#E4E6EB`).
- **Level 1 (Hover & Pinned Headers):** Sticky conversation headers and list row hover fills (`#F0F2F5`). Outgoing chat bubbles rely on `#0866D9` solid flat color with no shadow.
- **Level 2 (Popovers, Tooltips & Context Menus):** Message reaction pickers, emoji drawers, and right-click contextual menus apply an ambient shadow: `0px 4px 16px -2px rgba(0, 0, 0, 0.08), 0px 2px 4px -1px rgba(0, 0, 0, 0.04)` combined with a 1px border (`#E4E6EB`).
- **Level 3 (Modals & Overlays):** Full-screen image lightbox previews and user profile dialogs use `0px 12px 32px -4px rgba(0, 0, 0, 0.16)` seated above a 45% dark-tinted scrim (`rgba(0, 0, 0, 0.45)`).

## Shapes

The design uses a standard rounded geometry (`roundedness: 2`), centering around 8px to 12px radii. This creates modern, soft edges that remain structured and space-efficient.

### Component Curvature Guide
- **Inputs & Standard Buttons:** `8px` (`rounded-md` equivalent) for concise, clickable tools without excessive pill curvature.
- **Message Bubbles:** `12px` (`rounded-lg`) on standard corners. Consecutive messages dynamically adjust: the corner closest to the sender's origin collapses to `4px` to visually chain message groupings.
- **Avatars & Unread Counters:** Fully circular (`rounded-full`) for instant identification and distinction from content blocks.
- **Modals & Cards:** `12px` to `16px` (`rounded-xl`) outer contours for contained dialogue windows.

## Components

### Buttons
- **Primary:** Solid `#0866D9` background, white label, 8px radius, height 36px (compact) or 40px (regular). Hover: `#0757BA`. Active/Pressed: `#064EA6`. Focus ring: 2px offset with `#0866D9` at 30% opacity.
- **Secondary / Ghost:** Transparent background with `#0866D9` text. Hover: `#E7F3FF` soft tint fill.
- **Icon Actions (Emoji, Attachment, Mic):** Circular or 8px rounded bounding box, 36px dimension, neutral `#65676B` glyph. Hover shifts to `#050505` glyph over `#F0F2F5` surface.
- **Disabled State:** Background `#E4E6EB`, text `#B0B3B8`, cursor `not-allowed`, zero shadow.
- **Loading State:** Centered spinner replacing label, background keeps primary color at 80% opacity, pointer events disabled.

### Text Inputs & Composer
- **Search Wells:** Pre-filled `#F0F2F5` background, no initial border, 8px radius, height 36px, placeholder `#65676B`. Focus state transitions to `#FFFFFF` background with a crisp 1.5px `#0866D9` border.
- **Message Composer:** Expandable multi-line rich field, background `#FFFFFF`, min-height 44px, max-height 120px with auto-scrolling, clear placeholder text, accompanied by inline quick action icons.
- **Error State:** Border shifts to 1.5px `#DC2626`, accompanied by an error badge or tooltip below the field in `#DC2626` (`label-md`).

### Chat Bubbles
- **Outgoing (User):** Background `#0866D9`, text `#FFFFFF`, border-radius 12px with bottom-right corner reduced to 4px for terminal message. Timestamp placed bottom-right in `rgba(255, 255, 255, 0.75)` font.
- **Incoming (Peer):** Background `#F0F2F5`, text `#050505`, border-radius 12px with bottom-left corner reduced to 4px for terminal message. Timestamp placed bottom-right in `#65676B`.
- **System / Date Dividers:** Centered pill, `#F0F2F5` background, `#65676B` text, 12px font, 4px vertical / 10px horizontal padding.

### Chips & Badges
- **Unread Notification Badge:** Filled `#DC2626` circular or pill badge, height 18px, min-width 18px, white bold text (`label-sm`), padded 4px for double digits.
- **Online Presence Indicator:** 10px circle, `#00A389`, surrounded by 2px solid `#FFFFFF` ring positioned at avatar bottom-right.
- **Tag / Status Chips:** Rounded 6px, `#E7F3FF` fill, `#0866D9` text, 4px vertical / 8px horizontal padding.

### Lists & Thread Items
- **Conversation Row:** Height 68px, horizontal layout with 48px avatar, title, timestamp, and message snippet.
- **States:** Hover triggers background `#F0F2F5`. Active / Selected thread locks into `#E7F3FF` with a subtle 3px left border indicator in `#0866D9`.

### Checkboxes & Radio Buttons
- **Checkboxes:** 18px square, 4px border radius. Unchecked: 1.5px border `#BEC3C9`. Checked: solid `#0866D9` with white checkmark glyph.
- **Radio Buttons:** 18px round. Checked: 2px border `#0866D9` with an inset 10px solid `#0866D9` dot.