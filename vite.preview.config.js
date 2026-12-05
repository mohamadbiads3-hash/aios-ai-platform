import { mergeConfig } from 'vite'
import original from './vite.config.js'

export default mergeConfig(original, {
  server: {
    allowedHosts: ['5173-iheyqsylm7mabfrzncy6w-e12e7b98.sg1.manus.computer'],
  },
})
