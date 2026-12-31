import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import ReactMarkdown, { defaultUrlTransform, type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';

export interface TweetMarkdownProps {
  content: string;
  urls?: string[];
  onOpenUrl?: (url: string) => void;
  onPreviewImage?: (imgUrl: string) => void;
  renderVideo?: (videoUrl: string, posterUrl?: string) => React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
}

interface TweetMarkdownContextValue {
  urls?: string[];
  onOpenUrl?: (url: string) => void;
  onPreviewImage?: (imgUrl: string) => void;
  renderVideo?: (videoUrl: string, posterUrl?: string) => React.ReactNode;
}

const TweetMarkdownContext = createContext<TweetMarkdownContextValue>({});

const SECTION_HEADING_REGEX = /^[一二三四五六七八九十]+[、.．]\s*.+$/;
const SECTION_HEADING_MAX_LENGTH = 40;
const SUMMARY_CARD_KEYWORD_REGEX = /(?:核心摘要|提要|Executive Summary)/;
const SAFE_MEDIA_URL_REGEX = /^(?:https?|xtract-media):\/\//;
const POSTER_TITLE_REGEX = /^poster=((?:https?|xtract-media):\/\/[^\s"]+)$/;
const FENCE_OPEN_REGEX = /^\s*(`{3,}|~{3,})/;
const SUMMARY_HEADER_LINE_REGEX = /^>\s*\*{0,2}(?:核心摘要|提要|Executive Summary)[^\n]*$/;

interface MdastNode {
  type: string;
  value?: string;
  children?: MdastNode[];
}

/**
 * 将普通段落/引用内的单回车软换行转换为 <br />，保留 X 短推文的分行排版习惯；
 * 不触碰代码块（code）与行内代码（inlineCode）。
 */
function remarkSoftBreaks() {
  const transformNode = (node: MdastNode): void => {
    if (!Array.isArray(node.children)) return;
    if (node.type === 'code' || node.type === 'inlineCode') return;

    const nextChildren: MdastNode[] = [];
    for (const child of node.children) {
      if (child.type === 'text' && typeof child.value === 'string' && child.value.includes('\n')) {
        const segments = child.value.split('\n');
        segments.forEach((seg, idx) => {
          if (seg.length > 0) {
            nextChildren.push({ type: 'text', value: seg });
          }
          if (idx < segments.length - 1) {
            nextChildren.push({ type: 'break' });
          }
        });
      } else {
        transformNode(child);
        nextChildren.push(child);
      }
    }
    node.children = nextChildren;
  };

  return (tree: MdastNode) => {
    transformNode(tree);
  };
}

const REMARK_PLUGINS = [remarkGfm, remarkSoftBreaks];

/**
 * 在安全白名单基础上放行 Electron 受控本地媒体协议 `xtract-media://`，
 * 继续拦截 javascript:/data:/vbscript: 等危险协议。
 */
function tweetUrlTransform(url: string): string {
  if (url.startsWith('xtract-media://')) {
    return url;
  }
  return defaultUrlTransform(url);
}

/**
 * 在非行内代码区域还原字面量 \r\n 与 \n
 */
function replaceEscapedNewlinesOutsideInlineCode(line: string): string {
  if (!line.includes('\\n') && !line.includes('\\r\\n')) return line;
  let result = '';
  let i = 0;

  while (i < line.length) {
    if (line[i] === '`') {
      let tickCount = 0;
      while (i + tickCount < line.length && line[i + tickCount] === '`') {
        tickCount++;
      }
      const delimiter = '`'.repeat(tickCount);
      const closeIdx = line.indexOf(delimiter, i + tickCount);
      if (closeIdx !== -1) {
        result += line.slice(i, closeIdx + tickCount);
        i = closeIdx + tickCount;
        continue;
      }
      result += delimiter;
      i += tickCount;
      continue;
    }

    if (line.startsWith('\\r\\n', i)) {
      result += '\n';
      i += 4;
      continue;
    }
    if (line.startsWith('\\n', i)) {
      result += '\n';
      i += 2;
      continue;
    }
    result += line[i];
    i++;
  }

  return result;
}

/**
 * 规整推文 Markdown 文本：
 * 1. 跳过围栏代码块与行内代码，安全还原字面量 \n / \r\n；
 * 2. 为 X Article 单段「核心摘要 / 提要」补齐引用空行，避免标题与正文粘连；
 * 3. 剥离末尾冗余的独立 t.co 媒体短链。
 */
function normalizeTweetMarkdown(rawText: string, urls?: string[]): string {
  const crlfFixed = rawText.replace(/\r\n/g, '\n');
  const rawLines = crlfFixed.split('\n');
  const processedLines: string[] = [];

  let activeFenceChar = '';
  let activeFenceLen = 0;

  for (const line of rawLines) {
    if (!activeFenceChar) {
      const openMatch = line.match(FENCE_OPEN_REGEX);
      if (openMatch) {
        const marker = openMatch[1];
        const char = marker[0];
        const rest = line.slice(openMatch[0].length);
        // CommonMark 规范：反引号围栏 info string 中不得包含反引号
        if (!(char === '`' && rest.includes('`'))) {
          activeFenceChar = char;
          activeFenceLen = marker.length;
          processedLines.push(line);
          continue;
        }
      }
      processedLines.push(replaceEscapedNewlinesOutsideInlineCode(line));
    } else {
      const closeMatch = line.match(FENCE_OPEN_REGEX);
      if (
        closeMatch &&
        closeMatch[1][0] === activeFenceChar &&
        closeMatch[1].length >= activeFenceLen &&
        line.slice(closeMatch[0].length).trim() === ''
      ) {
        activeFenceChar = '';
        activeFenceLen = 0;
      }
      processedLines.push(line);
    }
  }

  // 将 X Article `> **核心摘要 / 提要**:\n> 正文` 拆为独立标题段 + 正文段
  const separatedLines: string[] = [];
  const expandedLines = processedLines.join('\n').split('\n');
  for (let i = 0; i < expandedLines.length; i++) {
    const cur = expandedLines[i];
    separatedLines.push(cur);
    const next = expandedLines[i + 1];
    if (
      SUMMARY_HEADER_LINE_REGEX.test(cur.trim()) &&
      typeof next === 'string' &&
      next.trim().startsWith('>') &&
      next.trim() !== '>' &&
      !/^>\s*[-*+]\s+/.test(next.trim())
    ) {
      separatedLines.push('>');
    }
  }

  return separatedLines.join('\n').replace(/\s*https:\/\/t\.co\/[a-zA-Z0-9]+$/g, (match) => {
    const raw = match.trim();
    if (urls && urls.includes(raw)) return match;
    return '';
  });
}

/**
 * 智能解绑 t.co 短链：若推文元数据包含真实外链则自动映射
 */
function resolveTargetUrl(rawUrl: string, urls?: string[]): string {
  if (rawUrl.includes('https://t.co/') && urls && urls.length > 0) {
    const validUrls = urls.filter((u) => !u.includes('https://t.co/'));
    if (validUrls.length > 0) {
      return validUrls[0];
    }
  }
  return rawUrl;
}

/**
 * 将裸 URL 压缩为可读短域名标签
 */
function formatBareUrlLabel(targetUrl: string): string {
  try {
    const uObj = new URL(targetUrl);
    return (
      uObj.hostname.replace(/^www\./, '') +
      (uObj.pathname.length > 1 ? uObj.pathname.slice(0, 16) + '...' : '')
    );
  } catch {
    return targetUrl;
  }
}

/**
 * 递归提取 ReactNode 中的纯文本
 */
function extractPlainText(node: React.ReactNode): string {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractPlainText).join('');
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractPlainText(node.props.children);
  }
  return '';
}

function hasLineBreakChild(children: React.ReactNode): boolean {
  return React.Children.toArray(children).some(
    (child) => React.isValidElement(child) && child.type === 'br'
  );
}

/**
 * 从 react-markdown 生成的段落 children 中识别 Xtract 视频标记：
 * 🎬 [视频](https://... "poster=https://...") 或 🎬 [本地视频](xtract-media://...)
 */
function extractVideoMarker(
  children: React.ReactNode
): { videoUrl: string; posterUrl?: string } | null {
  const parts = React.Children.toArray(children).filter((child) => {
    if (typeof child === 'string') return child.trim().length > 0;
    return true;
  });

  if (parts.length !== 2) return null;
  const [prefix, linkNode] = parts;
  if (typeof prefix !== 'string' || prefix.trim() !== '🎬') {
    return null;
  }

  if (!React.isValidElement<{ href?: string; title?: string; children?: React.ReactNode }>(linkNode)) {
    return null;
  }
  const label = extractPlainText(linkNode.props.children).trim();
  const href = linkNode.props.href;
  if ((label !== '视频' && label !== '本地视频') || !href || !SAFE_MEDIA_URL_REGEX.test(href)) {
    return null;
  }

  const posterMatch = linkNode.props.title?.match(POSTER_TITLE_REGEX);
  return {
    videoUrl: href,
    posterUrl: posterMatch?.[1] || undefined,
  };
}

/**
 * 若段落内仅包含单个有效图片元素，返回该图片节点信息
 */
function extractSingleImageProps(
  children: React.ReactNode
): { src: string; alt: string } | null {
  const parts = React.Children.toArray(children).filter((child) => {
    if (typeof child === 'string') return child.trim().length > 0;
    return true;
  });
  if (parts.length !== 1) return null;
  const only = parts[0];
  if (!React.isValidElement<{ src?: string; alt?: string }>(only)) return null;
  if (typeof only.props.src === 'string' && only.props.src.length > 0 && only.type !== 'a') {
    return {
      src: only.props.src,
      alt: only.props.alt || '',
    };
  }
  return null;
}

/**
 * 围栏代码块展示组件（语言角标 + 一键复制 + 横向滚动 + timer 卸载清理）
 */
const MarkdownCodeBlock: React.FC<{ language: string; code: string }> = ({ language, code }) => {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const handleCopy = async () => {
    try {
      await navigator.clipboard?.writeText(code);
      setCopied(true);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setCopied(false), 1500);
    } catch {
      // 忽略剪贴板权限或非浏览器环境异常
    }
  };

  return (
    <div className="tweet-markdown-code-block">
      <div className="tweet-markdown-code-header">
        <span className="tweet-markdown-code-lang">{language || 'text'}</span>
        <button
          type="button"
          className={`tweet-markdown-code-copy${copied ? ' copied' : ''}`}
          onClick={(e) => {
            e.stopPropagation();
            void handleCopy();
          }}
        >
          {copied ? '已复制' : '复制'}
        </button>
      </div>
      <pre className="tweet-markdown-code-pre">
        <code>{code}</code>
      </pre>
    </div>
  );
};

const MarkdownParagraph: React.FC<{ children?: React.ReactNode }> = ({ children }) => {
  const { onPreviewImage, renderVideo } = useContext(TweetMarkdownContext);

  // 1. 视频标记：🎬 [视频](url "poster=...")
  const videoMarker = extractVideoMarker(children);
  if (videoMarker && renderVideo) {
    return (
      <div style={{ margin: '14px 0' }}>
        {renderVideo(videoMarker.videoUrl, videoMarker.posterUrl)}
      </div>
    );
  }

  // 2. 独占一行的 Markdown 图片 -> 居中圆角卡片
  const singleImage = extractSingleImageProps(children);
  if (singleImage) {
    const { src, alt } = singleImage;
    return (
      <div className="tweet-markdown-image-card">
        <img
          src={src}
          alt={alt || '配图'}
          loading="lazy"
          onClick={(e) => {
            e.stopPropagation();
            if (onPreviewImage) onPreviewImage(src);
          }}
          title={alt || '点击全屏高清预览图片'}
        />
        {alt && alt !== '封面图' && alt !== '配图' && (
          <span className="tweet-markdown-image-caption">{alt}</span>
        )}
      </div>
    );
  }

  // 3. 简洁单行中文章节标题（如 "一、趋势低吸：顺着大势找机会"），避免误伤长正文段落
  const plainText = extractPlainText(children).trim();
  if (
    plainText.length <= SECTION_HEADING_MAX_LENGTH &&
    !plainText.includes('\n') &&
    !hasLineBreakChild(children) &&
    SECTION_HEADING_REGEX.test(plainText)
  ) {
    return (
      <div
        style={{
          fontSize: '17px',
          fontWeight: 700,
          color: 'var(--ink)',
          margin: '22px 0 10px 0',
          lineHeight: '1.4',
        }}
      >
        {children}
      </div>
    );
  }

  return (
    <p
      style={{
        margin: '0 0 12px 0',
        lineHeight: '1.8',
        color: 'var(--ink)',
        fontSize: '15.5px',
      }}
    >
      {children}
    </p>
  );
};

const MarkdownBlockquote: React.FC<{ children?: React.ReactNode }> = ({ children }) => {
  const blocks = React.Children.toArray(children).filter((child) => {
    if (typeof child === 'string') return child.trim().length > 0;
    return true;
  });
  const firstText = blocks.length > 0 ? extractPlainText(blocks[0]).trim() : '';

  if (SUMMARY_CARD_KEYWORD_REGEX.test(firstText)) {
    const [titleBlock, ...restBlocks] = blocks;
    const cleanTitle = extractPlainText(titleBlock)
      .split('\n')[0]
      .replace(/\*\*/g, '')
      .replace(/[:：]\s*$/, '')
      .trim();

    return (
      <div className="tweet-markdown-summary-card">
        <div className="tweet-markdown-summary-title">
          <span style={{ fontSize: '15px' }}>⚡</span>
          <span>{cleanTitle || '核心摘要 / 提要'}</span>
        </div>
        {restBlocks.length > 0 && <div className="tweet-markdown-summary-body">{restBlocks}</div>}
      </div>
    );
  }

  return <blockquote className="tweet-markdown-blockquote">{children}</blockquote>;
};

const MarkdownPre: React.FC<{ children?: React.ReactNode }> = ({ children }) => {
  const codeChild = React.Children.toArray(children).find((child) =>
    React.isValidElement<{ className?: string; children?: React.ReactNode }>(child)
  );
  if (React.isValidElement<{ className?: string; children?: React.ReactNode }>(codeChild)) {
    const classMatch = codeChild.props.className?.match(/language-([^\s]+)/);
    const language = classMatch?.[1] || '';
    const rawCode = extractPlainText(codeChild.props.children).replace(/\n$/, '');
    return <MarkdownCodeBlock language={language} code={rawCode} />;
  }
  return <MarkdownCodeBlock language="" code={extractPlainText(children).replace(/\n$/, '')} />;
};

const MarkdownLink: React.FC<{ href?: string; title?: string; children?: React.ReactNode }> = ({
  href,
  title,
  children,
}) => {
  const { urls, onOpenUrl } = useContext(TweetMarkdownContext);
  const rawHref = href || '';
  if (!rawHref) {
    return <span>{children}</span>;
  }

  const targetUrl = resolveTargetUrl(rawHref, urls);
  const rawLabel = extractPlainText(children);
  const isBareAutoLink = rawLabel === rawHref;
  const displayLabel = isBareAutoLink ? formatBareUrlLabel(targetUrl) : children;

  return (
    <a
      href={targetUrl}
      className="tweet-inline-link"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (onOpenUrl && targetUrl) onOpenUrl(targetUrl);
      }}
      style={{
        color: 'var(--accent, #0284c7)',
        textDecoration: 'none',
        borderBottom: '1px solid var(--accent, #0284c7)',
        cursor: 'pointer',
        fontWeight: 500,
        padding: '0 2px',
        borderRadius: '2px',
      }}
      title={title || `在系统默认浏览器中打开: ${targetUrl}`}
    >
      {displayLabel} ↗
    </a>
  );
};

const MarkdownImage: React.FC<{ src?: string; alt?: string }> = ({ src, alt }) => {
  const { onPreviewImage } = useContext(TweetMarkdownContext);
  const imgUrl = src || '';
  if (!imgUrl) return null;

  return (
    <span
      style={{
        margin: '6px 0',
        borderRadius: '8px',
        overflow: 'hidden',
        border: '1px solid var(--line)',
        background: 'var(--paper-sunken)',
        display: 'inline-block',
        maxWidth: '100%',
        verticalAlign: 'middle',
      }}
    >
      <img
        src={imgUrl}
        alt={alt || ''}
        loading="lazy"
        style={{
          maxWidth: '100%',
          maxHeight: '480px',
          display: 'block',
          margin: '0 auto',
          objectFit: 'contain',
          cursor: 'zoom-in',
          borderRadius: '6px',
        }}
        onClick={(e) => {
          e.stopPropagation();
          if (onPreviewImage) onPreviewImage(imgUrl);
        }}
        title={alt || '点击全屏高清预览图片'}
      />
    </span>
  );
};

/**
 * 模块级静态组件映射表：保证跨渲染引用永恒稳定，避免父组件状态变更导致
 * 内嵌视频播放器中断、代码块复制态重置或宽表滚动位置回弹。
 */
const MARKDOWN_COMPONENTS: Components = {
  h1: ({ children }) => (
    <h1
      style={{
        fontSize: '22px',
        fontWeight: 700,
        color: 'var(--ink)',
        margin: '18px 0 12px 0',
        lineHeight: '1.4',
        letterSpacing: '-0.02em',
        paddingBottom: '8px',
        borderBottom: '1px solid var(--line)',
      }}
    >
      {children}
    </h1>
  ),
  h2: ({ children }) => (
    <h2
      style={{
        fontSize: '18.5px',
        fontWeight: 600,
        color: 'var(--ink)',
        margin: '20px 0 10px 0',
        lineHeight: '1.45',
        letterSpacing: '-0.01em',
      }}
    >
      {children}
    </h2>
  ),
  h3: ({ children }) => (
    <h3
      style={{
        fontSize: '16.5px',
        fontWeight: 600,
        color: 'var(--ink)',
        margin: '16px 0 8px 0',
        lineHeight: '1.5',
      }}
    >
      {children}
    </h3>
  ),
  h4: ({ children }) => (
    <h4
      style={{
        fontSize: '15px',
        fontWeight: 600,
        color: 'var(--ink-soft)',
        margin: '14px 0 6px 0',
      }}
    >
      {children}
    </h4>
  ),
  h5: ({ children }) => (
    <h5
      style={{
        fontSize: '14px',
        fontWeight: 600,
        color: 'var(--ink-soft)',
        margin: '12px 0 6px 0',
      }}
    >
      {children}
    </h5>
  ),
  h6: ({ children }) => (
    <h6
      style={{
        fontSize: '13px',
        fontWeight: 600,
        color: 'var(--ink-faint)',
        margin: '10px 0 4px 0',
        letterSpacing: '0.02em',
      }}
    >
      {children}
    </h6>
  ),
  hr: () => (
    <hr
      style={{
        border: 'none',
        borderTop: '1px solid var(--line)',
        margin: '24px 0',
      }}
    />
  ),
  p: MarkdownParagraph,
  blockquote: MarkdownBlockquote,
  pre: MarkdownPre,
  code: ({ className: codeClassName, children }) => (
    <code className={`tweet-markdown-inline-code${codeClassName ? ` ${codeClassName}` : ''}`}>
      {children}
    </code>
  ),
  table: ({ children }) => (
    <div
      className="tweet-markdown-table-wrapper"
      role="region"
      aria-label="Markdown 表格"
      tabIndex={0}
    >
      <table className="tweet-markdown-table">{children}</table>
    </div>
  ),
  th: ({ children, style: cellStyle }) => (
    <th scope="col" style={cellStyle}>
      {children}
    </th>
  ),
  td: ({ children, style: cellStyle }) => <td style={cellStyle}>{children}</td>,
  ul: ({ children, className: listClassName }) => (
    <ul className={`tweet-markdown-list${listClassName ? ` ${listClassName}` : ''}`}>
      {children}
    </ul>
  ),
  ol: ({ children, className: listClassName }) => (
    <ol className={`tweet-markdown-list${listClassName ? ` ${listClassName}` : ''}`}>
      {children}
    </ol>
  ),
  li: ({ children, className: itemClassName }) => <li className={itemClassName}>{children}</li>,
  input: ({ type, checked, disabled }) => {
    if (type === 'checkbox') {
      return <input type="checkbox" checked={Boolean(checked)} disabled={disabled ?? true} readOnly />;
    }
    return null;
  },
  a: MarkdownLink,
  img: MarkdownImage,
  strong: ({ children }) => (
    <strong style={{ fontWeight: 700, color: 'var(--ink)' }}>{children}</strong>
  ),
  em: ({ children }) => (
    <em style={{ fontStyle: 'italic', color: 'var(--ink)' }}>{children}</em>
  ),
  del: ({ children }) => (
    <del style={{ textDecoration: 'line-through', color: 'var(--ink-faint)' }}>{children}</del>
  ),
};

/**
 * 专为 Xtract 情报工作台打造的推文 & X Article 专栏 Markdown 渲染器
 * 基于 react-markdown + remark-gfm 完整支持 CommonMark + GFM 规范，并保留全部专属增强。
 */
export const TweetMarkdown: React.FC<TweetMarkdownProps> = ({
  content,
  urls,
  onOpenUrl,
  onPreviewImage,
  renderVideo,
  className,
  style,
}) => {
  if (!content) return null;

  const normalizedContent = normalizeTweetMarkdown(content, urls);

  return (
    <TweetMarkdownContext.Provider value={{ urls, onOpenUrl, onPreviewImage, renderVideo }}>
      <div
        className={`tweet-markdown-container ${className || ''}`}
        style={{
          lineHeight: '1.8',
          color: 'var(--ink)',
          fontSize: '15.5px',
          wordBreak: 'break-word',
          ...style,
        }}
      >
        <ReactMarkdown
          remarkPlugins={REMARK_PLUGINS}
          urlTransform={tweetUrlTransform}
          skipHtml
          components={MARKDOWN_COMPONENTS}
        >
          {normalizedContent}
        </ReactMarkdown>
      </div>
    </TweetMarkdownContext.Provider>
  );
};
