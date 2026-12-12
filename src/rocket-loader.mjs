import { createElement as h } from 'react'

export function RocketLoader({ compact = false, label = 'Memuat…' }) {
  return h('span', { className: compact ? 'rocket-loader rocket-loader--compact' : 'rocket-loader', role: 'status' },
    h('span', { className: 'rocket-loader-label' }, label),
    h('svg', { viewBox: '0 0 96 96', 'aria-hidden': true, focusable: 'false' },
      h('g', { className: 'rocket-loader-flight' },
        h('path', { className: 'rocket-loader-trail', d: 'M42 65 22 85m12-26L19 74m23-1-9 9', fill: 'none', stroke: 'currentColor', strokeWidth: 3, strokeLinecap: 'round' }),
        h('path', { fill: 'currentColor', d: 'M33 57 23 54l9-13 12-2m-5 24 3 10 13-9 2-12M32 52C38 29 52 16 80 16c0 26-15 43-36 48Z' }),
        h('circle', { cx: 59, cy: 37, r: 7, fill: '#fff' }),
      ),
    ),
  )
}
