import { ImageResponse } from "next/og";

export const alt = "Faultline — the adversarial verifier for AI-written code";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OgImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: "#0B0E11",
          padding: 64,
          fontFamily: "monospace",
        }}
      >
        {/* top: wordmark */}
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ color: "#E8EDF2", fontSize: 30, letterSpacing: 4 }}>FAULTLINE</div>
          <svg width="220" height="18" viewBox="0 0 220 18">
            <polyline
              points="0,9 46,9 58,-2 74,18 88,2 100,12 110,6 220,6"
              fill="none"
              stroke="#FFB224"
              strokeWidth="3"
            />
          </svg>
        </div>

        {/* middle: identity */}
        <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
          <div style={{ color: "#E8EDF2", fontSize: 52, lineHeight: 1.15, maxWidth: 980 }}>
            The second machine tries to break what the first one wrote.
          </div>
          <div style={{ color: "#8A97A5", fontSize: 26, lineHeight: 1.4, maxWidth: 940 }}>
            Every finding is a failing test you can run yourself — generated, executed, and proven
            on a real pull request.
          </div>
        </div>

        {/* bottom: broken tile strip */}
        <div style={{ display: "flex", gap: 12 }}>
          {[
            { c: "#3DD68C", t: "survived" },
            { c: "#FF5C4D", t: "broken · repro" },
            { c: "#3DD68C", t: "survived" },
            { c: "#3DD68C", t: "survived" },
            { c: "#FFB224", t: "generated" },
          ].map((x, i) => (
            <div
              key={i}
              style={{
                display: "flex",
                border: `2px solid ${x.c}`,
                color: x.c,
                padding: "10px 18px",
                fontSize: 20,
              }}
            >
              {x.t}
            </div>
          ))}
        </div>
      </div>
    ),
    size,
  );
}
