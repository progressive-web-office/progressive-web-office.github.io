import {describe, expect, it} from 'vitest';
import {prepareInkReplay} from '../src/draw/ink-replay';
import {toSvg} from '../src/draw/svg';
import {emptyDrawing} from '../src/draw/model';

const doc = (traces: string) => '<ink xmlns="http://www.w3.org/2003/InkML"><definitions>' +
  '<timestamp xml:id="session"/><timestamp xml:id="other"/><traceFormat xml:id="format"><channel name="X"/><channel name="Y"/><channel name="T" units="ms"/></traceFormat>' +
  '<context xml:id="c" traceFormatRef="#format" timestampRef="#session"/><context xml:id="next" traceFormatRef="#format" timestampRef="#other"/>' +
  '</definitions>' + traces + '</ink>';
const trace = (context:string, offset:number, points:string) => '<trace contextRef="#' + context + '" timeOffset="' + offset + '">' + points + '</trace>';
const first = trace('c', 0, '10 10 0, 20 20 75, 30 30 450');

describe('DRAW-036 recorded samples in a reopened sketch', () => {
  it('retains the first slow stroke and the measured pause before the second', async () => {
    const replay = await prepareInkReplay(doc(first + trace('c', 1200, '35 35 0, 40 40 10')));
    expect(replay?.timing).toBe('recorded');
    expect(replay?.strokes.map(s=>s.timesMs)).toEqual([[0,75,450],[1200,1210]]);
    expect(replay?.durationMs).toBe(1210);
    expect(replay?.strokes[0]?.points).toHaveLength(3);
  });
  it('joins independent sessions without claiming a measured gap', async () => {
    const replay = await prepareInkReplay(doc(first + trace('next', 0, '35 35 0, 40 40 10')));
    expect(replay?.timing).toBe('stroke-local');
    expect(replay?.strokes[1]?.timesMs).toEqual([450,460]);
  });
  it('retains per-stroke times for older ink and returns no recording for XY, incomplete or ambiguous timing', async () => {
    const source = '<ink xmlns="http://www.w3.org/2003/InkML"><traceFormat><channel name="X"/><channel name="Y"/><channel name="T" units="ms"/></traceFormat><trace>0 0 0,5 9 25</trace></ink>';
    expect((await prepareInkReplay(source))?.durationMs).toBe(25);
    for(const bad of [source.replace('units="ms"','units="unknown"'),source.replace('5 9 25','5 9 ?'),source.replace('5 9 25','5 9 -1'),source.replace('name="T"','name="F"'),doc(trace('unknown', 0, '0 0 0,1 1 1'))])
      expect(await prepareInkReplay(bad)).toBeNull();
  });
  it('replays the ink layer of a mixed diagram without altering its objects or accepting an externally changed picture', async () => {
    const diagram = emptyDrawing();
    diagram.shapes.push({id:'s',kind:'free',points:[[10,10],[22,14]],time:[0,80],pressure:[0.2,0.8]},
      {id:'box',kind:'rect',x:10,y:15,w:100,h:50,stroke:'#137abc'});
    const svg = toSvg(diagram);
    const replay = await prepareInkReplay(svg);
    expect(replay?.strokes).toHaveLength(1);
    expect(replay?.strokes[0]?.pressure).toEqual([0.2,0.8]);
    expect(replay?.durationMs).toBe(80);
    expect(svg).toContain('id="pwo-drawing"');
    expect(await prepareInkReplay(svg.replace('</svg>','<circle r="5"/></svg>'))).toBeNull();
  });
});
