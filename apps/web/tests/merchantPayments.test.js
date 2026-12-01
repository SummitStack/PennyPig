import { describe, it, expect } from 'vitest'
import { looksFixedPayee } from '../src/lib/merchants'

describe('card payments are not merchants', () => {
  it('catches bank-worded card payments', () => {
    for (const n of [
      'AUTOMATIC PAYMENT - THANK',
      'CREDIT CARD 3333 PAYMENT *//',
      'Payment Thank You',
      'CHASE CARD PAYMENT',
      'CC PAYMENT 1234',
      'ONLINE PAYMENT',
      'Capital One ePay',
    ]) expect(looksFixedPayee(n), n).toBe(true)
  })
  it('keeps real stores', () => {
    for (const n of ["Trader Joe's", 'KFC', 'Madison Bicycle Center', 'United Airlines', 'Starbucks', 'Old Navy', 'Touchstone Climbing', 'Cardinal Hardware', 'Payless Shoes'])
      expect(looksFixedPayee(n), n).toBe(false)
  })
})
