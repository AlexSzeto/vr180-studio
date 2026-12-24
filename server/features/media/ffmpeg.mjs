/**
 * Runs ffmpeg and picks encoders.
 *
 * @module features/media/ffmpeg
 */
import { spawn } from '../../core/child-process.mjs'

const STDERR_KEPT = 2000

/**
 * @param {object} options
 * @param {string[]} options.args - everything after the global flags
 * @param {AbortSignal} [options.signal] - kills ffmpeg when aborted
 * @param {(frame: number) => void} [options.onFrame] - encoded frames so far
 * @returns {Promise<void>} rejects with ffmpeg's last error lines
 */
export function runFfmpeg({ args, signal, onFrame }) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason)
    const child = spawn(
      'ffmpeg',
      [
        '-hide_banner',
        '-nostdin',
        '-v',
        'error',
        '-nostats',
        '-progress',
        'pipe:1',
        ...args,
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    )
    const abort = () => child.kill()
    signal?.addEventListener('abort', abort, { once: true })

    let stderr = ''
    let pending = ''
    child.stderr.on('data', (chunk) => {
      stderr = (stderr + chunk).slice(-STDERR_KEPT)
    })
    child.stdout.on('data', (chunk) => {
      const lines = (pending + chunk).split('\n')
      pending = lines.pop()
      for (const line of lines)
        if (line.startsWith('frame=')) onFrame?.(Number(line.slice(6)))
    })
    child.on('error', (error) => {
      signal?.removeEventListener('abort', abort)
      reject(new Error(`Could not start ffmpeg: ${error.message}`))
    })
    child.on('close', (code) => {
      signal?.removeEventListener('abort', abort)
      if (signal?.aborted) return reject(signal.reason)
      if (code === 0) return resolve()
      const reason = stderr.trim().split('\n').slice(-3).join(' ')
      reject(new Error(`ffmpeg failed: ${reason || `exit code ${code}`}`))
    })
  })
}

/** @param {{ run?: typeof runFfmpeg }} [deps] */
export function createEncoderCheck({ run = runFfmpeg } = {}) {
  const checks = new Map()
  /**
   * Whether an encoder works here. ffmpeg lists NVENC even with no NVIDIA
   * card, so encode a frame to find out. Asked once per encoder.
   *
   * @param {string} name - e.g. `hevc_nvenc`
   * @returns {Promise<boolean>}
   */
  return function hasEncoder(name) {
    if (!checks.has(name)) {
      const args = ['-f', 'lavfi', '-i', 'color=s=256x256:d=0.1']
      checks.set(
        name,
        run({
          args: [...args, '-frames:v', '1', '-c:v', name, '-f', 'null', '-'],
        }).then(
          () => true,
          () => false,
        ),
      )
    }
    return checks.get(name)
  }
}

export const hasEncoder = createEncoderCheck()
