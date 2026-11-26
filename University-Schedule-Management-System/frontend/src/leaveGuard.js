// A page with unsaved changes can hold in-app navigation until the user decides what to do.
// The page registers a guard; navigation calls requestLeave(proceed) instead of navigating directly.
let guard = null;

// fn(proceed) shows the page's own prompt and calls proceed() if the user chooses to leave.
export function setLeaveGuard(fn) {
  guard = fn;
}

export function requestLeave(proceed) {
  if (guard) guard(proceed);
  else proceed();
}
