import { describe, expect, it, vi } from 'vitest';
import { buildOptimisticNoteLikeMetadata, persistNoteLike } from './noteLike';

describe('note like persistence', () => {
  it('toggles like state via kalam_toggle_note_like RPC and preserves existing likes', async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: {
        liked: true,
        likes: {
          'user-1': { user_id: 'user-1', user_name: 'علی', liked_at: '2026-12-21T10:00:00Z' },
          'user-2': { user_id: 'user-2', user_name: 'سارا', liked_at: '2026-12-21T11:00:00Z' },
        },
        count: 2,
      },
      error: null,
    });
    const from = vi.fn();

    const result = await persistNoteLike({ rpc, from } as any, {
      noteId: 'note-1',
      userId: 'user-2',
      userName: 'سارا',
      rawMetadata: { likes: { 'user-1': { user_id: 'user-1', user_name: 'علی' } } },
      liked: true,
    });

    expect(rpc).toHaveBeenCalledWith('kalam_toggle_note_like', { p_note_id: 'note-1', p_liked: true });
    expect(from).not.toHaveBeenCalled();
    expect(result.liked).toBe(true);
    expect(Object.keys(result.likes)).toEqual(['user-1', 'user-2']);
  });

  it('throws when rolling-deploy fallback updates zero rows due to RLS instead of silently reverting later', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.kalam_toggle_note_like' } });
    const select = vi.fn().mockResolvedValue({ data: [], error: null });
    const eq = vi.fn().mockReturnValue({ select });
    const update = vi.fn().mockReturnValue({ eq });
    const from = vi.fn().mockReturnValue({ update });

    await expect(persistNoteLike({ rpc, from } as any, {
      noteId: 'note-1',
      userId: 'user-2',
      userName: 'سارا',
      rawMetadata: {},
      liked: true,
    })).rejects.toThrow('امکان ثبت پسندیدن برای این پیام وجود ندارد.');
  });

  it('builds optimistic metadata for both adding and removing a reaction', () => {
    const added = buildOptimisticNoteLikeMetadata({}, 'user-1', 'کاربر', true);
    expect(added.liked).toBe(true);
    expect(added.likes['user-1']).toMatchObject({ user_id: 'user-1', user_name: 'کاربر' });

    const removed = buildOptimisticNoteLikeMetadata(added.metadata, 'user-1', 'کاربر', false);
    expect(removed.liked).toBe(false);
    expect(removed.likes['user-1']).toBeUndefined();
  });
});
