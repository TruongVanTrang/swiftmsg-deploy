import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { SwiftMsgMark } from "./SwiftMsgLogo";
import { subscribeSlowLoading } from "./loadingBus";

export function SwiftMsgLoader({
  variant = "splash",
  label = "Đang kết nối tới SwiftMsg…",
  sublabel = "",
  onRetry,
  showBrand = true,
  escalateAfterSec = 3,
}) {
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const id = setInterval(() => {
      setElapsed((s) => s + 1);
    }, 1000);
    return () => clearInterval(id);
  }, []);

  const isInline = variant === "inline";
  const isSlowStage = elapsed >= escalateAfterSec;
  const showRetryBtn = Boolean(onRetry) && elapsed >= 6;
  const markSize = isInline ? 36 : 52;

  const activeSublabel =
    sublabel ||
    (isSlowStage
      ? `Kết nối đang lâu hơn bình thường (${elapsed}s) · Đang duy trì đồng bộ bảo mật…`
      : "Đang thiết lập kết nối thời gian thực siêu tốc");

  const core = (
    <div
      className={`sm-loader-card is-${variant}`}
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <div className={`sm-orbit-stage ${isInline ? "is-sm" : ""}`}>
        <span className="sm-orbit-aura" aria-hidden="true" />
        <span className="sm-orbit-ring-outer" aria-hidden="true">
          <i className="sm-orbit-comet-head" />
        </span>
        <span className="sm-orbit-ring-inner" aria-hidden="true" />
        <div className="sm-orbit-medallion">
          <div className="sm-orbit-spin-emblem">
            <SwiftMsgMark size={markSize} variant="sky" />
          </div>
        </div>
      </div>

      {showBrand && !isInline && (
        <div className="sm-loader-brand">
          <strong>Swift</strong>
          <em>Msg</em>
        </div>
      )}

      <div className="sm-loader-copy">
        <p className="sm-loader-title">
          <span>{label}</span>
          <span className="sm-loader-dots" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
        </p>
        {!isInline && <small className="sm-loader-sub">{activeSublabel}</small>}
      </div>

      {showRetryBtn && (
        <button
          type="button"
          className="sm-loader-retry"
          onClick={onRetry}
        >
          <RefreshCw size={14} />
          <span>Thử kết nối lại ngay</span>
        </button>
      )}
    </div>
  );

  if (variant === "splash") {
    return (
      <div className="sm-loader-splash">
        <div className="sm-splash-orb is-a" aria-hidden="true" />
        <div className="sm-splash-orb is-b" aria-hidden="true" />
        {core}
      </div>
    );
  }

  if (variant === "overlay") {
    return <div className="sm-loader-overlay">{core}</div>;
  }

  return <div className="sm-loader-inline-wrap">{core}</div>;
}

export function GlobalSlowLoader({ suppress = false }) {
  const [state, setState] = useState({ activeCount: 0, isSlow: false });

  useEffect(() => {
    return subscribeSlowLoading(setState);
  }, []);

  if (suppress || !state.isSlow) return null;

  return (
    <SwiftMsgLoader
      variant="overlay"
      label="Đang xử lý kết nối…"
      sublabel="Máy chủ đang phản hồi chậm hơn bình thường, vui lòng đợi trong giây lát."
      showBrand={true}
      escalateAfterSec={4}
    />
  );
}

export function ChatFeedSkeleton() {
  return (
    <div className="sm-feed-skeleton" aria-label="Đang tải tin nhắn" role="status">
      <div className="sm-skel-date" />
      <div className="sm-skel-row is-other">
        <span className="sm-skel-av" />
        <div className="sm-skel-col">
          <div className="sm-skel-bubble w-md" />
          <div className="sm-skel-bubble w-sm" />
        </div>
      </div>
      <div className="sm-skel-row is-mine">
        <div className="sm-skel-col">
          <div className="sm-skel-bubble is-mine w-lg" />
        </div>
      </div>
      <div className="sm-skel-row is-other">
        <span className="sm-skel-av" />
        <div className="sm-skel-col">
          <div className="sm-skel-bubble w-xl" />
        </div>
      </div>
      <div className="sm-skel-row is-mine">
        <div className="sm-skel-col">
          <div className="sm-skel-bubble is-mine w-md" />
          <div className="sm-skel-bubble is-mine w-xs" />
        </div>
      </div>
    </div>
  );
}

export function ConversationListSkeleton({ count = 6 }) {
  return (
    <div className="sm-conv-skeleton-list" aria-label="Đang tải danh sách hội thoại" role="status">
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="sm-conv-skel-row">
          <span className="sm-conv-skel-av" />
          <div className="sm-conv-skel-body">
            <div className="sm-conv-skel-top">
              <span className="sm-conv-skel-name" />
              <span className="sm-conv-skel-time" />
            </div>
            <span className="sm-conv-skel-preview" />
          </div>
        </div>
      ))}
    </div>
  );
}

