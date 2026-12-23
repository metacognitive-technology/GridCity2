import assert from 'node:assert/strict';
import test from 'node:test';
import { taskMatchesKeyword, taskStatusLabel, textMatchesKeyword } from './types';

test('keyword words are case-insensitive and all required', () => {
  assert.equal(textMatchesKeyword('Paint the Barn', 'paint barn'), true);
  assert.equal(textMatchesKeyword('Paint the Barn', 'PAINT'), true);
  assert.equal(textMatchesKeyword('Paint the Barn', 'paint shed'), false);
  assert.equal(textMatchesKeyword('Paint the Barn', '   '), true);
  assert.equal(textMatchesKeyword('item 10', 'item 1'), true);
});

test('task keyword searches title, notes, assignee, and tags', () => {
  const task = {
    title: 'Paint the barn',
    description: 'needs cedar shingles',
    assigneeName: 'Pat',
    tags: ['Request'],
  };
  assert.equal(taskMatchesKeyword(task, 'shingles'), true);
  assert.equal(taskMatchesKeyword(task, 'barn shingles'), true);
  assert.equal(taskMatchesKeyword(task, 'pat'), true);
  assert.equal(taskMatchesKeyword(task, 'request'), true);
  assert.equal(taskMatchesKeyword(task, 'shed'), false);
  assert.equal(taskMatchesKeyword({ ...task, assigneeName: null, tags: [] }, 'unassigned'), true);
});

test('task status labels', () => {
  assert.equal(taskStatusLabel('todo'), 'Started');
  assert.equal(taskStatusLabel('in_progress'), 'In progress');
  assert.equal(taskStatusLabel('blocked'), 'Waiting');
  assert.equal(taskStatusLabel('done'), 'Done');
});
