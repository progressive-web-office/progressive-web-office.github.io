import { button, h } from '../app/dom';
import { t } from '../i18n';
import { InkTimeline, timelinePoints } from './ink-timeline';
import type { Pt } from './model';
import './ink-timeline.css';

const NS = 'http://www.w3.org/2000/svg';
function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string>): SVGElementTagNameMap[K] {
  const element = document.createElementNS(NS, tag);
  for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, value);
  return element;
}
const coords = (pts: Pt[]) => pts.map((p) => p.join(' ')).join(', ');

/** DRAW-033: positions in this timeline are trace ordinals, never elapsed seconds. */
export async function editInkTimeline(host: HTMLElement, text: string, title?: string): Promise<string | null> {
  let ink: InkTimeline;
  try {
    ink = new InkTimeline(text);
  } catch {
    throw new Error(t('ink.unsupported'));
  }
  const label = title ?? t('ink.timeline');
  const dialog = h('dialog', { class: 'ink-timeline', 'aria-label': label });
  const canvas = svg('svg', { role: 'img', 'aria-label': t('ink.preview') });
  const field = h('textarea', { rows: 3, spellcheck: 'false' });
  const order = h('select');
  const scrub = h('input', { type: 'range', min: 1, step: 1, 'aria-label': t('ink.position') });
  const ordinal = h('output');
  const alert = h('p', { role: 'alert' });
  let current = 0;
  let pendingNew = false;
  function apply(): boolean {
    if (pendingNew && !field.value.trim()) {
      pendingNew = false;
      return true;
    }
    if (!ink.traces.length && !pendingNew) return true;
    try {
      if (pendingNew) {
        ink.append(field.value);
        pendingNew = false;
      } else ink.setPoints(current, field.value);
      alert.textContent = '';
      return true;
    } catch {
      field.focus();
      alert.textContent = t('ink.invalid');
      return false;
    }
  }
  function move(step: -1 | 1): void {
    if (!apply()) return;
    ink.move(current, step);
    current += step;
    render();
  }
  const earlier = button(t('ink.earlier'), () => move(-1));
  const later = button(t('ink.later'), () => move(1));
  const add = button(t('ink.add'), () => {
    if (!apply()) return;
    current = ink.traces.length;
    pendingNew = true;
    render();
    field.focus();
  });
  const allPoints = () => ink.traces.map((el) => timelinePoints(el.textContent ?? ''));
  function paint(fit: boolean): void {
    const lines = allPoints();
    try {
      if (field.value.trim()) lines[current] = timelinePoints(field.value);
    } catch {
      /* Keep the last valid drawing. */
    }
    if (fit) {
      let x0 = Infinity,
        y0 = Infinity,
        x1 = -Infinity,
        y1 = -Infinity;
      for (const line of lines)
        for (const [x, y] of line) {
          x0 = Math.min(x0, x);
          y0 = Math.min(y0, y);
          x1 = Math.max(x1, x);
          y1 = Math.max(y1, y);
        }
      const pad = Math.max(5, Math.max(x1 - x0, y1 - y0) * 0.07);
      canvas.setAttribute(
        'viewBox',
        Number.isFinite(x0) ? [x0 - pad, y0 - pad, x1 - x0 + 2 * pad, y1 - y0 + 2 * pad].join(' ') : '0 0 300 160',
      );
    }
    canvas.replaceChildren();
    lines.forEach((line, i) => {
      const cls = i === current ? 'current' : i < current ? 'earlier' : 'later';
      canvas.append(svg('polyline', { points: line.map((p) => p.join(',')).join(' '), class: cls }));
      if (i === current)
        line.forEach(([cx, cy], j) =>
          canvas.append(
            svg('circle', { cx: String(cx), cy: String(cy), r: String(canvas.viewBox.baseVal.width / 130), 'data-point': String(j) }),
          ),
        );
    });
  }
  function render(): void {
    const traces = ink.traces;
    order.replaceChildren(
      ...traces.map((el, i) => h('option', { value: String(i) }, [String(i + 1), el.getAttribute('xml:id')].filter(Boolean).join(' · '))),
    );
    if (pendingNew) order.append(h('option', { value: String(current) }, t('ink.add')));
    order.value = String(current);
    const count = traces.length + Number(pendingNew);
    scrub.max = String(Math.max(1, count));
    scrub.value = String(current + 1);
    scrub.disabled = count < 2;
    ordinal.textContent = count ? current + 1 + ' / ' + count : '0 / 0';
    scrub.setAttribute('aria-valuetext', ordinal.textContent);
    earlier.disabled = pendingNew || current === 0;
    later.disabled = pendingNew || current >= traces.length - 1;
    field.disabled = !traces.length && !pendingNew;
    field.value = traces[current]?.textContent ?? '';
    paint(true);
  }
  function select(next: number): void {
    if (!apply()) {
      order.value = String(current);
      scrub.value = String(current + 1);
      return;
    }
    current = next;
    render();
  }
  order.onchange = () => select(Number(order.value));
  scrub.oninput = () => select(Number(scrub.value) - 1);
  field.oninput = () => {
    alert.textContent = '';
    paint(false);
  };

  let gesture: { id: number; vertex: number; points: Pt[]; before: string; downX: number; downY: number } | undefined;
  function position(e: PointerEvent): Pt {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(canvas.getScreenCTM()!.inverse());
    return [Math.round(p.x * 100) / 100, Math.round(p.y * 100) / 100];
  }
  canvas.onpointerdown = (e) => {
    if (gesture || e.button !== 0) return;
    const target = e.target as SVGElement;
    const vertex = target.getAttribute('data-point');
    if (vertex === null && (!pendingNew || field.value.trim())) return;
    let points: Pt[];
    try {
      points = vertex === null ? [position(e)] : timelinePoints(field.value);
    } catch {
      return;
    }
    gesture = { id: e.pointerId, vertex: vertex === null ? -1 : Number(vertex), points, before: field.value, downX: e.clientX, downY: e.clientY };
    canvas.setPointerCapture(e.pointerId);
    e.preventDefault();
  };
  function updateGesture(e: PointerEvent): void {
    if (gesture?.id !== e.pointerId) return;
    const point = position(e);
    if (gesture.vertex < 0) {
      if (gesture.points.at(-1)?.some((v, i) => v !== point[i])) gesture.points.push(point);
      field.value = coords(gesture.points);
    } else if (gesture.downX === e.clientX && gesture.downY === e.clientY) {
      field.value = gesture.before;
    } else {
      // Only the dragged sample changes; keep even the numeric spelling of the others.
      const pairs = gesture.before.split(',');
      pairs[gesture.vertex] = point.join(' ');
      field.value = pairs.join(',');
    }
    paint(false);
  }
  canvas.onpointermove = updateGesture;
  canvas.onpointerup = (e) => {
    if (gesture?.id !== e.pointerId) return;
    const newStroke = gesture.vertex === -1;
    updateGesture(e);
    gesture = undefined;
    if (newStroke && apply()) render();
  };
  canvas.onpointercancel = (e) => {
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
  };
  canvas.onlostpointercapture = (e) => {
    if (gesture?.id !== e.pointerId) return;
    field.value = gesture.before;
    gesture = undefined;
    paint(false);
  };
  return new Promise((resolve) => {
    let output: string | null = null;
    dialog.addEventListener(
      'close',
      () => {
        dialog.remove();
        resolve(output);
      },
      { once: true },
    );
    const done = button(
      t('draw.done'),
      () => {
        if (apply()) {
          output = ink.write();
          dialog.close();
        }
      },
      { className: 'primary' },
    );
    dialog.append(
      h('h2', {}, label),
      h('p', {}, t('ink.ordinal')),
      canvas,
      h('div', { class: 'ink-scrub' }, scrub, ordinal),
      h('div', { class: 'ink-order' }, h('label', {}, t('ink.order'), order), earlier, later, add),
      h('label', {}, t('ink.xy'), field),
      alert,
      h(
        'div',
        { class: 'dialog-actions' },
        button(t('common.cancel'), () => dialog.close()),
        done,
      ),
    );
    host.append(dialog);
    dialog.showModal();
    render();
  });
}
