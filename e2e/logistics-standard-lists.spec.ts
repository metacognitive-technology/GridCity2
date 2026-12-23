import { expect, test, type Page } from '@playwright/test';
import { io, type Socket } from 'socket.io-client';
import { TEST_ADMIN_EMAIL, TEST_ADMIN_STABLE_PASSWORD } from './auth-constants';
import {
  createUser,
  ensureAdmin,
  enterRoom,
  loginThroughLobby,
} from './auth-helpers';
import { createFreshRoom, openLobby } from './helpers';

type ItemListPayload = {
  id: string;
  name: string;
  items: { id: string; name: string; emoji?: string }[];
};

async function clickCell(page: Page, x: number, y: number) {
  const map = page.getByTestId('map-viewport');
  await map.click({ position: { x: (x + 0.5) * 64, y: (y + 0.5) * 64 } });
}

async function openLogistics(page: Page) {
  const panel = page.getByTestId('logistics-panel');
  if (!(await panel.isVisible().catch(() => false))) {
    await page.getByTitle('Logistics & Economy').click();
  }
  await expect(panel).toBeVisible();
  return panel;
}

async function addItem(page: Page, name: string) {
  const panel = await openLogistics(page);
  await panel.getByTestId('new-item-name').fill(name);
  await panel.getByTestId('add-item-button').click();
  const id = name.trim().toLowerCase().replace(/\s+/g, '_');
  await expect(panel.getByTestId(`item-chip-${id}`)).toBeVisible();
  return id;
}

async function placeWarehouse(page: Page, x: number, y: number) {
  await page.getByRole('button', { name: 'Build', exact: true }).click();
  await page.getByTitle('Warehouse', { exact: true }).click();
  await clickCell(page, x, y);
  await page.keyboard.press('Escape');
}

async function saveStandardList(page: Page, name: string) {
  const panel = await openLogistics(page);
  await panel.getByTestId('save-standard-list').click();
  await panel.getByTestId('standard-list-name-input').fill(name);
  await panel.getByTestId('standard-list-save-confirm').click();
  const row = panel.locator('[data-testid^="standard-list-row-"]', { hasText: name });
  await expect(row).toBeVisible();
  const testId = await row.getAttribute('data-testid');
  expect(testId).toBeTruthy();
  return testId!.replace('standard-list-row-', '');
}

async function connectSocket(baseURL: string, cookieHeader?: string): Promise<{ socket: Socket; lists: ItemListPayload[] }> {
  const socket = io(baseURL, {
    transports: ['websocket'],
    extraHeaders: cookieHeader ? { Cookie: cookieHeader } : undefined,
  });
  const listsPromise = waitForLists(socket);
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('socket connect timeout')), 10_000);
    socket.on('connect', () => {
      clearTimeout(timer);
      resolve();
    });
    socket.on('connect_error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
  const lists = await listsPromise;
  return { socket, lists };
}

async function cookieHeader(page: Page) {
  const cookies = await page.context().cookies();
  return cookies.map((cookie) => `${cookie.name}=${cookie.value}`).join('; ');
}

function waitForLists(socket: Socket, timeoutMs = 8_000): Promise<ItemListPayload[]> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('item-lists-updated timeout')), timeoutMs);
    socket.once('item-lists-updated', (lists: ItemListPayload[]) => {
      clearTimeout(timer);
      resolve(Array.isArray(lists) ? lists : []);
    });
  });
}

async function deleteListAsAdmin(baseURL: string, page: Page, id: string) {
  const { socket } = await connectSocket(baseURL, await cookieHeader(page));
  try {
    const gone = waitForLists(socket);
    socket.emit('delete-item-list', id);
    await gone;
  } finally {
    socket.close();
  }
}

async function rejoinRoom(page: Page, roomCode: string) {
  await page.reload();
  await expect(page.getByTestId('lobby-dialog')).toBeVisible();
  await page.getByText(roomCode, { exact: true }).click();
  await expect(page.getByTestId('active-room-code')).toHaveText(roomCode);
}

test.describe('logistics standard item lists', () => {
  test('admin can save, rename, and delete a standard list from a room', async ({ page, request, baseURL }) => {
    test.setTimeout(90_000);
    await ensureAdmin(request);
    await page.goto('/');
    await loginThroughLobby(page, TEST_ADMIN_EMAIL, TEST_ADMIN_STABLE_PASSWORD);
    await expect(page.getByTestId('login-dialog')).toBeHidden();
    await enterRoom(page);

    const stamp = Date.now();
    const original = `mill-kit-${stamp}`;
    const renamed = `mill-kit-renamed-${stamp}`;
    await addItem(page, `lumber${stamp}`);
    await addItem(page, `stone${stamp}`);
    const listId = await saveStandardList(page, original);

    const panel = await openLogistics(page);
    await panel.getByTestId(`standard-list-rename-${listId}`).click();
    await panel.getByTestId('standard-list-rename-input').fill(renamed);
    await panel.getByTestId('standard-list-rename-confirm').click();
    await expect(panel.locator(`[data-testid="standard-list-row-${listId}"]`)).toContainText(renamed);

    await panel.getByTestId(`standard-list-delete-${listId}`).click();
    await expect(panel.locator(`[data-testid="standard-list-row-${listId}"]`)).toHaveCount(0);

    const { socket, lists } = await connectSocket(baseURL!, await cookieHeader(page));
    try {
      expect(lists.some((list) => list.id === listId)).toBeFalsy();
    } finally {
      socket.close();
    }
  });

  test('using a saved list in another room merges missing items and keeps existing ones', async ({
    page,
    request,
    browser,
    baseURL,
  }) => {
    test.setTimeout(90_000);
    await ensureAdmin(request);
    await page.goto('/');
    await loginThroughLobby(page, TEST_ADMIN_EMAIL, TEST_ADMIN_STABLE_PASSWORD);
    await expect(page.getByTestId('login-dialog')).toBeHidden();
    await enterRoom(page);

    const stamp = Date.now();
    const lumber = `lumber${stamp}`;
    const stone = `stone${stamp}`;
    const nails = `nails${stamp}`;
    await addItem(page, lumber);
    await addItem(page, stone);
    const listName = `shared-kit-${stamp}`;
    const listId = await saveStandardList(page, listName);

    const other = await browser.newContext();
    const roomB = await other.newPage();
    try {
      await createFreshRoom(roomB);
      await addItem(roomB, lumber);
      await addItem(roomB, nails);
      const panelB = await openLogistics(roomB);
      await panelB.getByTestId(`item-chip-${lumber}`).getByTitle('Change icon').click();
      await panelB.getByTestId(`item-chip-${lumber}`).getByTitle('Use 🌲').click();

      await expect(panelB.locator(`[data-testid="standard-list-row-${listId}"]`)).toBeVisible();
      await panelB.getByTestId(`standard-list-use-${listId}`).click();

      await expect(panelB.getByTestId(`item-chip-${lumber}`)).toBeVisible();
      await expect(panelB.getByTestId(`item-chip-${nails}`)).toBeVisible();
      await expect(panelB.getByTestId(`item-chip-${stone}`)).toBeVisible();
      await expect(panelB.getByTestId(`item-chip-${lumber}`)).toContainText(lumber);
      await expect(panelB.getByTestId(`item-chip-${lumber}`)).toContainText('🌲');
      await expect(panelB.getByTestId(`item-in-standard-${lumber}`)).toBeVisible();
      await expect(panelB.getByTestId(`item-in-standard-${stone}`)).toBeVisible();
      await expect(panelB.getByTestId(`item-chip-${nails}`)).toHaveAttribute('data-in-standard', 'false');
      await expect(panelB.getByTestId('standard-list-current')).toHaveText(listName);

      await panelB.getByTestId('standard-list-none').click();
      await expect(panelB.getByTestId('standard-list-current')).toHaveCount(0);
      await expect(panelB.getByTestId(`item-chip-${stone}`)).toBeVisible();
    } finally {
      await other.close();
      await deleteListAsAdmin(baseURL!, page, listId);
    }
  });

  test('quick stock adds only to checked buildings and respects capacity', async ({ page }) => {
    test.setTimeout(90_000);
    await createFreshRoom(page);
    await placeWarehouse(page, 3, 3);
    await placeWarehouse(page, 7, 3);
    const item = await addItem(page, `crate${Date.now()}`);
    const panel = await openLogistics(page);

    await expect(panel.getByTestId('quick-stock-add')).toBeDisabled();
    await expect(panel.getByTestId('quick-stock-hint')).toHaveText('Check items and buildings first');

    const rows = panel.locator('[data-testid^="building-row-"]');
    await expect(rows).toHaveCount(2);
    const firstKey = (await rows.nth(0).getAttribute('data-testid'))!.replace('building-row-', '');
    const secondKey = (await rows.nth(1).getAttribute('data-testid'))!.replace('building-row-', '');

    await panel.getByTestId(`item-check-${item}`).check();
    await panel.getByTestId(`building-check-${firstKey}`).check();
    await expect(panel.getByTestId('quick-stock-add')).toBeEnabled();

    await panel.getByTestId('quick-stock-preset-20').click();
    await panel.getByTestId('quick-stock-add').click();
    await expect(panel.getByTestId('quick-stock-result')).toContainText(`Added 20 crate`);
    await expect(panel.getByTestId(`building-stock-${firstKey}`)).toContainText('20 in stock');
    await expect(panel.getByTestId(`building-stock-${secondKey}`)).not.toContainText('in stock');

    await panel.getByTestId('quick-stock-preset-40').click();
    await panel.getByTestId('quick-stock-add').click();
    await expect(panel.getByTestId(`building-stock-${firstKey}`)).toContainText('60 in stock');
    await expect(panel.getByTestId(`building-stock-${secondKey}`)).not.toContainText('in stock');

    await panel.getByTestId('quick-stock-qty').fill('15');
    await panel.getByTestId('quick-stock-add').click();
    await expect(panel.getByTestId(`building-stock-${firstKey}`)).toContainText('75 in stock');

    await panel.getByTestId('quick-stock-qty').fill('250');
    await panel.getByTestId('quick-stock-add').click();
    await expect(panel.getByTestId(`building-stock-${firstKey}`)).toContainText('200 in stock');
    await expect(panel.getByTestId(`building-stock-${secondKey}`)).not.toContainText('in stock');

    await panel.getByTestId('quick-stock-preset-20').click();
    await panel.getByTestId('quick-stock-add').click();
    await expect(panel.getByTestId(`building-stock-${firstKey}`)).toContainText('200 in stock');
    await expect(panel.getByTestId('quick-stock-result')).toContainText('full');
    await expect(panel.getByTestId(`building-stock-${secondKey}`)).not.toContainText('in stock');

    await panel.getByTestId('quick-stock-qty').fill('0');
    await expect(panel.getByTestId('quick-stock-add')).toBeDisabled();
    await panel.getByTestId('quick-stock-qty').fill('-4');
    await expect(panel.getByTestId('quick-stock-add')).toBeDisabled();
    await panel.getByTestId('quick-stock-qty').fill('1.5');
    await expect(panel.getByTestId('quick-stock-add')).toBeDisabled();
    await panel.getByTestId('quick-stock-qty').fill('');
    await expect(panel.getByTestId('quick-stock-add')).toBeDisabled();
    await expect(panel.getByTestId(`building-stock-${firstKey}`)).toContainText('200 in stock');

    await panel.getByTestId('items-clear').click();
    await panel.getByTestId('buildings-clear').click();
    await expect(panel.getByTestId('quick-stock-add')).toBeDisabled();
    await expect(panel.getByTestId('quick-stock-hint')).toBeVisible();
  });

  test('item and building checks persist after reload', async ({ page }) => {
    test.setTimeout(90_000);
    const roomCode = await createFreshRoom(page);
    await placeWarehouse(page, 4, 4);
    const item = await addItem(page, `persist${Date.now()}`);
    const panel = await openLogistics(page);
    const row = panel.locator('[data-testid^="building-row-"]').first();
    const key = (await row.getAttribute('data-testid'))!.replace('building-row-', '');
    await panel.getByTestId(`item-check-${item}`).check();
    await panel.getByTestId(`building-check-${key}`).check();
    await expect(panel.getByTestId(`item-check-${item}`)).toBeChecked();
    await expect(panel.getByTestId(`building-check-${key}`)).toBeChecked();
    await page.waitForTimeout(400);

    await rejoinRoom(page, roomCode);
    const again = await openLogistics(page);
    await expect(again.getByTestId(`item-check-${item}`)).toBeChecked();
    await expect(again.getByTestId(`building-check-${key}`)).toBeChecked();
  });

  test('player and anonymous cannot delete a library list, admin can', async ({
    page,
    request,
    browser,
    baseURL,
  }) => {
    test.setTimeout(120_000);
    await ensureAdmin(request);
    const stamp = Date.now();
    const email = `lists-player-${stamp}@test.local`;
    const password = 'lists-player-pass';
    await createUser(request, {
      email,
      name: 'Lists Player',
      role: 'player',
      password,
      mustChangePassword: false,
    });

    await page.goto('/');
    await loginThroughLobby(page, TEST_ADMIN_EMAIL, TEST_ADMIN_STABLE_PASSWORD);
    await expect(page.getByTestId('login-dialog')).toBeHidden();
    await enterRoom(page);
    await addItem(page, `deny${stamp}`);
    const listName = `deny-list-${stamp}`;
    const listId = await saveStandardList(page, listName);

    const playerCtx = await browser.newContext();
    const player = await playerCtx.newPage();
    const anonCtx = await browser.newContext();
    const anon = await anonCtx.newPage();
    try {
      await player.goto('/');
      await loginThroughLobby(player, email, password);
      await expect(player.getByTestId('login-dialog')).toBeHidden();
      await enterRoom(player);
      const playerPanel = await openLogistics(player);
      await expect(playerPanel.locator(`[data-testid="standard-list-row-${listId}"]`)).toBeVisible();
      await expect(playerPanel.getByTestId(`standard-list-delete-${listId}`)).toHaveCount(0);

      const { socket: playerSocket } = await connectSocket(baseURL!, await cookieHeader(player));
      try {
        const denied = new Promise<{ event?: string }>((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('player delete was not denied')), 8_000);
          playerSocket.once('action-denied', (payload: { event?: string }) => {
            clearTimeout(timer);
            resolve(payload);
          });
        });
        playerSocket.emit('delete-item-list', listId);
        expect((await denied).event).toBe('delete-item-list');
      } finally {
        playerSocket.close();
      }

      await openLobby(anon);
      await anon.getByTestId('create-room-button').click();
      await expect(anon.getByTestId('lobby-dialog')).toBeHidden();
      const anonPanel = await openLogistics(anon);
      await expect(anonPanel.locator(`[data-testid="standard-list-row-${listId}"]`)).toBeVisible();
      await expect(anonPanel.getByTestId(`standard-list-delete-${listId}`)).toHaveCount(0);

      const { socket: anonSocket } = await connectSocket(baseURL!);
      try {
        const denied = new Promise<{ event?: string }>((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('anonymous delete was not denied')), 8_000);
          anonSocket.once('action-denied', (payload: { event?: string }) => {
            clearTimeout(timer);
            resolve(payload);
          });
        });
        anonSocket.emit('delete-item-list', listId);
        expect((await denied).event).toBe('delete-item-list');
      } finally {
        anonSocket.close();
      }

      const { socket: adminSocket, lists } = await connectSocket(baseURL!, await cookieHeader(page));
      try {
        expect(lists.some((list) => list.id === listId && list.name === listName)).toBeTruthy();
      } finally {
        adminSocket.close();
      }

      const panel = await openLogistics(page);
      await panel.getByTestId(`standard-list-delete-${listId}`).click();
      await expect(panel.locator(`[data-testid="standard-list-row-${listId}"]`)).toHaveCount(0);
    } finally {
      await playerCtx.close();
      await anonCtx.close();
    }
  });
});
