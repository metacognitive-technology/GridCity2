import type { CheckResult } from '../../shared/taskCriteria';

export type TaskComment = {
  id: string;
  authorId: string | null;
  authorName: string | null;
  body: string;
  createdAt: number;
};

export type DueBucket = 'overdue' | 'today' | 'soon' | 'later' | 'none';

export type TaskItem = {
  id: string;
  title: string;
  description: string;
  kind: 'real_world' | 'in_game';
  status: 'todo' | 'in_progress' | 'blocked' | 'done' | 'cancelled';
  priority: 'low' | 'medium' | 'high';
  dueDate: string | null;
  dueBucket: DueBucket;
  assigneeId: string | null;
  assigneeName: string | null;
  createdById: string | null;
  source: 'form' | 'quick' | 'bot';
  recurrence: 'none' | 'daily' | 'weekly' | 'monthly';
  worldId: string | null;
  aimX: number | null;
  aimY: number | null;
  criteria: unknown;
  checkState: CheckResult | null;
  completedBy: string | null;
  completedAt: number | null;
  archivedAt: number | null;
  createdAt: number;
  updatedAt: number;
  comments: TaskComment[];
  goalIds: string[];
  projectIds: string[];
  tags: string[];
};

export const TASK_TAGS = ['Request', 'Idea'] as const;
export type TaskTag = (typeof TASK_TAGS)[number];

export function isTaskTag(value: unknown): value is TaskTag {
  return value === 'Request' || value === 'Idea';
}

export type GoalItem = {
  id: string;
  title: string;
  description: string;
  status: 'active' | 'achieved' | 'paused' | 'cancelled';
  ownerId: string | null;
  dueDate: string | null;
  progressMode: 'auto' | 'manual';
  targetAmount: number | null;
  currentAmount: number | null;
  unit: string | null;
  icon: string | null;
  progress: number | null;
  projectIds: string[];
  taskIds: string[];
};

export type ProjectItem = {
  id: string;
  name: string;
  description: string;
  status: 'draft' | 'active' | 'on_hold' | 'completed' | 'cancelled';
  ownerId: string | null;
  startDate: string | null;
  endDate: string | null;
  progress: number | null;
  taskIds: string[];
  goalIds: string[];
};

export type PersonOption = { id: string; name: string };

const BUCKET_RANK: Record<DueBucket, number> = {
  overdue: 0,
  today: 1,
  soon: 2,
  later: 3,
  none: 4,
};

const PRIORITY_RANK = { high: 0, medium: 1, low: 2 };

/** Case-insensitive A–Z, with 2 before 10. */
export function compareText(a: string, b: string): number {
  return a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });
}

/** Every word in `keyword` must appear in `text`. Matching ignores case. */
export function taskStatusLabel(status: string): string {
  if (status === 'todo') return 'Started';
  if (status === 'in_progress') return 'In progress';
  if (status === 'blocked') return 'Waiting';
  if (status === 'done') return 'Done';
  if (status === 'cancelled') return 'Cancelled';
  return status;
}

export function textMatchesKeyword(text: string, keyword: string): boolean {
  const tokens = keyword.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;
  const haystack = text.toLowerCase();
  return tokens.every((token) => haystack.includes(token));
}

/** Title, notes, assignee, and tags. An empty keyword matches every task. */
export function taskMatchesKeyword(
  task: Pick<TaskItem, 'title' | 'description' | 'assigneeName' | 'tags'>,
  keyword: string,
): boolean {
  return textMatchesKeyword(
    [task.title, task.description, task.assigneeName || 'Unassigned', ...(task.tags || [])].join('\n'),
    keyword,
  );
}

/** Overdue, today, soon, later by due date, then undated by priority. */
export function sortMyTasks(tasks: TaskItem[]): TaskItem[] {
  return tasks.slice().sort((a, b) => {
    const bucket = (BUCKET_RANK[a.dueBucket] ?? 4) - (BUCKET_RANK[b.dueBucket] ?? 4);
    if (bucket) return bucket;
    if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) return a.dueDate < b.dueDate ? -1 : 1;
    return (PRIORITY_RANK[a.priority] ?? 1) - (PRIORITY_RANK[b.priority] ?? 1);
  });
}
