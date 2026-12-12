/**
 * What the scanner reads in the application's source, and what it says it cannot (D-401). A place it cannot read is
 * never dropped: it is a `notUnderstood` site, which the provenance gate refuses unless an exception names it.
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { scanSources, type Scan } from './scan';

const scan = (files: Readonly<Record<string, string>>): Scan =>
  scanSources(Object.entries(files).map(([file, text]) => ({ file, text })));
const classes = (result: Scan): readonly string[] => result.classes.map((use) => use.candidate);
const unread = (result: Scan): readonly string[] => result.notUnderstood.map((site) => site.key);

describe('the classes it reads', () => {
  test('a className and a class helper, with the line and the symbol that writes it', () => {
    const result = scan({
      'a.tsx':
        "export const Row = () => (\n  <div className={cn('flex', open ? 'gap-2' : 'gap-4')} />\n);\n",
    });
    expect(result.classes).toEqual([
      { file: 'a.tsx', line: 2, candidate: 'flex', symbol: 'Row' },
      { file: 'a.tsx', line: 2, candidate: 'gap-2', symbol: 'Row' },
      { file: 'a.tsx', line: 2, candidate: 'gap-4', symbol: 'Row' },
    ]);
    expect(result.notUnderstood).toEqual([]);
  });

  test('a constant, a table it is looked up in, and a name destructured from one', () => {
    const result = scan({
      'a.tsx': [
        "const SIZE = { sm: { className: 'size-icon-sm' }, md: { className: 'size-icon-md' } };",
        "const base = 'shrink-0';",
        'export const Glyph = ({ size }: { size: "sm" | "md" }) => {',
        '  const { className: sized } = SIZE[size];',
        '  return <i className={cn(base, sized)} />;',
        '};',
      ].join('\n'),
    });
    expect(classes(result)).toEqual(['shrink-0', 'size-icon-sm', 'size-icon-md']);
    expect(unread(result)).toEqual([]);
  });

  test('a class list imported from another file, by a relative path or the @ alias', () => {
    const result = scan({
      'parts/table.ts': "export const TABLE_FRAME = 'rounded-card border-hairline';\n",
      'parts/look.ts':
        "export const pillLook = (hue: string): string => hue === 'red' ? 'bg-red' : 'bg-blue';\n",
      'screen.tsx': [
        "import { TABLE_FRAME } from './parts/table';",
        "import { pillLook } from '@/parts/look';",
        'export const Screen = () => <div className={cn(TABLE_FRAME, pillLook(hue))} />;',
      ].join('\n'),
    });
    expect(classes(result)).toEqual(['rounded-card', 'border-hairline', 'bg-red', 'bg-blue']);
    expect(result.classes[0]?.file).toBe('parts/table.ts');
    expect(unread(result)).toEqual([]);
  });

  test('a local function’s parameter, through the arguments its calls pass', () => {
    const result = scan({
      'kbd.tsx': [
        'export const Keys = () => {',
        "  const cap = (key: string, extra?: string) => <kbd className={cn('px-1', extra)}>{key}</kbd>;",
        "  return <>{cap('a')}{cap('b', 'ml-1')}</>;",
        '};',
      ].join('\n'),
    });
    expect(classes(result)).toEqual(['px-1', 'ml-1']);
    expect(unread(result)).toEqual([]);
  });

  test('a component prop not named for classes: its default, and what each caller passes', () => {
    const result = scan({
      'glyph.tsx': [
        "export const Glyph = ({ tick = 'stroke-table-surface' }: { tick?: string }) => (",
        "  <svg className={cn('icon-stroke', tick)} />",
        ');',
      ].join('\n'),
      'row.tsx': 'export const Row = () => <Glyph tick="stroke-pill-red" />;\n',
    });
    expect(classes(result)).toEqual(['icon-stroke', 'stroke-table-surface', 'stroke-pill-red']);
    expect(unread(result)).toEqual([]);
  });

  test('a prop named for classes is its caller’s, whose attribute is read where it is written', () => {
    const result = scan({
      'box.tsx':
        "export const Box = ({ className }: { className?: string }) => <div className={cn('p-2', className)} />;\n",
      'use.tsx': 'export const Use = () => <Box className="mt-2" headClassName="gap-1" />;\n',
    });
    expect(classes(result)).toEqual(['p-2', 'mt-2', 'gap-1']);
    expect(unread(result)).toEqual([]);
  });

  test('a class keyed by its condition in a helper is a class; a table’s keys are names, not classes', () => {
    const result = scan({
      'a.tsx': [
        "const MOVES = { 'step-in': 'animate-step-in' };",
        "export const A = () => <div className={cn({ 'opacity-0': hidden }, MOVES[move])} />;",
      ].join('\n'),
    });
    expect(classes(result)).toEqual(['opacity-0', 'animate-step-in']);
  });

  test('a class list assembled with ${} is kept as a dynamic use, which the vocabulary refuses', () => {
    const result = scan({ 'a.tsx': 'export const A = () => <div className={`bg-${tone}`} />;\n' });
    expect(result.classes).toEqual([
      { file: 'a.tsx', line: 1, candidate: '`bg-${tone}`', symbol: 'A', dynamic: true },
    ]);
  });
});

describe('what it cannot read is named, never dropped', () => {
  test('a value made at runtime, a string cut up by hand, and a name from a package', () => {
    const result = scan({
      'a.tsx': [
        "import { look } from 'some-package';",
        'export const A = () => {',
        '  const [movement] = useState(() => pick());',
        "  return <div className={cn(movement, workButtonClasses('ghost').replace('a', 'b'), look)} />;",
        '};',
        "const workButtonClasses = (tier: string): string => 'px-2';",
      ].join('\n'),
    });
    expect(unread(result)).toEqual([
      'class useState(() => pick()) in A',
      "class workButtonClasses('ghost').replace('a', 'b') in A",
      'class look in A',
    ]);
    // The site is the value it could not read, where it is written.
    expect(result.notUnderstood[0]?.line).toBe(3);
  });

  test('a parameter nothing in reach passes', () => {
    const result = scan({
      'a.tsx':
        'export const A = ({ tone }: { tone: string }) => <p className={cn("flex", tone)} />;\n',
    });
    expect(unread(result)).toEqual(['class tone in A']);
  });
});

describe('each way a name is followed', () => {
  test('a variable that is not a constant may be assigned anything later: not understood', () => {
    const result = scan({
      'a.tsx':
        "export const A = () => {\n  let tone = 'text-ink';\n  tone = pick();\n  return <p className={tone} />;\n};\n",
    });
    expect(unread(result)).toEqual(['class tone in A']);
  });

  test('the element a .map callback is handed is the array’s', () => {
    const result = scan({
      'a.tsx':
        "const ROWS = [{ bar: 'w-12' }, { bar: 'w-16' }];\nexport const A = () => ROWS.map((row) => <i className={row.bar} />);\n",
    });
    expect(classes(result)).toEqual(['w-12', 'w-16']);
  });

  test('a destructured name reads only its part: an array’s element, an object’s property', () => {
    const result = scan({
      'a.tsx': [
        "const useWords = () => ({ height: 'h-8', words: <b>hi</b> });",
        'export const A = () => {',
        "  const [words, tone] = ok ? [t('a'), 'text-ink'] : [t('b'), 'text-danger'];",
        '  const { height } = useWords();',
        '  return <p className={cn(tone, height)}>{words}</p>;',
        '};',
      ].join('\n'),
    });
    expect(classes(result)).toEqual(['text-ink', 'text-danger', 'h-8']);
    expect(unread(result)).toEqual([]);
  });

  test('an exported function’s parameter, through the arguments another file passes', () => {
    const result = scan({
      'list.ts': "export const listButtonClasses = (extra: string): string => cn('px-2', extra);\n",
      'use.tsx':
        "import { listButtonClasses } from './list';\nexport const U = () => <b className={listButtonClasses('mt-1')} />;\n",
    });
    expect(classes(result)).toEqual(['px-2', 'mt-1']);
    expect(unread(result)).toEqual([]);
  });

  test('a table of styles looked up by name is read', () => {
    const result = scan({
      'a.tsx':
        "const LEGEND = { closed: { opacity: 'var(--dash-dim)' } };\nexport const A = () => <i style={LEGEND.closed} />;\n",
    });
    expect(unread(result)).toEqual([]);
    expect(result.scanned.styles).toBe(1);
  });

  test('a number beside the classes in a table is not a class', () => {
    const result = scan({
      'a.tsx':
        "const SIZE = { sm: { box: 12, className: 'size-3' } };\nexport const A = () => <i className={SIZE.sm.className} />;\n",
    });
    expect(classes(result)).toEqual(['size-3']);
    expect(unread(result)).toEqual([]);
  });
});

describe('a name is trusted as the caller’s only where the caller’s attribute is read', () => {
  test('a function’s positional parameter named className is followed to the arguments its calls pass', () => {
    const result = scan({
      'a.tsx':
        "export const A = () => {\n  const cap = (className: string) => <b className={cn('px-1', className)} />;\n  return cap('z-50');\n};\n",
    });
    expect(classes(result)).toEqual(['px-1', 'z-50']);
  });

  test('an attribute named …Style is read as a style where it is written', () => {
    const result = scan({
      'a.tsx': 'export const A = ({ n }: Props) => <Row barStyle={{ padding: n * 13 }} />;\n',
    });
    expect(unread(result)).toEqual(['style padding: n * 13 in A']);
  });
});

describe('the style objects it reads', () => {
  test('a token, a zero, a measured value and a grid placement are read; a branch is followed', () => {
    const result = scan({
      'a.tsx': [
        'const topOf = (n: number): number => n * rowHeight;',
        'export const A = () => (',
        "  <div style={flowing ? {} : { height: topOf(count), color: 'var(--ink)', margin: 0, gridColumn: 3 + index }} />",
        ');',
      ].join('\n'),
    });
    expect(unread(result)).toEqual([]);
    expect(result.scanned.styles).toBe(1);
  });

  test('a number written into a visual value, a style from a name it cannot follow, and a spread', () => {
    const result = scan({
      'a.tsx': [
        'export const A = ({ box, attributes }: Props) => (',
        '  <>',
        '    <div style={{ paddingLeft: depth * 16 }} />',
        '    <div style={box} />',
        '    <div style={{ ...attributes.style, opacity: dim }} />',
        '  </>',
        ');',
      ].join('\n'),
    });
    expect(unread(result)).toEqual([
      'style paddingLeft: depth * 16 in A',
      'style box in A',
      'style ...attributes.style in A',
    ]);
  });
});

describe('the numeric constants', () => {
  test('a constant that reaches a drawn value is visual; one that only counts is not', () => {
    const result = scan({
      'a.tsx': [
        'const TINT_MS = 1_200;',
        'const RADIUS = 48;',
        'const QUIET = 4;',
        'const LIMIT = 50;',
        'export const A = () => {',
        '  const side = 21 + QUIET * 2;',
        '  row.animate(frames, { duration: TINT_MS });',
        '  return <svg viewBox={`0 0 ${side} ${side}`}><circle r={RADIUS} /></svg>;',
        '};',
        'export const page = (all: string[]) => all.slice(0, LIMIT);',
      ].join('\n'),
    });
    expect(result.constants.map((one) => `${one.key} ${one.sink}`)).toEqual([
      'TINT_MS = 1_200 in A duration',
      'RADIUS = 48 in A r',
      'QUIET = 4 in A viewBox',
      // The 21 is written where the side is computed, and drawn.
      'side = 21 + QUIET * 2 in A viewBox',
    ]);
    expect(result.scanned.constants).toBe(5);
  });

  test('a comparison yields a yes or no, which draws nothing: a breakpoint is not a drawn value', () => {
    const result = scan({
      'a.tsx': [
        'const NARROW = 520;',
        'const UP_TO = 300;',
        'export const A = ({ width, count }: Props) => {',
        '  const narrow = width < NARROW;',
        '  const margin = narrow ? 8 : 16;',
        '  return <svg x={margin} height={count > UP_TO ? 1 : 2} />;',
        '};',
      ].join('\n'),
    });
    // Only the margin is drawn: its 8 and 16 are raw; the breakpoint and the count decide, and draw nothing.
    expect(result.constants.map((one) => `${one.key} ${one.sink}`)).toEqual([
      'margin = narrow ? 8 : 16 in A x',
    ]);
  });

  test('a constant another file imports and draws with is visual too', () => {
    const result = scan({
      'a.ts': 'export const LIFT = 0.6;\n',
      'b.tsx':
        "import { LIFT } from './a';\nexport const B = () => <div style={{ opacity: LIFT }} />;\n",
    });
    expect(result.constants.map((one) => `${one.file} ${one.key} ${one.sink}`)).toEqual([
      'a.ts LIFT = 0.6 in B style',
    ]);
  });

  test('a length is visual by its name, as lint reads it, though nothing draws with it; a timer’s wait is not', () => {
    const result = scan({
      'a.ts':
        'const NEAR_END_PX = 80;\nconst ROW_GAP = 6;\nconst LEAVE_MS = 150;\nconst TIP_HEIGHT_MS = 9;\nexport const near = (y: number) => y < NEAR_END_PX + ROW_GAP || setTimeout(go, LEAVE_MS + TIP_HEIGHT_MS);\n',
    });
    expect(result.constants.map((one) => `${one.key} ${one.sink}`)).toEqual([
      'NEAR_END_PX = 80 in a.ts name',
      'ROW_GAP = 6 in a.ts name',
    ]);
  });

  test('a constant inside a function, and a table of numbers, are followed like a module’s', () => {
    const result = scan({
      'a.tsx': [
        "const STATUS_SIZE = { sm: { box: 12, className: 'size-3' }, md: { box: 16, className: 'size-4' } } as const;",
        'export const Glyph = ({ size }: Props) => {',
        '  const { box: side } = STATUS_SIZE[size];',
        '  const inset = 3;',
        '  const r = side / 2 - 1.25;',
        '  return <svg width={side}><circle r={inset} cx={r} /></svg>;',
        '};',
      ].join('\n'),
    });
    expect(result.constants.map((one) => `${one.key} ${one.sink}`)).toEqual([
      'STATUS_SIZE holds 12 16 in Glyph width',
      'inset = 3 in Glyph r',
      'r = side / 2 - 1.25 in Glyph cx',
    ]);
  });
});

describe('a number written where something is drawn', () => {
  test('is a raw value: an SVG attribute’s arithmetic, a motion’s duration', () => {
    const result = scan({
      'a.tsx': [
        'export const A = ({ x }: Props) => {',
        '  row.animate(frames, { duration: 300, easing: "linear" });',
        '  return <svg><rect x={x + 8} y={x * 2} width={x} /></svg>;',
        '};',
      ].join('\n'),
    });
    expect(result.rawNumbers.map((one) => one.key)).toEqual([
      'raw-value duration: 300 in A',
      'raw-value x={x + 8} in A',
    ]);
  });
});

describe('one rule for a length’s name', () => {
  test('lint and the scanner read the same names as lengths, so one exception serves both', () => {
    const rule = (path: string): string | undefined =>
      /const LENGTH_NAME = (\/[^\n]+\/);/.exec(
        readFileSync(new URL(path, import.meta.url), 'utf8'),
      )?.[1];
    expect(rule('../../../eslint.config.mjs')).toBeDefined();
    expect(rule('./scan.ts')).toBe(rule('../../../eslint.config.mjs'));
  });
});

describe('the auditor’s counterexamples (D-401): each is read, or named as not read', () => {
  test('a class list handed to classList, and one assembled there', () => {
    const result = scan({
      'a.ts':
        "const DRAGGING = ['z-sticky', 'cursor-grabbing'];\nexport const go = (el: HTMLElement, m: string) => {\n  el.classList.add(...DRAGGING);\n  el.classList.add(`animate-feed-${m}`);\n};\n",
    });
    expect(
      result.classes.filter((use) => use.dynamic !== true).map((use) => use.candidate),
    ).toEqual(['z-sticky', 'cursor-grabbing']);
    expect(
      result.classes.filter((use) => use.dynamic === true).map((use) => use.candidate),
    ).toEqual(['`animate-feed-${m}`']);
  });

  test('a prop named for classes handed by a call, not a JSX attribute', () => {
    const result = scan({
      'a.tsx':
        "const make = ({ iconClassName }: { iconClassName: string }) => <i className={iconClassName} />;\nexport const A = () => make({ iconClassName: 'scale-110' });\n",
    });
    expect(classes(result)).toEqual(['scale-110']);
  });

  test('a class in an object spread as attributes', () => {
    const result = scan({
      'a.tsx': "export const A = () => <div {...{ className: 'scale-110' }} />;\n",
    });
    expect(classes(result)).toEqual(['scale-110']);
  });

  test('a let, and a parameter’s default, holding a number a style draws', () => {
    const result = scan({
      'a.tsx': [
        'let W = 13;',
        'export const A = () => <div style={{ width: W }} />;',
        'export const B = ({ w = 13 }: Props) => <div style={{ width: w }} />;',
      ].join('\n'),
    });
    expect(result.constants.map((one) => `${one.key} ${one.sink}`)).toEqual([
      'W = 13 in A style',
      'w = 13 in B style',
    ]);
  });

  test('a number in any attribute that is not named as counting, and in a motion’s ease', () => {
    const result = scan({
      'a.tsx': [
        'export const A = () => {',
        '  animate(el, { ease: [0.3, 0.1, 0.2, 1] });',
        '  return <marker markerWidth={13} refX={13} tabIndex={-1} rows={3} />;',
        '};',
      ].join('\n'),
    });
    expect(result.rawNumbers.map((one) => one.key)).toEqual([
      'raw-value ease: [0.3, 0.1, 0.2, 1] in A',
      'raw-value markerWidth={13} in A',
      'raw-value refX={13} in A',
    ]);
  });

  test('a style written as text', () => {
    const result = scan({
      'a.ts':
        "export const A = (el: HTMLElement) => {\n  el.style.cssText = 'height:13px';\n  el.setAttribute('style', 'width: 9px');\n};\n",
    });
    expect(result.rawNumbers.map((one) => one.key)).toEqual([
      "raw-value el.style.cssText = 'height:13px' in A",
      "raw-value el.setAttribute('style', 'width: 9px') in A",
    ]);
  });

  test('a constant’s site names where it is drawn, so the same name and value elsewhere is a new site', () => {
    const result = scan({
      'a.tsx': 'const RADIUS = 48;\nexport const Ring = () => <circle r={RADIUS} />;\n',
      'b.tsx': 'const RADIUS = 48;\nexport const Dot = () => <circle r={RADIUS} />;\n',
    });
    expect(result.constants.map((one) => one.key)).toEqual([
      'RADIUS = 48 in Ring',
      'RADIUS = 48 in Dot',
    ]);
  });
});
