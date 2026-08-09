import { Upload } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { DragEvent, KeyboardEvent } from 'react'

import type { MediaStatus, RendererMediaError } from '../store/media-store'

interface VideoImportProps {
  readonly status: MediaStatus
  readonly error: RendererMediaError | null
  readonly onBrowse: () => Promise<void> | void
  readonly onImportDroppedFile: (file: File) => Promise<void> | void
}

const supportedExtensions = new Set([
  'avi',
  'm4v',
  'mkv',
  'mov',
  'mp4',
  'mpeg',
  'mpg',
  'webm',
  'wmv'
])

const isSupportedCandidate = (file: File): boolean => {
  if (file.type.toLowerCase().startsWith('video/')) {
    return true
  }
  const finalDot = file.name.lastIndexOf('.')
  if (finalDot <= 0 || finalDot === file.name.length - 1) {
    return false
  }
  return supportedExtensions.has(file.name.slice(finalDot + 1).toLowerCase())
}

const preventNavigation = (event: globalThis.DragEvent | Event): void => {
  event.preventDefault()
}

export function VideoImport({ error, onBrowse, onImportDroppedFile, status }: VideoImportProps) {
  const [isDragging, setIsDragging] = useState(false)
  const [dropError, setDropError] = useState<string | null>(null)
  const dragDepth = useRef(0)
  const isBusy = status === 'selecting' || status === 'probing'

  useEffect(() => {
    window.addEventListener('dragover', preventNavigation)
    window.addEventListener('drop', preventNavigation)
    return () => {
      window.removeEventListener('dragover', preventNavigation)
      window.removeEventListener('drop', preventNavigation)
    }
  }, [])

  useEffect(() => {
    if (isBusy) {
      dragDepth.current = 0
      setIsDragging(false)
      setDropError(null)
    }
  }, [isBusy])

  const browse = (): void => {
    if (isBusy) {
      return
    }
    setDropError(null)
    void onBrowse()
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      browse()
    }
  }

  const handleDragEnter = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault()
    if (isBusy) {
      return
    }
    dragDepth.current += 1
    setIsDragging(true)
  }

  const handleDragLeave = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault()
    if (isBusy) {
      return
    }
    dragDepth.current = Math.max(0, dragDepth.current - 1)
    if (dragDepth.current === 0) {
      setIsDragging(false)
    }
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault()
    dragDepth.current = 0
    setIsDragging(false)
    if (isBusy) {
      return
    }
    const candidate = Array.from(event.dataTransfer.files).find(isSupportedCandidate)
    if (candidate === undefined) {
      setDropError('Drop a supported video file.')
      return
    }
    setDropError(null)
    void onImportDroppedFile(candidate)
  }

  const progressMessage =
    status === 'selecting'
      ? 'Opening video picker…'
      : status === 'probing'
        ? 'Inspecting video…'
        : null
  const displayedError = dropError ?? error?.message ?? null

  return (
    <div className="min-w-0 space-y-3 p-4">
      <div
        role="button"
        tabIndex={isBusy ? -1 : 0}
        aria-disabled={isBusy}
        aria-label="Import video"
        data-dragging={String(isDragging)}
        className={`grid min-h-40 min-w-0 place-items-center rounded-xl border-2 border-dashed p-5 text-center transition-colors ${
          isDragging
            ? 'border-accent bg-surface-raised'
            : 'border-border bg-background hover:border-accent'
        }`}
        onClick={browse}
        onKeyDown={handleKeyDown}
        onDragEnter={handleDragEnter}
        onDragOver={(event) => {
          event.preventDefault()
        }}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <div className="min-w-0">
          <Upload aria-hidden="true" className="mx-auto mb-3 size-8 text-accent" />
          <p className="font-semibold text-text">Drop a video here</p>
          <p className="mt-1 text-sm text-text-muted">MP4, MOV, MKV, WebM, and other video files</p>
        </div>
      </div>

      <button
        type="button"
        disabled={isBusy}
        className="min-h-11 w-full rounded-lg bg-accent px-4 font-semibold text-background disabled:cursor-wait disabled:opacity-60"
        onClick={browse}
      >
        Browse videos
      </button>

      {progressMessage !== null && (
        <p role="status" className="text-sm text-text-muted">
          {progressMessage}
        </p>
      )}
      {displayedError !== null && (
        <p role="alert" className="break-words text-sm text-red-300">
          {displayedError}
        </p>
      )}
    </div>
  )
}
