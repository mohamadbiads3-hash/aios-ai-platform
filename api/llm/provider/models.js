import { handleProviderApi } from '../../../server/vercel-provider-handler.js'

export default function providerModels(req, res) {
  return handleProviderApi(req, res, 'models')
}
