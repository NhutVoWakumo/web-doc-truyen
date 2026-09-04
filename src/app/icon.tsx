import { ImageResponse } from "next/og";

export const size = { width: 512, height: 512 };
export const contentType = "image/png";

export default function Icon() {
  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#172322", color: "#b9ead8", fontSize: 268, fontWeight: 700, letterSpacing: -24 }}>T</div>,
    size,
  );
}
