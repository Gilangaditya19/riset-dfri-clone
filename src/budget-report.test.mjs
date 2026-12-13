import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { BudgetReportResults } from './budget-report.mjs'

const renderProposal = ({ id, title }) => createElement('h2', { key: id }, title)
const proposals = [{ id: 1, title: 'Proposal Pertama' }, { id: 2, title: 'Proposal Kedua' }]
const renderResults = (proposals, proposalId = '') =>
  renderToStaticMarkup(createElement(BudgetReportResults, { proposals, proposalId, renderProposal }))

test('renders an accessible empty card when no proposals are visible or match the selection', () => {
  const emptyCard = '<p class="card report-empty" role="status">Tidak ada proposal untuk ditampilkan.</p>'
  assert.equal(renderResults([]), emptyCard)
  assert.equal(renderResults(proposals, '3'), emptyCard)
})

test('renders all or only the selected proposal without an empty card', () => {
  assert.equal(renderResults(proposals), '<h2>Proposal Pertama</h2><h2>Proposal Kedua</h2>')
  assert.equal(renderResults(proposals, '2'), '<h2>Proposal Kedua</h2>')
})
