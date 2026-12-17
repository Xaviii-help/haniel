import { expect, test } from 'vitest'
import { readSSE } from './sse'

function streamOf(...chunks: string[]): ReadableStream<Uint8Array> {
  const enc = new TextEncoder()
  return new ReadableStream({
    start(c) {
      chunks.forEach((s) => c.enqueue(enc.encode(s)))
      c.close()
    },
  })
}

test('splits messages across chunk boundaries and reads event names', async () => {
  const out = []
  for await (const m of readSSE(streamOf('data: {"a":1}\n\nevent: tick\nda', 'ta: [DONE]\n\n'))) out.push(m)
  expect(out).toEqual([{ data: '{"a":1}' }, { event: 'tick', data: '[DONE]' }])
})

test('handles CRLF line endings', async () => {
  const out = []
  for await (const m of readSSE(streamOf('data: x\r\n\r\n'))) out.push(m)
  expect(out).toEqual([{ data: 'x' }])
})
