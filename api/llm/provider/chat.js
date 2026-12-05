import { handleProviderApi } from '../../../server/vercel-provider-handler.js'

export default function providerChat(req, res) {
  return handleProviderApi(req, res, 'chat')
}
