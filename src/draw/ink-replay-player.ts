import './ink-timeline.css';
import {button, h} from '../app/dom';
import {t} from '../i18n';
import type {InkReplay, ReplayStroke} from './ink-replay';
import {outlinePath} from './pressure';

const NS = 'http://www.w3.org/2000/svg';

function sampleCount(times: number[], at: number): number {
  let lo = 0, hi = times.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (times[mid]! <= at) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function penPath(s: ReplayStroke, count: number): string {
  const points = s.points.slice(0, count);
  if (s.pressure) return outlinePath(points, s.pressure.slice(0, count), s.width);
  if (count === 1) return 'M' + points[0]!.join(' ') + 'l0 0';
  return 'M' + points.map(p => p.join(' ')).join('L');
}

/** DRAW-036: this dialog only renders the ink layer. All input is local sample data. */
export function openInkReplay(host: HTMLElement, replay: InkReplay): void {
  const title = t('ink.recordedReplay');
  const dialog = h('dialog', {class:'ink-timeline', 'aria-label':title});
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', [0,0,replay.width,replay.height].join(' '));
  svg.setAttribute('role','img');
  svg.setAttribute('aria-label', t('ink.preview'));
  const paths = replay.strokes.map(stroke => {
    const group = document.createElementNS(NS,'g');
    svg.append(group);
    const path = document.createElementNS(NS,'path');
    path.setAttribute('stroke',stroke.pressure ? 'none' : stroke.color);
    path.setAttribute('fill',stroke.pressure ? stroke.color : 'none');
    path.setAttribute('stroke-width',String(stroke.width));
    path.setAttribute('stroke-linecap','round');
    path.setAttribute('stroke-linejoin','round');
    path.setAttribute('opacity',String(stroke.opacity ?? 1));
    return {stroke, group, path, count:0};
  });
  const scrub = h('input',{type:'range',min:0,max:replay.durationMs,step:'any','aria-label':title});
  const position = h('output');
  const duration = replay.durationMs;
  let time = 0;
  let animation: number | undefined;
  let start = 0;
  const play = button(t('ink.playSequence'), () => {
    if (animation !== undefined) { stop(); return; }
    if (time >= duration) paint(0);
    start = performance.now() - time;
    play.textContent = play.title = t('ink.pauseSequence');
    animation = requestAnimationFrame(tick);
  });
  function stop(): void {
    if (animation !== undefined) cancelAnimationFrame(animation);
    animation = undefined;
    play.textContent = play.title = t('ink.playSequence');
  }
  function tick(now: number): void {
    if (!dialog.open || !dialog.isConnected) { stop(); return; }
    paint(Math.min(duration, Math.max(time, now - start)));
    if (time >= duration) stop();
    else animation = requestAnimationFrame(tick);
  }
  function paint(value: number): void {
    time = value;
    scrub.value = String(value);
    position.textContent = Math.round(value) + ' / ' + Math.round(duration) + ' ms';
    scrub.setAttribute('aria-valuetext',position.textContent);
    for (const entry of paths) {
      const n = sampleCount(entry.stroke.timesMs,value);
      if (n === entry.count) continue;
      entry.count = n;
      if (!n) { entry.path.remove(); continue; }
      entry.path.setAttribute('d',penPath(entry.stroke,n));
      if (!entry.path.parentNode) entry.group.append(entry.path);
    }
  }
  scrub.oninput = () => { stop(); paint(Number(scrub.value)); };
  dialog.addEventListener('close', () => { stop(); dialog.remove(); }, {once:true});
  dialog.append(h('h2',{},title), h('p',{},t(replay.timing === 'recorded' ? 'ink.measured' : 'ink.localTimes')),
    svg,h('div',{class:'ink-transport'},play,scrub,position,button(t('common.close'),()=>dialog.close())));
  host.append(dialog);
  dialog.showModal();
  play.disabled = scrub.disabled = duration === 0;
  paint(0);
}
