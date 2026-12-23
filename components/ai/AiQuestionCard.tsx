import React, { useMemo, useState } from 'react';
import { Button, Checkbox, Input, Radio } from 'antd';
import { buildAiQuestionAnswer, type AiQuestion } from '../../supabase/functions/_shared/ai-questions';
import { resolveAiRecordEditorField, type AiRecordFieldSpec } from '../../utils/aiRecordCreation';
import SmartFieldRenderer from '../SmartFieldRenderer';
import './AiChatPresentation.css';

export type AiQuestionForm = {
  moduleId: string;
  actionType: 'create_record_from_prompt' | 'update_record_from_prompt';
  fields: AiRecordFieldSpec[];
  values?: Record<string, unknown>;
};

type Props = {
  questions: AiQuestion[];
  form?: AiQuestionForm;
  disabled?: boolean;
  onAnswer: (answer: string, fieldAnswers?: Record<string, unknown>) => Promise<void | boolean>;
};

const hasAnswer = (value: unknown): boolean =>
  value != null && (typeof value === 'string' ? Boolean(value.trim()) : !Array.isArray(value) || value.length > 0);

const answerLabel = (value: unknown, options?: AiRecordFieldSpec['options']): string => {
  if (Array.isArray(value)) return value.map(item => answerLabel(item, options)).filter(Boolean).join('، ');
  if (typeof value === 'boolean') return value ? 'بله' : 'خیر';
  if (typeof value === 'object' || (typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value))) return 'انتخاب شد';
  return options?.find(option => String(option.value) === String(value))?.label || String(value ?? '');
};

const AiQuestionCard: React.FC<Props> = ({ questions, form, disabled = false, onAnswer }) => {
  const initialAnswers = useMemo(() => {
    const map: Record<string, unknown> = {};
    questions.forEach((q) => {
      if (q.defaultValue !== undefined && q.defaultValue !== null && q.defaultValue !== '') {
        map[q.id] = q.defaultValue;
      } else if (q.fieldKey && form?.values && form.values[q.fieldKey] !== undefined && form.values[q.fieldKey] !== null) {
        map[q.id] = form.values[q.fieldKey];
      }
    });
    return map;
  }, [form?.values, questions]);

  const [answers, setAnswers] = useState<Record<string, unknown>>(initialAnswers);
  const [customTexts, setCustomTexts] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState('');
  const [sending, setSending] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const locked = disabled || sending || submitted;

  const fields = useMemo(() => new Map((Array.isArray(form?.fields) ? form.fields : []).map(spec => [
    spec.key, resolveAiRecordEditorField(form?.moduleId || '', spec),
  ])), [form]);

  const rows = questions.map(question => {
    const field = question.fieldKey ? fields.get(question.fieldKey) : undefined;
    const rawValue = answers[question.id];
    const customText = String(customTexts[question.id] || '').trim();
    const effectiveValue = field
      ? (rawValue ?? (field.type === 'checkbox' ? false : undefined))
      : question.multiSelect
        ? [
            ...(Array.isArray(rawValue) ? rawValue : []),
            ...(customText ? [customText] : []),
          ]
        : (customText || rawValue);
    return { question, field, rawValue, customText, value: effectiveValue };
  });

  const fieldValues = Object.fromEntries(rows.flatMap(({ field, value }) => field ? [[field.key, value]] : []));
  const updateAnswer = (id: string, value: unknown) => setAnswers(previous => ({ ...previous, [id]: value }));
  const allAnswered = rows.every(row => hasAnswer(row.value));

  return (
    <section
      aria-label="پرسش‌های تکمیلی ایجنت"
      className="ai-question-card mt-3 space-y-3 rounded-xl border border-slate-200 bg-slate-50/90 p-3 text-right dark:border-white/10 dark:bg-white/5"
      dir="rtl"
    >
      {rows.map(({ question, field, rawValue, value }) => (
        <fieldset key={question.id} disabled={locked} className="min-w-0 rounded-lg border border-slate-200/70 bg-white/75 p-2.5 dark:border-white/10 dark:bg-black/15">
          <legend className="mb-1.5 px-1 text-xs font-bold text-slate-800 dark:text-slate-100">{question.title}</legend>
          {question.helperText ? (
            <div className="mb-2 text-[11px] text-slate-500 dark:text-slate-400">{question.helperText}</div>
          ) : null}

          {field ? (
            <SmartFieldRenderer
              field={locked ? { ...field, readonly: true } : field}
              value={value}
              onChange={next => { if (!locked) updateAnswer(question.id, next); }}
              moduleId={form?.moduleId}
              allValues={{ ...form?.values, ...fieldValues }}
              forceEditMode={!locked}
              compactMode
              disableRequired
              canCreateRelatedRecord={() => false}
              allowOptionManagement={false}
              overlayZIndexBase={32000}
            />
          ) : question.options.length > 0 ? (
            <div className="space-y-2">
              {question.multiSelect ? (
                <Checkbox.Group
                  aria-label={question.title}
                  value={Array.isArray(rawValue) ? rawValue : []}
                  disabled={locked}
                  onChange={vals => updateAnswer(question.id, vals)}
                  className="flex flex-col gap-1.5"
                >
                  {question.options.map(option => (
                    <Checkbox
                      key={option}
                      value={option}
                      className="ai-question-option !m-0 rounded-lg border border-slate-200/80 bg-white px-2.5 py-1.5 text-xs transition hover:border-[rgba(var(--brand-400-rgb),0.8)] dark:border-white/10 dark:bg-[#1e1e1e]"
                    >
                      {option}
                    </Checkbox>
                  ))}
                </Checkbox.Group>
              ) : (
                <Radio.Group
                  aria-label={question.title}
                  value={typeof rawValue === 'string' && !customTexts[question.id] ? rawValue : undefined}
                  disabled={locked}
                  onChange={event => {
                    updateAnswer(question.id, event.target.value);
                    setCustomTexts(prev => ({ ...prev, [question.id]: '' }));
                  }}
                  className="flex flex-col gap-1.5"
                >
                  {question.options.map(option => (
                    <Radio
                      key={option}
                      value={option}
                      className="ai-question-option !m-0 rounded-lg border border-slate-200/80 bg-white px-2.5 py-1.5 text-xs transition hover:border-[rgba(var(--brand-400-rgb),0.8)] dark:border-white/10 dark:bg-[#1e1e1e]"
                    >
                      {option}
                    </Radio>
                  ))}
                </Radio.Group>
              )}
              <Input
                size="small"
                aria-label={`پاسخ دلخواه برای ${question.title}`}
                placeholder={question.multiSelect ? 'افزودن گزینه یا توضیح دلخواه...' : 'یا پاسخ دلخواه خود را بنویسید...'}
                value={customTexts[question.id] ?? ''}
                disabled={locked}
                maxLength={1000}
                onChange={event => setCustomTexts(prev => ({ ...prev, [question.id]: event.target.value }))}
                className="!rounded-lg"
              />
            </div>
          ) : (
            <Input.TextArea
              aria-label={`پاسخ به ${question.title}`}
              placeholder="پاسخ خود را بنویسید..."
              value={String(rawValue ?? '')}
              disabled={locked}
              autoSize={{ minRows: 1, maxRows: 4 }}
              maxLength={2000}
              onChange={event => updateAnswer(question.id, event.target.value)}
              className="!rounded-lg"
            />
          )}
        </fieldset>
      ))}

      <div className="space-y-1">
        <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">توضیحات تکمیلی (اختیاری)</div>
        <Input.TextArea
          aria-label="توضیحات تکمیلی"
          placeholder="اگر نکته یا توضیح بیشتری دارید اینجا بنویسید..."
          value={notes}
          disabled={locked}
          autoSize={{ minRows: 1, maxRows: 3 }}
          maxLength={1500}
          onChange={event => setNotes(event.target.value)}
          className="!rounded-lg"
        />
      </div>

      <Button
        type="primary"
        loading={sending}
        disabled={locked || (!allAnswered && !notes.trim())}
        onClick={async () => {
          setSending(true);
          const labels = Object.fromEntries(rows.map(({ question, field, value }) => [question.id, answerLabel(value, field?.options)]));
          const structured = Object.fromEntries(rows.flatMap(({ question, field, value }) => field ? [[question.id, value]] : []));
          const reply = buildAiQuestionAnswer(questions, labels, notes);
          try {
            const result = Object.keys(structured).length ? await onAnswer(reply, structured) : await onAnswer(reply);
            if (result !== false) setSubmitted(true);
          } finally {
            setSending(false);
          }
        }}
      >
        {submitted ? 'پاسخ ارسال شد' : 'ارسال پاسخ‌ها'}
      </Button>
    </section>
  );
};

export default AiQuestionCard;
