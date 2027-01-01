import { describe, expect, it } from 'vitest'
import { newDoc, selectBale, startNextBale, addRows, emptySpec, type BaleDoc } from '../model'
import { settleRestored } from './timeTravel'

const add = (doc: BaleDoc, serial: string) => {
  const r = addRows(doc, { serial, qty: 1, lengthCm: 200, widthCm: 100, spec: emptySpec() })
  if (!r.ok) throw new Error(r.problem.message)
  return r.value.doc
}

describe('بعد از «برگردان»', () => {
  const one = add(newDoc('2026-09-06'), '1')
  const two = add(startNextBale(one), '2')

  it('عدلی که سرش ایستاده عوض نمی‌شود', () => {
    const snapshot = selectBale(two, one.currentBaleId)
    expect(settleRestored(snapshot, two).currentBaleId).toBe(two.currentBaleId)
  })

  it('عدلی که رفته یا برگشته، عدل جاریِ همان موقع را می‌آورد', () => {
    expect(settleRestored(one, two).currentBaleId).toBe(one.currentBaleId)
    expect(settleRestored(two, one).currentBaleId).toBe(two.currentBaleId)
  })

  it('مهر ارسال و مشخصات دفتر نمی‌پرد', () => {
    const sent = { ...two, sentShipmentNumber: 12, exportedAt: 'x', title: 'آلمان' }
    expect(settleRestored(one, sent)).toMatchObject({ sentShipmentNumber: 12, exportedAt: 'x', title: 'آلمان' })
  })
})
