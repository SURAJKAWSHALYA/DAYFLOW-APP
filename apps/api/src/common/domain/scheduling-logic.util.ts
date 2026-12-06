import { PlanningTier, TASK_PRIORITY_WEIGHT, TaskPriority } from '@dayflow/shared';

export interface TimeBlock {
  id?: string;
  taskId?: string;
  startAt: Date;
  endAt: Date;
}

export interface PlanningCandidate {
  taskId: string;
  title: string;
  priority: TaskPriority;
  planningTier: PlanningTier;
  estimatedMinutes: number;
  dueAt?: Date | null;
}

export interface SuggestedBlock {
  taskId: string;
  title: string;
  startAt: Date;
  endAt: Date;
  estimatedMinutes: number;
}

export interface PlanningSuggestionResult {
  suggestedBlocks: SuggestedBlock[];
  overflowTasks: PlanningCandidate[];
  availableMinutes: number;
  maxRealisticMinutes: number;
  plannedMinutes: number;
}

const TIER_WEIGHT: Record<PlanningTier, number> = {
  [PlanningTier.MUST_DO]: 3,
  [PlanningTier.SHOULD_DO]: 2,
  [PlanningTier.COULD_DO]: 1,
};

/**
 * Checks whether two time intervals [startA, endA) and [startB, endB) overlap.
 */
export function doIntervalsOverlap(
  startA: Date,
  endA: Date,
  startB: Date,
  endB: Date,
): boolean {
  return startA.getTime() < endB.getTime() && endA.getTime() > startB.getTime();
}

/**
 * Returns all existing blocks that conflict with the candidate [startAt, endAt).
 */
export function findConflictingBlocks<T extends TimeBlock>(
  candidateStart: Date,
  candidateEnd: Date,
  existingBlocks: T[],
  excludeBlockId?: string,
): T[] {
  return existingBlocks.filter((block) => {
    if (excludeBlockId && block.id === excludeBlockId) return false;
    return doIntervalsOverlap(candidateStart, candidateEnd, block.startAt, block.endAt);
  });
}

/**
 * Generates a realistic schedule for a target day:
 * - Subtracts existing fixed blocks from working window
 * - Caps total suggested work at 85% of free time
 * - Inserts 10-minute break buffers after blocks >= 45 minutes
 * - Marks tasks that don't fit as overflow instead of forcing overlaps
 */
export function generateRealisticSchedule(params: {
  workStartUtc: Date;
  workEndUtc: Date;
  existingBlocks: TimeBlock[];
  candidates: PlanningCandidate[];
}): PlanningSuggestionResult {
  const { workStartUtc, workEndUtc, existingBlocks, candidates } = params;

  const sortedExisting = [...existingBlocks]
    .filter((b) => doIntervalsOverlap(b.startAt, b.endAt, workStartUtc, workEndUtc))
    .sort((a, b) => a.startAt.getTime() - b.startAt.getTime());

  // Compute free intervals within [workStartUtc, workEndUtc]
  const freeIntervals: Array<{ start: number; end: number }> = [];
  let cursor = workStartUtc.getTime();
  const windowEnd = workEndUtc.getTime();

  for (const block of sortedExisting) {
    const bStart = Math.max(block.startAt.getTime(), workStartUtc.getTime());
    const bEnd = Math.min(block.endAt.getTime(), windowEnd);
    if (bStart > cursor) {
      freeIntervals.push({ start: cursor, end: bStart });
    }
    cursor = Math.max(cursor, bEnd);
  }
  if (cursor < windowEnd) {
    freeIntervals.push({ start: cursor, end: windowEnd });
  }

  const availableMinutes = Math.floor(
    freeIntervals.reduce((sum, iv) => sum + (iv.end - iv.start) / 60000, 0),
  );
  const maxRealisticMinutes = Math.floor(availableMinutes * 0.85);

  const sortedCandidates = [...candidates].sort((a, b) => {
    const tierDiff = TIER_WEIGHT[b.planningTier] - TIER_WEIGHT[a.planningTier];
    if (tierDiff !== 0) return tierDiff;
    const prioDiff = TASK_PRIORITY_WEIGHT[b.priority] - TASK_PRIORITY_WEIGHT[a.priority];
    if (prioDiff !== 0) return prioDiff;
    const dueA = a.dueAt ? a.dueAt.getTime() : Number.MAX_SAFE_INTEGER;
    const dueB = b.dueAt ? b.dueAt.getTime() : Number.MAX_SAFE_INTEGER;
    return dueA - dueB;
  });

  const suggestedBlocks: SuggestedBlock[] = [];
  const overflowTasks: PlanningCandidate[] = [];
  let plannedMinutes = 0;

  for (const task of sortedCandidates) {
    const durationMin = Math.max(5, task.estimatedMinutes || 30);
    if (plannedMinutes + durationMin > maxRealisticMinutes) {
      overflowTasks.push(task);
      continue;
    }

    const durationMs = durationMin * 60000;
    const breakMs = durationMin >= 45 ? 10 * 60000 : 0;
    let placed = false;

    for (const iv of freeIntervals) {
      if (iv.end - iv.start >= durationMs) {
        const blockStart = new Date(iv.start);
        const blockEnd = new Date(iv.start + durationMs);
        suggestedBlocks.push({
          taskId: task.taskId,
          title: task.title,
          startAt: blockStart,
          endAt: blockEnd,
          estimatedMinutes: durationMin,
        });
        iv.start = Math.min(iv.end, iv.start + durationMs + breakMs);
        plannedMinutes += durationMin;
        placed = true;
        break;
      }
    }

    if (!placed) {
      overflowTasks.push(task);
    }
  }

  return {
    suggestedBlocks,
    overflowTasks,
    availableMinutes,
    maxRealisticMinutes,
    plannedMinutes,
  };
}
