import { ImageResponse } from "next/og";

export const runtime = "edge";
export const size = { width: 64, height: 64 };
export const contentType = "image/png";

/** Browser-tab favicon: bold "R." in the default-theme accent color on the
 *  default-theme bg, mirroring the "Rithvik." brand mark in the hero. Rendered
 *  at 64×64 so retina tabs stay crisp; Next.js cache-busts via build hash. */
export default function Icon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#08080e",
          borderRadius: 12,
          color: "#c2305e",
          fontFamily: "system-ui, sans-serif",
          fontWeight: 900,
          letterSpacing: "-0.04em",
          fontSize: 44,
          lineHeight: 1,
        }}
      >
        R.
      </div>
    ),
    { ...size },
  );
}
