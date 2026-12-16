const listeners = new Set();
let activeCount = 0;
let slowTimer = null;
let isSlowVisible = false;
let startedAt = 0;

function emit() {
  const snapshot = {
    activeCount,
    isSlow: isSlowVisible,
    startedAt,
  };
  for (const fn of listeners) fn(snapshot);
}

export function subscribeSlowLoading(listener) {
  listeners.add(listener);
  listener({ activeCount, isSlow: isSlowVisible, startedAt });
  return () => listeners.delete(listener);
}

export function beginTrackedRequest(delayMs = 1500) {
  activeCount += 1;
  if (activeCount === 1) {
    startedAt = Date.now();
    if (slowTimer) clearTimeout(slowTimer);
    slowTimer = setTimeout(() => {
      if (activeCount > 0) {
        isSlowVisible = true;
        emit();
      }
    }, delayMs);
  }
}

export function endTrackedRequest() {
  activeCount = Math.max(0, activeCount - 1);
  if (activeCount === 0) {
    if (slowTimer) {
      clearTimeout(slowTimer);
      slowTimer = null;
    }
    if (isSlowVisible) {
      isSlowVisible = false;
      startedAt = 0;
      emit();
    } else {
      startedAt = 0;
    }
  }
}

