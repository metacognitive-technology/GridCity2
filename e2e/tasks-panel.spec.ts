import { expect, test } from '@playwright/test';
import { TEST_ADMIN_EMAIL, TEST_ADMIN_NAME, TEST_ADMIN_STABLE_PASSWORD } from './auth-constants';
import { CSRF, browserJson, createUser, ensureAdmin, enterRoom, loginThroughLobby } from './auth-helpers';

test('task panel adds a task beside the quick request button', async ({ page, request }) => {
  test.setTimeout(90_000);
  await ensureAdmin(request);
  await page.goto('/');
  await loginThroughLobby(page, TEST_ADMIN_EMAIL, TEST_ADMIN_STABLE_PASSWORD);
  await expect(page.getByTestId('login-dialog')).toBeHidden();
  await enterRoom(page);

  await expect(page.getByTestId('quick-task-button')).toBeVisible();
  await page.getByTestId('tasks-panel-toggle').click();
  await expect(page.getByTestId('tasks-panel')).toBeVisible();
  await expect(page.getByTestId('tasks-tab-mine')).toBeVisible();
  await expect(page.getByTestId('tasks-new')).toBeVisible();
  await expect(page.getByTestId('tasks-mine-quick')).toHaveText('New Request');

  const me = await browserJson(page, '/api/auth/me');
  const adminId = me.data.user.id as string;
  const title = `panel-new-${Date.now()}`;

  await page.getByTestId('tasks-new').click();
  await expect(page.getByTestId('task-dialog')).toBeVisible();
  await expect(page.getByTestId('task-dialog').getByRole('heading')).toHaveText('New task');
  await expect(page.getByTestId('task-assignee').locator(`option[value="${adminId}"]`)).toHaveCount(1);
  await expect(page.getByTestId('task-assignee')).toHaveValue(adminId);
  await page.getByTestId('task-title').fill(title);
  await page.getByTestId('task-save').click();
  await expect(page.getByTestId('task-dialog')).toHaveCount(0);

  const row = page.locator(`[data-testid="task-row"][data-title="${title}"]`);
  await expect(row).toBeVisible();
  await expect(row).toHaveAttribute('data-assignee', adminId);
  await expect(row).toHaveAttribute('data-source', 'form');
  await expect(row.getByTestId('task-assignee-label')).toHaveText(TEST_ADMIN_NAME);
  const created = row.getByTestId('task-created');
  await expect(created).toContainText(/Created .+ · 0 hours old/);
  await expect(created).toHaveAttribute('data-age-hours', '0');
  const status = row.getByTestId('task-status');
  await expect(status.locator('option')).toHaveText(['Started', 'In progress', 'Waiting', 'Done']);
  await status.selectOption('blocked');
  await expect(row).toHaveAttribute('data-status', 'blocked');
  await status.selectOption('in_progress');
  await expect(row).toHaveAttribute('data-status', 'in_progress');
  await status.selectOption('todo');
  await expect(row).toHaveAttribute('data-status', 'todo');

  const done = row.getByTestId('task-complete');
  await expect(done).toHaveText('Done');
  const borderWidth = await done.evaluate((el) => getComputedStyle(el).borderTopWidth);
  expect(Number.parseFloat(borderWidth)).toBeGreaterThan(0);
  await done.click();
  await expect(page.getByTestId('task-undo')).toBeVisible();
  await page.getByTestId('task-undo-button').click();
  await expect(row.getByTestId('task-complete')).toHaveText('Done');

  await page.getByTestId('tasks-mine-quick').click();
  await expect(page.getByTestId('quick-task-dialog')).toBeVisible();
  const quickZ = await page.getByTestId('quick-task-dialog').evaluate((el) => Number(getComputedStyle(el).zIndex));
  expect(quickZ).toBeGreaterThan(200);
  await expect(page.getByTestId('quick-task-dialog-title')).toHaveText('New Request for Grampa');
  await page.getByTestId('quick-task-dialog').getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByTestId('quick-task-dialog')).toHaveCount(0);

  await page.getByTestId('tasks-tab-all').click();
  await expect(page.getByTestId('tasks-new')).toBeVisible();
  await expect(page.getByTestId('tasks-all-quick')).toHaveText('New Request');
  await page.getByTestId('tasks-new').click();
  await expect(page.getByTestId('task-assignee')).toHaveValue('');
  await page.getByTestId('task-dialog').getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByTestId('quick-task-button')).toBeVisible();
});

test('keyword filter narrows task lists', async ({ page, request }) => {
  test.setTimeout(90_000);
  const session = await ensureAdmin(request);
  const adminId = session.user.id as string;
  const stamp = `kw${Date.now()}`;
  const other = await createUser(request, {
    email: `${stamp}@test.local`,
    name: `Plumber Pat ${stamp}`,
    role: 'player',
    password: 'plumber-pat-pass',
    mustChangePassword: false,
  });
  const paint = `${stamp} Paint the Barn`;
  const sweep = `${stamp} Sweep the shed`;
  const call = `${stamp} Call the plumber`;
  const cat = `${stamp} feed the cat`;
  const created = await request.post('/api/tasks', {
    headers: CSRF,
    data: { title: paint, description: 'needs cedar shingles', assigneeId: adminId },
  });
  expect(created.status()).toBe(201);
  const paintId = (await created.json()).task.id as string;
  expect((await request.post('/api/tasks', {
    headers: CSRF,
    data: { title: sweep, description: 'ordinary chore', assigneeId: adminId },
  })).status()).toBe(201);
  expect((await request.post('/api/tasks', {
    headers: CSRF,
    data: { title: call, description: 'kitchen leak', assigneeId: other.user.id },
  })).status()).toBe(201);
  expect((await request.post('/api/tasks/quick', {
    headers: CSRF,
    data: { title: cat, source: 'request', assigneeId: adminId },
  })).ok()).toBeTruthy();

  await page.goto('/');
  await loginThroughLobby(page, TEST_ADMIN_EMAIL, TEST_ADMIN_STABLE_PASSWORD);
  await expect(page.getByTestId('login-dialog')).toBeHidden();
  await enterRoom(page);
  await page.getByTestId('tasks-panel-toggle').click();
  await expect(page.getByTestId('tasks-panel')).toBeVisible();

  const row = (title: string) => page.locator(`[data-testid="task-row"][data-title="${title}"]`);
  const keyword = page.getByTestId('tasks-filter-keyword');
  await expect(keyword).toBeVisible();
  await expect(row(paint)).toBeVisible();
  await expect(row(sweep)).toBeVisible();
  await expect(row(cat)).toBeVisible();
  await expect(row(call)).toHaveCount(0);

  await keyword.fill('PAINT barn');
  await expect(row(paint)).toBeVisible();
  await expect(row(sweep)).toHaveCount(0);
  await expect(row(cat)).toHaveCount(0);

  await keyword.fill('shingles');
  await expect(row(paint)).toBeVisible();
  await expect(row(sweep)).toHaveCount(0);

  await keyword.fill('Request');
  await expect(row(cat)).toBeVisible();
  await expect(row(paint)).toHaveCount(0);

  await keyword.fill('paint shed');
  await expect(page.getByTestId('tasks-empty')).toHaveText('No matching tasks.');
  await expect(row(paint)).toHaveCount(0);
  await expect(row(sweep)).toHaveCount(0);

  await keyword.fill('');
  await expect(row(paint)).toBeVisible();
  await expect(row(sweep)).toBeVisible();

  await keyword.fill('shingles');
  await page.getByTestId('tasks-tab-all').click();
  await expect(keyword).toHaveValue('shingles');
  await expect(row(paint)).toBeVisible();
  await expect(row(sweep)).toHaveCount(0);
  await expect(row(call)).toHaveCount(0);

  await keyword.fill(`Plumber Pat ${stamp}`);
  await expect(row(call)).toBeVisible();
  await expect(row(paint)).toHaveCount(0);
  await expect(row(call).getByTestId('task-assignee-label')).toHaveText(`Plumber Pat ${stamp}`);

  await keyword.fill('');
  await page.getByTestId('projects-tab').click();
  await page.getByTestId('project-new').click();
  await expect(page.getByTestId('project-dialog')).toBeVisible();
  const projectFilter = page.getByTestId('project-task-filter');
  await projectFilter.fill('Paint the');
  const paintOption = page.getByRole('option', { name: paint });
  const sweepOption = page.getByRole('option', { name: sweep });
  await expect(paintOption).toBeVisible();
  await expect(sweepOption).toHaveCount(0);
  await paintOption.getByTestId('project-task-option').check();
  await projectFilter.fill('Sweep');
  await expect(paintOption).toHaveCount(0);
  await expect(sweepOption).toBeVisible();
  await projectFilter.fill('');
  await expect(paintOption.getByTestId('project-task-option')).toBeChecked();
  await page.getByTestId('project-dialog').getByRole('button', { name: 'Cancel' }).click();

  await page.getByTestId('goals-tab').click();
  await page.getByTestId('goal-new').click();
  await expect(page.getByTestId('goal-dialog')).toBeVisible();
  await expect(page.getByTestId('goal-task-filter')).toBeVisible();
  await expect(page.getByTestId('goal-project-list').locator('input[type="search"]')).toHaveCount(0);
  await page.getByTestId('goal-task-filter').fill('Paint the');
  await expect(page.getByRole('option', { name: paint })).toBeVisible();
  await expect(page.getByRole('option', { name: sweep })).toHaveCount(0);
  await page.getByTestId('goal-task-filter').press('Enter');
  await expect(page.getByTestId('goal-dialog')).toBeVisible();
  expect(paintId).toBeTruthy();
});
