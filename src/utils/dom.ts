/** Tiny DOM helpers — no framework, type-safe children. */

export type Child = Node | string | number | false | null | undefined | Child[];

function appendChild(parent: Node, child: Child): void {
  if (child === null || child === undefined || child === false) return;
  if (Array.isArray(child)) {
    for (const c of child) appendChild(parent, c);
    return;
  }
  if (typeof child === 'string' || typeof child === 'number') {
    parent.appendChild(document.createTextNode(String(child)));
    return;
  }
  parent.appendChild(child);
}

type Props<T extends keyof HTMLElementTagNameMap> = Partial<
  Omit<HTMLElementTagNameMap[T], 'children' | 'style' | 'dataset'>
> & {
  class?: string;
  /**
   * CSS style map. Accepts both standard CSS properties (`color`, `width`)
   * and CSS custom properties (`--my-var`) — custom properties are routed
   * through `style.setProperty` since `el.style[name] = value` doesn't work
   * for hyphen-prefixed names.
   */
  style?: Partial<CSSStyleDeclaration> & Record<`--${string}`, string | number>;
  dataset?: Record<string, string | number | boolean | null | undefined>;
  onClick?: (e: MouseEvent) => void;
  onInput?: (e: Event) => void;
  onChange?: (e: Event) => void;
  onPointerDown?: (e: PointerEvent) => void;
  onPointerUp?: (e: PointerEvent) => void;
  onPointerMove?: (e: PointerEvent) => void;
  onWheel?: (e: WheelEvent) => void;
  aria?: Record<string, string>;
};

/** h('div', { class: 'foo' }, 'hello') → HTMLDivElement */
export function h<T extends keyof HTMLElementTagNameMap>(
  tag: T,
  props: Props<T> = {},
  ...children: Child[]
): HTMLElementTagNameMap[T] {
  const el = document.createElement(tag);
  if (props.class) el.className = props.class;
  if (props.style) {
    for (const [k, v] of Object.entries(props.style)) {
      if (v === undefined || v === null) continue;
      // CSS custom properties must go through setProperty — Object.assign
      // and direct style[name] writes silently no-op for `--*` names.
      if (k.startsWith('--')) {
        el.style.setProperty(k, String(v));
      } else {
        (el.style as unknown as Record<string, string | number>)[k] = v as string | number;
      }
    }
  }
  if (props.dataset) {
    for (const [k, v] of Object.entries(props.dataset)) {
      if (v === null || v === undefined || v === false) continue;
      el.dataset[k] = String(v);
    }
  }
  if (props.aria) {
    for (const [k, v] of Object.entries(props.aria)) {
      el.setAttribute(`aria-${k}`, v);
    }
  }
  if (props.onClick) el.addEventListener('click', props.onClick as EventListener);
  if (props.onInput) el.addEventListener('input', props.onInput as EventListener);
  if (props.onChange) el.addEventListener('change', props.onChange as EventListener);
  if (props.onPointerDown) el.addEventListener('pointerdown', props.onPointerDown as EventListener);
  if (props.onPointerUp) el.addEventListener('pointerup', props.onPointerUp as EventListener);
  if (props.onPointerMove) el.addEventListener('pointermove', props.onPointerMove as EventListener);
  if (props.onWheel) el.addEventListener('wheel', props.onWheel as EventListener);

  for (const [k, v] of Object.entries(props)) {
    if (
      k === 'class' || k === 'style' || k === 'dataset' || k === 'aria' ||
      k.startsWith('on')
    ) continue;
    if (v === undefined || v === null) continue;
    // Assign simple props directly (innerHTML, type, value, id, href, etc.)
    (el as any)[k] = v;
  }

  for (const child of children) appendChild(el, child);
  return el;
}

/**
 * Components attach an optional `__cleanup` function to their root element
 * to release resources (event-bus subscriptions, timers, observers) when
 * they're removed from the DOM. `teardownTree` walks a subtree depth-first
 * and invokes every `__cleanup` it finds, so callers don't have to track
 * sub-components manually.
 *
 * Safe to call on any Node; non-Element / non-cleanup nodes are skipped.
 * Cleanup errors are caught and logged so one bad cleanup can't block the
 * rest of the teardown.
 */
export function teardownTree(node: Node): void {
  if (!(node instanceof HTMLElement)) return;
  // Depth-first: tear down descendants *before* the parent, so a parent's
  // cleanup can rely on its children having already released their state.
  // Iterate by snapshot since cleanups may mutate the DOM.
  const kids = Array.from(node.children);
  for (const k of kids) teardownTree(k);
  const cleanup = (node as { __cleanup?: () => void }).__cleanup;
  if (typeof cleanup === 'function') {
    try {
      cleanup();
    } catch (err) {
      console.error('[teardownTree] cleanup threw:', err);
    }
    // Drop the reference so subsequent re-runs are no-ops.
    (node as { __cleanup?: () => void }).__cleanup = undefined;
  }
}

export function clearNode(node: Node): void {
  while (node.firstChild) {
    teardownTree(node.firstChild);
    node.removeChild(node.firstChild);
  }
}

export function replaceChildren(parent: Node, ...children: Child[]): void {
  clearNode(parent);
  for (const c of children) appendChild(parent, c);
}

/** Write text only when it changed (a same-text write still invalidates layout). */
export function setText(el: HTMLElement, text: string): void {
  if (el.textContent === text) return;
  // Edit the text in place: swapping it for a new one lays out more of the page.
  const only = el.childNodes.length === 1 ? el.firstChild! : null;
  if (only?.nodeType === Node.TEXT_NODE) only.nodeValue = text; else el.textContent = text;
}
