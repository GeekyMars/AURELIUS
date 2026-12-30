import { useId } from "react";

export function Sigil({
  kind = "orbit",
  size = 22,
}: {
  kind?: string;
  size?: number;
}) {
  const s: Record<string, React.ReactNode> = {
    orbit: (
      <>
        <circle cx="12" cy="12" r="7" />
        <path d="M4 20 20 4M2 12h3m14 0h3" />
        <circle cx="12" cy="12" r="1.75" />
      </>
    ),
    tasks: (
      <>
        <path d="m3 6 2 2 3-4m3 2h10M3 13l2 2 3-4m3 2h10M3 20h5m3 0h10" />
      </>
    ),
    projects: (
      <>
        <path d="m12 2 9 5-9 5-9-5zm-9 9 9 5 9-5m-18 5 9 5 9-5" />
      </>
    ),
    dot: (
      <>
        <path d="m12 2 8 5v10l-8 5-8-5V7z" />
        <path d="m12 7 4 5-4 5-4-5z" />
      </>
    ),
    planner: (
      <>
        <rect x="3" y="5" width="18" height="16" rx="2" />
        <path d="M7 3v4m10-4v4M3 10h18m-14 4h3m4 0h3" />
      </>
    ),
    mcp: (
      <>
        <circle cx="5" cy="12" r="2" />
        <circle cx="18" cy="5" r="2" />
        <circle cx="18" cy="19" r="2" />
        <path d="m7 11 9-5m-9 7 9 5" />
      </>
    ),
    events: (
      <>
        <path d="M2 12h4l3-7 5 14 3-7h5" />
      </>
    ),
    chats: (
      <>
        <path d="M4 4h16v13H9l-5 4zm4 5h8m-8 4h5" />
      </>
    ),
    device: (
      <>
        <rect x="6" y="2" width="12" height="20" rx="2" />
        <path d="M10 18h4" />
      </>
    ),
    arrow: <path d="M5 18 18 5M7 5h11v11" />,
    search: (
      <>
        <circle cx="10" cy="10" r="6" />
        <path d="m15 15 5 5" />
      </>
    ),
    plus: <path d="M12 5v14M5 12h14" />,
    check: <path d="m4 12 5 5L20 6" />,
    edit: (
      <>
        <path d="m5 15 9-9 4 4-9 9-5 1zM15 5l2-2 4 4-2 2" />
      </>
    ),
    close: <path d="m5 5 14 14m-14 0L19 5" />,
    prev: <path d="m15 5-7 7 7 7" />,
    next: <path d="m9 5 7 7-7 7" />,
    pin: (
      <>
        <path d="M5 5h14v14H5z" />
        <circle cx="12" cy="12" r="3" />
      </>
    ),
  };
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.35"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {s[kind] ?? s.orbit}
    </svg>
  );
}

export function AtlasMap() {
  const id = useId().replace(/:/g, "");
  return (
    <svg
      className="ar-atlas-art"
      viewBox="0 0 600 260"
      role="img"
      aria-label="Декоративная карта орбиты, не отображает рабочие данные"
      preserveAspectRatio="xMidYMid slice"
    >
      <defs>
        <pattern
          id={id + "grid"}
          width="34"
          height="34"
          patternUnits="userSpaceOnUse"
        >
          <path
            d="M34 0H0V34"
            fill="none"
            stroke="#dac69e"
            strokeOpacity=".065"
            strokeWidth="1"
          />
        </pattern>
        <radialGradient id={id + "disc"} cx=".5" cy=".35">
          <stop stopColor="#b98855" />
          <stop offset=".5" stopColor="#654a36" />
          <stop offset=".94" stopColor="#202222" />
          <stop offset="1" stopColor="#131818" />
        </radialGradient>
        <clipPath id={id + "mask"}>
          <circle cx="370" cy="110" r="80" />
        </clipPath>
      </defs>
      <rect width="600" height="260" fill="#141a1a" />
      <rect width="600" height="260" fill={"url(#" + id + "grid)"} />
      <g fill="none" stroke="#a19070">
        <ellipse
          cx="371"
          cy="110"
          rx="144"
          ry="80"
          transform="rotate(-18 371 110)"
          strokeOpacity=".45"
        />
        <ellipse
          cx="371"
          cy="110"
          rx="173"
          ry="98"
          transform="rotate(-18 371 110)"
          strokeOpacity=".3"
          strokeDasharray="2 7"
        />
        <ellipse
          cx="371"
          cy="110"
          rx="210"
          ry="112"
          transform="rotate(-18 371 110)"
          strokeOpacity=".28"
        />
        <path d="M49 222 536 18" strokeDasharray="2 7" strokeOpacity=".42" />
      </g>
      <circle
        cx="370"
        cy="110"
        r="80"
        fill={"url(#" + id + "disc)"}
        stroke="#a1855c"
        strokeOpacity=".7"
      />
      <g
        clipPath={"url(#" + id + "mask)"}
        stroke="#d6b98a"
        opacity=".39"
        strokeWidth=".8"
        fill="none"
      >
        {Array.from({ length: 41 }, (_, i) => (
          <path
            key={i}
            d={`M247 ${i * 5 - 24} Q290 ${i * 5 + 19} 336 ${i * 5 - 1} T415 ${i * 5 - 16} T502 ${i * 5 + 13}`}
          />
        ))}
      </g>
      <circle
        cx="348"
        cy="98"
        r="82"
        fill="none"
        stroke="#231f1b"
        strokeWidth="15"
        clipPath={"url(#" + id + "mask)"}
        opacity=".24"
      />
      <g stroke="#d8bb82" fill="none" strokeWidth="1">
        <circle cx="216" cy="205" r="5" />
        <path d="M15 18h14m-7-7v14m548 214h14m-7-7v14M214 204l-17-21h-37" />
      </g>
      <g fill="#e1cfa6">
        <circle cx="216" cy="205" r="2" />
        <circle cx="518" cy="57" r="2.7" />
      </g>
    </svg>
  );
}
