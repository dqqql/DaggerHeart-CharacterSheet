'use client'

import { useState } from 'react'
import builtin from '@/data/cards/builtin-daggerheart.compiled.json'
import { readBuiltinBeastForms } from '@/card/beast-forms/read-model'
import { usePrintPreview } from '@/contexts/print-context'
import { BeastFormSheet } from './beast-forms/beast-form-sheet'
import { BeastFormPagination } from './beast-forms/beast-form-pagination'
import { buildBeastFormPages } from './beast-forms/page-layout'

// This module is lazy. Use the same immutable compiled payload as the card store.
const pages = buildBeastFormPages(readBuiltinBeastForms(builtin.cards))

export default function CharacterSheetPageBeastForms() {
  const [index, setIndex] = useState(0)
  const printing = usePrintPreview()
  if (printing) return (
    <div className="beast-forms-print-sheets">
      {pages.map((page, i) => <BeastFormSheet key={page.id} page={page} pageIndex={i} pageCount={pages.length} />)}
    </div>
  )
  return <BeastFormSheet page={pages[index]} pageIndex={index} pageCount={pages.length}
    navigation={<BeastFormPagination pages={pages} pageIndex={index} onPageChange={setIndex} />} />
}
