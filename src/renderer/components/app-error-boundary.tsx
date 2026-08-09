import { Component, createRef, type ErrorInfo, type ReactNode } from 'react'

interface AppErrorBoundaryProps {
  readonly children: ReactNode
}

interface AppErrorBoundaryState {
  readonly hasError: boolean
}

export class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  private readonly fallbackRef = createRef<HTMLElement>()

  public override state: AppErrorBoundaryState = {
    hasError: false
  }

  public static getDerivedStateFromError(): AppErrorBoundaryState {
    return { hasError: true }
  }

  public override componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error('The renderer encountered an unexpected error.', error, errorInfo)
    this.fallbackRef.current?.focus()
  }

  public override render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children
    }

    return (
      <main className="grid min-h-screen place-items-center bg-background p-8 text-text">
        <section
          ref={this.fallbackRef}
          role="alert"
          aria-atomic="true"
          aria-labelledby="application-error-title"
          tabIndex={-1}
          className="w-full max-w-lg rounded-xl border border-border bg-surface p-8 shadow-2xl"
        >
          <p className="mb-2 text-sm font-semibold tracking-wide text-accent">Application error</p>
          <h1 id="application-error-title" className="text-2xl font-semibold">
            The editor could not continue
          </h1>
          <p className="mt-3 leading-7 text-text-muted">
            The interface stopped after an unexpected error. Files and work already saved locally
            remain on this device.
          </p>
          <button
            className="mt-6 rounded-md bg-accent px-4 py-2 font-semibold text-background hover:bg-accent-strong"
            type="button"
            onClick={() => {
              window.location.reload()
            }}
          >
            Reload application
          </button>
        </section>
      </main>
    )
  }
}
