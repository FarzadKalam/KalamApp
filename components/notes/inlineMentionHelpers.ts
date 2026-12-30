type Option = { value: string; label: string };
export const normalize = (s: string) => s.replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/[\s\u200c]+/g, '').toLowerCase();
export const display = (option: Option) => option.label.replace(/^(عضو|نقش):\s*/, '').trim();
export const mentionAt = (text: string, cursor: number) => {
  const match = text.slice(0, cursor).match(/(?:^|[\s(،])@([\p{L}\p{N}._\u200c-]{0,50})$/u);
  return match ? { start: cursor - match[1].length - 1, query: normalize(match[1]) } : null;
};
export const retainedMentions = (text: string, selected: string[], options: Option[]) => selected.filter(id => {
  const option = options.find(row => row.value === id);
  return option && text.split('@' + display(option)).slice(1).some(s => !/^[\p{L}\p{N}_\u200c]/u.test(s));
});
