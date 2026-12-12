import test from 'node:test';
import assert from 'node:assert/strict';
import {
  claimDueSchedules,
  computeNextRunAt,
  describeScheduleRecurrence,
  parseCronExpression,
  validateScheduleInput,
  type ScheduledAutomation,
} from '../scheduler.ts';

function buildBaseSchedule(
  overrides: Partial<ScheduledAutomation> = {}
): ScheduledAutomation {
  return {
    id: 'sched_test_1',
    name: 'Daily Executive Digest',
    objective: 'Summarize operational deadlines and produce a summary.',
    frequency: 'daily',
    timeOfDay: '09:00',
    timeZone: 'UTC',
    enabled: true,
    createdAt: '2026-01-10T00:00:00.000Z',
    updatedAt: '2026-01-10T00:00:00.000Z',
    runCount: 0,
    createdBy: 'operator@omniagent.local',
    modelId: 'gemini-4-hydrogen',
    roleId: 'general',
    documentsSnapshot: [],
    cloudLibrarySnapshot: [],
    notesSnapshot: [],
    ...overrides,
  };
}

test('computeNextRunAt calculates one_time, daily, weekly, monthly (with month-end clamp), and custom cron/interval', () => {
  const ref = new Date('2026-01-10T08:30:00.000Z'); // Saturday

  // One-time
  assert.equal(
    computeNextRunAt(
      buildBaseSchedule({
        frequency: 'one_time',
        runAtIso: '2026-01-10T09:15:00.000Z',
      }),
      ref
    ),
    '2026-01-10T09:15:00.000Z'
  );

  // Daily (09:00 same day because 08:30 < 09:00)
  assert.equal(
    computeNextRunAt(buildBaseSchedule({ frequency: 'daily', timeOfDay: '09:00' }), ref),
    '2026-01-10T09:00:00.000Z'
  );

  // Daily after 09:00 moves to next day
  assert.equal(
    computeNextRunAt(
      buildBaseSchedule({ frequency: 'daily', timeOfDay: '08:00' }),
      ref
    ),
    '2026-01-11T08:00:00.000Z'
  );

  // Weekly (Monday = 1 from Saturday Jan 10 -> Monday Jan 12)
  assert.equal(
    computeNextRunAt(
      buildBaseSchedule({
        frequency: 'weekly',
        daysOfWeek: [1, 4],
        timeOfDay: '10:30',
      }),
      ref
    ),
    '2026-01-12T10:30:00.000Z'
  );

  // Monthly clamped cleanly to Feb 28 for dayOfMonth=31
  assert.equal(
    computeNextRunAt(
      buildBaseSchedule({
        frequency: 'monthly',
        dayOfMonth: 31,
        timeOfDay: '12:00',
      }),
      new Date('2026-02-05T10:00:00.000Z')
    ),
    '2026-02-28T12:00:00.000Z'
  );

  // Custom interval minutes
  assert.equal(
    computeNextRunAt(
      buildBaseSchedule({
        frequency: 'custom',
        customIntervalMinutes: 15,
      }),
      ref
    ),
    '2026-01-10T08:45:00.000Z'
  );

  // Custom cron expression */15 * * * *
  assert.equal(
    computeNextRunAt(
      buildBaseSchedule({
        frequency: 'custom',
        cronExpression: '*/15 * * * *',
      }),
      ref
    ),
    '2026-01-10T08:45:00.000Z'
  );
});

test('parseCronExpression validates standard 5-field expressions and rejects malformed inputs', () => {
  const valid = parseCronExpression('0,30 9-17 * * 1-5');
  assert.ok(valid);
  assert.equal(valid.minutes.has(0), true);
  assert.equal(valid.minutes.has(30), true);
  assert.equal(valid.hours.has(9), true);
  assert.equal(valid.hours.has(18), false);
  assert.equal(valid.daysOfWeek.has(0), false);

  assert.equal(parseCronExpression('* * *'), null);
  assert.equal(parseCronExpression('99 * * * *'), null);
});

test('claimDueSchedules triggers due jobs atomically, advances recurring runs, and prevents duplicate active runs', () => {
  const nowIso = '2026-01-10T09:00:05.000Z';
  const oneTime = buildBaseSchedule({
    id: 'sched_once',
    frequency: 'one_time',
    runAtIso: '2026-01-10T09:00:00.000Z',
    nextRunAt: '2026-01-10T09:00:00.000Z',
  });
  const recurring = buildBaseSchedule({
    id: 'sched_daily',
    frequency: 'daily',
    timeOfDay: '09:00',
    nextRunAt: '2026-01-10T09:00:00.000Z',
  });
  const alreadyActive = buildBaseSchedule({
    id: 'sched_busy',
    frequency: 'custom',
    customIntervalMinutes: 5,
    nextRunAt: '2026-01-10T09:00:00.000Z',
    activeRunTaskId: 'task_running_1',
  });

  const activeIds = new Set(['task_running_1']);
  const firstTick = claimDueSchedules([oneTime, recurring, alreadyActive], nowIso, activeIds);

  assert.equal(firstTick.claims.length, 2);
  assert.equal(firstTick.claims[0].idempotencyKey, 'sched:sched_once:2026-01-10T09:00:00.000Z');
  assert.equal(firstTick.updatedSchedules[0].enabled, false);
  assert.equal(firstTick.updatedSchedules[0].nextRunAt, undefined);
  assert.equal(firstTick.updatedSchedules[1].enabled, true);
  assert.equal(firstTick.updatedSchedules[1].nextRunAt, '2026-01-11T09:00:00.000Z');
  assert.equal(firstTick.updatedSchedules[2].runCount, 0);

  // Second immediate tick must yield 0 claims (no duplicates)
  const secondTick = claimDueSchedules(firstTick.updatedSchedules, nowIso, activeIds);
  assert.equal(secondTick.claims.length, 0);
});

test('validateScheduleInput & describeScheduleRecurrence handle all schedule variants', () => {
  assert.equal(
    validateScheduleInput({
      name: 'Morning Brief',
      objective: 'Analyze notes',
      frequency: 'custom',
      cronExpression: 'invalid cron',
    }).valid,
    false
  );
  assert.equal(
    validateScheduleInput({
      name: 'Morning Brief',
      objective: 'Analyze notes',
      frequency: 'daily',
      timeOfDay: '08:30',
    }).valid,
    true
  );
  assert.match(
    describeScheduleRecurrence(
      buildBaseSchedule({ frequency: 'weekly', daysOfWeek: [1, 3], timeOfDay: '08:00' })
    ),
    /Weekly \(Mon, Wed\) at 08:00/
  );
});
