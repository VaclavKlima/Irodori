/* eslint-disable no-empty-pattern -- Playwright requires destructured fixture parameters. */
import { expect, test } from '@playwright/test'
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'

const execute = promisify(execFile)

test('the signed Dehaze candidate matches the frozen independent GPU reference', async ({}, info) => {
  test.setTimeout(90_000)
  const output = resolve('artifacts/masked-dehaze', `verification-${randomUUID()}`)
  try {
    await execute(
      process.execPath,
      ['scripts/research/masked-dehaze/run.mjs', '--stage', 'numeric', '--output', output],
      { timeout: 60_000 },
    )
    const report = JSON.parse(await readFile(join(output, 'result.json'), 'utf8'))
    const reference = JSON.parse(
      await readFile('assets/tests/references/masked-dehaze/reference.json', 'utf8'),
    ) as { cases: { probes: { amount: number }[] }[] }
    expect(report.status).toBe('passed')
    expect(report.numeric).toHaveLength(
      reference.cases.reduce((n, entry) => n + entry.probes.length, 0),
    )
    expect(new Set(report.numeric.map((entry: { amount: number }) => entry.amount))).toEqual(
      new Set([-100, -25, 0, 25, 100]),
    )
  } finally {
    const receipt = await readFile(join(output, 'summary.md')).catch(() => undefined)
    if (receipt)
      await info.attach('Dehaze study receipt', { body: receipt, contentType: 'text/markdown' })
  }
})
