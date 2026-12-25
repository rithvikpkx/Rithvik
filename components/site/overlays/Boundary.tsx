"use client";
import { Component, type ReactNode } from "react";

type Props = { name: string; children: ReactNode; fallback?: ReactNode; onError?: (error: unknown) => void };

/** A small error boundary for one window, toy or look: a throw inside renders `fallback` (nothing by default) and
 *  calls `onError`, instead of taking the whole page down to the route's error.tsx. Remount it (a key, or mount it
 *  inside the condition that opens the layer) to try again. */
export default class Boundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  /** Switches to the fallback on the render after a throw. */
  static getDerivedStateFromError() { return { failed: true }; }

  /** Logs the error with the part that failed and lets the owner react (close the window, switch back). */
  componentDidCatch(error: unknown) {
    console.error(`[${this.props.name}]`, error);
    this.props.onError?.(error);
  }

  render() { return this.state.failed ? (this.props.fallback ?? null) : this.props.children; }
}
