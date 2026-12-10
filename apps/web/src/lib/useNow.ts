import * as React from "react";

/**
 * The current time, updated every `everyMs`. Screens that change on a clock (hold countdown, Join button)
 * read time from here so they re-render when a limit passes, not only when data is fetched again.
 * The clock also catches up at once when the tab becomes visible again, as browsers slow timers in
 * background tabs.
 */
export function useNow(everyMs: number) {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const tick = () => setNow(Date.now());
    const id = window.setInterval(tick, everyMs);
    const onVisible = () => document.visibilityState === "visible" && tick();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [everyMs]);
  return now;
}
