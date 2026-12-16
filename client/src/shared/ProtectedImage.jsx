import { useEffect, useState } from "react";
import { api } from "./api";
import { imageCache, MAX_IMAGE_CACHE } from "./mediaUtils";

export function ProtectedImage({
  path,
  token,
  onOpen,
  className = "protected-image",
  alt = "Ảnh được chia sẻ",
}) {
  const cacheKey = token && path ? `${token.slice(-16)}:${path}` : "";
  const cachedUrl = cacheKey ? imageCache.get(cacheKey) || null : null;
  const [fetched, setFetched] = useState({ key: "", url: null });

  useEffect(() => {
    if (!cacheKey || imageCache.has(cacheKey)) return;
    let cancelled = false;
    fetch((api.defaults.baseURL || "/api") + path, {
      headers: { Authorization: "Bearer " + token },
    })
      .then((r) => (r.ok ? r.blob() : Promise.reject()))
      .then((blob) => {
        const objectUrl = URL.createObjectURL(blob);
        if (imageCache.size >= MAX_IMAGE_CACHE) {
          const oldest = imageCache.keys().next().value;
          const oldUrl = imageCache.get(oldest);
          if (oldUrl) URL.revokeObjectURL(oldUrl);
          imageCache.delete(oldest);
        }
        imageCache.set(cacheKey, objectUrl);
        if (!cancelled) setFetched({ key: cacheKey, url: objectUrl });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [cacheKey, path, token]);

  const url = cachedUrl || (fetched.key === cacheKey ? fetched.url : null);
  if (!url) return null;
  return (
    <img
      className={className}
      src={url}
      alt={alt}
      onClick={onOpen ? () => onOpen(url) : undefined}
    />
  );
}
