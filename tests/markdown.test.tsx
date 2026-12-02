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
    expect(html).toContain('<a href="https://example.com/1" target="_blank" rel="noreferrer noopener" title="First Study (https://example.com/1)">[1]</a>');
    expect(html).toContain('<a href="https://example.com/2" target="_blank" rel="noreferrer noopener" title="Second Study (https://example.com/2)">[2]</a>');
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

});
