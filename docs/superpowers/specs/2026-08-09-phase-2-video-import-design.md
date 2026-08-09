# Offline AI Video Subtitle Editor — Phase 2 Video Import Design

## Scope

Phase 2 adds secure local video importing, recent-video history, ffprobe metadata inspection, and video preview. Users can import with drag and drop or a native file dialog, reopen recent videos, preview compatible media, and inspect resolution, FPS, codec, duration, and audio streams.

Phase 2 does not add extraction, transcoding, SQLite project records, speech processing, subtitles, translation, or export.

## Architecture

All filesystem access remains in the Electron main process. The renderer receives immutable metadata and opaque media-session URLs, never unrestricted file URLs or raw Electron APIs.

- `src/shared/media.ts` defines media metadata, audio-stream metadata, recent-video entries, import results, typed error codes, and preload API contracts.
- `src/ffmpeg/` resolves and executes the bundled ffprobe binary, parses JSON, and normalizes metadata.
- `src/services/media-import-service.ts` validates files, probes videos, manages media sessions, and updates recent history.
- Main-process IPC handles browse, dropped-file resolution, import, recent listing, recent reopening, and recent removal.
- Preload exposes only the typed media methods needed by the renderer.
- A privileged custom protocol streams files belonging to active media sessions.
- `src/renderer/store/media-store.ts` owns renderer import status, selected media, recent entries, and recoverable errors.

Browse, drag/drop, and recent reopening all converge on the same import service.

## Shared Contracts

Normalized video metadata includes:

- opaque media session ID and preview URL
- display filename
- persisted random recent ID that does not reveal the path
- byte size
- duration in seconds
- width and height
- frames per second as a finite number
- video codec name and optional profile
- zero or more normalized audio streams

Each audio stream includes its stream index, codec, channel count, optional channel layout, optional sample rate, and optional language tag.

Import failures use explicit codes for cancellation, unsupported file, missing file, unreadable file, ffprobe timeout, ffprobe failure, malformed metadata, oversized probe output, and internal failure. Renderer-facing messages are derived from these codes and do not expose local paths or process output.

## Bundled ffprobe

The application installs an open-source platform-specific ffprobe package as a production dependency. electron-builder includes the selected binary outside ASAR for the current target.

A single binary resolver handles development and packaged paths. It verifies that the resolved path is absolute and points to an executable file before probing.

ffprobe is spawned directly without a shell using fixed arguments:

- error-only logging
- JSON output
- format data
- stream data
- the canonical input path as the final argument

Execution is capped at 30 seconds. Standard output and standard error are each capped at 4 MiB. Timeout, output overflow, spawn failure, non-zero exit, invalid JSON, and missing video streams are mapped to typed failures. Raw process output and filesystem paths are not logged.

Metadata normalization rejects non-finite or non-positive dimensions, durations, and frame rates. Rational frame-rate values are parsed safely, including zero denominators and missing values.

## Import Service

The service accepts only canonical paths supplied by trusted main-process sources:

- native dialog selections
- Electron `webUtils.getPathForFile()` results from dropped `File` objects
- existing recent-history entries

It resolves symlinks, verifies a regular readable file, and probes content rather than trusting the filename extension. At least one valid video stream is required.

Successful imports:

1. Create a cryptographically random media-session ID.
2. Register the canonical file in an in-memory session registry.
3. Return normalized metadata and `media://video/<session-id>`.
4. Insert or move the canonical path to the front of recent history.
5. Cap history at 10 entries.

Duplicate imports are keyed by canonical path and retain their existing random recent ID. Application reload or shutdown clears active sessions.

## Secure Media Protocol

The custom `media:` scheme is registered as secure, standard, stream-capable, and Content Security Policy compatible before Electron readiness.

The handler:

- accepts only `GET` and `HEAD`
- accepts only the `video` host and one opaque session-ID path segment
- rejects query-controlled paths and unknown sessions
- maps the session ID through the main-owned registry
- delegates file streaming and byte-range behavior to Electron networking
- returns explicit 400, 403, 404, or 405 responses without path disclosure

The renderer CSP adds `media-src media:` and does not broaden script, connection, frame, or navigation permissions.

## Native Browse and Drag/Drop

The Browse button invokes a native open-file dialog restricted to common video extensions while still validating selected content with ffprobe. Dialog cancellation is a normal non-error result.

For drag/drop, preload converts the dropped browser `File` to a trusted local path with Electron `webUtils.getPathForFile()`. The renderer cannot submit arbitrary string paths through this API. Multiple-file drops use only the first supported candidate and report when no usable video is present.

Every IPC request validates its runtime payload and returns a discriminated result. IPC channels are registered once and removed only during application teardown.

## Recent Videos

Recent history is a main-owned, versioned JSON document under Electron `userData`. It stores canonical paths and presentation metadata required to render the list. It is not a project file or SQLite project record.

Writes use a temporary file followed by atomic replacement. The list is capped at 10 entries. A corrupt or unsupported-version document is moved aside with a timestamped quarantine name and replaced with an empty history.

Listing recents checks file existence. Missing entries are marked unavailable for the current response and pruned after a successful refresh. Users can remove entries explicitly. Reopening a recent video revalidates and reprobes it before creating a fresh media session.

## Renderer State and Concurrency

A dedicated Zustand media store contains:

- import status: idle, selecting, probing, ready, or failed
- monotonically increasing request ID
- selected media metadata
- recent entries
- renderer-safe error

Only the latest request ID can update selected media. A slower earlier probe cannot overwrite a newer import. UI state remains separate in the existing UI store.

## User Interface

The Editor Media panel becomes an accessible import surface with:

- drag/drop target
- Browse button
- keyboard activation
- drag-over state
- supported-file guidance
- selection/probing progress
- recent-video list
- recoverable error messaging

On successful import, the Editor remains selected and:

- Preview renders a native `<video>` using the opaque media URL.
- Properties renders filename, file size, resolution, FPS, video codec/profile, duration, and every audio stream.
- Media marks the selected recent/imported item.

If Chromium cannot decode a video that ffprobe accepts, Preview shows an explicit codec-compatibility message while Properties retains the probed metadata.

The Projects page displays the same 10 recent entries with availability state and Open Editor actions. It does not create project records in Phase 2.

## Error Handling and Logging

Main-process logs contain operation names, typed error codes, durations, and non-sensitive identifiers. They do not contain canonical paths, filenames, ffprobe output, or media URLs.

Renderer errors are actionable and path-free. Browse cancellation does not create an error state. Missing recent files can be removed without retrying a probe.

## Testing

Unit and component tests cover:

- ffprobe binary path resolution in development and packaged layouts
- successful process execution and metadata normalization
- rational FPS parsing
- missing video streams
- malformed JSON
- timeout, overflow, spawn, and non-zero-exit failures
- canonical-file validation and duplicate import behavior
- recent-history ordering, cap, pruning, atomic writes, and corrupt-file quarantine
- media-session creation and unknown-session rejection
- custom-protocol method, host, path, and query validation
- browse selection and cancellation
- dropped-file path resolution through preload
- IPC payload validation and typed results
- media-store latest-request-wins behavior
- drag/drop and Browse interactions
- recent listing and reopening
- preview load and decode failure states
- normalized metadata and audio-stream rendering
- CSP media-source restrictions

## Verification

Phase 2 is complete only when all of the following pass under the documented Node runtime:

1. Prettier check
2. strict TypeScript checking
3. ESLint with zero warnings
4. all Node and renderer tests
5. electron-vite production build
6. bundled ffprobe execution against a committed tiny video fixture with documented provenance
7. Electron bridge and secure media-protocol preview smoke
8. unpacked packaging for the current operating system
9. development startup with video import UI available

Generated build, package, fixture, and TypeScript metadata artifacts remain ignored.
