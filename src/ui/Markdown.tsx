import { Fragment, type ReactNode } from 'react';

// A deliberately small Markdown renderer for AI summaries. It builds React
// elements only (no HTML injection), supporting headings, bullet/numbered
// lists, task checkboxes, bold, italics, inline code, and paragraphs.

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|\*[^*\s][^*]*\*|_[^_\s][^_]*_)/g;
  let last = 0;
  let index = 0;
  for (const match of text.matchAll(pattern)) {
    const start = match.index ?? 0;
    if (start > last) nodes.push(text.slice(last, start));
    const token = match[0];
    const key = `${keyPrefix}-${index++}`;
    if (token.startsWith('**') || token.startsWith('__')) nodes.push(<strong key={key}>{token.slice(2, -2)}</strong>);
    else if (token.startsWith('`')) nodes.push(<code key={key}>{token.slice(1, -1)}</code>);
    else nodes.push(<em key={key}>{token.slice(1, -1)}</em>);
    last = start + token.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

type Block =
  | { type: 'heading'; level: number; text: string }
  | { type: 'list'; ordered: boolean; items: { text: string; checked: boolean | null }[] }
  | { type: 'paragraph'; text: string };

export function parseMarkdown(source: string): Block[] {
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  const flush = () => { if (paragraph.length) { blocks.push({ type: 'paragraph', text: paragraph.join(' ') }); paragraph = []; } };
  for (const rawLine of source.replace(/\r\n?/g, '\n').split('\n')) {
    const line = rawLine.trimEnd();
    const heading = /^(#{1,4})\s+(.+)$/.exec(line.trim());
    const bullet = /^\s*[-*•]\s+(.*)$/.exec(line);
    const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (!line.trim()) { flush(); continue; }
    if (heading) { flush(); blocks.push({ type: 'heading', level: heading[1].length, text: heading[2].replace(/#+$/, '').trim() }); continue; }
    if (bullet || numbered) {
      flush();
      const ordered = Boolean(numbered);
      let text = (bullet ? bullet[1] : numbered![1]).trim();
      let checked: boolean | null = null;
      const task = /^\[( |x|X)\]\s*(.*)$/.exec(text);
      if (task) { checked = task[1].toLowerCase() === 'x'; text = task[2]; }
      const previous = blocks[blocks.length - 1];
      if (previous && previous.type === 'list' && previous.ordered === ordered) previous.items.push({ text, checked });
      else blocks.push({ type: 'list', ordered, items: [{ text, checked }] });
      continue;
    }
    paragraph.push(line.trim());
  }
  flush();
  return blocks;
}

export default function Markdown({ source, className }: { source: string; className?: string }) {
  const blocks = parseMarkdown(source);
  return <div className={className}>{blocks.map((block, index) => {
    const key = `b-${index}`;
    if (block.type === 'heading') {
      const level = Math.min(4, block.level + 1);
      const content = renderInline(block.text, key);
      return level === 2 ? <h3 key={key}>{content}</h3> : level === 3 ? <h4 key={key}>{content}</h4> : <h5 key={key}>{content}</h5>;
    }
    if (block.type === 'list') {
      const items = block.items.map((item, itemIndex) => <li key={`${key}-${itemIndex}`} className={item.checked === null ? undefined : 'task-item'}>{item.checked !== null && <span className={`task-box ${item.checked ? 'is-checked' : ''}`} aria-hidden="true">{item.checked ? '✓' : ''}</span>}{renderInline(item.text, `${key}-${itemIndex}`)}</li>);
      return block.ordered ? <ol key={key}>{items}</ol> : <ul key={key}>{items}</ul>;
    }
    return <p key={key}>{renderInline(block.text, key).map((node, nodeIndex) => <Fragment key={nodeIndex}>{node}</Fragment>)}</p>;
  })}</div>;
}
