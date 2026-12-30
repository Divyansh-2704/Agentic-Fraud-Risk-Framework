// Stand-in for vision-service/ in the UI tests: fixed answers, no Python and no models needed.
// The first detection scores 0.80 (Match), any other 0.10 (No match). GET /set/2 makes it "find" two.
import { createServer } from 'node:http'

const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
let detections = 1
createServer((req, res) => {
  const send = (body) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(body)) }
  if (req.url === '/health') return send({ ok: true })
  if (req.url?.startsWith('/set/')) { detections = Number(req.url.slice(5)); return send({ detections }) }
  req.resume().on('end', () => send({
    kind: 'face', engine: 'mock', models: { matcher: 'mock' }, pages: 1, pages_read: 1, found: detections,
    references: Array(5).fill({ usable: true, flags: [], crop: PIXEL }),
    detections: Array.from({ length: detections }, (_, i) => ({ page: 1, box: [0, 0, 100, 100], confidence: 0.9, flags: [], crop: PIXEL, scores: Array(5).fill(i === 0 ? 0.8 : 0.1) })),
  }))
}).listen(Number(process.env.VISION_MOCK_PORT ?? 5156), '127.0.0.1')
