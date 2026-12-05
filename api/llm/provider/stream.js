import { handleProviderApi } from '../../../server/vercel-provider-handler.js'

export default function providerStream(req, res) {
  return handleProviderApi(req, res, 'stream')
}
