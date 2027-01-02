// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Component } from 'react'
import { AlertTriangle, Home, RefreshCw } from 'lucide-react'
import { errorBoundary_i18n_namespace } from './ErrorBoundary.i18n'
import type { ErrorInfo, ReactNode } from 'react'
import { i18n } from '@/i18n'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { Button } from '@/components/ui/Button'
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/Card'

interface Props {
  /** The children to render */
  children: ReactNode
  /** Optional fallback UI to render when an error occurs */
  fallback?: ReactNode
  /** Called when an error is caught */
  onError?: (error: Error, errorInfo: ErrorInfo) => void
  /** If true, show a minimal error UI */
  minimal?: boolean
}

interface State {
  hasError: boolean
  error?: Error
  /**
   * React's component stack for the throw. Kept because the JS stack of a
   * render-loop error names only the library frame the update counter
   * happened to trip on — a Radix ref callback, say — and never the component
   * that is looping. This is the half that identifies it.
   */
  componentStack?: string
}

/**
 * React Error Boundary component.
 * Catches JavaScript errors anywhere in the child component tree
 * and displays a fallback UI instead of crashing the whole app.
 *
 * @example
 * ```tsx
 * // Basic usage
 * <ErrorBoundary>
 *   <MyComponent />
 * </ErrorBoundary>
 *
 * // With custom fallback
 * <ErrorBoundary fallback={<div>Something went wrong</div>}>
 *   <MyComponent />
 * </ErrorBoundary>
 *
 * // With error logging
 * <ErrorBoundary onError={(error) => logErrorToService(error)}>
 *   <MyComponent />
 * </ErrorBoundary>
 * ```
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error }
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('[ErrorBoundary]', error, errorInfo)
    this.setState({ componentStack: errorInfo.componentStack ?? undefined })
    this.props.onError?.(error, errorInfo)
  }

  handleRetry = () => {
    this.setState({
      hasError: false,
      error: undefined,
      componentStack: undefined,
    })
  }

  handleReload = () => {
    window.location.reload()
  }

  handleHome = () => {
    window.location.href = '/'
  }

  render() {
    const t = i18n.getFixedT(null, errorBoundary_i18n_namespace)
    const tc = i18n.getFixedT(null, common_i18n_namespace)
    if (this.state.hasError) {
      // Use custom fallback if provided
      if (this.props.fallback) {
        return this.props.fallback
      }

      // Minimal error UI
      if (this.props.minimal) {
        return (
          <div className="flex items-center gap-2 p-4 text-danger-fg">
            <AlertTriangle className="h-5 w-5" />
            <span>{t('somethingWentWrong')}</span>
            <Button size="sm" variant="ghost" onClick={this.handleRetry}>
              {tc('tryAgain')}
            </Button>
          </div>
        )
      }

      // Full error UI
      return (
        <div className="flex items-center justify-center min-h-[400px] p-4">
          <Card className="w-full max-w-md">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-danger-fg">
                <AlertTriangle className="h-5 w-5" />
                {t('somethingWentWrong')}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-fg-muted">{t('unexpectedError')}</p>
              {process.env.NODE_ENV === 'development' && this.state.error && (
                <div className="mt-4">
                  <p className="text-sm font-medium text-danger-fg mb-2">
                    {t('errorDetails')}
                  </p>
                  <pre className="p-3 bg-surface-muted rounded-lg text-xs overflow-auto max-h-40">
                    {this.state.error.message}
                    {'\n\n'}
                    {this.state.error.stack}
                    {this.state.componentStack !== undefined && (
                      <>
                        {'\n\nComponent stack:'}
                        {this.state.componentStack}
                      </>
                    )}
                  </pre>
                </div>
              )}
            </CardContent>
            <CardFooter className="flex gap-2">
              <Button onClick={this.handleRetry} className="flex-1">
                <RefreshCw className="h-4 w-4 mr-2" />
                {tc('tryAgain')}
              </Button>
              <Button
                variant="outline"
                onClick={this.handleReload}
                className="flex-1"
              >
                {t('reloadPage')}
              </Button>
              <Button
                aria-label={t('home')}
                variant="ghost"
                onClick={this.handleHome}
                size="icon"
              >
                <Home className="h-4 w-4" />
              </Button>
            </CardFooter>
          </Card>
        </div>
      )
    }

    return this.props.children
  }
}

/**
 * A simpler error boundary for inline components.
 * Shows a minimal error message with a retry button.
 */
export class InlineErrorBoundary extends Component<
  { children: ReactNode; fallback?: ReactNode },
  State
> {
  state: State = { hasError: false }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error }
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('[InlineErrorBoundary]', error, errorInfo)
  }

  handleRetry = () => {
    this.setState({ hasError: false, error: undefined })
  }

  render() {
    const t = i18n.getFixedT(null, errorBoundary_i18n_namespace)
    const tc = i18n.getFixedT(null, common_i18n_namespace)
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback
      }

      return (
        <div className="flex items-center gap-2 p-2 text-sm text-danger-fg bg-danger-soft rounded">
          <AlertTriangle className="h-4 w-4 flex-shrink-0" />
          <span className="flex-1">{t('failedToLoad')}</span>
          <button
            type="button"
            onClick={this.handleRetry}
            className="font-medium hover:underline"
          >
            {tc('retry')}
          </button>
        </div>
      )
    }

    return this.props.children
  }
}
