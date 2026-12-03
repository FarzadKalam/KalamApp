import { instagramConversationsConfig } from './instagramConversationsConfig';
import { FieldType } from '../types';
export const instagramCommentsConfig = {
  ...instagramConversationsConfig,
  id: 'instagram_comments',
  table: 'instagram_comments',
  titles: { fa: 'کامنت‌های اینستاگرام', faSingular: 'کامنت اینستاگرام', en: 'Instagram Comments' },
  fields: instagramConversationsConfig.fields.filter(field => field.key !== 'last_message_preview').concat([
    { key: 'content_text', labels: { fa: 'متن کامنت', en: 'Comment' }, type: FieldType.TEXT },
  ]),
};
