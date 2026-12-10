import * as React from "react";

/** While mounted, floating buttons (the crisis button) sit above the page's fixed bottom bar on phones. */
export function useBottomBar(active = true) {
  React.useEffect(() => {
    if (!active) return;
    document.documentElement.classList.add("hc-has-bottom-bar");
    return () => document.documentElement.classList.remove("hc-has-bottom-bar");
  }, [active]);
}
