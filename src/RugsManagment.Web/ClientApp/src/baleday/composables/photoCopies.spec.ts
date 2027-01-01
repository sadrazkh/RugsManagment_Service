import { expect, it } from 'vitest'
import { addRows, attachPhoto, emptySpec, newDoc, photoFiles, type BaleDoc } from '../model'
import type { BaleDayStore } from '../store'
import { summaryOf, useNotebooks } from './useNotebooks'

it('نسخهٔ جدای دفتر عکس‌های خودش را دارد؛ عکسِ نشده جلوی دفتر را نمی‌گیرد', async () => {
  const added = addRows(newDoc('2026-09-06'), { serial: '1', qty: 1, lengthCm: 200, widthCm: 200, spec: emptySpec() })
  if (!added.ok) throw new Error(added.problem.message)
  const row = { kind: 'row' as const, id: added.value.rowIds[0] }
  const file = ['p1', 'p2', 'p3'].reduce((d, id) => attachPhoto(d, row, id), added.value.doc)

  const docs = new Map<string, BaleDoc>([[file.id, { ...file, targetM2: 20 }]])
  const jpegs = new Map([`${file.id}/p1`, `${file.id}/p2`].map((k) => [k, new Blob([k])]))
  const store: BaleDayStore = {
    kind: 'browser',
    list: async () => [...docs.values()].map(summaryOf),
    load: async (id) => docs.get(id) ?? null,
    save: async (d) => void docs.set(d.id, d),
    remove: async (id) => void docs.delete(id),
    exportFile: async () => null,
    photos: {
      load: async (docId, photoId) => jpegs.get(`${docId}/${photoId}`) ?? null,
      save: async (docId, photoId, jpeg) => {
        if (photoId === 'p2') throw new Error('پر است')
        jpegs.set(`${docId}/${photoId}`, jpeg)
      },
      exportAll: async () => ({ path: null, missing: 0 }),
    },
  }

  const notebooks = useNotebooks(store)
  await notebooks.start()
  expect(await notebooks.importBeside(file)).toEqual({ kind: 'done' })
  const copy = notebooks.session.value!.doc.value
  expect(copy.id).not.toBe(file.id)
  expect(photoFiles(copy)).toHaveLength(3)
  expect([...jpegs.keys()]).toEqual([`${file.id}/p1`, `${file.id}/p2`, `${copy.id}/p1`])
})
