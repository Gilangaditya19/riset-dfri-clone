import test from 'node:test'
import assert from 'node:assert/strict'
import { handoffToken, timProgramLoginUrl, timProgramWebUrl } from './tim-program-login.mjs'

test('reads the Tim Program token from the address fragment', () => {
  assert.equal(handoffToken('#token=eyJ.abc.def'), 'eyJ.abc.def')
  assert.equal(handoffToken('#token=' + encodeURIComponent('a+b/c=')), 'a+b/c=')
  assert.equal(handoffToken('token=x&other=1'), 'x')
  assert.equal(handoffToken(''), null)
  assert.equal(handoffToken('#token='), null)
  assert.equal(handoffToken(undefined), null)
})

test('accepts only an https Web Program address and builds its login link', () => {
  assert.equal(timProgramWebUrl(' https://program.brin.go.id/ '), 'https://program.brin.go.id')
  assert.equal(timProgramWebUrl('https://program.example.test/app/'), 'https://program.example.test/app')
  assert.equal(timProgramWebUrl('http://localhost:5175'), 'http://localhost:5175')
  assert.equal(timProgramWebUrl('http://program.example.test'), null)
  assert.equal(timProgramWebUrl('bukan alamat'), null)
  assert.equal(timProgramWebUrl(''), null)
  assert.equal(timProgramLoginUrl('https://program.example.test'), 'https://program.example.test/login?ke=keuangan')
  assert.equal(timProgramLoginUrl(null), null)
})
