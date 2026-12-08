import { createContext, isValidElement, memo, useContext, useMemo, type ComponentProps } from 'react';
import ReactMarkdown, { type Components, type ExtraProps } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';
import type { WebSource } from '../shared/protocol';
import { normalizeDiagramFences, parseTriangleDiagram, triangleLanguage } from '../shared/diagrams';
import { drawingLanguage, parseDrawing } from '../shared/drawing';
import { Drawing } from './components/Drawing';
import { prepareAsymptotePlot } from './components/plot-compatibility';
import { coordinateCircleFromRequest } from './components/coordinate-circle-request';
import { TriangleDiagram } from './components/TriangleDiagram';
import { CodeBlock } from './components/CodeBlock';

/** Only absolute web and mail links become clickable; the main process opens them in the system browser. */
const isExternal = (href: unknown): href is string => typeof href === 'string' && /^(https?:\/\/|mailto:)/i.test(href);

const StreamSource = createContext<string | undefined>(undefined);
const PlotRequest = createContext({ intercepts: false, asymptotes: false, drawingRequest: '' });

function MarkdownPre({ children, node }: ComponentProps<'pre'> & ExtraProps) {
  const stream = useContext(StreamSource);
  const request = useContext(PlotRequest);
  if (isValidElement<ComponentProps<'code'>>(children) && typeof children.props.children === 'string') {
    const content = children.props.children;
    const language = children.props.className?.match(/(?:^|\s)language-(\S+)/)?.[1];
    if (stream !== undefined && (language === triangleLanguage || language === drawingLanguage)) {
      const start = node?.position?.start.offset;
      const end = node?.position?.end.offset;
      if (start !== undefined && end !== undefined && !stream.slice(end).trim()) {
        const block = stream.slice(start, end);
        const opening = block.match(/^(?:`{3,}|~{3,})/)?.[0];
        const closing = block.match(/\n[ \t>]*(`{3,}|~{3,})[ \t]*$/)?.[1];
        if (!opening || !closing || closing[0] !== opening[0] || closing.length < opening.length) {
          return <pre>{children}</pre>;
        }
      }
    }
    if (language === triangleLanguage) {
      const diagram = parseTriangleDiagram(content);
      if (diagram) return <TriangleDiagram diagram={diagram} />;
    }
    if (language === drawingLanguage) {
      const parsed = parseDrawing(content);
      const diagram = parsed && (coordinateCircleFromRequest(parsed, request.drawingRequest) ?? parsed);
      if (diagram) {
        if (diagram.type === 'coordinate-circle') {
          const text = request.drawingRequest;
          const asksIntersections = /\b(?:intersect(?:s|ions?|ing)?|intercepts?)\b/i.test(text);
          const asksAxis = (axis: string) => asksIntersections && new RegExp(`\\b${axis}[ -]?axis\\b`, 'i').test(text)
            && !new RegExp(`\\b(?:no|without|omit|exclude)\\s+(?:any\\s+)?(?:${axis}[ -]?axis\\s+)?(?:intersections?|intercepts?)`, 'i').test(text)
            && !/\b(?:do not|don't|never)\s+(?:show|mark|label|include|draw)\b[^.!?;]{0,70}\b(?:intersections?|intercepts?)\b/i.test(text);
          return <Drawing diagram={{ ...diagram, showXAxisIntersections: diagram.showXAxisIntersections || asksAxis('x'), showYAxisIntersections: diagram.showYAxisIntersections || asksAxis('y') }} />;
        }
        if (diagram.type !== 'plot') return <Drawing diagram={diagram} />;
        const plot = request.asymptotes ? prepareAsymptotePlot(diagram) : diagram;
        return <Drawing diagram={request.intercepts ? { ...plot, showIntercepts: true } : plot} estimatedAsymptotes={request.asymptotes} />;
      }
    }
    // Markdown adds one presentation newline to code nodes. Remove only that one,
    // preserving indentation, blank lines, and other whitespace from the source.
    return <CodeBlock text={content.replace(/\n$/, '')} language={language}>{children}</CodeBlock>;
  }
  return <pre>{children}</pre>;
}

const components: Components = {
  pre: MarkdownPre,
  a: ({ href, title, children }) => isExternal(href)
    ? <a href={href} target="_blank" rel="noreferrer noopener" title={title || href}>{children}</a>
    : <span>{children}</span>,
  // The CSP blocks remote images (and they could be used for tracking), so show them as links instead.
  img: ({ src, alt }) => isExternal(src)
    ? <a href={src} target="_blank" rel="noreferrer noopener" title={src}>{alt || 'Image link'}</a>
    : <span>{alt}</span>,
};

type MdNode = {
  type: string;
  value?: string;
  url?: string;
  title?: string;
  children?: MdNode[];
};

const skipTypes = new Set(['code', 'inlineCode', 'link', 'linkReference', 'definition', 'image', 'html']);

function expandCitations(text: string, sources: WebSource[]): MdNode[] | undefined {
  const pattern = /\[(\d{1,2}(?:\s*,\s*\d{1,2})*)\]/g;
  let match: RegExpExecArray | null;
  let cursor = 0;
  let changed = false;
  const nodes: MdNode[] = [];

  while ((match = pattern.exec(text)) !== null) {
    const parts = match[1].split(',').map(part => Number(part.trim()));
    if (parts.some(num => !Number.isInteger(num) || num < 1 || num > sources.length)) continue;
    changed = true;
    if (match.index > cursor) nodes.push({ type: 'text', value: text.slice(cursor, match.index) });
    if (parts.length === 1) {
      const source = sources[parts[0] - 1];
      nodes.push({
        type: 'link',
        url: source.url,
        title: source.title ? `${source.title} (${source.url})` : source.url,
        children: [{ type: 'text', value: `[${parts[0]}]` }],
      });
    } else {
      parts.forEach((num, idx) => {
        if (idx > 0) nodes.push({ type: 'text', value: ' ' });
        const source = sources[num - 1];
        nodes.push({
          type: 'link',
          url: source.url,
          title: source.title ? `${source.title} (${source.url})` : source.url,
          children: [{ type: 'text', value: `[${num}]` }],
        });
      });
    }
    cursor = match.index + match[0].length;
  }

  if (!changed) return undefined;
  if (cursor < text.length) nodes.push({ type: 'text', value: text.slice(cursor) });
  return nodes;
}

function walkAst(node: MdNode, sources: WebSource[]) {
  if (skipTypes.has(node.type) || !Array.isArray(node.children)) return;
  for (let index = 0; index < node.children.length; index++) {
    const child = node.children[index];
    if (child.type === 'text' && typeof child.value === 'string') {
      const replacement = expandCitations(child.value, sources);
      if (replacement) {
        node.children.splice(index, 1, ...replacement);
        index += replacement.length - 1;
      }
    } else {
      walkAst(child, sources);
    }
  }
}

const basePlugins = [remarkGfm, remarkMath];
// Keep model-supplied TeX untrusted: no HTML extensions, external links, or remote assets.
const mathPlugins = [[rehypeKatex, { trust: false, maxSize: 20, maxExpand: 1000 }]] satisfies NonNullable<ComponentProps<typeof ReactMarkdown>['rehypePlugins']>;

/** Renders model output as Markdown. Raw HTML is shown as text, never rendered. */
export const Markdown = memo(function Markdown({ text, sources, streaming, interceptsRequested = false, asymptotesRequested = false, drawingRequest = '' }: { text: string; sources?: WebSource[]; streaming?: boolean; interceptsRequested?: boolean; asymptotesRequested?: boolean; drawingRequest?: string }) {
  const plugins = useMemo(() => {
    if (!sources?.length) return basePlugins;
    const linkCitations = () => (tree: MdNode) => walkAst(tree, sources);
    return [...basePlugins, linkCitations];
  }, [sources]);

  const normalized = normalizeDiagramFences(text);
  return (
    <div className="markdown">
      <PlotRequest.Provider value={{ intercepts: interceptsRequested, asymptotes: asymptotesRequested, drawingRequest }}>
        <StreamSource.Provider value={streaming ? normalized : undefined}>
          <ReactMarkdown remarkPlugins={plugins} rehypePlugins={mathPlugins} components={components}>{normalized}</ReactMarkdown>
        </StreamSource.Provider>
      </PlotRequest.Provider>
    </div>
  );
});
