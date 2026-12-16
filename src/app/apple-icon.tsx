import { ImageResponse } from "next/og";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#0B0E11",
        }}
      >
        <svg width="150" height="100" viewBox="0 0 48 32">
          <polyline
            points="0,16 10,16 14,6 20,26 25,12 29,20 32,14 48,14"
            fill="none"
            stroke="#FFB224"
            strokeWidth="3"
          />
        </svg>
      </div>
    ),
    size,
  );
}
