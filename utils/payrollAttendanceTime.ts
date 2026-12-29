const toWholeMinutes = (value: unknown) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? Math.max(0, Math.round(numeric)) : 0;
};

/**
 * ساعات حضورِ بیشتر از برنامهٔ همان روز را، بدون دخالت‌دادن نرخ یا تأیید اضافه‌کاری، برمی‌گرداند.
 */
export const calculateExcessPresenceMinutes = (
  presenceMinutes: unknown,
  scheduledMinutes: unknown,
) => Math.max(0, toWholeMinutes(presenceMinutes) - toWholeMinutes(scheduledMinutes));

/**
 * دقایقی را که برای دستمزد عادیِ ساعتی قابل پرداخت هستند برمی‌گرداند.
 */
export const calculatePayablePresenceMinutes = (
  presenceMinutes: unknown,
  excludedExcessPresenceMinutes: unknown,
) => Math.max(0, toWholeMinutes(presenceMinutes) - toWholeMinutes(excludedExcessPresenceMinutes));

/**
 * سهم قابل پرداخت از یک کسری تردد را تا سقف باقی‌ماندهٔ مرخصی با حقوق تقسیم می‌کند.
 */
export const allocatePaidLeaveMinutes = (
  requestedMinutes: unknown,
  availablePaidLeaveMinutes: unknown,
) => {
  const requested = toWholeMinutes(requestedMinutes);
  const available = toWholeMinutes(availablePaidLeaveMinutes);
  const paidMinutes = Math.min(requested, available);
  return {
    requestedMinutes: requested,
    paidMinutes,
    unpaidMinutes: Math.max(0, requested - paidMinutes),
  };
};

export interface AttendanceDeficitInput {
  scheduledMinutes: unknown;
  presenceMinutes: unknown;
  lateMinutes: unknown;
  earlyLeaveMinutes: unknown;
  graceMinutes: unknown;
  hasFlexibleHours?: boolean;
}

/**
 * کسری واقعی حضور (تاخیر مازاد بر فرجه + تعجیل خروج + غیبت طبقه‌بندی‌نشده) را
 * حتی در صورت وجود حضور مازاد در همان روز محاسبه می‌کند؛ برای کارکنان شناور
 * صرفاً کمبود مجموع حضور نسبت به برنامه ملاک است.
 */
export const calculateAttendanceDeficitMinutes = ({
  scheduledMinutes,
  presenceMinutes,
  lateMinutes,
  earlyLeaveMinutes,
  graceMinutes,
  hasFlexibleHours = false,
}: AttendanceDeficitInput) => {
  const scheduled = toWholeMinutes(scheduledMinutes);
  if (scheduled <= 0) return 0;
  const presence = toWholeMinutes(presenceMinutes);
  if (hasFlexibleHours === true) {
    return Math.max(0, scheduled - presence);
  }
  const rawLate = toWholeMinutes(lateMinutes);
  const grace = toWholeMinutes(graceMinutes);
  const chargeableLate = Math.max(0, rawLate - grace);
  const earlyLeave = toWholeMinutes(earlyLeaveMinutes);
  const unclassifiedAbsence = Math.max(0, scheduled - presence - rawLate - earlyLeave);
  return chargeableLate + earlyLeave + unclassifiedAbsence;
};

/**
 * دقایق قابل کسر بابت تاخیر / غیبت پس از کسر مرخصی با حقوقِ پوشش‌داده‌شده.
 */
export const calculateChargeableDelayAbsenceMinutes = ({
  paidLeaveMinutes,
  ...deficitInput
}: AttendanceDeficitInput & { paidLeaveMinutes?: unknown }) => {
  const deficit = calculateAttendanceDeficitMinutes(deficitInput);
  return Math.max(0, deficit - toWholeMinutes(paidLeaveMinutes));
};

