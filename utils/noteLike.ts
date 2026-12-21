import type { SupabaseClient } from '@supabase/supabase-js';
import { likeReceiptMapFromBox } from './messageReceipts';
import { isMissingRpcError } from './notificationConversationRpc';

export const buildOptimisticNoteLikeMetadata = (
  rawMetadata: unknown,
  userId: string,
  userName: string,
  nextLiked?: boolean,
) => {
  const metadata = rawMetadata && typeof rawMetadata === 'object' && !Array.isArray(rawMetadata)
    ? { ...(rawMetadata as Record<string, any>) }
    : {};
  const likes = { ...likeReceiptMapFromBox(metadata) };
  const currentlyLiked = Boolean(likes[userId]);
  const liked = typeof nextLiked === 'boolean' ? nextLiked : !currentlyLiked;

  if (liked) {
    likes[userId] = {
      user_id: userId,
      user_name: String(userName || '').trim() || 'کاربر سازمان',
      liked_at: new Date().toISOString(),
    };
  } else {
    delete likes[userId];
  }

  return {
    liked,
    likes,
    metadata: { ...metadata, likes },
  };
};

/**
 * Toggles a note reaction via the SECURITY DEFINER RPC so recipients can like
 * another user's message without bypassing author-only note content policies.
 */
export const persistNoteLike = async (
  supabase: Pick<SupabaseClient<any, 'public', any>, 'rpc' | 'from'>,
  params: {
    noteId: string;
    userId: string;
    userName: string;
    rawMetadata: unknown;
    liked: boolean;
  },
) => {
  const { noteId, userId, userName, rawMetadata, liked } = params;
  const optimistic = buildOptimisticNoteLikeMetadata(rawMetadata, userId, userName, liked);

  const rpcResult = await supabase.rpc('kalam_toggle_note_like', {
    p_note_id: noteId,
    p_liked: liked,
  });

  if (!rpcResult.error && rpcResult.data && typeof rpcResult.data === 'object') {
    const serverLikes = (rpcResult.data as any).likes;
    const resolvedLikes = serverLikes && typeof serverLikes === 'object' ? serverLikes : optimistic.likes;
    return {
      liked: Boolean((rpcResult.data as any).liked ?? liked),
      likes: resolvedLikes as Record<string, any>,
      metadata: { ...optimistic.metadata, likes: resolvedLikes },
    };
  }

  if (rpcResult.error && !isMissingRpcError(rpcResult.error)) {
    throw rpcResult.error;
  }

  const updateResult = await supabase
    .from('notes')
    .update({ metadata: optimistic.metadata })
    .eq('id', noteId)
    .select('id');

  if (updateResult.error) throw updateResult.error;
  if (!Array.isArray(updateResult.data) || updateResult.data.length === 0) {
    throw new Error('امکان ثبت پسندیدن برای این پیام وجود ندارد.');
  }

  return optimistic;
};
