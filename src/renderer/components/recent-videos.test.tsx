import type { RecentVideo } from '@shared/media'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { RecentVideos } from './recent-videos'

const available: RecentVideo = {
  id: '00000000-0000-4000-8000-000000000011',
  filename: 'a-very-long-video-filename-that-must-stay-accessible.mp4',
  durationSeconds: 65,
  width: 1920,
  height: 1080,
  available: true,
  lastOpenedAt: '2026-08-09T12:00:00.000Z'
}

const unavailable: RecentVideo = {
  ...available,
  id: '00000000-0000-4000-8000-000000000012',
  filename: 'missing.mov',
  available: false
}

describe('RecentVideos', () => {
  it('renders an empty state', () => {
    render(
      <RecentVideos recents={[]} selectedRecentId={null} onOpen={vi.fn()} onRemove={vi.fn()} />
    )

    expect(screen.getByText('No recent videos')).toBeVisible()
  })

  it('opens available entries with full accessible filenames', () => {
    const onOpen = vi.fn()
    render(
      <RecentVideos
        recents={[available]}
        selectedRecentId={null}
        onOpen={onOpen}
        onRemove={vi.fn()}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: `Open ${available.filename}` }))

    expect(onOpen).toHaveBeenCalledWith(available.id)
    expect(screen.getByTitle(available.filename)).toHaveTextContent(available.filename)
  })

  it('marks the selected item and disables opening unavailable entries', () => {
    render(
      <RecentVideos
        recents={[available, unavailable]}
        selectedRecentId={available.id}
        onOpen={vi.fn()}
        onRemove={vi.fn()}
      />
    )

    expect(screen.getByRole('listitem', { name: available.filename })).toHaveAttribute(
      'aria-current',
      'true'
    )
    const missingItem = screen.getByRole('listitem', { name: unavailable.filename })
    expect(within(missingItem).getByText('Unavailable')).toBeVisible()
    expect(
      within(missingItem).queryByRole('button', { name: `Open ${unavailable.filename}` })
    ).not.toBeInTheDocument()
  })

  it('allows available and unavailable entries to be removed', () => {
    const onRemove = vi.fn()
    render(
      <RecentVideos
        recents={[available, unavailable]}
        selectedRecentId={null}
        onOpen={vi.fn()}
        onRemove={onRemove}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: `Remove ${unavailable.filename}` }))
    fireEvent.click(screen.getByRole('button', { name: `Remove ${available.filename}` }))

    expect(onRemove).toHaveBeenNthCalledWith(1, unavailable.id)
    expect(onRemove).toHaveBeenNthCalledWith(2, available.id)
  })
})
