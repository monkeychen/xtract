import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TweetMarkdown } from '../src/renderer/src/components/TweetMarkdown.js';

function renderHtml(props: React.ComponentProps<typeof TweetMarkdown>): string {
  return renderToStaticMarkup(React.createElement(TweetMarkdown, props));
}

describe('TweetMarkdown Unit Tests', () => {
  it('should render H1–H6 headings, dividers (---/***/___), and concise Chinese section headers without misclassifying long paragraphs', () => {
    const longChineseParagraph =
      '一、这是一段超过四十个字符的普通长正文段落，用来验证中文节次标题正则不会把整段长正文误判为加粗放大的一级小节标题。';
    const rawText = [
      '# 一级标题',
      '## 二级标题',
      '### 三级标题',
      '#### 四级标题',
      '##### 五级标题',
      '###### 六级标题',
      '',
      '---',
      '***',
      '___',
      '',
      '一、趋势低吸：顺着大势找机会',
      '',
      longChineseParagraph,
    ].join('\n');

    const html = renderHtml({ content: rawText });
    expect(html).toContain('tweet-markdown-container');
    expect(html).toContain('<h1');
    expect(html).toContain('<h2');
    expect(html).toContain('<h3');
    expect(html).toContain('<h4');
    expect(html).toContain('<h5');
    expect(html).toContain('<h6');
    expect((html.match(/<hr/g) || []).length).toBe(3);
    expect(html).toMatch(/<div[^>]*font-weight:700[^>]*>一、趋势低吸：顺着大势找机会<\/div>/);
    expect(html).toMatch(new RegExp(`<p[^>]*>${longChineseParagraph}</p>`));
  });

  it('should parse GFM pipe tables with semantic markup, alignments, and inline markdown', () => {
    const rawText = [
      '| 左对齐 | 居中状态 | 右对齐数值 | 说明 |',
      '| :--- | :---: | ---: | --- |',
      '| **SOP** | `已归档` | 133743 | 参考 [官网](https://xtract.ai) |',
      '| 空列测试 |  | 42 | 含 \\| 转义与 `a \\| b` |',
      '| 少一列 | 中间 |',
      '| 多一列 | 二 | 三 | 四 | 多余丢弃 |',
    ].join('\n');

    const html = renderHtml({ content: rawText });
    expect(html).toContain('class="tweet-markdown-table-wrapper"');
    expect(html).toContain('role="region"');
    expect(html).toContain('tabindex="0"');
    expect(html).toContain('class="tweet-markdown-table"');
    expect(html).toContain('<thead');
    expect(html).toContain('<th scope="col"');
    expect(html).toContain('text-align:left');
    expect(html).toContain('text-align:center');
    expect(html).toContain('text-align:right');
    expect(html).toContain('<strong');
    expect(html).toContain('>SOP</strong>');
    expect(html).toContain('>已归档</code>');
    expect(html).toContain('href="https://xtract.ai"');
    expect(html).toContain('含 | 转义');
    expect(html).toContain('a | b');
    expect(html).not.toContain('| :--- |');
    expect(html).not.toContain('多余丢弃');
  });

  it('should support headerless-border tables, header-only tables, and not misparse plain pipe text', () => {
    const rawText = [
      'col1 | col2',
      '--- | ---',
      'val1 | val2',
      '',
      '| 仅表头A | 仅表头B |',
      '| --- | --- |',
      '',
      '这是普通句子 | 没有分隔行，不应该是表格',
    ].join('\n');

    const html = renderHtml({ content: rawText });
    expect((html.match(/<table/g) || []).length).toBe(2);
    expect(html).toContain('val1');
    expect(html).toContain('仅表头A');
    expect(html).toContain('这是普通句子 | 没有分隔行，不应该是表格');
  });

  it('should render fenced code blocks (``` and ~~~) with language label, copy button, untouched inner markdown, and preserved literal \\n escapes', () => {
    const rawText = [
      '```js',
      'const msg = "hello\\nworld";',
      'const crlf = "a\\r\\nb";',
      '```',
      '',
      '~~~markdown',
      '# 这里不是标题',
      '1. 这里不是列表',
      '| 这里 | 不是表格 |',
      '~~~',
      '',
      '行内转义代码 `foo\\nbar` 也应原样保留。',
    ].join('\n');

    const html = renderHtml({ content: rawText });
    expect((html.match(/class="tweet-markdown-code-block"/g) || []).length).toBe(2);
    expect((html.match(/class="tweet-markdown-code-copy"/g) || []).length).toBe(2);
    expect(html).toContain('>js<');
    expect(html).toContain('>markdown<');
    expect(html).toContain('const msg = &quot;hello\\nworld&quot;;');
    expect(html).toContain('const crlf = &quot;a\\r\\nb&quot;;');
    expect(html).toContain('>foo\\nbar</code>');
    expect(html).toContain('# 这里不是标题');
    expect(html).toContain('1. 这里不是列表');
    expect(html).toContain('| 这里 | 不是表格 |');
    expect(html).not.toContain('<h1');
    expect(html).not.toContain('<ol');
    expect(html).not.toContain('<table');
  });

  it('should preserve nested lists and render GFM task list checkboxes', () => {
    const rawText = [
      '- 定价策略',
      '  - 冷启动体验价：¥99',
      '  - 正式标准价：¥999',
      '    1. 首期早鸟',
      '    2. 正式售价',
      '',
      '- [x] 已完成对标筛选',
      '- [ ] 待打磨首条中长视频',
    ].join('\n');

    const html = renderHtml({ content: rawText });
    expect(html).toMatch(/<ul[^>]*>[\s\S]*<ul[^>]*>[\s\S]*冷启动体验价/);
    expect(html).toMatch(/<ol[^>]*>[\s\S]*首期早鸟/);
    expect((html.match(/type="checkbox"/g) || []).length).toBe(2);
    expect(html).toContain('checked=""');
    expect(html).toContain('disabled=""');
    expect(html).toContain('task-list-item');
  });

  it('should support full inline markdown formatting, links, bare URLs, t.co resolution, and XSS blocking', () => {
    const rawText = [
      '支持 **粗体**、__也是粗体__、*斜体*、_也是斜体_、~~删除线~~、`行内代码`、***粗斜体***',
      '',
      '欢迎访问 [官网](https://xtract.ai) 或 https://google.com 或 https://t.co/abcXYZ',
      '',
      '[危险链接](javascript:alert(1))',
      '',
      '<script>alert("xss")</script>',
      '<img src=x onerror="alert(1)">',
    ].join('\n');

    const html = renderHtml({
      content: rawText,
      urls: ['https://t.co/abcXYZ', 'https://deepmind.google/technologies/gemini/'],
    });
    expect(html).toContain('>粗体</strong>');
    expect(html).toContain('>也是粗体</strong>');
    expect(html).toContain('>斜体</em>');
    expect(html).toContain('>也是斜体</em>');
    expect(html).toContain('>删除线</del>');
    expect(html).toContain('>行内代码</code>');
    expect(html).toContain('href="https://xtract.ai"');
    expect(html).toContain('href="https://google.com"');
    expect(html).toContain('href="https://deepmind.google/technologies/gemini/"');
    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('<script');
    expect(html).not.toContain('onerror=');
  });

  it('should parse X Article executive summary cards for both list body and plain paragraph body without duplication', () => {
    const listSummary = `> **核心摘要 / 提要**:\n> - 低吸核心是找趋势关键位置。\n> - 趋势低吸看日K能否延续。`;
    const listHtml = renderHtml({ content: listSummary });
    expect(listHtml).toContain('tweet-markdown-summary-card');
    expect(listHtml).toContain('核心摘要 / 提要');
    expect(listHtml).toContain('低吸核心是找趋势关键位置。');

    const plainSummary = `> **核心摘要 / 提要**:\n> 这是一段真实的摘要正文。\n> 第二句摘要说明。`;
    const plainHtml = renderHtml({ content: plainSummary });
    expect(plainHtml).toContain('tweet-markdown-summary-card');
    expect((plainHtml.match(/这是一段真实的摘要正文。/g) || []).length).toBe(1);
    const titleMatch = plainHtml.match(/<div class="tweet-markdown-summary-title">([\s\S]*?)<\/div>/);
    expect(titleMatch?.[1]).toContain('核心摘要 / 提要');
    expect(titleMatch?.[1]).not.toContain('这是一段真实的摘要正文');
    expect(plainHtml).toContain('第二句摘要说明。');
  });

  it('should preserve single newlines as visual line breaks in short tweets', () => {
    const rawText = '第一行观点\n第二行观点\n第三行观点';
    const html = renderHtml({ content: rawText });
    expect((html.match(/<br\s*\/?>/g) || []).length).toBe(2);
    expect(html).toContain('第一行观点');
    expect(html).toContain('第三行观点');
  });

  it('should handle standalone markdown images, xtract-media:// local protocol, and clean tail t.co', () => {
    const rawText = [
      '这是推文配图',
      '',
      '![配图说明](https://pbs.twimg.com/media/test.jpg)',
      '',
      '![本地缓存图](xtract-media://articles/alice/1/images/1.jpg)',
      '',
      'https://t.co/tailmedia123',
    ].join('\n');
    const html = renderHtml({ content: rawText });
    expect(html).toContain('src="https://pbs.twimg.com/media/test.jpg"');
    expect(html).toContain('配图说明');
    expect(html).toContain('src="xtract-media://articles/alice/1/images/1.jpg"');
    expect(html).toContain('本地缓存图');
    expect(html).not.toContain('tailmedia123');
  });

  it('should normalize escaped \\n\\n literal newlines outside code gracefully', () => {
    const rawText = `第一行\\n\\n第二行\\n\\n第三行`;
    const html = renderHtml({ content: rawText });
    expect((html.match(/<p/g) || []).length).toBe(3);
  });

  it('UT-3: should parse standalone, blockquote, and xtract-media:// video markers into inline video player blocks', () => {
    const v1 =
      'https://video.twimg.com/amplify_video/2121343472368074752/vid/avc1/3840x2160/rdmP3hbqzNGNuPrj.mp4?tag=29';
    const p1 =
      'https://pbs.twimg.com/amplify_video_thumb/2121343472368074752/img/jhtGcT4FbrEL1Df0.jpg';
    const v2 = 'https://video.twimg.com/ext_tw_video/888000111/vid/demo.mp4';
    const vLocal = 'xtract-media://articles/alice/1/videos/1.mp4';
    const pLocal = 'xtract-media://articles/alice/1/images/poster.jpg';

    const rawText = [
      '# 专栏视频测试',
      '',
      '> 💬 **Chris** (@ChrisGPT)',
      '>',
      '> Fable 5.2 demo video',
      '>',
      `> 🎬 [视频](${v1} "poster=${p1}")`,
      '>',
      '> 🔗 [原文链接](https://x.com/ChrisGPT/status/2121343522318274958)',
      '',
      `🎬 [视频](${v2})`,
      '',
      `🎬 [本地视频](${vLocal} "poster=${pLocal}")`,
    ].join('\n');

    const renderedVideos: Array<{ videoUrl: string; posterUrl?: string }> = [];
    const html = renderHtml({
      content: rawText,
      renderVideo: (videoUrl, posterUrl) => {
        renderedVideos.push({ videoUrl, posterUrl });
        return React.createElement('div', { 'data-mock-video': videoUrl });
      },
    });

    expect(html).toContain('data-mock-video');
    expect(renderedVideos).toEqual([
      { videoUrl: v1, posterUrl: p1 },
      { videoUrl: v2, posterUrl: undefined },
      { videoUrl: vLocal, posterUrl: pLocal },
    ]);
  });

  it('should keep ReactMarkdown components map referentially stable across renders to avoid remounting children', () => {
    const firstTree = TweetMarkdown({ content: 'hello' }) as React.ReactElement<any>;
    const secondTree = TweetMarkdown({ content: 'hello' }) as React.ReactElement<any>;
    const firstMarkdownEl = firstTree.props.children.props.children;
    const secondMarkdownEl = secondTree.props.children.props.children;
    expect(firstMarkdownEl.props.components).toBe(secondMarkdownEl.props.components);
  });

  it('should accurately render all 4 tables, prompt code block, and nested lists from sample article 2133765101400601028', () => {
    const sampleArticle = [
      '# 一个人在家做自媒体的标准化流程（SOP 全教程）',
      '',
      '| 变现信号 | 公开核查方法（零成本肉眼可查） | 商业特征 |',
      '| --- | --- | --- |',
      '| 信号 1：持续开播 / 挂品成交 | 观察是否高频稳定开播 | 公开数据透明 |',
      '| 信号 2：持续接商单广告 | 看底部文案是否挂载品牌话题 | 内容垂直度高 |',
      '| 信号 3：建社群 / 公域转私域 | 观察主页简介或粉丝群入口 | 客单价更高 |',
      '',
      '| 拆解维度 | 你必须记录到颗粒度的具体信息 | 你的 1:1 执行动作 |',
      '| --- | --- | --- |',
      '| 1. 平台与载体 | 主攻哪个平台？ | 注册同平台账号 |',
      '| 2. 选题与内容 | 具体讲哪几类细分话题？ | 提取 Top 10 高互动结构 |',
      '',
      '| 天数 | 核心动作 | 验收标准（达标再进下一天） |',
      '| --- | --- | --- |',
      '| Day 1 · 选题锁焦 | 锁定 1 个具体课题 | 受众明确 |',
      '| Day 7 · 封面标题与复盘 | 制作高反差清晰封面 | 记录完播率 |',
      '',
      '1. 定价策略（阶梯设计）',
      '   - 冷启动体验价：¥XX',
      '   - 正式标准价：¥XXX / 60 分钟',
      '',
      '```',
      'text角色：你是一位极其严谨的商业产品经理与用户需求分析师。',
      '1. 【高频问题排行榜】：按频次输出 Top 10。',
      '2. 【付费痛点原话库】：各摘录 5 句原话。',
      '```',
      '',
      '| 业务环节 | 人必须亲自掌舵（0→1 决策层） | 可封装为 AI Skill / 智能体（1→100 执行层） |',
      '| --- | --- | --- |',
      '| 对标与选题 | 最终拍板对手 | 批量抓取标题 |',
      '| 产品迭代与运营 | 盯紧漏斗转化数据 | 整理课程讲义 |',
    ].join('\n');

    const html = renderHtml({ content: sampleArticle });
    expect((html.match(/<table/g) || []).length).toBe(4);
    expect((html.match(/<pre/g) || []).length).toBe(1);
    expect(html).toContain('1. 【高频问题排行榜】：按频次输出 Top 10。');
    expect(html).toMatch(/<ol[^>]*>[\s\S]*<ul[^>]*>[\s\S]*冷启动体验价/);
    expect(html).not.toContain('| --- |');
    expect(html).not.toContain('```');
  });
});
