// @ts-check
/* Keep this module free of imports. Both entry points load it first. */

export const MOBILE_QUERY = '(max-width:768px)';
const PORTRAIT_QUERY = '(orientation:portrait)';
const PHONE_UA = /iPhone|iPod|Android/i;
const PHONE_ONLY_UA = /iPhone|iPod|Android.*Mobile/i;
const SHORT_QUERY = '(orientation:landscape) and (max-height:500px) and (min-width:600px)';
const REGULAR_QUERY = '(min-width:600px)';
const REGULAR_SCREEN = 600;

/** @param {string} query */
function matches(query) {
  try {
    return !!window.matchMedia?.(query).matches;
  } catch {
    return false;
  }
}

function regularScreen() {
  try {
    return Math.min(screen.width, screen.height) >= REGULAR_SCREEN;
  } catch {
    return false;
  }
}

/** @param {boolean} [home] the home screen, which keeps the phone layout on a sideways phone
    @returns {boolean} */
export function isMobileLayout(home = false) {
  const ua = navigator.userAgent || '';
  const phonePortrait = matches(PORTRAIT_QUERY) && PHONE_UA.test(ua);
  if (home) return matches(MOBILE_QUERY) || PHONE_ONLY_UA.test(ua) || phonePortrait;
  if (matches(SHORT_QUERY)) return false;
  if (matches(REGULAR_QUERY) && regularScreen()) return false;
  return matches(MOBILE_QUERY) || phonePortrait;
}

/** Call `onChange` when, and only when, the answer flips.

    `applied` is what the caller has already rendered. Pass it: the window can
    change between this module loading and the page finishing its first build,
    and a baseline read here would treat that change as already handled and
    never report it.

    @param {(mobile: boolean) => void} onChange
    @param {boolean} [applied] the layout the caller currently shows
    @param {boolean} [home] see isMobileLayout
    @returns {() => void} a function that detaches the listeners */
export function onLayoutChange(onChange, applied, home = false) {
  let last = applied === undefined ? isMobileLayout(home) : applied;
  const check = () => {
    const now = isMobileLayout(home);
    if (now === last) return;
    last = now;
    onChange(now);
  };
  /* Every query, so a rotation is noticed as well as a resize. A media query
     fires once when it flips, where a resize handler fires for every pixel and
     for a phone keyboard opening. */
  const lists = [MOBILE_QUERY, PORTRAIT_QUERY, SHORT_QUERY, REGULAR_QUERY]
    .map(q => {
      try {
        return window.matchMedia?.(q) || null;
      } catch {
        return null;
      }
    })
    .filter(Boolean);
  for (const list of lists) list.addEventListener('change', check);
  /* The window may already have moved past the caller's baseline. */
  check();
  return () => {
    for (const list of lists) list.removeEventListener('change', check);
  };
}
