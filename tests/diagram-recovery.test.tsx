import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Markdown } from '../src/Markdown';
import { recoverDrawing } from '../src/diagram-recovery';

const draw = (text: string, streaming = false) => renderToStaticMarkup(<Markdown text={text} streaming={streaming} />);
const fence = (text: string) => `\`\`\`agila-diagram\n${text}\n\`\`\``;

describe('diagram resilience', () => {
  it('repairs syntax only after a completed fence and visibly reports repair', () => {
    const source = '{"type":"geometry","points":[{"x":0,"y":1,"label":"A",}],}';
    const html = draw(fence(source));
    expect(html).toContain('<figure');
    expect(html).toContain('Diagram JSON was repaired');
    expect(draw('```agila-diagram\n' + source, true)).toContain('Drawing diagram');
    expect(draw('```agila-diagram\n' + source)).not.toContain('Diagram JSON was repaired');
    expect(draw('1. Triangle\n\n   ```agila-diagram\n   ' + source + '\n   ```')).toContain('Diagram JSON was repaired');
  });
  it('drops invalid optional paint with a notice while preserving coordinates', () => {
    const data = { type:'geometry', polygons:[{vertices:[[0,0],[4,0],[0,3]],fill:'lightblue',stroke:'url(https://example.com/a)'}] };
    const result = recoverDrawing(JSON.stringify(data));
    expect(result.drawing?.type).toBe('geometry');
    if (result.drawing?.type !== 'geometry') throw new Error('missing geometry');
    expect(result.drawing.polygons?.[0]).toEqual({vertices:[[0,0],[4,0],[0,3]]});
    const html = draw(fence(JSON.stringify(data)));
    expect(html).toContain('Unsupported diagram color');
    expect(html).not.toContain('https://example.com');
  });
  it('never repairs missing geometry or lets dangerous keys through', () => {
    for (const input of ['{"type":"geometry","points":[{"x":0,"y":', '{"type":"geometry","points":[{"x":0,}]}', '{"type":"geometry","points":[{"x":0,"y":1,"onload":"x",}],}']) expect(recoverDrawing(input).drawing).toBeUndefined();
  });
  it('does not guess the type of ambiguous, unsafe or incomplete data', () => {
    for (const input of [
      '{"points":[[0,0],[4,0],[0,3]]}',
      '{"type":"unknown","segments":[{"from":[0,0],"to":[4,0]}]}',
      '{"segments":[{"from":[0,0],"to":[4,0],"onload":"x"}]}',
      '{"segments":[{"from":[0,0],"to":[4,0]}],"href":"x"}',
      '{"polygons":[{"vertices":[[0,0],[4,0],[0,3]]}]',
    ]) expect(recoverDrawing(input).drawing).toBeUndefined();
    const source = '{"segments":[{"from":[0,0],"to":[4,0]}]}';
    expect(draw('```agila-diagram\n' + source, true)).toContain('Drawing diagram');
    expect(draw(fence(source))).toContain('Diagram type was inferred from its geometry fields.');
  });
});

it('retains valid polygon paint and handles unsupported fill independently of stroke', () => {
  const result = recoverDrawing(JSON.stringify({ type:'geometry', polygons:[{ vertices:[[0,0],[2,0],[0,2]], fill:'lightblue', stroke:'#123456' }] }));
  if (result.drawing?.type !== 'geometry') throw new Error('missing geometry');
  expect(result.drawing.polygons?.[0].stroke).toBe('#123456');
  expect(result.drawing.polygons?.[0].fill).toBeUndefined();
  expect(result.notices).toHaveLength(1);
});
