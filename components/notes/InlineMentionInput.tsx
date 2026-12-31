import React, { useEffect, useMemo, useRef, useState } from 'react';
import { normalize, display, retainedMentions, mentionAt } from './inlineMentionHelpers';
import { Input } from 'antd';
import type { TextAreaRef } from 'antd/es/input/TextArea';

type Option = { value: string; label: string };
type Props = {
  options: Option[];
  selected: string[];
  value: string;
  onSelectValues: (values: string[]) => void;
  onChange: (value: string) => void;
  onPaste: React.ClipboardEventHandler<HTMLTextAreaElement>;
  onSubmit?: () => void;
  disabled?: boolean;
  className: string;
  placeholder?: string;
};

export default function InlineMentionInput({ options, selected, value, onSelectValues, onChange, onSubmit, disabled, ...input }: Props) {
  const ref = useRef<TextAreaRef>(null);
  const [cursor, setCursor] = useState(-1);
  const [active, setActive] = useState(0);
  const trigger = cursor < 0 ? null : mentionAt(value, cursor);
  const query = trigger?.query;
  const matches = useMemo(() => query === undefined ? [] : options.filter(option => {
    const name = display(option);
    return name && !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(name) && normalize(option.label).includes(query);
  }), [query, options]);
  useEffect(() => { setActive(0); }, [query]);
  const choose = (option: Option) => {
    if (!trigger) return;
    const prefix = value.slice(0, trigger.start) + '@' + display(option) + ' ';
    onChange(prefix + value.slice(cursor));
    onSelectValues(Array.from(new Set([...selected, option.value])));
    setCursor(-1);
    requestAnimationFrame(() => {
      ref.current?.focus();
      ref.current?.resizableTextArea?.textArea.setSelectionRange(prefix.length, prefix.length);
    });
  };
  return <div className="relative">
    {!!matches.length && !disabled && <div role="listbox" aria-label="اعضا و نقش‌ها"
      className="absolute inset-x-0 bottom-full z-30 mb-2 max-h-48 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-1 shadow-lg dark:border-white/10 dark:bg-slate-900">
      {matches.map((option, index) => {
        const isRole = option.value.startsWith('role:');
        return (
          <button
            type="button"
            key={option.value}
            role="option"
            aria-selected={active === index}
            className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-start text-xs hover:bg-slate-100 aria-selected:bg-blue-50 dark:hover:bg-white/10 dark:aria-selected:bg-blue-500/20"
            onMouseDown={event => event.preventDefault()}
            onClick={() => choose(option)}
          >
            <span className="truncate font-medium text-slate-800 dark:text-slate-100">{display(option)}</span>
            <span className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] ${isRole ? 'bg-violet-100 text-violet-700 dark:bg-violet-500/20 dark:text-violet-200' : 'bg-cyan-100 text-cyan-700 dark:bg-cyan-500/20 dark:text-cyan-200'}`}>
              {isRole ? 'نقش' : 'عضو'}
            </span>
          </button>
        );
      })}
    </div>}
    <Input.TextArea {...input} disabled={disabled} ref={ref} value={value} autoSize={{ minRows: 1, maxRows: 12 }}
      onChange={event => {
        const next = event.target.value;
        setCursor(event.target.selectionStart);
        onChange(next);
        const kept = retainedMentions(next, selected, options);
        if (kept.length !== selected.length) onSelectValues(kept);
      }}
      onClick={e => setCursor(e.currentTarget.selectionStart)}
      onBlur={() => setCursor(-1)}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && onSubmit && !matches.length) {
          event.preventDefault();
          onSubmit();
          return;
        }
        if (!matches.length) return;
        if (event.key === 'Escape') setCursor(-1);
        else if ((event.key === 'Enter' || event.key === 'Tab') && matches[active]) choose(matches[active]);
        else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
          const next = (active + (event.key === 'ArrowUp' ? -1 : 1) + matches.length) % matches.length;
          setActive(next);
          event.currentTarget.closest('.relative')?.querySelectorAll('[role=option]')[next]?.scrollIntoView({ block: 'nearest' });
        } else {
          if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) setCursor(-1);
          return;
        }
        event.preventDefault();
        event.stopPropagation();
      }}
    />
  </div>;
}
