import type { Metadata } from "next";

// its own root layout, so the base is repeated: the root opengraph-image file convention resolves against it
export const metadata: Metadata = { metadataBase: new URL("https://rithvik.ai"), title: "lab", robots: { index: false, follow: false } };

/** Bare root layout for per-stream component harnesses (/lab/<stream>). Not linked anywhere. */
export default function LabLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body style={{ margin: 0 }}>{children}</body>
    </html>
  );
}
