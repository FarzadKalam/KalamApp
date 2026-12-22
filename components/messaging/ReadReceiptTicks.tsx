import React, { useState } from 'react';
import { Empty, Modal, Tooltip } from 'antd';
import { safeJalaliFormat } from '../../utils/persianNumberFormatter';
import type { LikeReceiptEntry, ReadReceiptEntry } from '../../utils/messageReceipts';

export type ReadReceiptTicksProps = {
  /** Number of readers (or entries list). 0 => single check (sent), >0 => double check (seen). */
  readCount?: number;
  readReceipts?: ReadReceiptEntry[];
  likeReceipts?: LikeReceiptEntry[];
  statusLabel?: string;
  inverse?: boolean;
  onClick?: () => void;
  /** Optional custom modal title */
  modalTitle?: string;
  /** Optional modal z-index */
  modalZIndex?: number;
};

const SingleCheckSvg: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 18 14" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className={className || 'h-3.5 w-3.5'} aria-hidden="true">
    <path d="M2.5 7.5 6.8 11.5 15.5 2.5" />
  </svg>
);

const DoubleCheckSvg: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 22 14" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className={className || 'h-3.5 w-4'} aria-hidden="true">
    <path d="M1.8 7.5 6.1 11.5 14.3 2.5" />
    <path d="M7.6 10.2 9.4 11.8 18.6 2.5" />
  </svg>
);

const ReadReceiptTicks: React.FC<ReadReceiptTicksProps> = ({
  readCount,
  readReceipts = [],
  likeReceipts = [],
  statusLabel,
  inverse = false,
  onClick,
  modalTitle = 'گزارش دیده شدن پیام',
  modalZIndex = 1800,
}) => {
  const [modalOpen, setModalOpen] = useState(false);
  const resolvedCount = typeof readCount === 'number' ? readCount : readReceipts.length;
  const isSeen = resolvedCount > 0;
  const tooltipText = statusLabel || (isSeen ? `دیده شده توسط ${resolvedCount.toLocaleString('fa-IR')} نفر` : 'ارسال شده');

  const colorClass = inverse
    ? isSeen
      ? 'text-sky-200 hover:text-white'
      : 'text-white/75 hover:text-white'
    : isSeen
      ? 'text-sky-500 hover:text-sky-600 dark:text-sky-400'
      : 'text-slate-400 hover:text-slate-600 dark:text-slate-400 dark:hover:text-slate-200';

  const handleClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    if (onClick) {
      onClick();
      return;
    }
    setModalOpen(true);
  };

  return (
    <>
      <Tooltip title={`${tooltipText} — برای مشاهده گزارش کلیک کنید`}>
        <button
          type="button"
          onClick={handleClick}
          aria-label={tooltipText}
          className={`inline-flex h-5 items-center justify-center rounded-md px-0.5 transition hover:bg-black/5 dark:hover:bg-white/10 ${colorClass}`}
        >
          {isSeen ? <DoubleCheckSvg className="h-3.5 w-4" /> : <SingleCheckSvg className="h-3.5 w-3.5" />}
        </button>
      </Tooltip>

      {!onClick ? (
        <Modal
          open={modalOpen}
          title={modalTitle}
          onCancel={() => setModalOpen(false)}
          onOk={() => setModalOpen(false)}
          okText="بستن"
          cancelButtonProps={{ style: { display: 'none' } }}
          destroyOnHidden
          zIndex={modalZIndex}
          width={380}
        >
          <div className="space-y-3 pt-1" dir="rtl">
            <div>
              <div className="mb-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">دیده‌شده‌ها</div>
              {readReceipts.length === 0 ? (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="هنوز خوانده نشده" />
              ) : (
                <div className="max-h-52 space-y-1.5 overflow-y-auto">
                  {readReceipts.map((receipt) => (
                    <div
                      key={`${receipt.userId}-${receipt.readAt || 'read'}`}
                      className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs dark:bg-white/[0.05]"
                    >
                      <span className="min-w-0 truncate font-medium text-slate-800 dark:text-slate-100">{receipt.userName}</span>
                      <span className="shrink-0 text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                        {receipt.readAt ? safeJalaliFormat(receipt.readAt, 'YYYY/MM/DD HH:mm') : '-'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {likeReceipts.length > 0 ? (
              <div className="border-t border-slate-100 pt-2.5 dark:border-white/10">
                <div className="mb-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">پسندیده‌ها</div>
                <div className="max-h-40 space-y-1.5 overflow-y-auto">
                  {likeReceipts.map((like) => (
                    <div
                      key={`${like.userId}-${like.likedAt || 'like'}`}
                      className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs dark:bg-white/[0.05]"
                    >
                      <span className="min-w-0 truncate font-medium text-slate-800 dark:text-slate-100">{like.userName}</span>
                      <span className="shrink-0 text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                        {like.likedAt ? safeJalaliFormat(like.likedAt, 'YYYY/MM/DD HH:mm') : '-'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </Modal>
      ) : null}
    </>
  );
};

export default ReadReceiptTicks;
