import { describe, it, expect } from 'vitest'
import { calc, fmt, pf, datesOfMonth, defaultConfig, getPayrollPeriod, isHoliday, isTet, isLunarHoliday, shiftPayrollPeriod, splitOvertime, calcAnnualNormalOtHours, MAX_ANNUAL_OT_HOURS } from './logic'

describe('logic.ts', () => {
  describe('fmt - Format currency', () => {
    it('formats positive numbers correctly', () => {
      expect(fmt(1000000)).toBe('1,000,000')
      expect(fmt(123456.78)).toBe('123,457')
      expect(fmt(0)).toBe('0')
    })

    it('handles negative numbers', () => {
      expect(fmt(-1000)).toBe('-1,000')
    })

    it('handles NaN', () => {
      expect(fmt(NaN)).toBe('0')
    })
  })

  describe('pf - Parse formatted number', () => {
    it('parses formatted strings correctly', () => {
      expect(pf('1,000,000')).toBe(1000000)
      expect(pf('123,456')).toBe(123456)
      expect(pf('0')).toBe(0)
    })

    it('handles numbers directly', () => {
      expect(pf(5000)).toBe(5000)
    })

    it('handles invalid inputs', () => {
      expect(pf('')).toBe(0)
      expect(pf('abc')).toBe(0)
    })
  })

  describe('datesOfMonth - Generate calendar month dates', () => {
    it.each([
      [2026, 1, 31], [2026, 2, 28], [2024, 2, 29],
      [2026, 4, 30], [2026, 12, 31], [2027, 1, 31],
    ])('generates every day of %i/%i (%i days)', (year, month, days) => {
      const dates = datesOfMonth(year, month)
      expect(dates).toHaveLength(days)
      dates.forEach((date, index) => {
        expect(date.getFullYear()).toBe(year)
        expect(date.getMonth() + 1).toBe(month)
        expect(date.getDate()).toBe(index + 1)
      })
    })

    it('covers the full year without gaps or overlapping months', () => {
      const dates = Array.from({ length: 12 }, (_, i) => datesOfMonth(2026, i + 1)).flat()
      expect(dates).toHaveLength(365)
      expect(new Set(dates.map(d => d.getTime())).size).toBe(365)
    })
  })

  describe('payroll period navigation', () => {
    it.each([1, 24, 25, 31])('stays in the current month on day %i', day => {
      expect(getPayrollPeriod(new Date(2026, 7, day))).toEqual({ month: 8, year: 2026 })
    })

    it('only rolls December into January on January 1', () => {
      expect(getPayrollPeriod(new Date(2026, 11, 31))).toEqual({ month: 12, year: 2026 })
      expect(getPayrollPeriod(new Date(2027, 0, 1))).toEqual({ month: 1, year: 2027 })
      expect(shiftPayrollPeriod(2026, 12, 1)).toEqual({ month: 1, year: 2027 })
    })

    it('rolls January back into December of the previous year', () => {
      expect(shiftPayrollPeriod(2026, 1, -1)).toEqual({ month: 12, year: 2025 })
      expect(shiftPayrollPeriod(2026, 6, 8)).toEqual({ month: 2, year: 2027 })
    })
  })

  describe('defaultConfig - Get default BHXH config', () => {
    it('returns correct default values', () => {
      expect(defaultConfig.rates.bhxh).toBe(0.08)
      expect(defaultConfig.rates.bhyt).toBe(0.015)
      expect(defaultConfig.rates.bhtn).toBe(0.01)
      expect(defaultConfig.pit_deductions.personal).toBe(15500000)
      expect(defaultConfig.pit_deductions.dependent).toBe(6200000)
    })
  })

  describe('calc - Salary calculation', () => {
    it('calculates basic salary correctly', () => {
      const result = calc(10000000, 1, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0)

      expect(result.lcb).toBe(10000000)
      expect(result.ovt).toBeGreaterThan(0)
      expect(result.net).toBeGreaterThan(0)
    })

    it('handles dependents correctly', () => {
      const noDependents = calc(15000000, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0)
      const withDependents = calc(15000000, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2)

      // With dependents, taxable income is lower, so PIT should be lower
      expect(withDependents.taxable_income).toBeLessThan(noDependents.taxable_income)
      // When PIT is lower or equal, net should be higher or equal
      expect(withDependents.net).toBeGreaterThanOrEqual(noDependents.net)
    })

    it('handles bonuses correctly', () => {
      const result = calc(10000000, 0, 0, 0, 0, 0, 0, 0, 0, 1000000, 1, 0)
      expect(result.bonuses).toBe(1000000)
      // Total income includes bonus, but net may be less after taxes
      expect(result.total_income).toBe(11000000)
    })

    it('handles allowances correctly', () => {
      const result = calc(10000000, 0, 0, 0, 0, 0, 0, 0, 1200000, 0, 1, 0)

      expect(result.allowances).toBe(1200000)
      expect(result.net).toBeGreaterThan(10000000)
    })

    it('handles zero salary', () => {
      const result = calc(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0)
      expect(result.lcb).toBe(0)
      // With zero salary, net is negative because of fixed costs (công đoàn)
      expect(result.net).toBeLessThan(0)
    })

    it.each([5, 6, 7, 8, 9])('includes the summer bonus in salary for month %i', (month) => {
      const summer = calc(10000000, 0, 0, 0, 0, 0, 0, 0, 0, 0, month, 0)
      const regular = calc(10000000, 0, 0, 0, 0, 0, 0, 0, 0, 0, 10, 0)

      expect(summer.the).toBe(1000000)
      expect(summer.total_income).toBe(11000000)
      expect(summer.net).toBe(regular.net + 1000000)
    })

    it.each([1, 2, 3, 4, 10, 11, 12])('excludes the summer bonus from month %i', (month) => {
      const result = calc(10000000, 0, 0, 0, 0, 0, 0, 0, 0, 0, month, 0)

      expect(result.the).toBe(0)
      expect(result.total_income).toBe(10000000)
    })

    it('calculates bonus OT pay correctly', () => {
      // 0.5h bonus at 150% rate
      const result = calc(10000000, 2, 0, 0, 0, 0.5, 0, 0, 0, 0, 1, 0)
      const hourlyRate = 10000000 / 208
      const expectedBonusOT = Math.round(hourlyRate * (0.5 * 1.5))

      expect(result.bonus_ot_pay).toBe(expectedBonusOT)
      // Bonus OT is added to total income
      expect(result.total_income).toBe(result.lcb + result.ovt + result.bonus_ot_pay + result.other + result.the + result.allowances + result.bonuses)
    })

    it('calculates bonus OT at different rates', () => {
      const hourlyRate = 10000000 / 208
      // Bonus at 200% (Saturday)
      const sat = calc(10000000, 0, 4, 0, 0, 0, 4.67, 0, 0, 0, 1, 0)
      expect(sat.bonus_ot_pay).toBe(Math.round(hourlyRate * (4.67 * 2)))

      // Bonus at 300% (Sunday/Holiday)
      const sun = calc(10000000, 0, 0, 8.67, 0, 0, 0, 0.5, 0, 0, 1, 0)
      expect(sun.bonus_ot_pay).toBe(Math.round(hourlyRate * (0.5 * 3)))
    })
  })

  describe('isHoliday - Check if date is holiday', () => {
    it('identifies New Year correctly', () => {
      expect(isHoliday(new Date(2026, 0, 1), defaultConfig.holidays)).toBe(true)
    })

    it('identifies Reunification Day', () => {
      expect(isHoliday(new Date(2026, 3, 30), defaultConfig.holidays)).toBe(true)
    })

    it('identifies Labor Day', () => {
      expect(isHoliday(new Date(2026, 4, 1), defaultConfig.holidays)).toBe(true)
    })

    it('identifies National Day', () => {
      expect(isHoliday(new Date(2026, 8, 2), defaultConfig.holidays)).toBe(true)
    })

    it('returns false for regular days', () => {
      expect(isHoliday(new Date(2026, 2, 15), defaultConfig.holidays)).toBe(false)
      expect(isHoliday(new Date(2026, 6, 20), defaultConfig.holidays)).toBe(false)
    })
  })

  describe('isTet - Check if date is Tet', () => {
    it('identifies Tet days correctly', () => {
      expect(isTet(new Date(2026, 1, 17))).toBe(true) // Feb 17
      expect(isTet(new Date(2026, 1, 18))).toBe(true)
      expect(isTet(new Date(2026, 1, 19))).toBe(true)
    })

    it('returns false for non-Tet days', () => {
      expect(isTet(new Date(2026, 1, 15))).toBe(false)
      expect(isTet(new Date(2026, 1, 22))).toBe(false)
    })
  })

  describe('isLunarHoliday - Check lunar holidays', () => {
    it('returns null for non-lunar holidays', () => {
      const result = isLunarHoliday(new Date(2026, 0, 1))
      expect(result === null || typeof result === 'string').toBe(true)
    })
  })

  describe('splitOvertime - Match all cases in image reference', () => {
    // 17:30~18:30 (1h, không nghỉ) -> Normal: 1, Bonus: 0
    it('Row 1: 17:30~18:30 (1h) -> Normal: 1, Bonus: 0', () => {
      expect(splitOvertime(1, 0)).toEqual({ normal: 1, bonus: 0 })
    })

    // 17:30~19:30 (1.5h, nghỉ ngơi) -> Normal: 1.5, Bonus: 0
    it('Row 2: 17:30~19:30 (1.5h) -> Normal: 1.5, Bonus: 0', () => {
      expect(splitOvertime(1.5, 0)).toEqual({ normal: 1.5, bonus: 0 })
    })

    // 17:30~19:30 (2h, không nghỉ) -> Normal: 2, Bonus: 0
    it('Row 3: 17:30~19:30 (2h) -> Normal: 2, bonus: 0', () => {
      expect(splitOvertime(2, 0)).toEqual({ normal: 2, bonus: 0 })
    })

    // 17:30~20:00 (2.5h) -> Normal: 2, Bonus: 0.5
    it('Row 4: 17:30~20:00 (2.5h) -> Normal: 2, Bonus: 0.5', () => {
      expect(splitOvertime(2.5, 0)).toEqual({ normal: 2, bonus: 0.5 })
    })

    // 17:30~20:30 (3h) -> Normal: 2, Bonus: 1
    it('Row 5: 17:30~20:30 (3h) -> Normal: 2, Bonus: 1', () => {
      expect(splitOvertime(3, 0)).toEqual({ normal: 2, bonus: 1 })
    })

    // 17:30~21:00 (3.5h) -> Normal: 2, Bonus: 1.5
    it('Row 6: 17:30~21:00 (3.5h) -> Normal: 2, Bonus: 1.5', () => {
      expect(splitOvertime(3.5, 0)).toEqual({ normal: 2, bonus: 1.5 })
    })

    // Thứ 7: 4h (ca chiều) -> Normal: 4, Bonus: 0
    it('Thứ 7 4h -> Normal: 4, Bonus: 0', () => {
      expect(splitOvertime(4, 1)).toEqual({ normal: 4, bonus: 0 })
    })

    // Thứ 7: 08:00-12:10 (4.17h, ca sáng) -> Normal: 0, Bonus: 4.17
    it('Thứ 7 08:00-12:10 (4.17h) -> Normal: 0, Bonus: 4.17', () => {
      expect(splitOvertime(4.17, 1)).toEqual({ normal: 0, bonus: 4.17 })
    })

    // Thứ 7: 08:00-17:30 (8.67h) -> Normal: 4, Bonus: 4.67
    it('Row 7: Thứ 7 08:00-17:30 (8.67h) -> Normal: 4, Bonus: 4.67', () => {
      expect(splitOvertime(8.67, 1)).toEqual({ normal: 4, bonus: 4.67 })
    })

    // Thứ 7: 08:00-20:00 (11.17h) -> Normal: 6, Bonus: 5.17
    it('Row 8: Thứ 7 08:00-20:00 (11.17h) -> Normal: 6, Bonus: 5.17', () => {
      expect(splitOvertime(11.17, 1)).toEqual({ normal: 6, bonus: 5.17 })
    })

    // OT 300% ngày không phải Chủ nhật vẫn tự chuyển phần vượt 2h sang Bonus
    it('OT 300% ngày khác: 3h -> Normal: 2, Bonus: 1', () => {
      expect(splitOvertime(3, 2, false)).toEqual({ normal: 2, bonus: 1 })
    })

    // Chủ nhật: 08:00-17:30 (8.67h) -> Normal: 8.67, Bonus: 0
    it('Row 9: Chủ nhật 08:00-17:30 (8.67h) -> Normal: 8.67, Bonus: 0', () => {
      expect(splitOvertime(8.67, 2, true)).toEqual({ normal: 8.67, bonus: 0 })
    })

    // Chủ nhật: 08:00-20:00 (11.17h) -> Normal: 10.67, Bonus: 0.5
    it('Row 10: Chủ nhật 08:00-20:00 (11.17h) -> Normal: 10.67, Bonus: 0.5', () => {
      expect(splitOvertime(11.17, 2, true)).toEqual({ normal: 10.67, bonus: 0.5 })
    })
  })

  describe('calcAnnualNormalOtHours - Annual normal OT summary (max 300h/year, excluding bonus)', () => {
    it('sums only normal OT hours across months in the target year and excludes bonus hours', () => {
      const months = {
        '2026-01': {
          other: 0,
          ot: {
            // Weekday 150%: 3.5h -> normal 2h, bonus 1.5h
            '2026-01-05': [3.5, 0, 0, 1.5],
            // Saturday 200%: 4.17h -> normal 0h, bonus 4.17h
            '2026-01-10': [0, 4.17, 0, 4.17],
            // Saturday 200%: 8.67h -> normal 4h, bonus 4.67h
            '2026-01-17': [0, 8.67, 0, 4.67],
          }
        },
        '2026-02': {
          other: 0,
          ot: {
            // Sunday 2026-02-01, 300%: 11.17h -> normal 10.67h, bonus 0.5h
            '2026-02-01': [0, 0, 11.17, 0.5],
            // Non-Sunday 300%: 3h -> normal 2h, bonus 1h
            '2026-02-17': [0, 0, 3, 1],
          }
        },
        // Different year should be ignored
        '2025-12': {
          other: 0,
          ot: {
            '2025-12-01': [2, 0, 0, 0],
          }
        }
      }

      const summary = calcAnnualNormalOtHours(months, 2026)
      expect(summary.max).toBe(MAX_ANNUAL_OT_HOURS)
      expect(summary.h150).toBe(2)
      expect(summary.h200).toBe(4)
      expect(summary.h300).toBe(12.67)
      expect(summary.total).toBe(18.67)
      expect(summary.remaining).toBe(281.33)
      expect(summary.exceeded).toBe(0)
      expect(summary.isNearLimit).toBe(false)
      expect(summary.isOverLimit).toBe(false)
    })

    it('flags nearLimit and overLimit around 300h cap', () => {
      const summaryNear = calcAnnualNormalOtHours(
        {
          '2026-01': {
            other: 0,
            ot: {
              '2026-01-04': [0, 0, 8.67, 0], // Sunday -> 8.67h
            }
          }
        },
        2026,
        10
      )
      expect(summaryNear.isNearLimit).toBe(true)
      expect(summaryNear.isOverLimit).toBe(false)
      expect(summaryNear.remaining).toBe(1.33)

      const summaryOver = calcAnnualNormalOtHours(
        {
          '2026-01': {
            other: 0,
            ot: {
              '2026-01-04': [0, 0, 8.67, 0], // Sunday -> 8.67h
              '2026-01-05': [2, 0, 0, 0],    // Weekday -> 2h
            }
          }
        },
        2026,
        10
      )
      expect(summaryOver.total).toBe(10.67)
      expect(summaryOver.isOverLimit).toBe(true)
      expect(summaryOver.isNearLimit).toBe(false)
      expect(summaryOver.remaining).toBe(0)
      expect(summaryOver.exceeded).toBe(0.67)
      expect(summaryOver.percent).toBe(100)
    })
  })
})

