import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Tile } from './components/Tile';
import type { TileType } from './types';
import {
  RAIL_LEFT,
  RAIL_RIGHT,
  RAIL_STROKE,
  RAIL_TIE_END,
  RAIL_TIE_OVERHANG,
  RAIL_TIE_SPAN,
  RAIL_TIE_START,
} from './roadGeometry';

test('rail ties overhang the outer face of each rail by the same amount', () => {
  const leftOverhang = RAIL_LEFT - RAIL_TIE_START;
  const rightOverhang = RAIL_TIE_END - (RAIL_RIGHT + RAIL_STROKE);
  assert.equal(leftOverhang, rightOverhang);
  assert.equal(leftOverhang, RAIL_TIE_OVERHANG);
  assert.equal(RAIL_TIE_SPAN, RAIL_TIE_END - RAIL_TIE_START);
  assert.ok(leftOverhang > 0);
});

function paintedTies(type: TileType) {
  const html = renderToStaticMarkup(React.createElement(Tile, { type }));
  return [...html.matchAll(/<rect\b([^>]*)\/?>/g)].map((match) => {
    const attr = (name: string) => {
      const found = match[1].match(new RegExp(`\\b${name}="([^"]+)"`));
      return found ? Number(found[1]) : NaN;
    };
    const fill = (match[1].match(/\bfill="([^"]+)"/) || [])[1];
    return { x: attr('x'), y: attr('y'), width: attr('width'), height: attr('height'), fill };
  }).filter((rect) => rect.fill === '#9ca3af' && (rect.width > 10 || rect.height > 10));
}

test('painted railroad ties overhang both rails equally', () => {
  const types: TileType[] = ['rail-straight', 'rail-end', 'rail-trestle', 'rail-t', 'rail-cross', 'rail-road-crossing'];
  for (const type of types) {
    const ties = paintedTies(type);
    assert.ok(ties.length > 0, type);
    for (const tie of ties) {
      const across = tie.width > tie.height
        ? { start: tie.x, span: tie.width }
        : { start: tie.y, span: tie.height };
      const end = across.start + across.span;
      assert.equal(RAIL_LEFT - across.start, end - (RAIL_RIGHT + RAIL_STROKE), `${type} overhang`);
      assert.equal(across.start, RAIL_TIE_START, type);
      assert.equal(end, RAIL_TIE_END, type);
    }
  }
});
