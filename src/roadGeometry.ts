/** Shared road / lane dimensions for 64px tiles (scaled +30% from original art). */
export const LANE_SIZE_SCALE = 1.3;

export const TILE_PX = 64;
export const TILE_CENTER = TILE_PX / 2;

const BASE_ROAD_WIDTH_1L = 12;
const BASE_ROAD_WIDTH_2L = 24;
const BASE_ROAD_WIDTH_4L = 40;
const BASE_DIVIDER_OFFSET = 11;
const BASE_RAIL_INSET = 10;
const BASE_BRIDGE_PILLAR_OFFSET = 16;
const BASE_LANE_OFFSET_UNIT = 6;
export const ROAD_WIDTH_1L = BASE_ROAD_WIDTH_1L * LANE_SIZE_SCALE;
export const ROAD_WIDTH_2L = BASE_ROAD_WIDTH_2L * LANE_SIZE_SCALE;
export const ROAD_WIDTH_4L = BASE_ROAD_WIDTH_4L * LANE_SIZE_SCALE;

export const ROAD_INSET_1L = (TILE_PX - ROAD_WIDTH_1L) / 2;
export const ROAD_INSET_2L = (TILE_PX - ROAD_WIDTH_2L) / 2;
export const ROAD_INSET_4L = (TILE_PX - ROAD_WIDTH_4L) / 2;
export const ROAD_OUTER_1L = TILE_PX - ROAD_INSET_1L;
export const ROAD_OUTER_2L = TILE_PX - ROAD_INSET_2L;
export const ROAD_OUTER_4L = TILE_PX - ROAD_INSET_4L;

export const DIVIDER_OFFSET = BASE_DIVIDER_OFFSET * LANE_SIZE_SCALE;
export const DIVIDER_LEFT = TILE_CENTER - DIVIDER_OFFSET;
export const DIVIDER_RIGHT = TILE_CENTER + DIVIDER_OFFSET;

export const RAIL_LEFT = TILE_CENTER - BASE_RAIL_INSET * LANE_SIZE_SCALE;
export const RAIL_RIGHT = TILE_CENTER + BASE_RAIL_INSET * LANE_SIZE_SCALE;

/** Straight rails are rects that grow toward +x and +y from RAIL_LEFT / RAIL_RIGHT. */
export const RAIL_STROKE = 2;
/** How far a tie continues past the outer face of each rail. */
export const RAIL_TIE_OVERHANG = 3;
/** Tie span. The far end includes the stroke so both overhangs match. */
export const RAIL_TIE_START = RAIL_LEFT - RAIL_TIE_OVERHANG;
export const RAIL_TIE_END = RAIL_RIGHT + RAIL_STROKE + RAIL_TIE_OVERHANG;
export const RAIL_TIE_SPAN = RAIL_TIE_END - RAIL_TIE_START;

export const BRIDGE_PILLAR_LEFT = TILE_CENTER - BASE_BRIDGE_PILLAR_OFFSET * LANE_SIZE_SCALE;
export const BRIDGE_PILLAR_RIGHT = TILE_CENTER + BASE_BRIDGE_PILLAR_OFFSET * LANE_SIZE_SCALE;

/** Half-width of a 2-lane road (center to outer edge). */
export const ROAD_HALF_WIDTH = (BASE_ROAD_WIDTH_2L / 2) * LANE_SIZE_SCALE;

/** Lateral offset per lane unit (±1, ±2.5) used by vehicles and traffic controls. */
export const LANE_OFFSET_UNIT = BASE_LANE_OFFSET_UNIT * LANE_SIZE_SCALE;

/**
 * Single-tile 4-way roundabout, in tile pixels.
 * 2-lane mouths meet a one-lane counterclockwise ring around a center island.
 */
export const ROUNDABOUT_ISLAND_R = 8;
export const ROUNDABOUT_OUTER_R = 24;
export const ROUNDABOUT_LANE_R = (ROUNDABOUT_ISLAND_R + ROUNDABOUT_OUTER_R) / 2;

/**
 * Pull-out bays on a bus-stop tile. Art is N–S; the east bay is the right curb
 * for northbound traffic and the west bay is the right curb for southbound.
 * Rotation of the tile turns both bays together.
 */
export function busStopBayRects(is4Lane: boolean): Array<{
  side: 'east' | 'west';
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  innerX: number;
}> {
  const roadOuter = is4Lane ? ROAD_OUTER_4L : ROAD_OUTER_2L;
  const roadInner = is4Lane ? ROAD_INSET_4L : ROAD_INSET_2L;
  const wanted = is4Lane ? 10 : Math.max(12, TILE_PX - roadOuter - 4);
  const y0 = 12;
  const y1 = 52;
  // Stay on the tile. A 4-lane road already uses most of the width, so its
  // bays are the sidewalk margin rather than a shape that spills into the next cell.
  const eastX0 = roadOuter;
  const eastX1 = Math.min(TILE_PX, roadOuter + wanted);
  const westX1 = roadInner;
  const westX0 = Math.max(0, roadInner - wanted);
  return [
    { side: 'east', x0: eastX0, x1: eastX1, y0, y1, innerX: eastX0 },
    { side: 'west', x0: westX0, x1: westX1, y0, y1, innerX: westX1 },
  ];
}

/** Scale a coordinate relative to tile center. */
export function sc(value: number): number {
  return TILE_CENTER + (value - TILE_CENTER) * LANE_SIZE_SCALE;
}

export function svgN(value: number): number {
  return Math.round(value * 10) / 10;
}