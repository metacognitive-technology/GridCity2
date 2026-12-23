import { expect, test, type Page } from '@playwright/test';
import type { GridData, GridTile, TileType } from '../src/types';
import { TILE_CENTER, TILE_PX, busStopBayRects } from '../src/roadGeometry';
import {
  busStopLegalHeadings,
  isLegalBusStopHeading,
  nearestBusStopHeading,
} from '../src/bus';
import { getRecommendedExit } from '../src/App';
import { createFreshRoom } from './helpers';

function cell(type: TileType, rotation = 0): GridTile {
  return { type, rotation };
}

function loopAroundStop(stopRotation: number): GridData {
  const grid: GridData = {};
  for (let y = 0; y <= 2; y++) {
    for (let x = 2; x <= 4; x++) {
      const key = `${x},${y}`;
      grid[key] = [cell(key === '3,1' ? 'road-bus-stop' : 'road-cross', key === '3,1' ? stopRotation : 0)];
    }
  }
  return grid;
}

test('a bus stop has a mirrored bay on each curb', () => {
  for (const is4 of [false, true]) {
    const [east, west] = busStopBayRects(is4);
    expect(east.side).toBe('east');
    expect(west.side).toBe('west');
    expect(east.innerX).toBeGreaterThan(TILE_CENTER);
    expect(west.innerX).toBeLessThan(TILE_CENTER);
    expect(east.x0).toBeGreaterThanOrEqual(0);
    expect(east.x1).toBeLessThanOrEqual(TILE_PX);
    expect(west.x0).toBeGreaterThanOrEqual(0);
    expect(west.x1).toBeLessThanOrEqual(TILE_PX);
    expect(east.x0).toBeCloseTo(TILE_PX - west.x1);
    expect(east.x1).toBeCloseTo(TILE_PX - west.x0);
    expect(east.y0).toBe(west.y0);
    expect(east.y1).toBe(west.y1);
  }
});

test('both directions of a stop tile are legal right-hand approaches', () => {
  expect(busStopLegalHeadings(0)).toEqual([0, 180]);
  expect(busStopLegalHeadings(90)).toEqual([90, 270]);
  expect(nearestBusStopHeading(0, 10)).toBe(0);
  expect(nearestBusStopHeading(0, 170)).toBe(180);
  expect(nearestBusStopHeading(90, 260)).toBe(270);
  expect(isLegalBusStopHeading(0, 180)).toBe(true);
  expect(isLegalBusStopHeading(0, 90)).toBe(false);
});

test('a bus reaches one stop from either end without looping around', () => {
  const northSouth = loopAroundStop(0);
  expect(getRecommendedExit(3, 0, 180, { x: 3, y: 1 }, 'bus', northSouth)).toBe(180);
  expect(getRecommendedExit(3, 2, 0, { x: 3, y: 1 }, 'bus', northSouth)).toBe(0);

  const eastWest = loopAroundStop(90);
  expect(getRecommendedExit(2, 1, 90, { x: 3, y: 1 }, 'bus', eastWest)).toBe(90);
  expect(getRecommendedExit(4, 1, 270, { x: 3, y: 1 }, 'bus', eastWest)).toBe(270);
});

async function clickCell(page: Page, x: number, y: number) {
  const map = page.getByTestId('map-viewport');
  await map.click({ position: { x: (x + 0.5) * 64, y: (y + 0.5) * 64 } });
}

test('placed bus stop tiles draw both curbs', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await createFreshRoom(page);
  const map = page.getByTestId('map-viewport');

  await page.getByTitle('Bus Stop (2-Lane)').click();
  await clickCell(page, 5, 4);
  await page.getByTitle('Bus Stop (4-Lane)').click();
  await clickCell(page, 7, 4);
  await page.getByRole('button', { name: 'Select', exact: true }).click();

  const bays = map.getByTestId('bus-stop-bay');
  await expect(bays).toHaveCount(4);
  await expect(map.locator('[data-testid="bus-stop-bay"][data-side="east"]')).toHaveCount(2);
  await expect(map.locator('[data-testid="bus-stop-bay"][data-side="west"]')).toHaveCount(2);
  await expect(map.getByText('BUS', { exact: true })).toHaveCount(4);

  const tiles = map.locator('svg', { has: page.getByTestId('bus-stop-bay') });
  await tiles.nth(0).screenshot({ path: 'test-results/bus-stop-both-sides.png' });
  await tiles.nth(1).screenshot({ path: 'test-results/bus-stop-4lane-both-sides.png' });
});
