import { describe, expect, it } from 'vitest';
import { applyLiveRowChangesToKanbanColumns, applyLiveRowChangesToRows } from './moduleListLiveRows';

const columns = () => ({
  todo: { rows: [{ id: 'a', status: 'todo', name: 'A' }, { id: 'b', status: 'todo', name: 'B' }], total: 2, loading: false },
  done: { rows: [{ id: 'c', status: 'done', name: 'C' }], total: 5, loading: false },
});

describe('applyLiveRowChangesToRows', () => {
  it('patches rows in place and keeps unrelated rows', () => {
    const rows = [{ id: '1', name: 'x', extra: 1 }, { id: '2', name: 'y' }];
    const next = applyLiveRowChangesToRows(rows, [{ id: '1', row: { id: '1', name: 'z' } }]);
    expect(next).toEqual([{ id: '1', name: 'z', extra: 1 }, { id: '2', name: 'y' }]);
    expect(next[1]).toBe(rows[1]);
  });

  it('removes rows that no longer match and returns the same array when nothing applies', () => {
    const rows = [{ id: '1' }, { id: '2' }];
    expect(applyLiveRowChangesToRows(rows, [{ id: '2', row: null }])).toEqual([{ id: '1' }]);
    expect(applyLiveRowChangesToRows(rows, [{ id: '9', row: { id: '9' } }])).toBe(rows);
  });

  it('prepends inserted rows only when allowed', () => {
    const rows = [{ id: '1' }];
    const change = { id: '2', row: { id: '2' }, action: 'insert' };
    expect(applyLiveRowChangesToRows(rows, [change])).toBe(rows);
    expect(applyLiveRowChangesToRows(rows, [change], { insertMissing: true })).toEqual([{ id: '2' }, { id: '1' }]);
  });
});

describe('applyLiveRowChangesToKanbanColumns', () => {
  it('replaces a card in place when its group does not change', () => {
    const source = columns();
    const next = applyLiveRowChangesToKanbanColumns(source, [{ id: 'b', row: { id: 'b', status: 'todo', name: 'B2' } }], 'status');
    expect(next.todo.rows.map((row) => row.name)).toEqual(['A', 'B2']);
    expect(next.done).toBe(source.done);
    expect(source.todo.rows[1].name).toBe('B');
  });

  it('moves a card to the top of the new column and fixes counters', () => {
    const next = applyLiveRowChangesToKanbanColumns(columns(), [{ id: 'a', row: { id: 'a', status: 'done' } }], 'status');
    expect(next.todo.rows.map((row) => row.id)).toEqual(['b']);
    expect(next.todo.total).toBe(1);
    expect(next.done.rows.map((row) => row.id)).toEqual(['a', 'c']);
    expect(next.done.rows[0].name).toBe('A');
    expect(next.done.total).toBe(6);
  });

  it('removes deleted or filtered-out cards', () => {
    const next = applyLiveRowChangesToKanbanColumns(columns(), [{ id: 'c', row: null }], 'status');
    expect(next.done.rows).toEqual([]);
    expect(next.done.total).toBe(4);
  });

  it('adds unseen records only for inserts', () => {
    const source = columns();
    expect(applyLiveRowChangesToKanbanColumns(source, [{ id: 'z', row: { id: 'z', status: 'todo' }, action: 'update' }], 'status')).toBe(source);
    const next = applyLiveRowChangesToKanbanColumns(source, [{ id: 'z', row: { id: 'z', status: 'todo' }, action: 'insert' }], 'status');
    expect(next.todo.rows[0].id).toBe('z');
    expect(next.todo.total).toBe(3);
  });

  it('drops a card whose new group has no column', () => {
    const next = applyLiveRowChangesToKanbanColumns(columns(), [{ id: 'a', row: { id: 'a', status: 'archived' } }], 'status');
    expect(next.todo.rows.map((row) => row.id)).toEqual(['b']);
    expect(next.todo.total).toBe(1);
  });
});
