import { useId } from "react";

export function SwiftMsgMark({ size = 44, variant = "sky", className = "" }) {
  const uid = useId().replace(/:/g, "");
  const markGradId = `swiftMarkGrad-${uid}`;
  const wingGradId = `swiftWingGrad-${uid}`;
  const isLight = variant === "white";
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient
          id={markGradId}
          x1="4"
          y1="60"
          x2="60"
          y2="4"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#007A3D" />
          <stop offset="52%" stopColor="#00AC47" />
          <stop offset="100%" stopColor="#34D399" />
        </linearGradient>
        <linearGradient
          id={wingGradId}
          x1="22"
          y1="48"
          x2="52"
          y2="14"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor={isLight ? "#DCFCE7" : "#D1FAE5"} />
          <stop offset="100%" stopColor="#FFFFFF" />
        </linearGradient>
      </defs>

      <rect
        x="2"
        y="2"
        width="60"
        height="60"
        rx="16"
        fill={isLight ? "rgba(255,255,255,0.2)" : `url(#${markGradId})`}
      />
      {/* Sharp geometric speed trails */}
      <path
        d="M11 45.5L19.5 37"
        stroke="#FFFFFF"
        strokeOpacity="0.72"
        strokeWidth="2.8"
        strokeLinecap="round"
      />
      <path
        d="M15.5 51.5L22 45"
        stroke="#FFFFFF"
        strokeOpacity="0.48"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      {/* Paper plane + geometric lightning silhouette aiming diagonally up-right */}
      <path d="M12 28.5L53 12L31.5 34.5L12 28.5Z" fill="#FFFFFF" />
      <path d="M53 12L39.5 52L30.5 39.5L53 12Z" fill={`url(#${wingGradId})`} />
      {/* Dynamic lightning crease */}
      <path
        d="M27.5 33.5L48 16L31.5 39.5L25.5 48.5L27.5 33.5Z"
        fill={isLight ? "#047857" : "#065F46"}
        fillOpacity="0.34"
      />
    </svg>
  );
}

export default function SwiftMsgLogo({
  size = 44,
  variant = "sky",
  layout = "horizontal",
  showTagline = false,
}) {
  const isWhite = variant === "white";
  return (
    <div
      className={`swift-logo is-${layout} ${isWhite ? "is-white" : ""}`}
      aria-label="SwiftMsg"
    >
      <SwiftMsgMark size={size} variant={variant} className="swift-logo-mark" />
      <div className="swift-logo-text">
        <span className="swift-wordmark">
          <strong>Swift</strong>
          <em>Msg</em>
        </span>
        {showTagline && (
          <small className="swift-tagline">Siêu tốc · Bảo mật · AI nhóm</small>
        )}
      </div>
    </div>
  );
}
