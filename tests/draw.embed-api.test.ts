import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DrawOptions } from '../src/draw/editor';
import { emptyDrawing, type Drawing } from '../src/draw/model';
import { toSvg } from '../src/draw/svg';

/** What the editor was opened with, and what it gives back. */
const opened: { host?: HTMLElement; initial?: Drawing; options?: DrawOptions }[] = [];
let answer: (d: Drawing | undefined) => Drawing | null = (d) => d ?? emptyDrawing();

vi.mock('../src/draw/editor', () => ({
  editDrawing: (host: HTMLElement, initial?: Drawing, options?: DrawOptions) => {
    opened.push({ host, initial: initial && structuredClone(initial), options });
    return Promise.resolve(answer(initial));
  },
}));

const { drawingFormat, drawingStatus, drawingSvg, editDrawing, isDrawing } = await import('../src/draw/embed-api');

beforeEach(() => {
  opened.length = 0;
  answer = (d) => d ?? emptyDrawing();
  document.body.replaceChildren();
});

/** Answers the question asked in the page (DRAW-026): a choice, or Cancel. */
async function choose(choice: number | null): Promise<void> {
  await expect.poll(() => document.querySelectorAll('dialog.ask-dialog').length).toBe(1);
  const dialog = document.querySelector<HTMLDialogElement>('dialog.ask-dialog')!;
  if (choice === null) [...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Cancel')!.click();
  else {
    dialog.querySelectorAll<HTMLInputElement>('input[type=radio]')[choice]!.checked = true;
    dialog.querySelector('form')!.requestSubmit();
  }
}

describe('EMBED-022 the drawing editor for a host application', () => {
  it('tells a drawing made here from another SVG', () => {
    const d = emptyDrawing(100, 80);
    d.shapes.push({ id: 'a', kind: 'free', points: [[0, 0], [10, 10]], pressure: [0.3, 0.7] });
    expect(isDrawing(toSvg(d))).toBe(true);
    expect(isDrawing('<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10"/></svg>')).toBe(false);
    expect(isDrawing('')).toBe(false);
  });

  it('opens a drawing made here as it was saved, and gives back the standalone SVG', async () => {
    const d = emptyDrawing(300, 200);
    d.shapes.push({ id: 'p', kind: 'free', points: [[10, 10], [40, 20]], pressure: [0.2, 0.9], width: 3 });
    const host = document.createElement('div');
    answer = (initial) => {
      initial!.shapes.push({ id: 'r', kind: 'rect', x: 5, y: 5, w: 20, h: 10 });
      return initial!;
    };
    const out = await editDrawing(host, toSvg(d), { tool: 'free', full: true, title: 'Sketch' });
    expect(opened).toHaveLength(1);
    expect(opened[0]!.host).toBe(host);
    expect(opened[0]!.initial).toEqual(d);
    expect(opened[0]!.options).toEqual({ tool: 'free', full: true, title: 'Sketch' });
    expect(out).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="300" height="200"/);
    expect(isDrawing(out!)).toBe(true);
    expect(out).toContain('&quot;pressure&quot;:[0.2,0.9]');
    expect(out).toContain('<rect data-id="r"');
  });

  it('opens an SVG made elsewhere with its simple shapes editable', async () => {
    const out = await editDrawing(document.body, '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="60"><circle cx="30" cy="30" r="10" fill="red"/></svg>');
    const initial = opened[0]!.initial!;
    expect([initial.width, initial.height]).toEqual([120, 60]);
    expect(initial.shapes).toEqual([expect.objectContaining({ kind: 'ellipse', x: 20, y: 20, w: 20, h: 20, fill: 'red' })]);
    expect(opened[0]!.options).toEqual({});
    expect(isDrawing(out!)).toBe(true);
  });

  it('starts a new drawing from nothing', async () => {
    await editDrawing(document.body, null, { tool: 'free' });
    await editDrawing(document.body, '');
    expect(opened.map((o) => o.initial)).toEqual([undefined, undefined]);
    expect(opened[0]!.options).toEqual({ tool: 'free' });
  });

  it('gives back nothing when the user cancels', async () => {
    answer = () => null;
    expect(await editDrawing(document.body, null)).toBeNull();
  });

  it('refuses what is not an SVG picture', async () => {
    await expect(editDrawing(document.body, 'not a picture')).rejects.toThrow(/SVG/);
    expect(opened).toHaveLength(0);
  });

  it('tells a drawing changed elsewhere, and asks which one to edit before opening it (DRAW-026)', async () => {
    const d = emptyDrawing(200, 100);
    d.shapes.push({ id: 'r', kind: 'rect', x: 10, y: 10, w: 20, h: 20 });
    const svg = toSvg(d);
    const changed = svg.replace('</svg>', '<circle cx="150" cy="50" r="10"/></svg>');
    expect(await drawingStatus(svg)).toBe('drawing');
    expect(await drawingStatus(changed)).toBe('changed');
    expect(await drawingStatus('<svg xmlns="http://www.w3.org/2000/svg"/>')).toBe('foreign');
    // Unchanged: no question.
    await editDrawing(document.body, svg);
    expect(document.querySelector('dialog.ask-dialog')).toBeNull();
    // Cancelled: the editor does not open, nothing comes back.
    let out = editDrawing(document.body, changed);
    await choose(null);
    expect(await out).toBeNull();
    expect(opened).toHaveLength(1);
    // The SVG as it is.
    out = editDrawing(document.body, changed);
    await choose(0);
    await out;
    expect(opened[1]!.initial!.shapes.map((s) => s.kind)).toEqual(['rect', 'ellipse']);
    // The drawing of PWO.
    out = editDrawing(document.body, changed);
    await choose(1);
    await out;
    expect(opened[2]!.initial).toEqual(d);
  });

  const ink = `<?xml version="1.0" encoding="UTF-8"?>
<ink xmlns="http://www.w3.org/2003/InkML">
  <traceFormat><channel name="X" type="decimal"/><channel name="Y" type="decimal"/><channel name="F" type="decimal" min="0" max="1"/></traceFormat>
  <trace>10 10 0.2, 40 20 0.8, 70 10 0.5</trace>
</ink>`;

  it('tells an SVG from InkML by its root, at once', () => {
    expect(drawingFormat(ink)).toBe('inkml');
    expect(drawingFormat('<ink xmlns="http://www.w3.org/2003/InkML"/>')).toBe('inkml');
    expect(drawingFormat(toSvg(emptyDrawing()))).toBe('svg');
    expect(drawingFormat('<svg xmlns="http://www.w3.org/2000/svg"/>')).toBe('svg');
    // An ink of another namespace, a broken text, nothing.
    expect(drawingFormat('<ink xmlns="urn:other"/>')).toBeNull();
    expect(drawingFormat('<svg')).toBeNull();
    expect(drawingFormat('')).toBeNull();
    expect(drawingFormat('not a picture')).toBeNull();
  });

  it('opens InkML as freehand strokes, and gives InkML back while the drawing holds only strokes', async () => {
    expect(await drawingStatus(ink)).toBe('drawing');
    const out = await editDrawing(document.body, ink);
    const initial = opened[0]!.initial!;
    expect(initial.shapes).toEqual([expect.objectContaining({ kind: 'free', points: [[10, 10], [40, 20], [70, 10]], pressure: [0.2, 0.8, 0.5] })]);
    // At once with the freehand tool and the sketch bar (EMBED-026), unless the host says otherwise.
    expect(opened[0]!.options).toEqual({ tool: 'free', sketch: true });
    expect(drawingFormat(out!)).toBe('inkml');
    expect(out).toContain('<trace');
    expect(document.querySelector('dialog.ask-dialog')).toBeNull();
    await editDrawing(document.body, ink, { tool: 'select', full: true });
    expect(opened[1]!.options).toEqual({ tool: 'select', full: true, sketch: true });
  });

  it('gives the standalone SVG back once the ink holds anything else than strokes', async () => {
    answer = (initial) => {
      initial!.shapes.push({ id: 'r', kind: 'rect', x: 5, y: 5, w: 20, h: 10 });
      return initial!;
    };
    const out = await editDrawing(document.body, ink);
    expect(drawingFormat(out!)).toBe('svg');
    expect(isDrawing(out!)).toBe(true);
    expect(out).toContain('<metadata id="pwo-ink">');
  });

  it('gives nothing back when the user cancels the ink', async () => {
    answer = () => null;
    expect(await editDrawing(document.body, ink)).toBeNull();
  });

  it('opens an empty ink as an empty sketch, and gives ink back while it holds only strokes (EMBED-024)', async () => {
    answer = (initial) => {
      initial!.shapes.push({ id: 's', kind: 'free', points: [[10, 10], [30.04, 20.06]], pressure: [0.333, 0.777], time: [0, 20], tilt: [[5, 5], [6, 6]], width: 2.5 });
      return initial!;
    };
    const out = await editDrawing(document.body, '<ink xmlns="http://www.w3.org/2003/InkML"/>', { tool: 'free' });
    expect(opened[0]!.initial!.shapes).toEqual([]);
    expect(opened[0]!.options).toEqual({ tool: 'free', sketch: true });
    expect(drawingFormat(out!)).toBe('inkml');
    // In full by default: time and tilt kept.
    expect(out).toContain('name="T"');
    // Compact on request: X, Y and F, rounded, nothing else.
    const compact = await editDrawing(document.body, '<ink xmlns="http://www.w3.org/2003/InkML"/>', { tool: 'free', ink: 'compact' });
    expect(opened[1]!.options).toEqual({ tool: 'free', sketch: true });
    expect(compact).toMatch(/^<ink xmlns="http:\/\/www.w3.org\/2003\/InkML">/);
    expect(compact).not.toContain('name="T"');
    expect(compact).toContain('>10 10 0.33,30 20.1 0.78</trace>');
    expect(await editDrawing(document.body, '<ink xmlns="http://www.w3.org/2003/InkML"/>', { ink: 'full' })).toBe(out);
  });

  it('gives the standalone SVG, not ink, once a compact sketch holds a shape', async () => {
    answer = (initial) => {
      initial!.shapes.push({ id: 'r', kind: 'rect', x: 5, y: 5, w: 20, h: 10 });
      return initial!;
    };
    expect(drawingFormat((await editDrawing(document.body, ink, { ink: 'compact' }))!)).toBe('svg');
  });
});

describe('EMBED-026 the sketch bar for a host', () => {
  const ink = '<ink xmlns="http://www.w3.org/2003/InkML"><trace>10 10, 40 20</trace></ink>';

  it('opens with the sketch bar when asked, and for ink unless told otherwise', async () => {
    await editDrawing(document.body, null, { sketch: true, full: true });
    await editDrawing(document.body, toSvg(emptyDrawing()), { sketch: true });
    await editDrawing(document.body, ink, { sketch: false });
    await editDrawing(document.body, ink);
    await editDrawing(document.body, null);
    expect(opened.map((o) => o.options?.sketch)).toEqual([true, true, undefined, true, undefined]);
  });
});

describe('EMBED-024 the picture of a drawing, without the editor', () => {
  const picture = (svg: string): Document => {
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.documentElement.namespaceURI).toBe('http://www.w3.org/2000/svg');
    return doc;
  };

  it('draws a drawing made here as the editor does, without its metadata', async () => {
    const d = emptyDrawing(300, 200);
    d.alt = 'A sketch';
    d.shapes.push({ id: 'p', kind: 'free', points: [[10, 10], [40, 20], [70, 10]], pressure: [0.2, 0.9, 0.5], width: 3 }, { id: 'r', kind: 'rect', x: 100, y: 50, w: 40, h: 30, fill: '#ffff00' });
    const svg = (await drawingSvg(toSvg(d)))!;
    const doc = picture(svg);
    expect(doc.documentElement.getAttribute('viewBox')).toBe('0 0 300 200');
    expect(doc.querySelector('title')?.textContent).toBe('A sketch');
    expect(doc.querySelector('path[data-id="p"][stroke="none"]')).not.toBeNull();
    expect(doc.querySelector('rect[data-id="r"][fill="#ffff00"]')).not.toBeNull();
    expect(svg).not.toContain('<metadata');
    expect(svg.length).toBeLessThan(toSvg(d).length);
    expect(opened).toHaveLength(0);
  });

  it('draws ink with its pressure and brushes', async () => {
    const svg = (await drawingSvg('<ink xmlns="http://www.w3.org/2003/InkML"><definitions><brush xml:id="b"><brushProperty name="color" value="#cc0000"/><brushProperty name="width" value="4"/></brush></definitions><traceFormat><channel name="X"/><channel name="Y"/><channel name="F"/></traceFormat><trace brushRef="#b">10 10 0.2,40 30 0.9,70 10 0.5</trace></ink>'))!;
    const doc = picture(svg);
    const path = doc.querySelector('path[stroke="none"]')!;
    expect(path.getAttribute('fill')).toBe('#cc0000');
    expect(path.getAttribute('d')).toMatch(/Z$/);
    expect(svg).not.toContain('<metadata');
    // An empty ink: an empty picture.
    expect(picture((await drawingSvg('<ink xmlns="http://www.w3.org/2003/InkML"/>'))!).documentElement.localName).toBe('svg');
  });

  it('gives an SVG made elsewhere as it is, without scripts', async () => {
    const foreign = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50"><defs><linearGradient id="g"><stop offset="0" stop-color="red"/></linearGradient></defs><script>alert(1)</script><rect width="100" height="50" fill="url(#g)" onclick="alert(2)"/></svg>';
    const svg = (await drawingSvg(foreign))!;
    const doc = picture(svg);
    expect(doc.querySelector('linearGradient')).not.toBeNull();
    expect(doc.querySelector('rect')!.getAttribute('fill')).toBe('url(#g)');
    expect(doc.querySelector('script')).toBeNull();
    expect(svg).not.toContain('onclick');
  });

  it('leaves out a script kept in a part of a drawing made here', async () => {
    const d = emptyDrawing(100, 100);
    d.shapes.push({ id: 'g', kind: 'raw', markup: '<script>alert(1)</script><circle cx="5" cy="5" r="4" onload="alert(2)"/>' });
    const svg = (await drawingSvg(toSvg(d)))!;
    const doc = picture(svg);
    expect(doc.querySelector('circle')).not.toBeNull();
    expect(doc.querySelector('script')).toBeNull();
    expect(svg).not.toContain('onload');
  });

  it('shows a drawing changed elsewhere as its SVG shows it now', async () => {
    const d = emptyDrawing(200, 100);
    d.shapes.push({ id: 'r', kind: 'rect', x: 10, y: 10, w: 20, h: 20 });
    const changed = toSvg(d).replace('</svg>', '<circle cx="150" cy="50" r="10"/></svg>');
    const doc = picture((await drawingSvg(changed))!);
    expect(doc.querySelector('circle')).not.toBeNull();
    expect(doc.querySelector('metadata')).toBeNull();
    expect(document.querySelector('dialog')).toBeNull();
  });

  it('gives nothing for what is not a drawing', async () => {
    for (const text of ['', 'not a picture', '<html/>', '<ink xmlns="urn:other"/>', '<svg']) expect(await drawingSvg(text)).toBeNull();
  });
});

describe('DRAW-033 refusal before opening a lossy editor', () => {
  const timed =
    '<ink xmlns="http://www.w3.org/2003/InkML"><annotation type="title">Measured</annotation><traceFormat><channel name="X"/><channel name="Y"/><channel name="T"/></traceFormat><trace xml:id="measured">2 3 10, 4 5 20</trace></ink>';
  it('refuses annotated timed ink before opening the legacy editor or returning replacement text', async () => {
    await expect(editDrawing(document.body, timed)).rejects.toThrow();
    expect(opened).toHaveLength(0);
    expect(document.querySelector('dialog')).toBeNull();
  });
  it('refuses SVG when the host specifically requests an InkML timeline', async () => {
    await expect(editDrawing(document.body, '<svg xmlns="http://www.w3.org/2000/svg"/>', { timeline: true })).rejects.toThrow();
    expect(opened).toHaveLength(0);
  });
});

describe('DRAW-038 explicit completion of a drawing edit', () => {
  const shape: Drawing['shapes'][number] = { id: 'dot', kind: 'rect', x: 8, y: 8, w: 0, h: 0, opacity: 0 };
  const sketch = () => ({ ...emptyDrawing(), shapes: [shape] });
  const edit = async (source: string | null) =>
    (await import('../src/draw/embed-api')).editDrawingResult(document.body, source);

  it('distinguishes cancel, a new empty surface and an unchanged invisible object', async () => {
    expect(await edit(null)).toEqual({ status: 'unchanged' });
    expect(await edit(toSvg(emptyDrawing()))).toEqual({ status: 'unchanged' });
    expect(await edit(toSvg(sketch()))).toEqual({ status: 'unchanged' });
    answer = () => null;
    expect(await edit(toSvg(sketch()))).toEqual({ status: 'cancelled' });
  });

  it('propagates an editor error without suggesting removal', async () => {
    answer = () => { throw new Error('dialog interrupted'); };
    await expect(edit(toSvg(sketch()))).rejects.toThrow('dialog interrupted');
  });

  it('reports emptied only after the last object goes, including in a composite', async () => {
    const source = toSvg({ ...sketch(), shapes: [shape, { id: 'pen', kind: 'free', points: [[1, 1]] }] });
    answer = () => sketch();
    const partial = await edit(source);
    expect(partial.status).toBe('saved');
    if (partial.status === 'saved') expect(partial.text).toContain('data-id="dot"');
    answer = () => emptyDrawing();
    expect(await edit(source)).toEqual({ status: 'emptied' });
  });

  it('reports deletion of the last recorded stroke without returning replacement bytes', async () => {
    const { toInkml } = await import('../src/draw/inkml');
    const ink = toInkml({ ...emptyDrawing(), shapes: [{ id: 's', kind: 'free', points: [[0, 0], [1, 2]], time: [0, 280] }] });
    expect(await edit(ink)).toEqual({ status: 'unchanged' });
    answer = () => emptyDrawing();
    expect(await edit(ink)).toEqual({ status: 'emptied' });
  });

  it('rejects unknown SVG metadata, foreign geometry and unsupported ink before editing', async () => {
    for (const source of [toSvg(sketch()).replace('</svg>', '<metadata>keep me</metadata></svg>'),
      '<svg xmlns="http://www.w3.org/2000/svg"><defs/></svg>', '<broken/>',
      '<ink xmlns="http://www.w3.org/2003/InkML"><traceGroup><annotation>keep</annotation></traceGroup></ink>']) {
      await expect(edit(source)).rejects.toThrow();
    }
    expect(opened).toHaveLength(0);
  });

});

describe('DRAW-039 existing drawing content', () => {
  it('distinguishes empty, present (including invisible geometry), invalid XML and an unsupported profile', async () => {
    const { drawingContent } = await import('../src/draw/embed-api');
    const ns = 'xmlns="http://www.w3.org/2003/InkML"';
    expect(drawingContent('<ink '+ns+'/>')).toBe('empty');
    expect(drawingContent('<ink '+ns+'><annotation>still here</annotation></ink>')).toBe('empty');
    expect(drawingContent('<ink '+ns+'><trace>0 0</trace></ink>')).toBe('present');
    expect(drawingContent('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"/>')).toBe('empty');
    expect(drawingContent('<svg xmlns="http://www.w3.org/2000/svg"><title>Keep this title</title></svg>')).toBe('empty');
    expect(drawingContent('<svg xmlns="http://www.w3.org/2000/svg"><rect width="0" height="0" opacity="0"/></svg>')).toBe('present');
    const scene=emptyDrawing();
    expect(drawingContent(toSvg(scene))).toBe('empty');
    scene.shapes.push({id:'invisible',kind:'rect',x:0,y:0,w:0,h:0,opacity:0});
    expect(drawingContent(toSvg(scene))).toBe('present');
    expect(drawingContent('<svg xmlns="http://www.w3.org/2000/svg"><defs/></svg>')).toBe('unsupported');
    expect(drawingContent('<ink '+ns+'><traceGroup/></ink>')).toBe('unsupported');
    expect(drawingContent('<not-ink/>')).toBe('unsupported');
    expect(drawingContent('<ink')).toBe('invalid');
    expect(drawingContent('')).toBe('invalid');
  });
});
