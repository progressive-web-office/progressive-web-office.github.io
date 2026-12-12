import { afterEach, describe, expect, it } from 'vitest';
import { drawingStatus, sha256 } from '../src/draw/digest';
import { emptyDrawing, type Drawing } from '../src/draw/model';
import { drawingFromSvg } from '../src/draw/open';
import { fromSvg, toSvg } from '../src/draw/svg';

const sample = (): Drawing => {
  const d = emptyDrawing(300, 200);
  d.alt = 'A sketch';
  d.shapes.push(
    { id: 'r', kind: 'rect', x: 10, y: 10, w: 50, h: 30, fill: '#ffff00' },
    { id: 'p', kind: 'free', points: [[10, 100], [40, 120], [70, 100]], pressure: [0.3, 0.8, 0.5] },
    { id: 't', kind: 'text', x: 20, y: 180, text: 'R & C\nsecond line' },
  );
  return d;
};

/** The SVG as another program saved it: a circle added to what is drawn. */
const edited = (svg: string): string => svg.replace('</svg>', '<circle cx="250" cy="50" r="20" fill="#0000ff"/></svg>');
/** The SVG as written in an old version, before the digest. */
const old = (svg: string): string => svg.replace(/<metadata id="pwo-digest">[^<]*<\/metadata>/, '');

const dialogs = (): HTMLDialogElement[] => [...document.querySelectorAll<HTMLDialogElement>('dialog.ask-dialog')];
async function answer(choice: number | null): Promise<void> {
  await expect.poll(() => dialogs().length).toBe(1);
  const dialog = dialogs()[0]!;
  if (choice === null) [...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Cancel')!.click();
  else {
    dialog.querySelectorAll<HTMLInputElement>('input[type=radio]')[choice]!.checked = true;
    dialog.querySelector('form')!.requestSubmit();
  }
}

afterEach(() => document.body.replaceChildren());

describe('DRAW-026 the digest of what a drawing shows', () => {
  it('is the SHA-256 of the text, as the browser computes it', async () => {
    for (const text of ['', 'abc', 'é ✎ 中文', 'x'.repeat(1000)]) {
      const expected = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('');
      expect(sha256(text)).toBe(expected);
    }
  });

  it('is kept with the metadata, and tells a drawing unchanged from one changed elsewhere', async () => {
    const svg = toSvg(sample());
    expect(svg).toMatch(/<metadata id="pwo-digest">sha256:[0-9a-f]{64}<\/metadata>/);
    expect(await drawingStatus(svg)).toBe('drawing');
    expect(await drawingStatus(edited(svg))).toBe('changed');
    expect(await drawingStatus(svg.replace('fill="#ffff00"', 'fill="#ff0000"'))).toBe('changed');
    expect(await drawingStatus('<svg xmlns="http://www.w3.org/2000/svg"><rect width="5" height="5"/></svg>')).toBe('foreign');
    await expect(drawingStatus('not a picture')).rejects.toThrow(/SVG/);
  });

  it('does not mind the spaces, the order of the attributes or the way characters are written', async () => {
    const svg = toSvg(sample());
    const reformatted = svg
      .replace(/></g, '>\n  <')
      .replace('<rect data-id="r" x="10" y="10"', '<rect y="10" x="10" data-id="r"')
      .replace('R &amp; C', 'R &#38; C');
    expect(reformatted).not.toBe(svg);
    expect(await drawingStatus(reformatted)).toBe('drawing');
    // A change of the metadata alone changes nothing that is shown.
    expect(await drawingStatus(svg.replace('&quot;showGrid&quot;:true', '&quot;showGrid&quot;:false'))).toBe('drawing');
  });

  it('opens a drawing saved before the digest as before', async () => {
    expect(await drawingStatus(old(toSvg(sample())))).toBe('drawing');
    expect(await drawingStatus(edited(old(toSvg(sample()))))).toBe('drawing');
  });
});

describe('DRAW-026 opening a drawing changed elsewhere', () => {
  it('opens an unchanged drawing, or one saved before the digest, without a question', async () => {
    const d = sample();
    expect(await drawingFromSvg(toSvg(d))).toEqual(d);
    expect(await drawingFromSvg(edited(old(toSvg(d))))).toEqual(d);
    expect(dialogs()).toHaveLength(0);
  });

  it('asks, in the page, whether to start from the SVG as it is or to keep the drawing', async () => {
    const d = sample();
    const svg = edited(toSvg(d));
    // The SVG as it is: the circle added elsewhere is there.
    let opened = drawingFromSvg(svg);
    await answer(0);
    const asIs = (await opened)!;
    expect(asIs.shapes.some((s) => s.kind === 'ellipse' && s.x === 230 && s.y === 30)).toBe(true);
    expect(asIs.alt).toBe('A sketch');
    // The drawing as it was made here.
    opened = drawingFromSvg(svg);
    await answer(1);
    expect(await opened).toEqual(d);
    // Cancelled: nothing opens.
    opened = drawingFromSvg(svg);
    await answer(null);
    expect(await opened).toBeNull();
    expect(dialogs()).toHaveLength(0);
  });

  it('reads the SVG as it is when asked to, whatever its metadata says', () => {
    const svg = edited(toSvg(sample()));
    expect(fromSvg(svg).shapes.some((s) => s.kind === 'ellipse')).toBe(false);
    expect(fromSvg(svg, { foreign: true }).shapes.some((s) => s.kind === 'ellipse')).toBe(true);
  });
});
