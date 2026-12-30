import { describe, it, expect } from 'vitest';
import path from 'node:path';
import {
  resolveUserArgs,
  isCliMode,
  resolveVersion,
  normalizeTweetIdInputs,
  resolveCliContentTypes,
  resolveCliDownloadVideos,
  parsePositiveInt,
  parseNonNegativeInt,
  parseExportMode,
  parseSearchSort,
  parseListSort,
  resolveSingleOutputTarget,
} from '../src/main/cli/argv.js';

/**
 * CLI / GUI 模式判定
 *
 * 回归背景：原实现用 `process.argv.length > 2` 判断。该判断在开发态恰好成立，
 * 但 Electron 打包后 argv 少一层脚本路径（[Xtract, --list] 长度为 2），
 * 导致 dmg 用户的 CLI 完全无法进入——所有开发态验证都覆盖不到这个形态。
 */
describe('resolveUserArgs / isCliMode（三种运行形态）', () => {
  const NODE = { isElectron: false, isDefaultApp: false };
  const ELECTRON_DEV = { isElectron: true, isDefaultApp: true };
  const ELECTRON_PACKED = { isElectron: true, isDefaultApp: false };

  it('纯 Node：剥离 node 与脚本两段', () => {
    expect(resolveUserArgs(['node', 'index.ts', '--list', '20'], NODE)).toEqual(['--list', '20']);
  });

  it('Electron 开发态：剥离 electron 与脚本两段', () => {
    expect(resolveUserArgs(['electron', 'index.js', '--search', 'AI'], ELECTRON_DEV)).toEqual(['--search', 'AI']);
  });

  it('Electron 打包态：只剥离可执行文件一段（这是修复的核心）', () => {
    expect(resolveUserArgs(['Xtract', '--search', 'AI'], ELECTRON_PACKED)).toEqual(['--search', 'AI']);
  });

  it('打包态单参数必须被识别为 CLI（修复前会被误判为 GUI）', () => {
    expect(isCliMode(['Xtract', '--help'], ELECTRON_PACKED)).toBe(true);
    expect(isCliMode(['Xtract', '--version'], ELECTRON_PACKED)).toBe(true);
  });

  it('无参数时进入 GUI', () => {
    expect(isCliMode(['Xtract'], ELECTRON_PACKED)).toBe(false);
    expect(isCliMode(['node', 'index.ts'], NODE)).toBe(false);
    expect(isCliMode(['electron', 'index.js'], ELECTRON_DEV)).toBe(false);
  });

  it('忽略 macOS 注入的 -psn_ 进程序列号参数', () => {
    // Finder/Dock 启动会带 -psn_0_12345，不能因此误判为 CLI 模式
    expect(resolveUserArgs(['Xtract', '-psn_0_12345'], ELECTRON_PACKED)).toEqual([]);
    expect(isCliMode(['Xtract', '-psn_0_12345'], ELECTRON_PACKED)).toBe(false);
    expect(resolveUserArgs(['Xtract', '-psn_0_12345', '--list'], ELECTRON_PACKED)).toEqual(['--list']);
  });

  it('忽略 Electron/Chromium 运行时调试开关（非用户命令，不得拽进 CLI）', () => {
    // CDP 调试与 Playwright Electron 驱动会注入这些开关；误判为用户参数
    // 会进 CLI 模式并以 unknown option 报错退出，GUI 完全无法启动
    expect(resolveUserArgs(['Xtract', '--remote-debugging-port=9222'], ELECTRON_PACKED)).toEqual([]);
    expect(resolveUserArgs(['Xtract', '--remote-debugging-pipe'], ELECTRON_PACKED)).toEqual([]);
    expect(resolveUserArgs(['Xtract', '--inspect=9229'], ELECTRON_PACKED)).toEqual([]);
    expect(isCliMode(['Xtract', '--remote-debugging-port=9222'], ELECTRON_PACKED)).toBe(false);
    expect(resolveUserArgs(['Xtract', '--remote-allow-origins=*', '--list'], ELECTRON_PACKED)).toEqual(['--list']);
    // Playwright _electron.launch 额外可能注入的 Chromium 开关同样不得触发 CLI
    expect(
      resolveUserArgs(
        [
          'electron',
          'dist-electron/main/index.js',
          '--no-sandbox',
          '--disable-gpu',
          '--user-data-dir=/tmp/pw-profile',
          '--enable-logging',
          '--force-color-profile=srgb',
        ],
        ELECTRON_DEV
      )
    ).toEqual([]);
    expect(
      isCliMode(
        ['electron', 'dist-electron/main/index.js', '--no-sandbox', '--user-data-dir=/tmp/pw'],
        ELECTRON_DEV
      )
    ).toBe(false);
  });

  it('忽略裸 -- 分隔符', () => {
    expect(resolveUserArgs(['Xtract', '--'], ELECTRON_PACKED)).toEqual([]);
    expect(resolveUserArgs(['node', 'index.ts', '--', '--list'], NODE)).toEqual(['--list']);
  });

  it('保留用户参数中的 --key=value 形式', () => {
    expect(resolveUserArgs(['Xtract', '--search=AI', '--limit=5'], ELECTRON_PACKED)).toEqual([
      '--search=AI',
      '--limit=5',
    ]);
  });

  it('Electron 运行时若 defaultApp 为 undefined 也应按打包态处理', () => {
    const undefinedDefault = { isElectron: true, isDefaultApp: undefined as unknown as boolean };
    expect(resolveUserArgs(['Xtract', '--list'], undefinedDefault)).toEqual(['--list']);
  });
});

describe('resolveVersion', () => {
  it('应优先使用 Electron 应用版本', () => {
    expect(resolveVersion(() => '0.1.0', () => '9.9.9')).toBe('0.1.0');
  });

  it('Electron 不可用时回退到 package.json', () => {
    expect(resolveVersion(() => null, () => '0.1.0')).toBe('0.1.0');
  });

  it('读取抛异常时应回退而非崩溃', () => {
    expect(
      resolveVersion(
        () => {
          throw new Error('no electron');
        },
        () => '0.1.0'
      )
    ).toBe('0.1.0');
  });

  it('两者都不可用时返回占位而非 undefined', () => {
    expect(resolveVersion(() => null, () => null)).toBe('0.0.0');
  });

  it('空白字符串不应被当作有效版本', () => {
    expect(resolveVersion(() => '   ', () => '0.1.0')).toBe('0.1.0');
  });
});

describe('UT-8: resolveCliContentTypes (--content-types 与 --all-tweets)', () => {
  it('两者均未传时返回 undefined（沿用环境变量/config.env 配置）', () => {
    expect(resolveCliContentTypes({})).toBeUndefined();
  });

  it('--content-types 正确解析并规范化合法组合', () => {
    expect(resolveCliContentTypes({ contentTypes: 'note,article' })).toEqual(['article', 'note']);
    expect(resolveCliContentTypes({ contentTypes: 'short' })).toEqual(['short']);
    expect(resolveCliContentTypes({ contentTypes: 'article,note,short' })).toEqual([
      'article',
      'note',
      'short',
    ]);
  });

  it('--content-types 遇到非法值或空字符串时立即抛错并提示合法枚举', () => {
    expect(() => resolveCliContentTypes({ contentTypes: 'article,video' })).toThrow(/video/);
    expect(() => resolveCliContentTypes({ contentTypes: '   ' })).toThrow(/article.*note.*short/i);
  });

  it('--all-tweets 映射为全量三类内容', () => {
    expect(resolveCliContentTypes({ allTweets: true })).toEqual(['article', 'note', 'short']);
  });

  it('优先级：--content-types 高于 --all-tweets', () => {
    expect(resolveCliContentTypes({ contentTypes: 'article', allTweets: true })).toEqual([
      'article',
    ]);
  });
});

describe('UT-8 (M2): resolveCliDownloadVideos (--download-videos / --no-download-videos)', () => {
  it('未传 CLI 参数时遵循 configDefault（默认 false）', () => {
    expect(resolveCliDownloadVideos({ configDefault: false })).toBe(false);
    expect(resolveCliDownloadVideos({ configDefault: true })).toBe(true);
  });

  it('显式 --download-videos 覆盖 configDefault=false', () => {
    expect(resolveCliDownloadVideos({ downloadVideos: true, configDefault: false })).toBe(true);
  });

  it('显式 --no-download-videos 覆盖 configDefault=true', () => {
    expect(resolveCliDownloadVideos({ downloadVideos: false, configDefault: true })).toBe(false);
  });
});

describe('normalizeTweetIdInputs (URL 用户名含数字不误判)', () => {
  it('优先提取 /status/ 后的真实推文 ID，而不是用户名中的 5+ 位数字', () => {
    expect(
      normalizeTweetIdInputs([
        'https://x.com/bobolv235824/status/2125213113838711213',
        '18888001,https://twitter.com/user123456/status/19999002?s=20',
      ])
    ).toEqual(['2125213113838711213', '18888001', '19999002']);
  });
});

describe('v0.2.0 CLI 强参数校验器 (argv.ts)', () => {
  it('parsePositiveInt: 接受正整数，拒绝 0 / 负数 / 小数 / 非数字', () => {
    expect(parsePositiveInt(undefined, '--limit', 20)).toBe(20);
    expect(parsePositiveInt('50', '--limit', 20)).toBe(50);
    expect(() => parsePositiveInt('0', '--limit', 20)).toThrow(/--limit.*正整数/);
    expect(() => parsePositiveInt('-5', '--limit', 20)).toThrow(/--limit.*正整数/);
    expect(() => parsePositiveInt('abc', '--limit', 20)).toThrow(/--limit.*正整数/);
    expect(() => parsePositiveInt('12.5', '--limit', 20)).toThrow(/--limit.*正整数/);
  });

  it('parseNonNegativeInt: 接受 0 与正整数，拒绝负数与非数字', () => {
    expect(parseNonNegativeInt(undefined, '--min-likes', 0)).toBe(0);
    expect(parseNonNegativeInt('0', '--min-likes', 10)).toBe(0);
    expect(parseNonNegativeInt('120', '--min-likes', 0)).toBe(120);
    expect(() => parseNonNegativeInt('-1', '--min-likes', 0)).toThrow(/--min-likes.*非负整数/);
    expect(() => parseNonNegativeInt('xyz', '--min-likes', 0)).toThrow(/--min-likes.*非负整数/);
  });

  it('parseExportMode: 严格校验 separate | merged', () => {
    expect(parseExportMode(undefined)).toBe('separate');
    expect(parseExportMode('separate')).toBe('separate');
    expect(parseExportMode('merged')).toBe('merged');
    expect(parseExportMode('MERGED')).toBe('merged');
    expect(() => parseExportMode('zip')).toThrow(/separate.*merged/);
  });

  it('parseSearchSort: 严格校验 live | top', () => {
    expect(parseSearchSort(undefined)).toBe('live');
    expect(parseSearchSort('top')).toBe('top');
    expect(parseSearchSort('live')).toBe('live');
    expect(() => parseSearchSort('hot')).toThrow(/live.*top/);
  });

  it('parseListSort: 支持 5 种排序与 bookmarked 默认回退', () => {
    expect(parseListSort(undefined, false)).toBe('created_at');
    expect(parseListSort(undefined, true)).toBe('bookmarked_at');
    expect(parseListSort('likes', false)).toBe('likes');
    expect(parseListSort('views', true)).toBe('views');
    expect(parseListSort('fetched_at', false)).toBe('fetched_at');
    expect(() => parseListSort('random', false)).toThrow(/created_at/);
  });

  it('resolveSingleOutputTarget: 按 .md 后缀区分文件与目录（含尚不存在的新目录）', () => {
    const base = '/tmp/xtract/articles';
    // 1. 未传 outputPath -> 默认 Page Bundle
    expect(resolveSingleOutputTarget(undefined, base, 'dotey', '12345')).toEqual({
      bundleDir: path.resolve(base, 'dotey', '12345'),
      mdFile: path.resolve(base, 'dotey', '12345', 'index.md'),
    });
    // 2. 传 .md 文件路径 -> 文件本身 + 同级目录作 bundleDir
    expect(resolveSingleOutputTarget('/tmp/custom/article.md', base, 'dotey', '12345')).toEqual({
      bundleDir: path.resolve('/tmp/custom'),
      mdFile: path.resolve('/tmp/custom/article.md'),
    });
    expect(resolveSingleOutputTarget('/tmp/custom/ARTICLE.MD', base, 'dotey', '12345')).toEqual({
      bundleDir: path.resolve('/tmp/custom'),
      mdFile: path.resolve('/tmp/custom/ARTICLE.MD'),
    });
    // 3. 传非 .md 路径（即使尚未创建目录）-> 视为目录并自动拼接 author/tweetId/index.md
    expect(resolveSingleOutputTarget('/tmp/brand_new_dir_not_exist', base, 'dotey', '12345')).toEqual({
      bundleDir: path.resolve('/tmp/brand_new_dir_not_exist', 'dotey', '12345'),
      mdFile: path.resolve('/tmp/brand_new_dir_not_exist', 'dotey', '12345', 'index.md'),
    });
  });
});
