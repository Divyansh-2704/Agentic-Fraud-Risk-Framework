// Starts the face and signature service (vision-service/) for local development on VISION_PORT (default 5056).
// Uses Docker when it is installed and running, else vision-service/.venv. With neither, it prints how to install one
// and exits cleanly, so `npm run dev` keeps going (identity checks then say the service is not available).
import { spawn, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
if (existsSync(join(root, '.env'))) process.loadEnvFile(join(root, '.env'))
const dir = join(root, 'vision-service')
const python = join(dir, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python')
const port = process.env.VISION_PORT ?? '5056'

function run(cmd, args, cwd, stop) {
  const child = spawn(cmd, args, { cwd, stdio: 'inherit' })
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { stop?.(); child.kill() })
  child.on('exit', (code) => process.exit(code ?? 0))
}

const docker = spawnSync('docker', ['info'], { stdio: 'ignore', timeout: 15_000 }).status === 0
if (docker && port === '5056') {
  console.log(`[vision] Starting the container on http://127.0.0.1:${port} (the first build downloads about 1 GB)`)
  run('docker', ['compose', 'up', '--build', 'vision'], root)
} else if (existsSync(python)) {
  if (!existsSync(join(dir, 'models', 'signet.safetensors'))) {
    console.log('[vision] Downloading the models (about 280 MB, once)...')
    if (spawnSync(python, ['download_models.py'], { cwd: dir, stdio: 'inherit' }).status !== 0) { console.warn('[vision] Download failed: identity checks stay off.'); process.exit(0) }
  }
  console.log(`[vision] Face and signature service on http://127.0.0.1:${port} (${python})`)
  run(python, ['-m', 'uvicorn', 'main:app', '--host', '127.0.0.1', '--port', port, '--no-access-log'], dir)
} else {
  console.warn('[vision] Not started: identity checks on cases stay off, everything else works.')
  console.warn('[vision] Easiest: install Docker Desktop (winget install Docker.DockerDesktop), start it, then run npm run dev again.')
  console.warn('[vision] Without Docker (Python 3.12):  py -3.12 -m venv vision-service/.venv  &&  vision-service/.venv/Scripts/pip install -r vision-service/requirements.txt')
  process.exit(0)
}
