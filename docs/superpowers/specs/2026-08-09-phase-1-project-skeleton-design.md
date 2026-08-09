# Offline AI Video Subtitle Editor — Phase 1 Design

## Scope

Phase 1 creates a production-quality, cross-platform Electron application skeleton. It establishes build tooling, security boundaries, source organization, navigation, reusable desktop layouts, state management, logging, tests, and packaging. It does not implement media import, FFmpeg, SQLite, AI processing, subtitles, translation, or export behavior.

The project uses pnpm. Phase 1 is complete when development startup, type checking, linting, unit tests, production bundling, and an unpacked desktop package all succeed.

## Tooling

- Electron for the desktop runtime
- electron-vite for main, preload, and renderer development and builds
- electron-builder for unpacked desktop packaging
- React and React Router for the renderer
- TypeScript in strict mode across all runtimes
- Tailwind CSS with CSS-variable design tokens
- Zustand for focused application UI state
- ESLint flat configuration and Prettier
- Vitest and React Testing Library
- electron-log for main-process diagnostics

Package scripts expose development startup, production build, unpacked packaging, type checking, linting, formatting, and tests.

## Architecture

The application separates trusted desktop code from untrusted renderer code:

- `src/main/` owns Electron lifecycle, secure window creation, logging, and the future IPC composition root.
- `src/preload/` owns the narrow, typed bridge exposed to the renderer.
- `src/renderer/` contains React pages, components, hooks, styles, and Zustand stores only.
- `src/shared/` contains dependency-free types and contracts usable in multiple runtimes.
- `src/services/` defines application-level service boundaries.
- `src/workers/`, `src/ffmpeg/`, `src/ai/`, `src/subtitle/`, and `src/translation/` are domain boundaries for later phases.
- `src/utils/` contains small runtime-neutral utilities.

Domain directories that do not yet have behavior contain documented public module entry points. They do not include fabricated implementations or unsupported APIs.

Imports use explicit aliases including `@main/*`, `@preload/*`, `@renderer/*`, `@shared/*`, and `@services/*`. Build and test configuration resolve the same aliases.

## Electron Security

The browser window enables context isolation and sandboxing and disables Node integration. The preload bridge exposes application identity information only; it does not expose raw Electron, file-system, or process APIs. New-window creation and unexpected navigation are blocked. External URLs are not opened unless a future feature adds an explicit allowlist.

Main-process startup and unhandled failures are logged. Browser-window options and lifecycle wiring are factored so security-critical configuration can be unit tested without launching the full application.

## Renderer and Layout

The renderer provides a dark, desktop-first interface inspired by modern video editors without copying a specific product.

The reusable application shell includes persistent navigation to:

- Home
- Projects
- Settings
- Editor

Home, Projects, and Settings provide concise, finished empty-state or configuration summaries appropriate to Phase 1. The Editor page composes four reusable regions:

- Media panel on the left
- Video preview workspace in the center
- Timeline across the bottom
- Properties panel on the right

Shared components include the application shell, sidebar navigation, panel container, page header, editor layout, and empty-state treatment. Minimum dimensions, controlled overflow, and panel sizing keep the interface usable in smaller desktop windows.

Tailwind utilities consume CSS variables for background, surface, border, text, muted text, and accent colors. This gives future themes one stable token layer.

## State Management

Zustand stores only application-level UI state justified in Phase 1:

- whether the navigation sidebar is collapsed
- which editor panel is active

Transient interaction state remains local to components. Store actions are explicit and independently testable.

## Error Handling

The renderer root is wrapped in an error boundary that records unexpected errors and displays a recoverable failure view. Page and layout components avoid swallowing errors. Main-process startup failures are logged and terminate with a non-zero exit status when the application cannot initialize safely.

## Testing

Vitest and React Testing Library cover:

- application routes rendering the expected pages
- editor layout regions
- sidebar navigation and collapse behavior
- Zustand store actions
- Electron browser-window security options

Tests run in the appropriate Node or DOM environment. Configuration files are included in type checking where practical.

## Build and Verification

The following must pass:

1. pnpm dependency installation with a committed lockfile
2. strict TypeScript checking
3. ESLint
4. unit tests
5. electron-vite production build
6. electron-builder unpacked packaging for the current operating system
7. development startup smoke check

The package configuration declares Windows, macOS, and Linux targets, while Phase 1 only generates the unpacked artifact for the current machine. Signed installers and release publishing are outside this phase.

## Deferred Work

All workflow behavior is deferred to its specified phase: video import and ffprobe metadata in Phase 2; FFmpeg processing in Phase 3; source separation in Phase 4; faster-whisper in Phase 5; subtitle editing in Phase 6; translation in Phase 7; and final media export in Phase 8.
