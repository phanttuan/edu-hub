const KEY = "__teachingPlanBackGuard";

/** Keep a same-URL history entry so Back can be confirmed before Next restores another route. */
export function installTeachingPlanBackGuard(
  browser: Window,
  isDirty: () => boolean,
  confirmLeave: () => Promise<boolean>,
) {
  const { history } = browser;
  const existing = history.state?.[KEY];
  const id = existing?.position === "guard" ? existing.id : crypto.randomUUID();
  if (existing?.position !== "guard") {
    const state = history.state;
    history.replaceState(
      { ...state, [KEY]: { id, position: "base" } },
      "",
      browser.location.href,
    );
    history.pushState(
      { ...state, [KEY]: { id, position: "guard" } },
      "",
      browser.location.href,
    );
  }
  let restoring = false;
  let confirming = false;
  let leaving = false;
  const pop = (event: PopStateEvent) => {
    if (leaving) return;
    const entry = event.state?.[KEY];
    if (entry?.id !== id) return;
    event.stopImmediatePropagation();
    if (entry.position === "base") {
      restoring = true;
      history.forward();
    } else if (restoring) {
      restoring = false;
      if (confirming) return;
      confirming = true;
      void (async () => {
        try {
          if (!isDirty() || (await confirmLeave())) {
            leaving = true;
            history.go(-2);
          }
        } catch {
          // A failed confirmation leaves the unsaved preview in place.
        } finally {
          confirming = false;
        }
      })();
    }
  };
  browser.addEventListener("popstate", pop, true);
  return () => browser.removeEventListener("popstate", pop, true);
}
