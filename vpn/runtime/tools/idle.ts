let last: browser.idle.IdleState = "active";

export function setCurrentIdleState(state: browser.idle.IdleState) {
  const changed = last !== state;
  last = state;
  return changed;
}
