export type InstagramProviderOperation = {
  method: 'GET' | 'POST';
  path: string;
};

export type InstagramProviderDefinition = {
  key: string;
  label: string;
  defaultBaseUrl: string;
  apiBaseUrlRequired: boolean;
  apiBaseUrlPlaceholder: string;
  apiKeyHeader: string;
  apiKeyLabel: string;
  operations: Record<'sync_accounts' | 'list_posts' | 'send_message' | 'send_generic_template' | 'reply_comment' | 'get_connect_url' | 'show_profile' | 'follow_status' | 'oauth_status' | 'send_attachment' | 'send_image' | 'private_reply' | 'list_stories' | 'get_profile' | 'conversation_conversations' | 'conversation_messages' | 'conversation_message' | 'upload_photo' | 'publish_content', InstagramProviderOperation>;
};

// هر سرویس‌دهندهٔ جدید فقط با یک adapter مستقل به این رجیستری افزوده می‌شود؛
// مدل داده و رابط کاربری به نام یک سرویس‌دهنده وابسته نیستند.
export const instagramProviderRegistry: Record<string, InstagramProviderDefinition> = {
  boxapi: {
    key: 'boxapi',
    label: 'اتصال رسمی اینستاگرام',
    defaultBaseUrl: 'https://api.sendbox.chat/api/v1',
    apiBaseUrlRequired: true,
    apiBaseUrlPlaceholder: 'https://api.sendbox.chat/api/v1',
    apiKeyHeader: 'X-Api-Key',
    apiKeyLabel: 'کلید API اتصال اینستاگرام',
    operations: {
      upload_photo: { method: 'POST', path: '/service/uploads' },
      publish_content: { method: 'POST', path: '/service/actions/publish-content' },
      conversation_conversations: {method:'POST',path:'/service/actions/conversation_conversations'},
      conversation_messages: {method:'POST',path:'/service/actions/conversation_messages'},
      conversation_message: {method:'POST',path:'/service/actions/conversation_message'},
      sync_accounts: { method: 'GET', path: '/service/accounts' },
      list_posts: { method: 'POST', path: '/service/actions/list_posts' },
      send_message: { method: 'POST', path: '/service/actions/send_message' },
      send_generic_template: { method: 'POST', path: '/service/actions/send_generic_template' },
      reply_comment: { method: 'POST', path: '/service/actions/reply_comment' },
      get_connect_url: { method: 'GET', path: '/service/info' },
      oauth_status: { method: 'GET', path: '/service/instagram/oauth-login/status' },
      send_attachment: { method: 'POST', path: '/service/actions/send_attachment' },
      send_image: { method: 'POST', path: '/service/actions/send_image' },
      private_reply: { method: 'POST', path: '/service/actions/private_reply' },
      list_stories: { method: 'POST', path: '/service/actions/list_stories' },
      get_profile: { method: 'POST', path: '/service/actions/get_profile' },
      show_profile: { method: 'POST', path: '/service/actions/show_profile' },
      follow_status: { method: 'POST', path: '/service/actions/follow_status' },
    },
  },
};

export const listInstagramProviders = () => Object.values(instagramProviderRegistry).map(({ key, label, defaultBaseUrl, apiKeyLabel, apiBaseUrlRequired, apiBaseUrlPlaceholder }) => ({ key, label, defaultBaseUrl, apiKeyLabel, apiBaseUrlRequired, apiBaseUrlPlaceholder }));

export const getInstagramProvider = (key: string) => instagramProviderRegistry[String(key || '').trim()];
