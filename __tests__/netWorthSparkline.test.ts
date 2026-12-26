import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

// The chart paints one frame after mount, which a static render never reaches: start it ready.
vi.mock('react', async (importOriginal) => {
  const react = await importOriginal<typeof import('react')>();
  return { ...react, useState: (initial: unknown) => react.useState(initial === false ? true : initial) };
});

import { NetWorthSparkline } from '@/components/dashboard/NetWorthSparkline';

const DATA = [100, 200, 300].map((totalNetWorth, i) => ({ year: 2026, month: i + 1, totalNetWorth }));
const render = (reference?: { values: Array<number | null>; label: string; valueLabel: string }) =>
  renderToStaticMarkup(createElement(NetWorthSparkline, { data: DATA, filled: true, height: 108, reference }));
const paths = (html: string) => [...html.matchAll(/<path d="([^"]+)"/g)].map((match) => match[1]);

describe('NetWorthSparkline', () => {
  it('without a second series draws what it drew before: the area and the curve', () => {
    // 108 px less 4 of padding on each side: 100 at y 104, 200 at 54, 300 at 4; the months at x 0, 50, 100.
    const curve = /^M 0,104 C 8\.3\d*,95\.6\d* 33\.3\d*,70\.6\d* 50,54 C 66\.6\d*,37\.3\d* 91\.6\d*,12\.3\d* 100,4/;
    const drawn = paths(render());
    expect(drawn).toHaveLength(2);
    expect(drawn[0]).toMatch(curve);
    expect(drawn[0]).toMatch(/L 100,108 L 0,108 Z$/);
    expect(drawn[1]).toMatch(curve);
  });

  it('without the fill, the curve wears the sign of the whole stretch', () => {
    const html = renderToStaticMarkup(createElement(NetWorthSparkline, { data: DATA }));
    expect(html).toContain('stroke="var(--positive)"');
    expect(renderToStaticMarkup(createElement(NetWorthSparkline, { data: [...DATA].reverse() }))).toContain('stroke="var(--destructive)"');
  });

  it('draws the second series from its first month, and widens the scale to hold it', () => {
    const drawn = paths(render({ values: [null, 500, 500], label: 'entrato', valueLabel: 'valore' }));
    expect(drawn).toHaveLength(4);
    // 100…500 on the same 100 px: 500 is the top (y 4) and 300 the middle (y 54).
    expect(drawn[2]).toMatch(/^M 50,4 .* 100,4$/);
    expect(drawn[3]).toMatch(/100,54$/);
  });

  it('with a flat market the two lines coincide between the months too, wherever the second one starts', () => {
    // A jump just before the line starts bends the value's first stretch: the reference bends with it.
    const data = [1000, 4000, 4100, 4200].map((totalNetWorth, i) => ({ year: 2026, month: i + 1, totalNetWorth }));
    const reference = { values: [null, 4000, 4100, 4200], label: 'entrato', valueLabel: 'valore' };
    const drawn = paths(renderToStaticMarkup(createElement(NetWorthSparkline, { data, filled: true, height: 108, reference })));
    const curves = (path: string) => path.split(' C ').slice(1);
    expect(curves(drawn[2])).toEqual(curves(drawn[3]).slice(1));
  });
});
