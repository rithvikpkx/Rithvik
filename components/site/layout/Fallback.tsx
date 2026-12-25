/* eslint-disable @next/next/no-html-link-for-pages -- /recruiter and /buffett are other root layouts: full page loads on purpose */
/** The page shown by the error and not-found boundaries: a heading, one line, and ways back. Inline styles only, so it
 *  renders the same under any look, inside global-error (which has no stylesheet) and before any design CSS loaded.
 *  System colours follow the page's color-scheme. */
export default function Fallback({ code, title, body, onRetry }: { code: string; title: string; body: string; onRetry?: () => void }) {
  const btn: React.CSSProperties = {
    display: "inline-flex", alignItems: "center", height: 38, padding: "0 14px", borderRadius: 999, font: "inherit", fontSize: 14, fontWeight: 500, lineHeight: 1,
    border: "1px solid color-mix(in srgb, CanvasText 22%, transparent)", background: "transparent", color: "inherit",
    textDecoration: "none", cursor: "pointer",
  };
  return (
    <main style={{
      minHeight: "100dvh", display: "grid", placeItems: "center", padding: 24, boxSizing: "border-box",
      background: "Canvas", color: "CanvasText", font: "400 16px/1.55 var(--font-geist-sans, system-ui), system-ui, sans-serif",
    }}>
      <div style={{ maxWidth: 520 }}>
        <p style={{ margin: 0, font: "500 13px/1 var(--font-geist-mono, ui-monospace), ui-monospace, monospace", opacity: 0.6 }}>{code}</p>
        <h1 style={{ margin: "10px 0 8px", fontSize: "clamp(26px, 5vw, 34px)", fontWeight: 650, lineHeight: 1.15, letterSpacing: "-0.01em" }}>{title}</h1>
        <p style={{ margin: "0 0 20px", opacity: 0.75 }}>{body}</p>
        <nav aria-label="Ways back" style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {onRetry && <button type="button" style={btn} onClick={onRetry}>Try again</button>}
          <a style={btn} href="/">Home</a>
          <a style={btn} href="/recruiter">Plain one-page version</a>
        </nav>
      </div>
    </main>
  );
}
