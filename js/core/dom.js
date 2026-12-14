// Visibility helpers — the one sanctioned way to show/hide an element.
//
// Replaces the scattered `el.style.display = 'none' | '' | 'block' | ...`
// pattern (see the sizing-ownership lesson in js/ui/panel-resize.js: layout
// controlled from many places is where the bugs live). Elements declare
// their visible display in CSS; these just flip the `hidden` attribute.
//
// css/layout.css has `[hidden] { display: none !important; }` so `hidden`
// wins even over an element whose CSS display is flex/grid. `show()` also
// clears a lingering inline `display` so elements still carrying the old
// `style="display:none"` markup reveal correctly during the migration.

export function show(el) {
  if (!el) return;
  el.hidden = false;
  if (el.style.display === 'none') el.style.display = '';
}

export function hide(el) {
  if (!el) return;
  el.hidden = true;
}

// force omitted → flip; force true → show; force false → hide.
/** @param {undefined} force */
export function toggle(el, force) {
  if (!el) return;
  const shouldShow = force === undefined ? el.hidden : force;
  if (shouldShow) show(el); else hide(el);
}

// Convenience for the common `el.style.display = cond ? '' : 'none'` line.
/** @param {boolean} visible */
export function setVisible(el, visible) {
  if (visible) show(el); else hide(el);
}

/** @param {HTMLElement} el */
export function isHidden(el) {
  return !el || el.hidden;
}

// Typed lookups. Same as the DOM calls, but the element class says what it is:
//   byId('bpmInput', HTMLInputElement).value
// In dev, a lookup that finds a different kind of element logs a warning.

/** @param {Element | null} el @param {Function} [type] @param {string} [what] */
function checkType(el, type, what) {
  if (import.meta.env?.DEV && el && type && !(el instanceof type)) {
    console.warn(`[dom] ${what} is <${el.nodeName?.toLowerCase()}>, not ${type.name}`);
  }
  return /** @type {any} */ (el);
}

/**
 * @template {abstract new (...args: any) => Element} [C=typeof HTMLElement]
 * @param {string} id
 * @param {C} [type]
 * @returns {InstanceType<C>}
 */
export function byId(id, type) {
  return checkType(document.getElementById(id), type, `#${id}`);
}

/**
 * @template {abstract new (...args: any) => Element} [C=typeof HTMLElement]
 * @param {string} selector
 * @param {ParentNode} [root]
 * @param {C} [type]
 * @returns {InstanceType<C>}
 */
export function qs(selector, root = document, type) {
  return checkType(root.querySelector(selector), type, selector);
}

/**
 * @template {abstract new (...args: any) => Element} [C=typeof HTMLElement]
 * @param {string} selector
 * @param {ParentNode} [root]
 * @param {C} [type]
 * @returns {NodeListOf<InstanceType<C>>}
 */
export function qsa(selector, root = document, type) {
  const list = root.querySelectorAll(selector);
  if (type) list.forEach(el => checkType(el, type, selector));
  return /** @type {any} */ (list);
}

/**
 * The event's target as an element: targetEl(e, HTMLInputElement).value
 * @template {abstract new (...args: any) => Element} [C=typeof HTMLElement]
 * @param {Event} e
 * @param {C} [type]
 * @returns {InstanceType<C>}
 */
export function targetEl(e, type) {
  return checkType(/** @type {Element} */ (e.target), type, 'event target');
}

/**
 * el.closest(selector), typed. Accepts an EventTarget so closestEl(e.target, '.x') works.
 * @template {abstract new (...args: any) => Element} [C=typeof HTMLElement]
 * @param {EventTarget | Element | null} el
 * @param {string} selector
 * @param {C} [type]
 * @returns {InstanceType<C> | null}
 */
export function closestEl(el, selector, type) {
  const found = el instanceof Element ? el.closest(selector) : null;
  return checkType(found, type, selector);
}

/**
 * canvas.getContext('2d') without the null: it's only null if the canvas already
 * has a different kind of context, which would be a bug.
 * @param {HTMLCanvasElement | OffscreenCanvas} canvas
 * @returns {CanvasRenderingContext2D}
 */
export function context2d(canvas) {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas already has a non-2D context');
  return /** @type {CanvasRenderingContext2D} */ (ctx);
}
