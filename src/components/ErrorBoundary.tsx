import { Component, type ReactNode } from 'react'

/**
 * Beklenmedik bir hata olursa bomboş sayfa yerine ne olduğunu göster.
 * Mesajın ekran görüntüsü, sorunu bulmak için yeterli oluyor.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="mx-auto max-w-lg p-6">
        <div className="rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-800">
          <p className="font-semibold">Bir hata oluştu.</p>
          <p className="mt-2 break-words font-mono text-xs">{this.state.error.message}</p>
          <button
            onClick={() => window.location.reload()}
            className="mt-4 rounded-xl bg-red-700 px-4 py-2 text-sm font-medium text-onbrand"
          >
            Sayfayı yenile
          </button>
        </div>
      </div>
    )
  }
}
