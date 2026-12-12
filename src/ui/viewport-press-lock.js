/**
 * Press-target pin for a touch already in progress.
 *
 * The bug: on Android, entering fullscreen from the entry prompt leaves a
 * transient system bar in the layout for a while. The first touch on the
 * menu finishes the fullscreen transition, the bar leaves, the viewport
 * grows, and the menu — centred on a dynamic (`100dvh`) height — jumps
 * down by half the height delta. A finger that pressed Install is then
 * over Settings at release, and the browser (which picks the `click`
 * target at release, under the finger) fires Settings instead. The same
 * jump can also move the pressed button away and drop the click on empty
 * space.
 *
 * The menu cannot simply be given a static height: the viewport really
 * does change height here, and freezing it for the whole session would
 * break every later resize. CSS variables do not help either — a
 * `100dvh` height follows the real viewport immediately, and a pinned
 * variable cannot shrink the already-grown layout viewport.
 *
 * Fix, in two parts:
 * 1. Remember what was pressed. On `pointerdown` (touch/pen) record the
 *    element under the finger and a snapshot of its bounding box. While
 *    the finger is down, watch viewport resizes: if the element moved,
 *    pin it back to the pressed position by translating the whole menu
 *    column (measured from the moved element's own delta), so the finger
 *    stays over the element it pressed. The compensating transform only
 *    exists between press and the following click; the layout underneath
 *    already uses the new height.
 * 2. Defend the click itself. The browser picks the `click` target by
 *    hit-testing at `pointerup`, so the pin must stay in place until
 *    that click has been decided. We therefore keep the press record
 *    (and the pin) across `pointerup` until the `click` arrives: a
 *    capture-phase guard then either lets a correct click pass, or —
 *    if the click still landed on a different element — stops it and
 *    replays it on the pressed element. Only then is the pin dropped.
 *
 * Both parts are inert when no resize happens during a press (the common
 * case): no transform is ever applied, and the guard passes the click
 * through untouched. No timers drive the fix; one timeout exists only
 * as cleanup for the rare press that produces no click at all (drag,
 * scroll, pointercancel). No browser-UI control.
 */

const PIN_TARGET_SELECTOR = '.menu-inner, .game-layout, .board-column'
// Cleanup only, never the mechanism: if a moved press somehow yields no
// click, drop the pin after this long instead of leaving it forever.
const NO_CLICK_CLEANUP_MS = 500

let press = null

function onPointerDown(event) {
  if (press) cleanupPress()
  if (event.pointerType && event.pointerType !== 'touch' && event.pointerType !== 'pen') return
  const target = event.target instanceof Element ? event.target : null
  if (!target || !target.closest('button, a, input, select, textarea, [role="button"]')) return
  const rect = target.getBoundingClientRect()
  press = {
    pointerId: event.pointerId ?? null,
    element: target.closest('button, a, [role="button"]') || target,
    rect: { top: rect.top, left: rect.left },
    moved: false,
    pinRoot: null,
    pinApplied: null,
    cleanupTimer: null,
  }
}

function pinBack() {
  if (!press) return
  const el = press.element
  if (!el?.isConnected) return
  const now = el.getBoundingClientRect()
  // The rect already includes any transform we applied; remove it to get
  // the bare layout position, then compute the full compensation. This
  // keeps multi-step resizes pinned as well.
  const appliedDy = press.pinApplied?.dy ?? 0
  const appliedDx = press.pinApplied?.dx ?? 0
  const dy = press.rect.top - (now.top - appliedDy)
  const dx = press.rect.left - (now.left - appliedDx)
  if (Math.abs(dy) < 1 && Math.abs(dx) < 1) return
  press.moved = true

  // Translate the smallest ancestor that contains the whole menu column
  // so every button moves by the same delta as the pressed one.
  const root =
    press.pinRoot ||
    el.closest(PIN_TARGET_SELECTOR) ||
    el.closest('.screen.is-active') ||
    el.closest('.screen') ||
    el.parentElement
  if (!root) return
  press.pinRoot = root
  press.pinApplied = { dx, dy }
  root.style.transform = `translate3d(${dx}px, ${dy}px, 0)`
  root.style.willChange = 'transform'
}

function cleanupPress() {
  if (!press) return
  const finished = press
  press = null
  if (finished.cleanupTimer) clearTimeout(finished.cleanupTimer)
  if (finished.pinRoot) {
    finished.pinRoot.style.transform = ''
    finished.pinRoot.style.willChange = ''
    finished.pinRoot = null
    finished.pinApplied = null
  }
}

function endPress(event) {
  if (!press) return
  if (event.pointerId != null && press.pointerId != null && event.pointerId !== press.pointerId) return
  if (event.type === 'pointercancel') {
    cleanupPress()
    return
  }
  if (!press.moved) {
    press = null
    return
  }
  // Moved press: keep the record and the pin until the click that follows
  // pointerup has been decided (see onClickGuard). The cleanup timer is
  // only a backstop for a press that produces no click.
  press.cleanupTimer = setTimeout(cleanupPress, NO_CLICK_CLEANUP_MS)
}

function onResize() {
  pinBack()
}

/**
 * Click guard (capture phase, runs before the button's own handlers). For
 * a press that saw a layout move:
 * - click landed on the pressed element: pass it, then drop the pin.
 * - click landed elsewhere: stop it and replay it on the pressed
 *   element, then drop the pin.
 * For every other press the click passes through untouched.
 */
function onClickGuard(event) {
  if (!press?.moved) return
  const expected = press.element
  const actual = event.target instanceof Element ? event.target.closest('button, a, [role="button"]') : null
  const coords = { clientX: event.clientX, clientY: event.clientY }
  cleanupPress()
  if (!expected?.isConnected || actual === expected) return
  event.preventDefault()
  event.stopImmediatePropagation()
  expected.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, ...coords }))
}

/**
 * Bind the press pin. Safe to call once at boot (inert until a touch
 * press actually happens).
 */
export function bindViewportPressLock() {
  window.addEventListener('pointerdown', onPointerDown, { capture: true, passive: true })
  window.addEventListener('pointerup', endPress, { capture: true, passive: true })
  window.addEventListener('pointercancel', endPress, { capture: true, passive: true })
  window.addEventListener('resize', onResize, { passive: true })
  window.visualViewport?.addEventListener('resize', onResize, { passive: true })
  // Capture phase, no passive flag: this handler may stop a mis-click.
  document.addEventListener('click', onClickGuard, { capture: true })
}
