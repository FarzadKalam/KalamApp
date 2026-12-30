import type { McpAuthContext, McpStorageAdapter } from './mcp-runtime.ts';

type Args = Record<string, unknown>;
type FeatureGate = (key: string) => boolean;
const id = { type: 'string', format: 'uuid' };
const page = { limit: { type: 'integer', minimum: 1, maximum: 50 }, afterId: id };
const channels = { enum: ['instagram', 'bot_group', 'bot_direct', 'whatsapp'] };
const tools = [
  { name: 'list_instagram_direct_settings', description:'پیج‌های مجاز و تنظیمات ویترین و دکمه‌های دایرکت. برای قوانین پاسخ خودکار list_workflows را ببین.',
    properties: page, required: [] },
  { name: 'save_instagram_direct_settings', description:'جایگزینی ویترین و حداکثر سه دکمهٔ پیج. ابتدا تنظیمات را بخوان. برای حذف ویترین مقدار null بده.',
    properties:{accountId:id, expectedUpdatedAt:{type:'string'},catalogId:{type:['string','null']},
      buttons:{type:'array',maxItems:3,items:{type:'object',properties:{title:{type:'string'},url:{type:'string'}},required:['title','url'],additionalProperties:false}}},
    required:['accountId','expectedUpdatedAt','catalogId','buttons'], write:true },
  { name: 'run_saved_report', description: 'اجرای زندهٔ گزارش ذخیره‌شده با مجوز کاربر.',
    properties: { reportId: id }, required: ['reportId'] },
  { name: 'list_message_conversations', description: 'فهرست گفتگوهای قابل مشاهدهٔ صندوق پیام.',
    properties: { channel: channels, ...page }, required: ['channel'] },
  { name: 'list_conversation_messages', description: 'خواندن پیام‌های یک گفتگوی مجاز با صفحه‌بندی.',
    properties: { channel: channels, conversationId: id, limit: page.limit, beforeId: id, beforeAt: { type: 'string', format: 'date-time' } }, required: ['channel', 'conversationId'] },
  { name: 'reply_to_conversation', description: 'ارسال متن به گفتگوی مجاز طبق درخواست صریح کاربر.',
    properties: { channel: channels, conversationId: id, text: { type: 'string', maxLength: 2000 } },
    required: ['channel', 'conversationId', 'text'], write: true },
  { name: 'send_record_file', description: 'ارسال یک فایل مجاز رکورد به گفتگوی انتخاب‌شده.',
    properties: { channel: channels, conversationId: id, moduleId: { type: 'string' }, recordId: id, fileId: id,
      caption: { type: 'string', maxLength: 900 } },
    required: ['channel', 'conversationId', 'moduleId', 'recordId', 'fileId'], write: true },
  { name: 'forward_conversation_attachment', description: 'فوروارد پیوست ذخیره‌شدهٔ پیام مجاز به گفتگوی دیگر.',
    properties: { sourceChannel: channels, sourceConversationId: id, messageId: id,
      destinationChannel: channels, destinationConversationId: id },
    required: ['sourceChannel', 'sourceConversationId', 'messageId', 'destinationChannel', 'destinationConversationId'], write: true },
  { name: 'forward_conversation_text', description: 'فوروارد متن یک پیام مجاز به گفتگوی مقصد به درخواست صریح کاربر.',
    properties: { sourceChannel: channels, sourceConversationId: id, messageId: id,
      destinationChannel: channels, destinationConversationId: id },
    required: ['sourceChannel', 'sourceConversationId', 'messageId', 'destinationChannel', 'destinationConversationId'], write: true },
  { name: 'create_instagram_direct_rule_draft', description: 'ساخت پیش‌نویس غیرفعال پاسخ خودکار برای ریپلای استوری یا پاسخ به کامنت پست و ریلز. یکی از storyUrl یا postUrl را بده.',
    properties: { name: { type: 'string' }, storyUrl: { type: 'string' }, postUrl: {type:'string'}, message: { type: 'string' } },
    required: ['name', 'message'], write: true },
  { name: 'list_goals', description: 'فهرست اهداف ماژول‌های مجاز.',
    properties: page, required: [] },
  { name: 'list_internal_chat_groups', description: 'فهرست گروه‌های چت داخلی که کاربر عضو آن‌هاست یا اجازهٔ مشاهده دارد.',
    properties: page, required: [] },
  { name: 'list_organization_chart', description: 'فهرست نقش‌ها و سلسله‌مراتب چارت سازمان مجاز.',
    properties: page, required: [] },
  { name: 'get_workflow_details', description: 'مشاهدهٔ اطلاعات، نوع شرط‌ها و نوع اقدام‌های یک گردش‌کار.',
    properties: { workflowId: id }, required: ['workflowId'] },
  { name: 'set_workflow_active', description: 'فعال یا غیرفعال کردن گردش‌کار پس از درخواست صریح کاربر. ابتدا جزئیات و زمان تغییر را بخوان.',
    properties: { workflowId: id, active: { type: 'boolean' }, expectedUpdatedAt: { type: 'string', format: 'date-time' } },
    required: ['workflowId', 'active', 'expectedUpdatedAt'], write: true },
] as const;

const writeTool = (tool: typeof tools[number]) => 'write' in tool && tool.write;
const section = (auth: McpAuthContext, key: string, field?: string) => {
  const p = auth.permissions?.[key];
  return (Boolean(p) || auth.isOwner) && p?.view !== false
    && (!field || (p?.fields?.[field] !== false && p?.field_actions?.[field]?.view !== false));
};
const featureFor = (name: string) => ({
  run_saved_report: 'advanced_reports',
  create_instagram_direct_rule_draft: 'instagram_inbox',
  list_goals: 'goals',
  list_internal_chat_groups: 'internal_chat',
  list_organization_chart: 'organization_chart',
}[name]);

export const isMcpActorTool = (name: string) => tools.some(tool => tool.name === name);

export const enabledMcpChannels = (feature:FeatureGate) => channels.enum.filter(channel => {
  if (channel==='instagram') return feature('instagram_inbox');
  if (channel==='whatsapp') return feature('whatsapp_inbox');
  return ['telegram_bot','bale_bot','rubika_bot'].some(feature);
});

export function getMcpActorTools(auth: McpAuthContext, feature: FeatureGate) {
  const enabled = enabledMcpChannels(feature);
  const propertiesFor = (properties:Record<string,unknown>) => Object.fromEntries(
    Object.entries(properties).map(([key,schema])=>[key,schema===channels ? {type:'string',enum:enabled} : schema]),
  );
  return tools.filter(tool => {
    if (writeTool(tool) && (auth.isReadonlyOrg || !auth.scopes.includes('mcp:write'))) return false;
    if (!writeTool(tool) && !auth.scopes.includes('mcp:read')) return false;
    if (['forward_conversation_text', 'forward_conversation_attachment', 'send_record_file'].includes(tool.name) && !auth.scopes.includes('mcp:read')) return false;
    if (tool.name.endsWith('_instagram_direct_settings')) {
      const p = auth.permissions?.__settings_tabs;
      return feature('instagram_inbox') && auth.scopes.includes('mcp:read') && section(auth,'__settings_tabs','connections')
        && section(auth,'__settings_tabs','connection_instagram') && (!writeTool(tool) || (p?.edit!==false
          && p?.field_actions?.connections?.edit!==false && p?.field_actions?.connection_instagram?.edit!==false));
    }
    if (!enabled.length && Object.values(tool.properties).some(schema=>schema===channels)) return false;
    const key = featureFor(tool.name);
    if (key && !feature(key)) return false;
    if (tool.name === 'run_saved_report') return section(auth, '__reports', 'hub_page');
    if (tool.name === 'list_goals') return section(auth, '__goals');
    if (tool.name === 'create_instagram_direct_rule_draft' && !section(auth,'instagram_interaction_events')) return false;
    if (tool.name === 'get_workflow_details' || tool.name === 'set_workflow_active' || tool.name === 'create_instagram_direct_rule_draft') {
      return section(auth, '__workflows') && (!writeTool(tool) || auth.permissions?.__workflows?.edit !== false);
    }
    if (tool.name === 'list_organization_chart') return section(auth, '__settings_tabs', 'roles');
    return true;
  }).map(tool => ({
    name: tool.name, description: tool.description,
    inputSchema: { type: 'object', properties: propertiesFor(tool.properties), required: tool.required, additionalProperties: false },
    annotations: { readOnlyHint: !writeTool(tool), destructiveHint: writeTool(tool), idempotentHint: !writeTool(tool) },
  }));
}

const requireId = (value: unknown): string => {
  if (typeof value !== 'string' || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value)) {
    throw new Error('شناسهٔ رکورد معتبر نیست.');
  }
  return value;
};

const conversationSources = {
  instagram: {
    feature: 'instagram_inbox', table: 'instagram_conversations', messages: 'instagram_messages',
    relation: 'conversation_id', fields: 'id,account_id,contact_id,updated_at,instagram_contacts(display_name,username)',
    messageFields: 'id,direction,message_type,content_text,delivery_status,attachment_url,created_at',
  },
  bot_group: {
    feature: '', table: 'counterparty_bot_groups', messages: 'counterparty_bot_messages',
    relation: 'bot_group_id', fields: 'id,group_title,channel_type,status,last_inbound_at,bot_chat_id,customer_id,supplier_id,employee_id',
    messageFields: 'id,direction,message_type,content_text,file_url,file_name,mime_type,created_at',
  },
  bot_direct: {
    feature: '', table: 'counterparty_bot_direct_threads', messages: 'counterparty_bot_direct_messages',
    relation: 'direct_thread_id', fields: 'id,display_name,channel_type,last_message_at,chat_id,customer_id,supplier_id,employee_id',
    messageFields: 'id,direction,message_type,content_text,file_url,file_name,mime_type,created_at',
  },
  whatsapp: {
    feature: 'whatsapp_inbox', table: 'counterparty_bot_direct_threads', messages: 'counterparty_bot_direct_messages',
    relation: 'direct_thread_id', fields: 'id,display_name,channel_type,last_message_at,chat_id,customer_id,supplier_id,employee_id',
    messageFields: 'id,direction,message_type,content_text,file_url,file_name,mime_type,created_at',
  },
} as const;

export async function runMcpActorTool(
  name: string, args: Args, auth: McpAuthContext, storage: McpStorageAdapter,
  gate: { feature: FeatureGate; module: (id: string) => boolean; resolveFile?: (reference: Args) => Promise<any> },
) {
  if (!storage.actorRequest || !getMcpActorTools(auth, gate.feature).some(tool => tool.name === name)) {
    throw new Error('دسترسی کاربر به این ابزار برقرار نیست.');
  }
  const request = storage.actorRequest;
  const read = (table: string, parameters: Record<string, string | number>) => request(auth, 'rest', table, parameters);
  const limit = Number.isInteger(args.limit) ? Math.min(50, Math.max(1, Number(args.limit))) : 20;
  const paging = { order: 'id.asc', limit, ...(args.afterId !== undefined ? { id: `gt.${requireId(args.afterId)}` } : {}) };
  const resultPage = (rows: Record<string, any>[], visible = rows) => ({
    items: visible, nextAfterId: rows.length === limit ? rows.at(-1)?.id : null,
  });

  if (name.endsWith('_instagram_direct_settings')) {
    const select = 'id,username,display_name,is_active,updated_at,settings';
    if (name.startsWith('list_')) {
      const rows = await read('instagram_accounts',{...paging,select});
      return resultPage(rows,rows.map((row:any)=>({
        accountId:row.id,username:row.username,displayName:row.display_name,active:row.is_active,updatedAt:row.updated_at,
        catalogId:row.settings?.catalog_id || null, buttons:Array.isArray(row.settings?.default_buttons)
          ? row.settings.default_buttons.slice(0,3).map((b:any)=>({title:b.title,url:b.url})) : [],
      })));
    }
    const accountId=requireId(args.accountId);
    const [current]=await read('instagram_accounts',{select,id:'eq.'+accountId,limit:1});
    if (!current?.is_active || !current.updated_at || args.expectedUpdatedAt!==current.updated_at) throw new Error('تنظیمات پیج را دوباره بخوانید.');
    const catalogId=args.catalogId===null ? null : requireId(args.catalogId);
    if (catalogId && !gate.feature('online_catalog')) throw new Error('ویترین در پلن فعال نیست.');
    if (!Array.isArray(args.buttons) || args.buttons.length>3) throw new Error('تعداد دکمه‌ها معتبر نیست.');
    const buttons=args.buttons.map(item=>{
      const title=typeof item?.title==='string'?item.title.trim():'';
      let url:URL;
      try {url=new URL(item?.url);} catch {throw new Error('نشانی دکمه معتبر نیست.');}
      if (!title || title.length>80 || url.protocol!=='https:' || url.username || url.password || url.href.length>2048)
        throw new Error('عنوان و پیوند امن دکمه را بررسی کنید.');
      return {title,url:url.href};
    });
    const result=await request(auth,'function','instagram-boxapi',{},{
      action:'save_account_config',accountId,catalogId,buttons,expectedUpdatedAt:current.updated_at,
    });
    if (!result?.success) throw new Error('تنظیمات ذخیره نشد.');
    return {saved:true,accountId};
  }

  if (name === 'run_saved_report') {
    const reportId = requireId(args.reportId);
    const [definition] = await read('report_definitions', { id: `eq.${reportId}`, select: 'id,module_id', limit: 1 });
    if (!definition || !gate.module(definition.module_id)) throw new Error('گزارش یا ماژول منبع در دسترس نیست.');
    const result = await request(auth, 'function', 'report-runtime', {}, { reportId });
    if (!Array.isArray(result.groups)) throw new Error('نتیجهٔ گزارش معتبر نیست.');
    return { report: result.report, mode: result.mode, metricSources: result.metric_sources,
      generatedAt: result.generated_at, groups: result.groups.slice(0, 50), totalGroups: result.groups.length,
      groupsTruncated: result.groups.length > 50 };
  }

  if (name === 'list_goals') {
    const rows = await read('goals', { ...paging, select: 'id,name,module_id,goal_scope,period_unit,target_value,is_active' });
    return resultPage(rows, rows.filter((row: any) => gate.module(row.module_id)
      && section(auth, row.module_id, '__goals_view')));
  }
  if (name === 'list_internal_chat_groups') {
    return resultPage(await read('chat_groups', { ...paging, select: 'id,name,created_at,updated_at' }));
  }
  if (name === 'list_organization_chart') {
    return resultPage(await read('org_roles', { ...paging, select: 'id,title,parent_id,sort_order' }));
  }

  if (name === 'create_instagram_direct_rule_draft') {
    const moduleId = 'instagram_interaction_events';
    if (!gate.module(moduleId) || !section(auth, moduleId)) throw new Error('دسترسی به تعاملات اینستاگرام فعال نیست.');
    const name = typeof args.name === 'string' ? args.name.trim() : '';
    const message = typeof args.message === 'string' ? args.message.trim() : '';
    const post = !!args.postUrl;
    if (post === !!args.storyUrl) throw new Error('یک نشانی استوری یا پست لازم است.');
    let permalink: URL;
    try { permalink = new URL(String(args.postUrl || args.storyUrl || '')); } catch { throw new Error('نشانی استوری معتبر نیست.'); }
    if (permalink.protocol !== 'https:' || !['www.instagram.com', 'instagram.com'].includes(permalink.hostname)
      || !(post ? /^\/(p|reel)\/[\w-]+\/?$/ : /^\/stories\/[\w.]+\/\d+\/?$/).test(permalink.pathname) || permalink.username || permalink.password || permalink.port
      || !name || name.length > 120 || !message || message.length > 1000) {
      throw new Error('نام، متن پاسخ یا نشانی استوری معتبر نیست.');
    }
    const condition = (field: string, value: string) => ({ id: crypto.randomUUID(), field, operator: 'eq', value });
    const [row] = await request(auth, 'rest', 'workflows', { select: 'id,name,is_active,updated_at' }, {
      org_id: auth.orgId, created_by: auth.userId, updated_by: auth.userId, name, module_id: moduleId,
      module_ids: [], scope_type: 'standard', trigger_type: 'on_create', is_active: false,
      conditions_all: [
        condition('event_type', post ? 'comment_received' : 'direct_received'),
        condition('media_type', post ? (permalink.pathname.startsWith('/reel/') ? 'reel' : 'post') : 'story'),
        condition('media_permalink', `https://www.instagram.com${permalink.pathname.replace(/\/$/, '')}/`),
      ],
      conditions_any: [],
      actions: [{ id: crypto.randomUUID(), type: post ? 'reply_instagram_comment' : 'send_instagram_message', config: { message } }],
    }, 'POST');
    if (!row?.id) throw new Error('پیش‌نویس پاسخ خودکار ایجاد نشد.');
    return row;
  }

  if (name === 'get_workflow_details' || name === 'set_workflow_active') {
    const workflowId = requireId(args.workflowId);
    const [workflow] = await read('workflows', { id: `eq.${workflowId}`,
      select: 'id,name,module_id,module_ids,trigger_type,is_active,updated_at,last_run_at,actions,conditions_all,conditions_any',
      limit: 1 });
    const targets = [workflow?.module_id, ...(workflow?.module_ids || [])].filter(Boolean);
    if (!workflow || !targets.length || !targets.every(moduleId => gate.module(moduleId) && section(auth, moduleId))) {
      throw new Error('گردش‌کار یا ماژول‌های آن در دسترس نیستند.');
    }
    const { actions, conditions_all, conditions_any, ...summary } = workflow;
    if (name === 'get_workflow_details') {
      return { ...summary, actionTypes: Array.isArray(actions) ? actions.map(action => String(action?.type || '')) : [],
        conditionCount: (Array.isArray(conditions_all) ? conditions_all.length : 0)
          + (Array.isArray(conditions_any) ? conditions_any.length : 0) };
    }
    if (typeof args.active !== 'boolean' || args.expectedUpdatedAt !== workflow.updated_at) {
      throw new Error('گردش‌کار تغییر کرده است. جزئیات آن را دوباره بخوانید.');
    }
    if (workflow.is_active === args.active) return summary;
    const result = await request(auth, 'rest', 'workflows', { id: `eq.${workflowId}`,
      updated_at: `eq.${workflow.updated_at}`, select: 'id,name,is_active,updated_at' },
    { is_active: args.active, updated_by: auth.userId, updated_at: new Date().toISOString() }, 'PATCH');
    if (result.length !== 1) throw new Error('گردش‌کار تغییر نکرد یا اجازهٔ ویرایش آن وجود ندارد.');
    return result[0];
  }

  const channelFeature = (row: any) => !row.channel_type || gate.feature(row.channel_type === 'whatsapp' ? 'whatsapp_inbox' : `${row.channel_type}_bot`);
  const getConversationSource = (value: unknown) => {
    const channel = String(value || '') as keyof typeof conversationSources;
    const source = Object.hasOwn(conversationSources, channel) ? conversationSources[channel] : null;
    if (!source || (!source.feature && !['telegram_bot','rubika_bot','bale_bot'].some(gate.feature)) || (source.feature && !gate.feature(source.feature))) throw new Error('دسترسی به این صندوق فعال نیست.');
    const channelFilter = channel === 'whatsapp' ? { channel_type: 'eq.whatsapp' }
      : channel === 'bot_direct' || channel === 'bot_group' ? { channel_type: 'in.(telegram,bale,rubika)' } : {};
    return { channel, source, channelFilter };
  };

  async function requireConversation(value: unknown, recordId: string) {
    const { source, channelFilter } = getConversationSource(value);
    const [conversation] = await read(source.table, { ...channelFilter, id: `eq.${recordId}`,
      select: source.fields, limit: 1 } as Record<string, string | number>);
    if (!conversation || !channelFeature(conversation)) throw new Error('گفتگو در دسترس نیست.');
    return conversation;
  }

  if (name === 'forward_conversation_text' || name === 'forward_conversation_attachment') {
    const recordId = requireId(args.sourceConversationId);
    const messageId = requireId(args.messageId);
    const { source } = getConversationSource(args.sourceChannel);
    await requireConversation(args.sourceChannel, recordId);
    const [message] = await read(source.messages, { [source.relation]: `eq.${recordId}`, id: `eq.${messageId}`,
      select: source.messageFields, limit: 1 });
    if (name === 'forward_conversation_attachment') {
      if (!message || !['image', 'video', 'audio', 'voice', 'file'].includes(message.message_type)) {
        throw new Error('پیام مبدأ پیوست قابل فوروارد ندارد.');
      }
      const attachment = safeAttachment(message.attachment_url || message.file_url, message.file_name,
        message.mime_type, message.message_type);
      return sendConversation(args.destinationChannel, requireId(args.destinationConversationId),
        String(message.content_text || '').slice(0, 900), attachment);
    }
    if (!message || message.message_type !== 'text' || !message.content_text?.trim()) {
      throw new Error('فقط پیام متنی مجاز برای فوروارد از این ابزار پذیرفته می‌شود.');
    }
    return runMcpActorTool('reply_to_conversation', {
      channel: args.destinationChannel, conversationId: args.destinationConversationId, text: message.content_text,
    }, auth, storage, gate);
  }

  if (name === 'send_record_file') {
    if (!gate.resolveFile) throw new Error('سرویس فایل رکورد در دسترس نیست.');
    const file = await gate.resolveFile({ moduleId: args.moduleId, recordId: requireId(args.recordId), fileId: requireId(args.fileId) });
    const attachment = safeAttachment(file.downloadUrl, file.name, file.mimeType);
    const caption = typeof args.caption === 'string' ? args.caption.trim() : '';
    if (caption.length > 900) throw new Error('توضیح پیوست طولانی است.');
    return sendConversation(args.channel, requireId(args.conversationId), caption, attachment);
  }

  const { channel, source, channelFilter } = getConversationSource(args.channel);
  if (name === 'list_message_conversations') {
    const rows = await read(source.table, { ...paging, ...channelFilter, select: source.fields } as Record<string, string | number>);
    return resultPage(rows, rows.filter(channelFeature));
  }

  const conversationId = requireId(args.conversationId);
  if (name === 'list_conversation_messages') {
    await requireConversation(channel, conversationId);
    const cursor = args.beforeAt !== undefined || args.beforeId !== undefined;
    let before = {};
    if (cursor) {
      const beforeId = requireId(args.beforeId);
      const beforeAt = new Date(String(args.beforeAt)).toISOString();
      before = { or: `(created_at.lt.${beforeAt},and(created_at.eq.${beforeAt},id.lt.${beforeId}))` };
    }
    const messages = await read(source.messages, { ...before, limit, order: 'created_at.desc,id.desc',
      [source.relation]: `eq.${conversationId}`, select: source.messageFields });
    const last = messages.length === limit ? messages.at(-1) : null;
    return { items: messages, nextBefore: last ? { beforeId: last.id, beforeAt: last.created_at } : null };
  }
  const text = typeof args.text === 'string' ? args.text.trim() : '';
  if (!text || text.length > 2000) throw new Error('متن پیام باید بین ۱ و ۲۰۰۰ نویسه داشته باشد.');
  return sendConversation(channel, conversationId, text);

  function safeAttachment(url: unknown, fileName: unknown, mimeType: unknown, kind?: string) {
    if (typeof url !== 'string' || !storage.allowMessageMediaUrl?.(url)) {
      throw new Error('فقط پیوست ذخیره‌شدهٔ مجاز سامانه را می‌توان ارسال کرد.');
    }
    const mime = typeof mimeType === 'string' ? mimeType : '';
    const type = kind || (mime.startsWith('image/') ? 'image' : mime.startsWith('video/') ? 'video'
      : mime.startsWith('audio/') ? 'audio' : 'file');
    const fallbackMime = ({ image: 'image/jpeg', video: 'video/mp4', audio: 'audio/mpeg',
      voice: 'audio/ogg' } as Record<string, string>)[type] || 'application/octet-stream';
    return { url, name: String(fileName || 'پیوست').slice(0, 160), mimeType: mime || fallbackMime, fileType: type };
  }

  async function sendConversation(
    channelValue: unknown, conversationId: string, text: string, attachment?: ReturnType<typeof safeAttachment>,
  ) {
    const { channel, source } = getConversationSource(channelValue);
    const conversation = await requireConversation(channel, conversationId);
    const media = attachment ? { attachments: [attachment] } : {};
    if (channel === 'instagram' || channel === 'whatsapp') {
      const sent = channel === 'instagram'
        ? await request(auth, 'function', 'instagram-boxapi', {}, { action: 'send_message', conversationId, message: text, ...media })
        : await request(auth, 'function', 'whatsapp-inbox', {}, { action: 'send', threadId: conversationId, text, ...media });
      if (sent?.success === false || sent?.error) throw new Error('پیام توسط سرویس پیام‌رسان پذیرفته نشد.');
      return { submitted: true, conversationId };
    }

    if (!section(auth, '__communications', 'use_bot_channels')) throw new Error('کاربر مجوز ارسال پیام بات ندارد.');
    const row = conversation;
    const botChannel = String(row.channel_type);
    if (!['telegram', 'bale', 'rubika'].includes(botChannel)) throw new Error('کانال بات معتبر نیست.');
    const group = channel === 'bot_group';
    const chatId = group ? row.bot_chat_id : row.chat_id;
    if (!chatId || (group && row.status !== 'active')) throw new Error('گفتگو به بات فعال متصل نیست.');
    const connections = await storage.select('integration_settings', {
      org_id: `eq.${auth.orgId}`, connection_type: `in.(${botChannel},${botChannel}_bot)`,
      is_active: 'eq.true', select: 'id', limit: 2,
    });
    if (connections.length !== 1) throw new Error('برای این کانال باید یک اتصال فعال بات وجود داشته باشد.');
    const sent = await request(auth, 'function', 'bot-admin', {}, {
      action: 'send_test_message', channel: botChannel, connectionId: connections[0].id, chatId, text, ...media,
    });
    if (sent?.success !== true || sent.message_sent !== true) throw new Error('پیام توسط بات پذیرفته نشد.');
    const provider = sent.provider_result || {};
    const providerId = sent.provider_messages?.[0]?.provider_message_id || provider.result?.message_id
      || provider.message_id || provider.data?.message_id || provider.data?.message_update?.message_id;
    try {
      await request(auth, 'rest', source.messages, { select: 'id' }, {
        org_id: auth.orgId, [source.relation]: conversationId, channel_type: botChannel,
        chat_id: chatId, direction: 'outbound', message_type: attachment?.fileType || 'text',
        ...(attachment ? { file_name: attachment.name, mime_type: attachment.mimeType,
          ...(new URL(attachment.url).pathname.includes('/object/public/') ? { file_url: attachment.url } : {}) } : {}),
        content_text: sent.delivered_text || text, created_by: auth.userId,
        provider_message_id: providerId ? String(providerId) : null,
        customer_id: row.customer_id || null, supplier_id: row.supplier_id || null, employee_id: row.employee_id || null,
        payload: { sender_user_id: auth.userId, sender_display_name: auth.userName },
      }, 'POST');
      return { submitted: true, recorded: true, conversationId };
    } catch {
      return { submitted: true, recorded: false, conversationId,
        message: 'پیام ارسال شد اما در صندوق ثبت نشد. برای جلوگیری از ارسال دوباره، آن را مجدداً نفرستید.' };
    }
  }
}
