# KOPIA design-component map

The visual source of truth is the `Kopia v1` design handoff (not included in this repository). Its HTML was treated as a reference, not application code.

## Runtime sources

- **Drawably (primary):** the installed `drawably@0.3.10` package supplies seeded `roughCircle`, `roughLine`, `roughRoundedRect`, and `scribbleFill` geometry. `src/components/drawably-native.tsx` adapts those paths to `react-native-svg` for Android, iOS, and web. Pressable components change their seed on press-in to reproduce Drawably's re-sketch behavior.
- **Black Chalk (secondary):** used only as a reference for low-fidelity monochrome composition, real semantic controls, and rough component hierarchy. No Black Chalk web component or DOM code is shipped in the native application.
- **Kopia handoff:** supplies the 372 × 790 layout, Space Grotesk typography, palette, spacing, radii, stroke weights, and component compositions.

## Handoff → Expo implementation

| Handoff component | Expo implementation | Live usage |
|---|---|---|
| `SketchBox` | `SketchFrame` | Shared native rough renderer; rounded boxes, circles, lines, check/cross/plus/arrow/scribble marks, outline/solid/hachure treatments, dash support |
| `SketchButton` | `DrawnButton` | CampusNet sign-in, retry, SECANDA linking/refresh, terminal check-in and cancellation |
| `SketchField` | `SketchField` | CampusNet credentials and SECANDA email |
| `SketchChip` | `SketchChip` | Schedule modes, wallet transaction filters, account selection |
| `Highlighter` | `Highlighter` | Login headline and server-derived study aggregates |
| `AvatarCircle` | `AvatarCircle` | Authenticated CampusNet/SECANDA identity |
| `IconTile` | wallet activity badge | Server-returned SECANDA transactions |
| `SpendBars` | `SpendBars` in `wallet.tsx` | Seven-day spend derived from SECANDA transactions |
| `DayChip` | week day selector in `study/index.tsx` | Counts and selects real CampusNet schedule events |
| `ScheduleCard` | `SketchCard` + `EventCard` | Real CampusNet today schedule |
| `WeekBlock` | highlighted `SketchCard` | Real CampusNet selected-day schedule |
| `GradePill` | result grade frame in `study/results.tsx` | Real CampusNet study results |
| `TabBar` | Expo Router UI tabs in `(tabs)/_layout.tsx` | Wallet / Scan / Study navigation |
| camera viewfinder | `CameraView` + dashed `SketchFrame` overlays | QR-only live SECANDA scan flow |

## Deliberately not shipped as fake functionality

The handoff's sample chat, confessions, event feed, friend-pay flow, balances, transactions, courses, grades, and dates are not copied into runtime data. KOPIA renders CampusNet and SECANDA responses only. Features that do not have a verified server contract are omitted instead of being presented as working with seed data.
