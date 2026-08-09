# Offline Subtitle Editor

A secure, local-first Electron desktop skeleton for a future video subtitle editor. Phase 1
provides the application shell, runtime boundaries, development tooling, tests, and unpacked
packaging; it intentionally does not process media.

## Prerequisites

- Node.js 22.22.2
- pnpm 10.6.3, enabled through Corepack or installed directly
- macOS, Windows, or Linux

Install the locked dependency graph:

```sh
pnpm install --frozen-lockfile
```

The project-level `pnpm.onlyBuiltDependencies` allowlist permits Electron's required install
script and no other dependency build scripts. This downloads the Electron binary during
installation without disabling pnpm's dependency-script protections globally.

## Scripts

- `pnpm dev` builds all three runtimes, starts the local renderer development server, and launches
  Electron with hot reload. Its cross-platform launcher removes every case variant of an inherited
  `ELECTRON_RUN_AS_NODE` setting, then runs electron-vite's declared CLI in the current Node process
  so Electron starts in application mode without an extra signal-forwarding wrapper process.
- `pnpm build` runs strict TypeScript checking and creates production bundles in `out/`.
- `pnpm package` runs the production build and creates an unpacked application in `release/` for
  the current operating system.
- `pnpm typecheck` checks all TypeScript project references with the strict compiler policy.
- `pnpm lint` runs ESLint across the project and rejects warnings.
- `pnpm format` formats the entire project with Prettier.
- `pnpm format:check` verifies formatting without modifying files.
- `pnpm smoke:bridge` builds the application and launches a hidden sandboxed Electron window to
  verify the real application-information IPC registration and typed preload bridge at the minimum
  supported renderer viewport.
- `pnpm test` runs all Node and renderer Vitest projects once.
- `pnpm test:watch` runs Vitest in watch mode.

`out/`, `release/`, `*.tsbuildinfo`, coverage output, dependency directories, and local pnpm store
data are generated and ignored.

## Architecture

electron-vite builds three isolated runtimes:

1. `src/main/` is the trusted Electron process. It owns application lifecycle, logging, secure
   browser-window creation, navigation policy, and IPC registration.
2. `src/preload/` is the sandbox bridge. electron-vite emits it as the explicit CommonJS entry
   `out/preload/index.cjs`, and it exposes one frozen, typed `desktopApi` containing only
   `getAppInfo()`.
3. `src/renderer/` is the untrusted React interface. It owns routes, components, renderer hooks,
   styling, and focused Zustand UI state, with no Node.js or Electron access.

`src/shared/` contains dependency-free contracts available to multiple runtimes. The
`src/services/`, `src/workers/`, `src/ffmpeg/`, `src/ai/`, `src/subtitle/`, and
`src/translation/` entry points expose type-only capability boundaries for later phases.
`src/utils/` is the side-effect-free boundary for future runtime-neutral utilities. These modules
do not create services, workers, processors, or other pretend implementations.

## Security and offline guarantees

The BrowserWindow uses content-sized initial dimensions, context isolation, and sandboxing with
Node integration disabled. The preload does not expose raw IPC, Electron, filesystem, process, or
shell APIs. New windows are denied, unexpected navigation is blocked, and all Electron permission
requests and checks are denied because Phase 1 has no permission allowlist. Renderer overflow
provides a scrolling fallback at constrained sizes.

Packaged applications always load the bundled renderer and ignore `ELECTRON_RENDERER_URL`. During
development, that variable is accepted only when it resolves to the exact configured
`http://127.0.0.1:45173` root; malformed, remote, credentialed, alternate-host, alternate-port, and
non-root URLs fall back to the bundle. Vite and the development Content Security Policy share that
same loopback host and port. The production Content Security Policy allows only packaged
resources. Development adds a cryptographic nonce and the single configured local HMR WebSocket
endpoint.

The Phase 1 application runtime requires no network connection, cloud account, telemetry service,
or remote API. It does not upload or synchronize user data. Dependency installation and future
features may have separate requirements; no guarantee is made for functionality that is not
implemented. Application startup and fatal main-process failures are logged locally by
`electron-log`.

## Exact Phase 1 scope

Phase 1 includes:

- reproducible pnpm tooling, strict TypeScript, ESLint, Prettier, and Vitest configuration
- secure Electron main, preload, and renderer boundaries
- typed application-information IPC
- local logging and renderer error recovery
- hash-based Home, Projects, Settings, and Editor routes
- reusable navigation, panel, empty-state, header, and four-region editor layouts
- Zustand state for sidebar collapse and active editor panel
- dark design tokens, keyboard focus treatment, and reduced-motion behavior
- side-effect-free domain and renderer-hook entry points
- production bundling and current-platform unpacked packaging

Phase 1 does **not** include project creation, media import or playback, ffprobe, FFmpeg processing,
SQLite persistence, source separation, local AI or speech recognition, subtitle creation or
editing, translation, media export, signed installers, release publishing, or automatic updates.
Those are later-phase capabilities; the current UI only communicates their absence.
