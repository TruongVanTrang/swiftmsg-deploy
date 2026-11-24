import { useEffect, useRef, useState } from "react";
import { api } from "../../shared/api";
let googleScript;
function loadGoogle() {
  if (window.google?.accounts?.id) return Promise.resolve();
  if (!googleScript)
    googleScript = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://accounts.google.com/gsi/client";
      script.async = true;
      const timer = setTimeout(
        () => reject(Error("Không tải được đăng nhập Google")),
        15000,
      );
      script.onload = () => {
        clearTimeout(timer);
        resolve();
      };
      script.onerror = () => {
        clearTimeout(timer);
        reject(Error("Không tải được đăng nhập Google"));
      };
      document.head.appendChild(script);
    }).catch((e) => {
      googleScript = null;
      throw e;
    });
  return googleScript;
}
export default function GoogleButton({ onSuccess, onError, link = false }) {
  const container = useRef(null),
    callbacks = useRef({ onSuccess, onError }),
    [error, setError] = useState(""),
    [retry, setRetry] = useState(0),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    callbacks.current = { onSuccess, onError };
  }, [onSuccess, onError]);
  useEffect(() => {
    const node = container.current;
    let active = true;
    Promise.all([loadGoogle(), api.get("/auth/google-configuration")])
      .then(([, config]) => {
        if (!active) return;
        setError("");
        window.google.accounts.id.initialize({
          client_id: config.clientId,
          nonce: config.nonce,
          callback: async (response) => {
            if (!active) return;
            setBusy(true);
            try {
              const result = await api.post(
                link ? "/auth/google-identities" : "/auth/google-sessions",
                { credential: response.credential },
              );
              if (active) callbacks.current.onSuccess(result);
            } catch (e) {
              if (active) {
                setError(e.message);
                callbacks.current.onError?.(e);
              }
            } finally {
              if (active) {
                setBusy(false);
                setRetry((v) => v + 1);
              }
            }
          },
        });
        node.replaceChildren();
        window.google.accounts.id.renderButton(node, {
          theme: "outline",
          size: "large",
          width: 340,
          text: link ? "continue_with" : "signin_with",
          locale: "vi",
        });
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
      node?.replaceChildren();
    };
  }, [retry, link]);
  return (
    <div className="google-signin">
      <div ref={container} />
      {busy && <small role="status">Đang xác thực Google…</small>}
      {error && (
        <>
          <small className="error" role="status">
            {error}
          </small>
          <button
            type="button"
            className="ghost"
            onClick={() => setRetry((v) => v + 1)}
          >
            Tải lại đăng nhập Google
          </button>
        </>
      )}
    </div>
  );
}
