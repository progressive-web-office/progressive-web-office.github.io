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

function frame(lines: Pt[][]): [number, number, number, number] {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const line of lines) for (const [x, y] of line) {
    left = Math.min(left, x); right = Math.max(right, x);
    top = Math.min(top, y); bottom = Math.max(bottom, y);
  }
  if (!Number.isFinite(left)) return [0, 0, 300, 160];
  const pad = Math.max(5, Math.max(right - left, bottom - top) * 0.07);
  return [left - pad, top - pad, right - left + 2 * pad, bottom - top + 2 * pad];
}

/** DRAW-033: positions in this timeline are trace ordinals, never elapsed seconds. */
export async function editInkTimeline(host: HTMLElement, text: string, title?: string, allowRemove = false): Promise<string | null> {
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
  const strip = h('div', { class: 'ink-strip', role: 'group', 'aria-label': t('ink.thumbnails') });
  const pace = h('select', {}, ...[1, 2, 4].map(n => h('option', { value: n }, String(n))));
  let timer: number | undefined;
  let preview = false;
  let zoom = 1;
  const play = button(t('ink.playSequence'), () => {
    if (timer !== undefined) {
      pause();
      render();
      return;
    }
    if (!apply() || !ink.traces.length) return;
    if (current >= ink.traces.length - 1) current = 0;
    preview = true;
    timer = window.setInterval(() => {
      if (!dialog.open) { pause(); return; }
      current = Math.min(current + 1, ink.traces.length - 1);
      if (current === ink.traces.length - 1) pause();
      render();
    }, 1000 / Number(pace.value));
    render();
  });
  function pause(): void {
    window.clearInterval(timer);
    timer = undefined;
  }
  const zoomIn = button(t('draw.zoomIn'), () => scale(2));
  const zoomOut = button(t('draw.zoomOut'), () => scale(0.5));
  function scale(factor: number): void {
    zoom = Math.min(8, Math.max(1, zoom * factor));
    paint(true);
  }
  // Reuse the thumbnail buttons across playhead changes, keeping keyboard focus.
  function thumbnails(lines: Pt[][]): void {
    while (strip.children.length > lines.length) strip.lastElementChild!.remove();
    lines.forEach((line, i) => {
      let tile = strip.children[i] as HTMLButtonElement | undefined;
      if (!tile) {
        tile = button('', () => select(i));
        tile.append(svg('svg', { 'aria-hidden': 'true' }), h('span'));
        strip.append(tile);
      }
      const name = order.options[i]?.textContent ?? String(i + 1);
      tile.title = name;
      tile.lastElementChild!.textContent = name;
      tile.setAttribute('aria-pressed', String(current === i));
      const image = tile.firstElementChild!;
      const points = line.map(p => p.join(',')).join(' ');
      if (image.firstElementChild?.getAttribute('points') !== points) {
        image.setAttribute('viewBox', frame([line]).join(' '));
        image.replaceChildren(svg('polyline', { points }));
      }
    });
  }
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
    preview = false;
    ink.move(current, step);
    current += step;
    render();
  }
  const earlier = button(t('ink.earlier'), () => move(-1));
  const later = button(t('ink.later'), () => move(1));
  const add = button(t('ink.add'), () => {
    if (!apply()) return;
    preview = false;
    current = ink.traces.length;
    pendingNew = true;
    render();
    field.focus();
  });
  const remove = button(t('draw.delete'), () => {
    ink.remove(current);
    current = Math.max(0, Math.min(current, ink.traces.length - 1));
    preview = false;
    render();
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
      const [x, y, w, h] = frame(lines);
      const selected = lines[current];
      const [sx, sy, sw, sh] = selected?.length ? frame([selected]) : [x, y, w, h];
      const cx = zoom === 1 ? x + w / 2 : sx + sw / 2;
      const cy = zoom === 1 ? y + h / 2 : sy + sh / 2;
      canvas.setAttribute('viewBox', [cx - w / zoom / 2, cy - h / zoom / 2, w / zoom, h / zoom].join(' '));
      zoomIn.disabled = zoom >= 8;
      zoomOut.disabled = zoom <= 1;
    }
    thumbnails(lines);
    canvas.replaceChildren();
    lines.forEach((line, i) => {
      if (preview && i > current) return;
      const cls = i === current ? 'current' : i < current ? 'earlier' : 'later';
      canvas.append(svg('polyline', { points: line.map((p) => p.join(',')).join(' '), class: cls }));
      if (i === current && timer === undefined)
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
    const playing = timer !== undefined;
    play.textContent = play.title = t(playing ? 'ink.pauseSequence' : 'ink.playSequence');
    play.disabled = pendingNew || traces.length < 2;
    remove.disabled = playing || pendingNew || !traces.length;
    pace.disabled = add.disabled = playing;
    earlier.disabled = playing || pendingNew || current === 0;
    later.disabled = playing || pendingNew || current >= traces.length - 1;
    field.disabled = playing || (!traces.length && !pendingNew);
    field.value = traces[current]?.textContent ?? '';
    paint(true);
  }
  function select(next: number): void {
    if (!apply()) {
      order.value = String(current);
      scrub.value = String(current + 1);
      return;
    }
    pause();
    preview = false;
    current = next;
    render();
  }
  order.onchange = () => select(Number(order.value));
  scrub.oninput = () => select(Number(scrub.value) - 1);
  field.oninput = () => {
    preview = false;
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
        pause();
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
      h('div', { class: 'ink-transport' }, play, h('label', {}, t('ink.pace'), pace), zoomOut, zoomIn),
      strip,
      h('div', { class: 'ink-scrub' }, scrub, ordinal),
      h('div', { class: 'ink-order' }, h('label', {}, t('ink.order'), order), earlier, later, add, ...(allowRemove ? [remove] : [])),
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
