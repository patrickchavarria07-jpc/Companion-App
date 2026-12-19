import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { WebSource } from '../shared/protocol';
import { Markdown } from '../src/Markdown';

const render = (text: string, sources?: WebSource[]) => renderToStaticMarkup(<Markdown text={text} sources={sources} />);

describe('Markdown', () => {
  it('renders common Markdown and GitHub tables', () => {
    const html = render('# Findings\n\n**Bold** and `code`\n\n- one\n- two\n\n| A | B |\n|---|---|\n| 1 | 2 |');
    expect(html).toContain('<h1>Findings</h1>');
    expect(html).toContain('<strong>Bold</strong>');
    expect(html).toContain('<code>code</code>');
    expect(html).toContain('<li>one</li>');
    expect(html).toContain('<td>2</td>');
  });

  it('opens web links in a new window and neutralizes other links', () => {
    expect(render('[paper](https://example.com/p)')).toContain('<a href="https://example.com/p" target="_blank" rel="noreferrer noopener" title="https://example.com/p">paper</a>');
    expect(render('[local](notes.html)')).toBe('<div class="markdown"><p><span>local</span></p></div>');
    expect(render('[x](javascript:alert(1))')).not.toContain('<a');
  });

  it('shows raw HTML as text instead of rendering it', () => {
    const html = render('Hello <img src=x onerror=alert(1)> <script>alert(1)</script>');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<script');
    expect(html).toContain('&lt;img');
  });

  it('turns images into links so remote content is never loaded', () => {
    const html = render('![chart](https://example.com/chart.png)');
    expect(html).not.toContain('<img');
    expect(html).toContain('<a href="https://example.com/chart.png" target="_blank" rel="noreferrer noopener" title="https://example.com/chart.png">chart</a>');
  });

  it('turns numbered citations into source links without touching code or out-of-range indices', () => {
    const sources: WebSource[] = [
      { title: 'First Study', url: 'https://example.com/1' },
      { title: 'Second Study', url: 'https://example.com/2' },
    ];
    const html = render('Verified in trials [1] and [1, 2], not `arr[1]` or [9].', sources);
    expect(html).toContain('<a href="https://example.com/1" target="_blank" rel="noreferrer noopener" title="First Study (https://example.com/1)" class="citation">[1]</a>');
    expect(html).toContain('<a href="https://example.com/2" target="_blank" rel="noreferrer noopener" title="Second Study (https://example.com/2)" class="citation">[2]</a>');
    expect(html).toContain('<code>arr[1]</code>');
    expect(html).toContain('[9].');
  });

  it('renders the reported Pythagorean answer and inline variables as math', () => {
    const html = render('The formula: $$a^2 + b^2 = c^2$$\n\n- **$a$ and $b$** represent the legs.\n- **$c$** represents the hypotenuse.');
    expect(html.match(/class="katex"/g)).toHaveLength(4);
    expect(html).toContain('<math');
    expect(html).toContain('<msup>');
    expect(html).not.toContain('$');
    expect(html).not.toContain('<code');
  });

  it('renders multiline display math', () => {
    const html = render('$$\na^2 + b^2 = c^2\n$$');
    expect(html).toContain('class="katex-display"');
    expect(html).toContain('display="block"');
  });

  it('preserves literal dollar signs in code, escaped text, and unfinished math', () => {
    const html = render('`$a$`\n\n```text\n$$a^2$$\n```\n\nCosts \\$5 and \\$10. An unfinished $a^2');
    expect(html).toContain('<code>$a$</code>');
    expect(html).toContain('$$a^2$$');
    expect(html).toContain('Costs $5 and $10. An unfinished $a^2');
    expect(html).not.toContain('class="katex"');
  });

  it('keeps citations outside math clickable without linking indices inside equations', () => {
    const html = render('$a[1]^2$ follows [1].', [{ title: 'Study', url: 'https://example.com/1' }]);
    expect(html).toContain('class="katex"');
    expect(html.match(/<a href=/g)).toHaveLength(1);
    expect(html).toContain('>[1]</a>');
  });

  it('handles invalid TeX without crashing and rejects trusted TeX extensions', () => {
    expect(render('$\\notARealCommand{x}$')).toContain('notARealCommand');
    const html = render('$\\href{https://example.com}{click}$ $\\includegraphics{https://example.com/tracker.png}$');
    expect(html).not.toContain('<a ');
    expect(html).not.toContain('<img');
  });

  it('renders safe triangle blocks as accessible SVG next to equations and citations', () => {
    const block = '```agila-triangle\n{"a":"3 cm","b":"4 cm","c":"?","caption":"Find c."}\n```';
    const html = render('Question 1: Find the hypotenuse.\n\n' + block + '\n\nUse $a^2+b^2=c^2$ [1].', [{ title: 'Geometry', url: 'https://example.com' }]);
    expect(html).toContain('<figure class="triangle-diagram">');
    expect(html).toContain('role="img"');
    expect(html).toContain('vertical leg a: 3 cm; horizontal leg b: 4 cm; hypotenuse c: ?');
    expect(html).toContain('<figcaption>Find c.</figcaption>');
    expect(html).toContain('Schematic · not to scale');
    expect(html).toContain('>?</text>');
    expect(html).not.toContain('>5</text>');
    expect(html).not.toContain('<pre>');
    expect(html).toContain('class="katex"');
    expect(html).toContain('href="https://example.com"');
  });

  it('renders three independent quiz diagrams, including inside list items', () => {
    const html = render([1, 2, 3].map(num => `${num}. Find the missing side.\n\n   \`\`\`agila-triangle\n   {"a":"${num} cm","b":"4 cm","c":"?"}\n   \`\`\``).join('\n\n'));
    expect(html.match(/<figure /g)).toHaveLength(3);
    expect(html.match(/role="img"/g)).toHaveLength(3);
    expect(html.match(/>\?<\/text>/g)).toHaveLength(3);
  });

  it('keeps incomplete, invalid, unsupported and ordinary code blocks readable', () => {
    for (const source of ['{"a":', '{"a":"a"}', '{"a":"3","b":"4","c":"?","onload":"alert(1)"}']) {
      const html = render('```agila-triangle\n' + source + '\n```');
      expect(html).toContain('<pre><code class="language-agila-triangle">');
      expect(html).not.toContain('role="img"');
    }
    expect(render('```json\n{"a":"3","b":"4","c":"?"}\n```')).toContain('<pre><code class="language-json">');
    expect(render('`agila-triangle`')).toContain('<code>agila-triangle</code>');
  });

  it('never executes diagram labels or accepts raw SVG as a diagram', () => {
    const html = render('```agila-triangle\n{"a":"<script>","b":"4","c":"?"}\n```');
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('role="img"');
    expect(html).toContain('&lt;script&gt;');
    const raw = render('<svg onload="alert(1)"><path /></svg>');
    expect(raw).not.toContain('<svg');
    const escaped = render('```agila-triangle\n{"a":"a & b","b":"4","c":"?"}\n```');
    expect(escaped).toContain('a &amp; b');
  });

  it('recovers the reported stray-letter closing fence without swallowing the lesson', () => {
    const text = '```agila-triangle\n\n{"a":"a","b":"b","c":"c","caption":"The final step to find any missing side (c, a, or b) is always the square root."}\n\nي```\n\n**Yes, exactly!** You nailed it.\n\n1. **Choose your path**\n2. Use $a^2+b^2=c^2$.\n3. **Always take the square root**';
    const html = render(text);
    expect(html).toContain('<figure class="triangle-diagram">');
    expect(html).toContain('<figcaption>The final step to find any missing side');
    expect(html).toContain('<strong>Yes, exactly!</strong>');
    expect(html).toContain('<ol>');
    expect(html).toContain('class="katex"');
    expect(html).not.toContain('<pre>');
    expect(html).not.toContain('ي```');
  });

  it('does not repair a malformed closer after invalid diagram data', () => {
    const html = render('```agila-triangle\n{"a":"a"}\nي```\n\n**Following text**');
    expect(html).not.toContain('<figure');
    expect(html).toContain('<pre>');
    expect(html).not.toContain('<strong>Following text</strong>');
  });

});
