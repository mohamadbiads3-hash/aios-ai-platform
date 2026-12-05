import { spawn } from 'node:child_process'

const processes = [
  spawn(process.execPath, ['server/index.js'], { stdio: 'inherit', env: process.env }),
  spawn(process.execPath, ['node_modules/vite/bin/vite.js'], { stdio: 'inherit', env: process.env }),
]
let stopping = false

function stop(signal = 'SIGTERM') {
  if (stopping) return
  stopping = true
  for (const child of processes) {
    if (child.exitCode === null && !child.killed) child.kill(signal)
  }
}

process.on('SIGINT', () => stop('SIGINT'))
process.on('SIGTERM', () => stop('SIGTERM'))
for (const child of processes) {
  child.on('exit', (code) => {
    if (!stopping && code !== 0) {
      stop()
      process.exitCode = code || 1
    }
  })
}
