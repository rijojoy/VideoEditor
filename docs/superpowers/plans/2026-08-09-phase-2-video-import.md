# Phase 2 Video Import Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add secure offline video importing, bundled ffprobe metadata inspection, recent-video history, and local video preview to the Phase 1 Electron application.

**Architecture:** The Electron main process owns paths, probing, recents, and opaque media sessions. A narrow preload API joins browse and dropped-file imports to one media service. The renderer stores only path-free metadata and previews through an authorized `media:` protocol.

**Tech Stack:** Electron, React, TypeScript, Zustand, Vitest, React Testing Library, `@ffprobe-installer/ffprobe`, Node child processes and filesystem APIs.

## Global Constraints

- Run fully offline on Windows, macOS, and Linux.
- Bundle the platform-specific ffprobe binary and keep it executable outside ASAR.
- Keep filesystem paths, process APIs, raw IPC, and ffprobe output out of the renderer.
- Keep Phase 1 sandboxing, context isolation, permission denial, navigation restrictions, and strict CSP.
- Use strict TypeScript without `any`, assertions that bypass validation, placeholder code, or `TODO` comments.
- Spawn ffprobe without a shell; cap execution at 30 seconds and stdout/stderr at 4 MiB each.
- Store at most 10 recent videos in versioned atomic JSON under Electron `userData`.
- Do not implement extraction, transcoding, SQLite projects, AI, subtitles, translation, or export.
- Use Cursor Auto for implementation and reviews.
- Do not create Git commits unless the user explicitly requests them.

## File Map

### Shared and ffprobe

- `src/shared/media.ts`: renderer-safe media contracts, result unions, error codes, and IPC channel names.
- `src/shared/app.ts`: extend the existing desktop bridge contract with media methods.
- `src/ffmpeg/ffprobe-types.ts`: runtime-unknown ffprobe JSON input shapes and type guards.
- `src/ffmpeg/normalize-metadata.ts`: strict ffprobe JSON normalization.
- `src/ffmpeg/normalize-metadata.test.ts`: normalization and rational-FPS tests.
- `src/ffmpeg/ffprobe-binary.ts`: development/packaged executable path resolver.
- `src/ffmpeg/ffprobe-binary.test.ts`: path rewriting and executable validation tests.
- `src/ffmpeg/ffprobe-runner.ts`: bounded, abortable process execution.
- `src/ffmpeg/ffprobe-runner.test.ts`: success, timeout, overflow, spawn, exit, and malformed-output tests.
- `src/ffmpeg/index.ts`: public ffprobe exports.
- `src/types/ffprobe-installer.d.ts`: strict declaration for installer package exports if the package does not provide one.
- `tests/fixtures/tiny-video.mp4`: deterministic tiny fixture with documented generation command.

### Main services and protocol

- `src/services/recent-video-repository.ts`: versioned atomic JSON MRU persistence.
- `src/services/recent-video-repository.test.ts`: ordering, cap, prune, quarantine, and atomic-write tests.
- `src/services/media-session-registry.ts`: opaque session-to-canonical-path mapping.
- `src/services/media-session-registry.test.ts`: create, resolve, and clear tests.
- `src/services/media-import-service.ts`: canonical validation, probing, sessions, and recents orchestration.
- `src/services/media-import-service.test.ts`: import, duplicate, missing, and typed-error tests.
- `src/services/index.ts`: public service exports.
- `src/main/media-protocol.ts`: custom scheme registration and request handler.
- `src/main/media-protocol.test.ts`: method, URL, query, unknown-session, and streaming tests.
- `src/main/media-ipc.ts`: runtime-validated media IPC handlers.
- `src/main/media-ipc.test.ts`: browse, drop, recent, and payload tests.
- `src/main/index.ts`: real Electron dependency wiring.
- `src/main/lifecycle.ts`: media IPC/protocol lifecycle registration.
- `src/main/lifecycle.test.ts`: one-time registration and teardown coverage.
- `src/main/renderer-csp.ts`: narrowly allow `media:` for video playback.
- `src/main/renderer-csp.test.ts`: production/development media CSP coverage.
- `src/renderer/index.html`: source CSP kept byte-aligned with the production constant.
- `electron-builder.yml`: unpack ffprobe executables from ASAR.

### Preload and renderer

- `src/preload/index.ts`: frozen, narrow media bridge and dropped-File path resolution.
- `src/preload/media-bridge.test.ts`: bridge delegation and File-path tests.
- `src/renderer/env.d.ts`: expose the extended bridge type to renderer TypeScript.
- `src/renderer/store/media-store.ts`: request-aware selected media, recents, status, and errors.
- `src/renderer/store/media-store.test.ts`: transitions and latest-request-wins tests.
- `src/renderer/components/video-import.tsx`: accessible drop target, browse action, progress, and error.
- `src/renderer/components/video-import.test.tsx`: drop, browse, cancellation, and failure tests.
- `src/renderer/components/recent-videos.tsx`: shared available/missing recent list.
- `src/renderer/components/recent-videos.test.tsx`: open/remove/availability tests.
- `src/renderer/components/video-preview.tsx`: native video preview and decode failure state.
- `src/renderer/components/video-preview.test.tsx`: ready, empty, and error tests.
- `src/renderer/components/media-properties.tsx`: normalized video/audio metadata presentation.
- `src/renderer/components/media-properties.test.tsx`: formatting and stream coverage.
- `src/renderer/pages/editor-page.tsx`: integrate import, preview, timeline, and properties.
- `src/renderer/pages/projects-page.tsx`: recent-video library and Open Editor navigation.
- `src/renderer/app.test.tsx`: integrated import and recent-page route coverage.

### Verification and documentation

- `scripts/media-smoke.cjs`: built Electron bridge/protocol/ffprobe smoke.
- `README.md`: Phase 2 workflow, bundled binary, privacy, scripts, and limitations.
- `package.json`, `pnpm-lock.yaml`: ffprobe dependency and media smoke command.
- `vitest.config.ts`, `eslint.config.mjs`, `.prettierignore`, `.gitignore`: new test/script/fixture coverage and generated artifact policy.

---

### Task 1: Define Media Contracts and Bundle ffprobe

**Files:**

- Create: `src/shared/media.ts`
- Create: `src/types/ffprobe-installer.d.ts` when required
- Create: `src/ffmpeg/ffprobe-binary.test.ts`
- Create: `src/ffmpeg/ffprobe-binary.ts`
- Create: `tests/fixtures/tiny-video.mp4`
- Modify: `package.json`
- Modify: `pnpm-lock.yaml`
- Modify: `electron-builder.yml`
- Modify: `tsconfig.node.json`

**Interfaces:**

- Produces: `MediaErrorCode`, `MediaResult<T>`, `VideoMetadata`, `AudioStreamMetadata`, `RecentVideo`, `ImportedVideo`.
- Produces: `resolveFfprobePath(input): Promise<string>`.
- Produces media IPC channel constants.

- [ ] **Step 1: Install the open-source platform ffprobe dependency**

Run:

```bash
pnpm add @ffprobe-installer/ffprobe
```

Expected: the package and platform package appear in `pnpm-lock.yaml`. Keep Electron as the only explicitly approved install-script dependency.

- [ ] **Step 2: Write shared immutable contracts**

Define:

```ts
export type MediaErrorCode =
  | 'cancelled'
  | 'unsupported-file'
  | 'missing-file'
  | 'unreadable-file'
  | 'probe-timeout'
  | 'probe-failed'
  | 'malformed-metadata'
  | 'probe-output-too-large'
  | 'internal-error'

export type MediaResult<T> =
  | { readonly ok: true; readonly value: T }
  | {
      readonly ok: false
      readonly error: { readonly code: MediaErrorCode; readonly message: string }
    }

export interface AudioStreamMetadata {
  readonly index: number
  readonly codec: string
  readonly channels: number
  readonly channelLayout?: string
  readonly sampleRate?: number
  readonly language?: string
}

export interface VideoMetadata {
  readonly filename: string
  readonly sizeBytes: number
  readonly durationSeconds: number
  readonly width: number
  readonly height: number
  readonly fps: number
  readonly codec: string
  readonly profile?: string
  readonly audioStreams: readonly AudioStreamMetadata[]
}

export interface ImportedVideo extends VideoMetadata {
  readonly sessionId: string
  readonly recentId: string
  readonly previewUrl: string
}

export interface RecentVideo {
  readonly id: string
  readonly filename: string
  readonly durationSeconds: number
  readonly width: number
  readonly height: number
  readonly available: boolean
  readonly lastOpenedAt: string
}
```

Define unique channel constants for browse, drop, list recents, open recent, and remove recent. Do not include canonical paths in renderer-facing contracts.

- [ ] **Step 3: Write failing ffprobe path tests**

Test that development returns the absolute installer path, packaged mode rewrites exactly one `app.asar` segment to `app.asar.unpacked`, relative paths fail, and non-executable paths fail through an injected access function.

Run:

```bash
pnpm test -- --project=node src/ffmpeg/ffprobe-binary.test.ts
```

Expected: FAIL because the resolver does not exist.

- [ ] **Step 4: Implement the tested resolver**

Use dependency injection:

```ts
export interface FfprobePathInput {
  readonly installerPath: string
  readonly isPackaged: boolean
  readonly access: (path: string, mode: number) => Promise<void>
}
```

Require absolute paths, rewrite only the packaged ASAR segment, and check `constants.X_OK`.

- [ ] **Step 5: Configure packaging**

Add:

```yaml
asarUnpack:
  - node_modules/@ffprobe-installer/**/ffprobe
  - node_modules/@ffprobe-installer/**/ffprobe.exe
```

Keep existing files, ASAR, and target settings unchanged.

- [ ] **Step 6: Add a deterministic fixture**

Create a one-second 16×16 black MP4 with one H.264 video stream and one AAC mono stream. Record this generation command in a sibling provenance comment or README section:

```bash
ffmpeg -f lavfi -i color=c=black:s=16x16:d=1 -f lavfi -i anullsrc=r=8000:cl=mono -shortest -c:v libx264 -pix_fmt yuv420p -c:a aac tests/fixtures/tiny-video.mp4
```

If no system encoder exists, use a temporary open-source FFmpeg executable only to create the committed fixture; do not add it as an application dependency.

- [ ] **Step 7: Verify Task 1**

Run focused tests, typecheck, lint, and formatting under Node 22.22.2.

### Task 2: Implement Bounded ffprobe Execution and Metadata Normalization

**Files:**

- Create: `src/ffmpeg/ffprobe-types.ts`
- Create: `src/ffmpeg/normalize-metadata.test.ts`
- Create: `src/ffmpeg/normalize-metadata.ts`
- Create: `src/ffmpeg/ffprobe-runner.test.ts`
- Create: `src/ffmpeg/ffprobe-runner.ts`
- Modify: `src/ffmpeg/index.ts`

**Interfaces:**

- Produces: `parseFrameRate(value: unknown): number | null`.
- Produces: `normalizeProbeOutput(value: unknown, file): VideoMetadata`.
- Produces: `probeVideo(path, options): Promise<MediaResult<VideoMetadata>>`.

- [ ] **Step 1: Write failing normalization tests**

Cover valid video/audio data, `30000/1001`, integer rates, zero denominator, missing duration, invalid dimensions, no video stream, optional language/profile/layout, and sorted audio stream indexes.

Expected valid fixture normalization:

```ts
expect(metadata).toMatchObject({
  width: 16,
  height: 16,
  codec: 'h264',
  audioStreams: [{ codec: 'aac', channels: 1 }]
})
```

- [ ] **Step 2: Implement normalization from `unknown`**

Use record, string, and finite-number guards. Prefer `avg_frame_rate`, then `r_frame_rate`. Parse `format.duration` and `format.size` as finite positive numbers. Select the first valid video stream and all valid audio streams.

- [ ] **Step 3: Write failing process-runner tests**

Inject a spawn adapter and fake clock/timer. Cover:

- fixed argument array and `shell: false`
- successful JSON
- timeout kills child and returns `probe-timeout`
- stdout or stderr exceeding `4 * 1024 * 1024` kills child
- `error` event maps to `probe-failed`
- non-zero close maps to `probe-failed`
- invalid JSON maps to `malformed-metadata`
- no paths or raw output appear in renderer-safe errors

- [ ] **Step 4: Implement bounded execution**

Use constants:

```ts
export const FFPROBE_TIMEOUT_MS = 30_000
export const FFPROBE_MAX_OUTPUT_BYTES = 4 * 1024 * 1024
```

Spawn:

```ts
;['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', canonicalPath]
```

Set `shell: false`, consume buffers incrementally, settle exactly once, clear timers/listeners, and terminate on timeout/overflow.

- [ ] **Step 5: Run focused and full Node tests**

Expected: all ffprobe tests pass with no leaked timers or open handles.

### Task 3: Build Recent History and Media Sessions

**Files:**

- Create: `src/services/recent-video-repository.test.ts`
- Create: `src/services/recent-video-repository.ts`
- Create: `src/services/media-session-registry.test.ts`
- Create: `src/services/media-session-registry.ts`
- Modify: `src/services/index.ts`

**Interfaces:**

- Produces: `RecentVideoRecord` for main-only canonical paths.
- Produces: `RecentVideoRepository.list/upsert/remove`.
- Produces: `MediaSessionRegistry.create/resolve/clear`.

- [ ] **Step 1: Write failing recent-repository tests**

Use a temporary directory and injected clock/UUID. Cover absent file, valid load, duplicate canonical path retaining ID and moving first, 10-entry cap, explicit removal, missing-file availability response plus persisted pruning, atomic temp rename, malformed JSON quarantine, unsupported schema version quarantine, and serialized concurrent writes.

- [ ] **Step 2: Implement versioned atomic recents**

Persist:

```ts
interface RecentVideoDocumentV1 {
  readonly version: 1
  readonly entries: readonly RecentVideoRecord[]
}
```

Write to a same-directory unique temporary file, fsync/close, then rename. Chain writes through one promise queue. Quarantine invalid data with a clock-derived filename.

- [ ] **Step 3: Write failing session-registry tests**

Assert cryptographically generated IDs, `media://video/<id>`, known-path resolution, unknown rejection, and clear behavior. Inject UUID generation for deterministic tests.

- [ ] **Step 4: Implement in-memory sessions**

Store only canonical paths and return immutable session descriptors. Validate UUID-like IDs before lookup.

- [ ] **Step 5: Verify service tests**

Run Node tests, typecheck, lint, and formatting.

### Task 4: Implement Import Orchestration, Protocol, IPC, and Preload

**Files:**

- Create: `src/services/media-import-service.test.ts`
- Create: `src/services/media-import-service.ts`
- Create: `src/main/media-protocol.test.ts`
- Create: `src/main/media-protocol.ts`
- Create: `src/main/media-ipc.test.ts`
- Create: `src/main/media-ipc.ts`
- Create: `src/preload/media-bridge.test.ts`
- Modify: `src/shared/app.ts`
- Modify: `src/preload/index.ts`
- Modify: `src/renderer/env.d.ts`
- Modify: `src/main/lifecycle.ts`
- Modify: `src/main/lifecycle.test.ts`
- Modify: `src/main/index.ts`
- Modify: `src/main/renderer-csp.ts`
- Modify: `src/main/renderer-csp.test.ts`
- Modify: `src/renderer/index.html`
- Modify: `vitest.config.ts`

**Interfaces:**

- Consumes Task 1–3 contracts/services.
- Produces: `MediaImportService.importPath/listRecent/openRecent/removeRecent`.
- Produces: `registerMediaScheme`, `createMediaProtocolHandler`, `registerMediaIpc`.
- Extends `window.desktopApi` with browse/drop/recent methods.

- [ ] **Step 1: Write failing import-service tests**

Inject `realpath`, `stat`, `access`, probe, sessions, recents, clock, and logger. Cover regular readable video, symlink canonicalization, missing/unreadable/non-file inputs, no-video probe result, duplicate recent behavior, path-free logs/errors, and successful imported metadata.

- [ ] **Step 2: Implement import service**

Map filesystem error codes without exposing messages. Time operations with injected monotonic clock. Update recents only after successful probing/session creation.

- [ ] **Step 3: Write failing protocol tests**

Cover valid `GET` and `HEAD`, method 405, host/path/query 400, unknown 404, registry denial 403, request headers including byte ranges passed to the injected network fetcher, and no canonical path in error bodies.

- [ ] **Step 4: Implement custom protocol**

Register the scheme before `app.whenReady()`. Build a handler that validates the URL before registry lookup and delegates authorized requests to injected Electron networking.

- [ ] **Step 5: Extend CSP with tests first**

Assert exactly one `media-src media:` directive in production and nonce-bearing development policies. Update the HTML source policy and constant together.

- [ ] **Step 6: Write failing IPC and preload tests**

Cover dialog cancellation, one file selection, invalid payloads, dropped File path extraction through `webUtils.getPathForFile`, list/open/remove validation, handler registration once, and frozen API methods.

- [ ] **Step 7: Implement IPC and preload bridge**

The renderer passes a browser `File` only to preload. Preload resolves the local path and invokes main with that trusted result. Main does not expose a generic import-by-string method to renderer code.

- [ ] **Step 8: Wire lifecycle dependencies**

Create recents under `app.getPath('userData')`, resolve ffprobe once after readiness, register protocol/IPC before window creation, and clear media sessions on teardown. Keep permission denial and existing startup behavior.

- [ ] **Step 9: Run all Node and preload tests**

Expected: all pass; typecheck and lint remain clean.

### Task 5: Build Renderer Store and Reusable Media Components

**Files:**

- Create: `src/renderer/store/media-store.test.ts`
- Create: `src/renderer/store/media-store.ts`
- Create: `src/renderer/components/video-import.test.tsx`
- Create: `src/renderer/components/video-import.tsx`
- Create: `src/renderer/components/recent-videos.test.tsx`
- Create: `src/renderer/components/recent-videos.tsx`
- Create: `src/renderer/components/video-preview.test.tsx`
- Create: `src/renderer/components/video-preview.tsx`
- Create: `src/renderer/components/media-properties.test.tsx`
- Create: `src/renderer/components/media-properties.tsx`
- Modify: `src/renderer/test/setup.ts`

**Interfaces:**

- Produces: `MediaStore` actions `browse`, `importDroppedFile`, `loadRecent`, `openRecent`, `removeRecent`, and `clearError`.
- Produces path-free reusable media UI components.

- [ ] **Step 1: Write failing media-store tests**

Cover initial state, selecting/probing/ready/failed transitions, cancellation returning idle, recents load, remove, and request IDs preventing a slow first import from replacing a faster second import.

- [ ] **Step 2: Implement the media store**

Dependencies are injected through a factory for tests and bound to `window.desktopApi` in the exported store. Preserve the previous selected video while a new import is probing only if the UI explicitly displays that state.

- [ ] **Step 3: Write failing import component tests**

Cover accessible Browse button, Enter/Space activation, drag enter/leave/drop styling, first supported candidate selection, unsupported drop message, progress status, and path-free errors.

- [ ] **Step 4: Implement import component**

Prevent browser navigation for drag events. Filter candidates by browser MIME/known extension only as a UX hint; main ffprobe remains authoritative.

- [ ] **Step 5: Write and implement recent-list tests**

Test available Open actions, unavailable labels, Remove actions, selected item, and empty state. Use buttons with full accessible filenames.

- [ ] **Step 6: Write and implement preview tests**

Use `<video controls preload="metadata">`. Test empty state, selected source, `onLoadedMetadata`, and `onError` showing codec compatibility without clearing selected metadata.

- [ ] **Step 7: Write and implement properties tests**

Test filename, human-readable bytes/duration, `width × height`, finite FPS formatting, codec/profile, no-audio state, and multiple audio streams with optional language/layout/sample rate.

- [ ] **Step 8: Run all renderer tests**

Expected: no React act warnings, accessibility queries pass, and stores reset after each test.

### Task 6: Integrate Editor and Projects Workflows

**Files:**

- Modify: `src/renderer/pages/editor-page.tsx`
- Modify: `src/renderer/pages/projects-page.tsx`
- Modify: `src/renderer/app.test.tsx`
- Modify: `src/renderer/styles.css` when component utilities are insufficient

**Interfaces:**

- Consumes Task 5 store/components.
- Produces complete drag/drop, browse, recent reopen, preview, and property workflows.

- [ ] **Step 1: Write failing integrated page tests**

Cover:

- Editor displays import surface and initial empty preview/properties.
- Browse success renders metadata and preview.
- Dropped video follows the same path.
- Preview decode error retains Properties.
- Projects loads 10-or-fewer recents with availability.
- Open Editor recent action navigates and imports.
- Missing recent can be removed.

- [ ] **Step 2: Integrate Editor panels**

Media contains import plus compact recents. Preview uses `VideoPreview`. Properties uses `MediaProperties`. Timeline remains an honest Phase 1 empty state because extraction/timeline media behavior is Phase 3/6.

- [ ] **Step 3: Integrate Projects**

Load recents on mount, show availability, and navigate to `/editor` only after initiating the selected recent import. Do not claim a project was created.

- [ ] **Step 4: Check constrained layout**

Keep the 1024×700 content viewport usable with scrolling fallback. Long filenames must truncate visually while remaining fully available to assistive technology/title text.

- [ ] **Step 5: Run renderer and full tests**

Expected: all tests pass without console errors or warnings.

### Task 7: Add End-to-End Smokes, Documentation, and Final Verification

**Files:**

- Create: `scripts/media-smoke.cjs`
- Modify: `package.json`
- Modify: `README.md`
- Modify: `eslint.config.mjs`
- Modify: `.gitignore`

**Interfaces:**

- Produces: `pnpm smoke:media`.

- [ ] **Step 1: Write the media smoke**

Build the app, launch a hidden sandboxed BrowserWindow with production preload/renderer, use the real media IPC/protocol registration, import `tests/fixtures/tiny-video.mp4`, and assert:

```text
ffprobe codec=h264
resolution=16x16
audioStreams=1
preview protocol status=206 or 200
desktop API media methods=function
```

Exit non-zero on timeout, bridge failure, probe failure, path leakage, or protocol failure.

- [ ] **Step 2: Document Phase 2**

Update README with:

- Browse and drag/drop workflow
- recent-video behavior and JSON location semantics
- bundled ffprobe and LGPL notice/source link
- media-session privacy model
- preview codec limitation
- `smoke:media`
- explicit Phase 3+ deferrals

- [ ] **Step 3: Run complete quality gates**

Under Node 22.22.2:

```bash
pnpm format
pnpm format:check
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm smoke:bridge
pnpm smoke:media
pnpm package
```

Expected: all commands exit 0. Record total tests.

- [ ] **Step 4: Inspect packaged ffprobe**

Confirm the executable exists under the unpacked application resources outside `app.asar`, execute `-version`, and probe the fixture through the packaged resolver.

- [ ] **Step 5: Run development startup**

Check existing terminals first. Run plain `pnpm dev` with Cursor’s inherited environment, verify main/preload/renderer build, Electron startup, import UI availability, and no security or protocol errors, then terminate cleanly.

- [ ] **Step 6: Final scope and artifact check**

Confirm `out/`, `release/`, temporary recents, fixture outputs, and `*.tsbuildinfo` are ignored. Confirm no Phase 3 behavior, canonical path rendering, broad IPC, weakened CSP, or new permissions were introduced.
