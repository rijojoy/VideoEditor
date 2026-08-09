import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { VideoImport } from './video-import'

const renderImport = (overrides: Partial<React.ComponentProps<typeof VideoImport>> = {}) => {
  const props: React.ComponentProps<typeof VideoImport> = {
    status: 'idle',
    error: null,
    onBrowse: vi.fn().mockResolvedValue(undefined),
    onImportDroppedFile: vi.fn().mockResolvedValue(undefined),
    ...overrides
  }
  return { ...render(<VideoImport {...props} />), props }
}

describe('VideoImport', () => {
  it('offers mouse and keyboard activation on the drop surface plus a Browse button', () => {
    const { props } = renderImport()
    const dropTarget = screen.getByRole('button', { name: 'Import video' })

    fireEvent.click(screen.getByRole('button', { name: 'Browse videos' }))
    fireEvent.click(dropTarget)
    fireEvent.keyDown(dropTarget, { key: 'Enter' })
    fireEvent.keyDown(dropTarget, { key: ' ' })

    expect(props.onBrowse).toHaveBeenCalledTimes(4)
  })

  it('prevents drag navigation and exposes drag-over styling', () => {
    renderImport()
    const dropTarget = screen.getByRole('button', { name: 'Import video' })
    const dragOver = new Event('dragover', { bubbles: true, cancelable: true })
    const outsideDrop = new Event('drop', { bubbles: true, cancelable: true })

    fireEvent.dragEnter(dropTarget)
    expect(dropTarget).toHaveAttribute('data-dragging', 'true')

    window.dispatchEvent(dragOver)
    window.dispatchEvent(outsideDrop)
    expect(dragOver.defaultPrevented).toBe(true)
    expect(outsideDrop.defaultPrevented).toBe(true)

    fireEvent.dragLeave(dropTarget)
    expect(dropTarget).toHaveAttribute('data-dragging', 'false')
  })

  it('imports the first browser-supported candidate and leaves validation to main', () => {
    const { props } = renderImport()
    const text = new File(['notes'], 'notes.txt', { type: 'text/plain' })
    const video = new File(['video'], 'clip.MOV', { type: '' })
    const laterVideo = new File(['later'], 'later.mp4', { type: 'video/mp4' })

    fireEvent.drop(screen.getByRole('button', { name: 'Import video' }), {
      dataTransfer: { files: [text, video, laterVideo] }
    })

    expect(props.onImportDroppedFile).toHaveBeenCalledOnce()
    expect(props.onImportDroppedFile).toHaveBeenCalledWith(video)
  })

  it('announces an unsupported drop without sending a file to main', () => {
    const { props } = renderImport()

    fireEvent.drop(screen.getByRole('button', { name: 'Import video' }), {
      dataTransfer: { files: [new File(['notes'], 'notes.txt', { type: 'text/plain' })] }
    })

    expect(props.onImportDroppedFile).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('Drop a supported video file.')
  })

  it.each([
    ['MIME without extension', new File(['video'], 'clip', { type: 'video/mp4' })],
    ['case-insensitive MIME', new File(['video'], 'clip.txt', { type: 'VIDEO/MP4' })],
    ['uppercase final extension', new File(['video'], 'clip.MP4', { type: '' })],
    ['extension despite generic MIME', new File(['video'], 'clip.webm', { type: 'text/plain' })]
  ])('accepts a candidate by %s as a main-process validation hint', (_label, candidate) => {
    const { props } = renderImport()

    fireEvent.drop(screen.getByRole('button', { name: 'Import video' }), {
      dataTransfer: { files: [candidate] }
    })

    expect(props.onImportDroppedFile).toHaveBeenCalledWith(candidate)
  })

  it.each([
    ['extension text without a dot', new File(['video'], 'mp4', { type: '' })],
    ['extension-only dotfile', new File(['video'], '.mp4', { type: '' })],
    ['trailing dot', new File(['video'], 'clip.mp4.', { type: '' })],
    ['non-final video extension', new File(['video'], 'clip.mp4.txt', { type: '' })]
  ])('rejects %s', (_label, candidate) => {
    const { props } = renderImport()

    fireEvent.drop(screen.getByRole('button', { name: 'Import video' }), {
      dataTransfer: { files: [candidate] }
    })

    expect(props.onImportDroppedFile).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('Drop a supported video file.')
  })

  it.each([
    ['selecting', 'Opening video picker…'],
    ['probing', 'Inspecting video…']
  ] as const)('announces %s progress', (status, message) => {
    renderImport({ status })

    expect(screen.getByRole('status')).toHaveTextContent(message)
    expect(screen.getByRole('button', { name: 'Browse videos' })).toBeDisabled()
  })

  it.each(['selecting', 'probing'] as const)(
    'keeps every import interaction inert while %s',
    (status) => {
      const { props } = renderImport({ status })
      const dropTarget = screen.getByRole('button', { name: 'Import video' })

      fireEvent.click(dropTarget)
      fireEvent.keyDown(dropTarget, { key: 'Enter' })
      fireEvent.keyDown(dropTarget, { key: ' ' })
      fireEvent.dragEnter(dropTarget)
      fireEvent.drop(dropTarget, {
        dataTransfer: {
          files: [new File(['video'], 'clip.mp4', { type: 'video/mp4' })]
        }
      })

      expect(props.onBrowse).not.toHaveBeenCalled()
      expect(props.onImportDroppedFile).not.toHaveBeenCalled()
      expect(dropTarget).toHaveAttribute('aria-disabled', 'true')
      expect(dropTarget).toHaveAttribute('data-dragging', 'false')
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    }
  )

  it('clears interactive drag state when an import becomes busy', () => {
    const { props, rerender } = renderImport()
    const dropTarget = screen.getByRole('button', { name: 'Import video' })
    fireEvent.dragEnter(dropTarget)
    expect(dropTarget).toHaveAttribute('data-dragging', 'true')

    rerender(<VideoImport {...props} status="probing" />)

    expect(dropTarget).toHaveAttribute('data-dragging', 'false')
  })

  it('renders only the supplied renderer-safe error', () => {
    renderImport({
      status: 'failed',
      error: { code: 'probe-failed', message: 'Video inspection failed. Try another video.' }
    })

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Video inspection failed. Try another video.'
    )
    expect(screen.queryByText(/\/Users\//u)).not.toBeInTheDocument()
  })
})
