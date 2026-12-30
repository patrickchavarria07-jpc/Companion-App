import { createContext, isValidElement, memo, useContext, useEffect, useMemo, type ComponentProps } from 'react';
import ReactMarkdown, { type Components, type ExtraProps } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';
import type { WebSource } from '../shared/protocol';
import { normalizeDiagramFences, parseTriangleDiagram, triangleLanguage } from '../shared/diagrams';
import { drawingError, drawingLanguage, parseDrawing } from '../shared/drawing';
import { recoverDrawing } from './diagram-recovery';
import { DiagramBoundary } from './components/DiagramBoundary';
import { plotFromPointGeometry, requestedVisual, solvedTriangle } from './components/diagram-request-recovery';
import { requestedCircleAxes } from '../shared/coordinate-circle';
import { Drawing } from './components/Drawing';
import { prepareAsymptotePlot } from './components/plot-compatibility';
import { coordinateCircleFromRequest } from './components/coordinate-circle-request';
import { circleAnswerWarning } from './components/coordinate-circle-consistency';
import { flowchartConsistency } from './components/flowchart-consistency';
import { geometryConsistency, triangleConsistency } from './components/geometry-consistency';
import { TriangleDiagram } from './components/TriangleDiagram';
import { CodeBlock } from './components/CodeBlock';

/** Only absolute web and mail links become clickable; the main process opens them in the system browser. */
const isExternal = (href: unknown): href is string => typeof href === 'string' && /^(https?:\/\/|mailto:)/i.test(href);

const StreamSource = createContext<string | undefined>(undefined);
const DiagramSource = createContext('');
const DiagramsEnabled = createContext(true);
const PlotRequest = createContext({ intercepts: false, asymptotes: false, drawingRequest: '' });

function InvalidDiagram({ content, language, children }: { content: string; language: string; children: React.ReactNode }) {
  const error = drawingError(content);
  useEffect(() => {
    if (import.meta.env.DEV) console.warn('Agila diagram validation:', error);
  }, [error]);
  return <div className="diagram-error" role="status"><p>Could not draw this diagram: {error}</p><details><summary>View diagram data</summary><CodeBlock text={content.replace(/\n$/, '')} language={language}>{children}</CodeBlock></details></div>;
}

function MarkdownPreContent({ children, node }: ComponentProps<'pre'> & ExtraProps) {
  const stream = useContext(StreamSource);
  const source = useContext(DiagramSource);
  const request = useContext(PlotRequest);
  const enabled = useContext(DiagramsEnabled);
  if (!enabled) return <pre>{children}</pre>;
  if (isValidElement<ComponentProps<'code'>>(children) && typeof children.props.children === 'string') {
    const content = children.props.children;
    const language = children.props.className?.match(/(?:^|\s)language-(\S+)/)?.[1];
    const genericDiagram = language === 'json' && requestedVisual(request.drawingRequest) && /^\s*\{[\s\S]*?"type"\s*:\s*"(?:geometry|triangle|rectangle|circle|coordinate-circle|polygon|plot|curve-plot|number-line|inequality-graph|flowchart|mind-map|state-machine|sequence-diagram|solid|polygon-reflection|line-chart|bar-chart|pie-chart|triangle-incircle|cylinder-section|inscribed-square|right-triangle-squares)"/i.test(content);
    if (stream !== undefined && (language === triangleLanguage || genericDiagram || (language && drawingLanguage.startsWith(language) && language.startsWith('agila')))) {
      const start = node?.position?.start.offset;
      const end = node?.position?.end.offset;
      if (start !== undefined && end !== undefined && !stream.slice(end).trim()) {
        const block = stream.slice(start, end);
        const opening = block.match(/^(?:`{3,}|~{3,})/)?.[0];
        const closing = block.match(/\n[ \t>]*(`{3,}|~{3,})[ \t]*$/)?.[1];
        if (!opening || !closing || closing[0] !== opening[0] || closing.length < opening.length) {
          return language === triangleLanguage ? <pre>{children}</pre> : <div className="diagram-pending" role="status">Drawing diagram…</div>;
        }
      }
    }
    if (language === triangleLanguage) {
      const diagram = parseTriangleDiagram(content);
      if (diagram) return <TriangleDiagram diagram={diagram} />;
    }
    if (language === drawingLanguage || genericDiagram) {
      const start = node?.position?.start.offset, end = node?.position?.end.offset;
      const block = start !== undefined && end !== undefined ? source.slice(start, end) : '';
      const opening = block.match(/^(?:`{3,}|~{3,})/)?.[0];
      const closing = block.match(/\n[ \t>]*(`{3,}|~{3,})[ \t]*$/)?.[1];
      const complete = !!opening && !!closing && closing[0] === opening[0] && closing.length >= opening.length;
      const recovery = genericDiagram ? { drawing: complete ? parseDrawing(content) : undefined, notices: [] as string[] } : complete ? recoverDrawing(content) : { drawing: parseDrawing(content), notices: [] };
      const parsed = recovery.drawing;
      const convertedPlot = parsed?.type === 'geometry' ? plotFromPointGeometry(parsed, request.drawingRequest) : undefined;
      const diagram = convertedPlot ?? (parsed && (coordinateCircleFromRequest(parsed, request.drawingRequest) ?? parsed));
      const missingCurve = parsed?.type === 'geometry' && !convertedPlot && !parsed.polygons?.length && !parsed.segments?.length && !parsed.circles?.length && /\b(?:plot|graph)\b/i.test(request.drawingRequest) && /\by\s*=/i.test(request.drawingRequest);
      const recoveryWarning = [...recovery.notices, convertedPlot && 'Curve reconstructed from your request; annotations checked numerically.', missingCurve && 'Only points were provided; the requested curve could not be reconstructed.'].filter(Boolean).join(' ');
      if (diagram) {
        if (diagram.type === 'coordinate-circle') {
          const axes = requestedCircleAxes(request.drawingRequest);
          const cardinal = /\bcardinal\b/i.test(request.drawingRequest);
          const noCardinal = /\b(?:no|without)\s+(?:(?:any|four)\s+)*cardinal\b|\b(?:do not|don't)\s+(?:show|mark|label|include)\b[^.!?;]{0,50}\bcardinal\b/i.test(request.drawingRequest);
          return <Drawing warning={recoveryWarning || undefined} diagram={{ ...diagram, showCardinalPoints: noCardinal ? false : diagram.showCardinalPoints || cardinal, showXAxisIntersections: axes.includes('x') || (!cardinal && diagram.showXAxisIntersections), showYAxisIntersections: axes.includes('y') || (!cardinal && diagram.showYAxisIntersections) }} />;
        }
        if (diagram.type === 'triangle') {
          const solved = solvedTriangle(diagram, request.drawingRequest);
          return <Drawing diagram={solved} warning={[recoveryWarning, triangleConsistency(solved, request.drawingRequest)].filter(Boolean).join(' ') || undefined} />;
        }
        if (diagram.type === 'flowchart') return <Drawing diagram={diagram} warning={[recoveryWarning, flowchartConsistency(diagram, request.drawingRequest)].filter(Boolean).join(' ') || undefined} />;
        if (diagram.type === 'triangle-incircle' && /\btriangle\b/i.test(request.drawingRequest) && /\bcircle\b/i.test(request.drawingRequest) && (!/\b(?:shade|shaded|shading|shades|fill|filled|color|colour)\b/i.test(request.drawingRequest) || /\b(?:no|without)\s+(?:any\s+)?(?:shade|shading|fill)\b|\b(?:do not|don't)\s+(?:shade|fill|color|colour)\b/i.test(request.drawingRequest))) return <Drawing diagram={{ ...diagram, shade: false }} warning={recoveryWarning || undefined} />;
        if (diagram.type === 'line-chart' && !diagram.yLabel && /\$\s*\d+(?:\.\d+)?\s*k\b/i.test(request.drawingRequest)) return <Drawing diagram={{ ...diagram, yLabel: '$K' }} warning={recoveryWarning || undefined} />;
        if (diagram.type === 'geometry') {
          const text = request.drawingRequest;
          const angles = /\b(?:interior|internal)\s+angles?\b/i.test(text) && /\b(?:show|display|label|mark|draw|include)\b/i.test(text) && !/\b(?:no|without|hide)\s+(?:the\s+)?(?:interior\s+|internal\s+)?angles?\b|\b(?:do not|don't)\s+(?:show|display|label|mark|include)\b[^.!?;]{0,35}\bangles?\b/i.test(text) && !/\b(?:quiz|exercise|unknown|missing)\b/i.test(text);
          return <Drawing diagram={diagram} showTriangleAngles={angles} warning={[recoveryWarning, geometryConsistency(diagram, text)].filter(Boolean).join(' ') || undefined} />;
        }
        if (diagram.type !== 'plot') return <Drawing diagram={diagram} warning={recoveryWarning || undefined} />;
        let plot = request.asymptotes ? prepareAsymptotePlot(diagram, /\bhorizontal\b/i.test(request.drawingRequest) && !/\b(?:no|without|omit|exclude|hide)\s+(?:any\s+|the\s+)?horizontal\s+asymptotes?\b/i.test(request.drawingRequest)) : diagram;
        // Window edges are not piecewise boundaries unless the user actually mentioned them.
        if (/\bpiecewise\b/i.test(request.drawingRequest) && plot.xRange && plot.curves) {
          const [min, max] = plot.xRange;
          const mentioned = (value: number) => new RegExp(`(^|[^\\d.])${String(value).replace('-', '\\-')}(?![\\d.])`).test(request.drawingRequest);
          plot = { ...plot, curves: plot.curves.map(curve => {
            if (!('expression' in curve)) return curve;
            return { ...curve, ...(curve.from === min && !mentioned(min) ? { fromClosed: undefined } : {}), ...(curve.to === max && !mentioned(max) ? { toClosed: undefined } : {}) };
          }) };
        }
        return <Drawing diagram={request.intercepts ? { ...plot, showIntercepts: true } : plot} estimatedAsymptotes={request.asymptotes} warning={recoveryWarning || undefined} />;
      }
      if (!genericDiagram) return <InvalidDiagram content={content} language={language!}>{children}</InvalidDiagram>;
    }
    // Markdown adds one presentation newline to code nodes. Remove only that one,
    // preserving indentation, blank lines, and other whitespace from the source.
    return <CodeBlock text={content.replace(/\n$/, '')} language={language}>{children}</CodeBlock>;
  }
  return <pre>{children}</pre>;
}

const components: Components = {
  pre: ({ node, children, ...props }) => <DiagramBoundary key={JSON.stringify(node)}><MarkdownPreContent node={node} {...props}>{children}</MarkdownPreContent></DiagramBoundary>,
  a: ({ href, title, children, className }) => isExternal(href)
    ? <a href={href} target="_blank" rel="noreferrer noopener" title={title || href} className={className}>{children}</a>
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
  data?: { hProperties: { className: string[] } };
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
        data: { hProperties: { className: ['citation'] } },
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
          data: { hProperties: { className: ['citation'] } },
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
export const Markdown = memo(function Markdown({ text, sources, streaming, interceptsRequested = false, asymptotesRequested = false, drawingRequest = '', diagramsEnabled = true }: { text: string; sources?: WebSource[]; streaming?: boolean; interceptsRequested?: boolean; asymptotesRequested?: boolean; drawingRequest?: string; diagramsEnabled?: boolean }) {
  const plugins = useMemo(() => {
    if (!sources?.length) return basePlugins;
    const linkCitations = () => (tree: MdNode) => walkAst(tree, sources);
    return [...basePlugins, linkCitations];
  }, [sources]);

  const normalized = normalizeDiagramFences(text);
  const circleWarning = streaming ? undefined : circleAnswerWarning(drawingRequest, normalized);
  return (
    <div className="markdown">
      <DiagramsEnabled.Provider value={diagramsEnabled}>
      <PlotRequest.Provider value={{ intercepts: interceptsRequested, asymptotes: asymptotesRequested, drawingRequest }}>
        <DiagramSource.Provider value={normalized}><StreamSource.Provider value={streaming ? normalized : undefined}>
          <ReactMarkdown remarkPlugins={plugins} rehypePlugins={mathPlugins} components={components}>{normalized}</ReactMarkdown>
        </StreamSource.Provider></DiagramSource.Provider>
      </PlotRequest.Provider>
      </DiagramsEnabled.Provider>
      {circleWarning && <p className="circle-answer-warning" role="status">{circleWarning}</p>}
    </div>
  );
});
