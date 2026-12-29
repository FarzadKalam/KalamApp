import { describe, expect, it } from 'vitest';
import {
  allocatePaidLeaveMinutes,
  calculateAttendanceDeficitMinutes,
  calculateChargeableDelayAbsenceMinutes,
  calculateExcessPresenceMinutes,
  calculatePayablePresenceMinutes,
} from './payrollAttendanceTime';

describe('payrollAttendanceTime', () => {
  it('separates attendance above the daily schedule from overtime', () => {
    expect(calculateExcessPresenceMinutes(570, 480)).toBe(90);
  });

  it('never reduces payable ordinary attendance below zero', () => {
    expect(calculatePayablePresenceMinutes(480, 90)).toBe(390);
    expect(calculatePayablePresenceMinutes(480, 600)).toBe(0);
  });

  it('uses the remaining paid-leave balance before classifying the rest as unpaid', () => {
    expect(allocatePaidLeaveMinutes(180, 120)).toEqual({
      requestedMinutes: 180,
      paidMinutes: 120,
      unpaidMinutes: 60,
    });
  });

  it('keeps tardiness visible and chargeable even when the employee also has excess presence', () => {
    // 40m late, 10m grace, 60m overtime stay => presence = 500 > scheduled = 480
    expect(calculateExcessPresenceMinutes(500, 480)).toBe(20);
    expect(
      calculateAttendanceDeficitMinutes({
        scheduledMinutes: 480,
        presenceMinutes: 500,
        lateMinutes: 40,
        earlyLeaveMinutes: 0,
        graceMinutes: 10,
      }),
    ).toBe(30);
    expect(
      calculateChargeableDelayAbsenceMinutes({
        scheduledMinutes: 480,
        presenceMinutes: 500,
        lateMinutes: 40,
        earlyLeaveMinutes: 0,
        graceMinutes: 10,
        paidLeaveMinutes: 0,
      }),
    ).toBe(30);
  });

  it('treats flexible-hours employees by total scheduled vs presence only', () => {
    expect(
      calculateAttendanceDeficitMinutes({
        scheduledMinutes: 480,
        presenceMinutes: 500,
        lateMinutes: 40,
        earlyLeaveMinutes: 0,
        graceMinutes: 10,
        hasFlexibleHours: true,
      }),
    ).toBe(0);
  });

  it('ignores tardiness within the grace period', () => {
    expect(
      calculateAttendanceDeficitMinutes({
        scheduledMinutes: 480,
        presenceMinutes: 472,
        lateMinutes: 8,
        earlyLeaveMinutes: 0,
        graceMinutes: 10,
      }),
    ).toBe(0);
  });

  it('reports full-day absence when scheduled > 0 and presence = 0', () => {
    expect(
      calculateAttendanceDeficitMinutes({
        scheduledMinutes: 480,
        presenceMinutes: 0,
        lateMinutes: 0,
        earlyLeaveMinutes: 0,
        graceMinutes: 10,
      }),
    ).toBe(480);
  });

  it('reduces chargeable delay/absence by partial paid leave coverage', () => {
    expect(
      calculateChargeableDelayAbsenceMinutes({
        scheduledMinutes: 480,
        presenceMinutes: 420,
        lateMinutes: 60,
        earlyLeaveMinutes: 0,
        graceMinutes: 10,
        paidLeaveMinutes: 20,
      }),
    ).toBe(30);
  });
});

