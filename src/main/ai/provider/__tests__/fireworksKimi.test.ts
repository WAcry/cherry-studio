import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { assert, describe, expect, it } from 'vitest'

import { createRegistry } from '@cherrystudio/provider-registry'
import { bundledCatalog } from '@cherrystudio/provider-registry/data'
import { mergePresetModel, resolveReasoningProfileFromRegistry } from '@data/services/ProviderRegistryService'
import { getModelSupportedReasoningEffortOptions } from '@shared/utils/model'

import { makeProvider } from '../../__tests__/fixtures/provider'
import { buildCapabilityProviderOptions } from '../../utils/options'
import { resolveReasoningInvocation } from '../../utils/reasoningSerializers'
import { resolveAiSdkProviderId, resolveEffectiveEndpoint, resolveEndpointProviderOptionsKey } from '../endpoint'

const registry = createRegistry(bundledCatalog)
const catalogProvider = registry.findProvider('fireworks')!
const provider = makeProvider({
  id: 'fireworks',
  defaultChatEndpoint: catalogProvider.defaultChatEndpoint ?? undefined,
  endpointConfigs: catalogProvider.endpointConfigs
})

describe.each(['accounts/fireworks/models/kimi-k3', 'accounts/fireworks/models/kimi-k3p1-pro'])('%s', (apiModelId) => {
  it.each(['low', 'high', 'max'] as const)(
    'sends the selected %s tier to Fireworks Chat Completions',
    async (selection) => {
      const offer = registry.findOverride('fireworks', apiModelId)
      assert(offer)
      const endpointType = 'openai-chat-completions'
      expect(offer.apiModelId).toBe(apiModelId)
      expect(offer.endpointTypes?.[0]).toBe(endpointType)
      const profile = resolveReasoningProfileFromRegistry({
        endpointType,
        format: catalogProvider.endpointConfigs?.[endpointType]?.reasoningFormat,
        contract: offer.reasoningContracts?.[endpointType]
      })
      const model = mergePresetModel(
        registry.findModel(offer.modelId)!,
        offer,
        provider.id,
        profile.wire,
        profile.support
      )
      expect(getModelSupportedReasoningEffortOptions(model)).toContain(selection)
      const endpoint = resolveEffectiveEndpoint(provider, model)
      expect(endpoint.endpointType).toBe(endpointType)
      // Existing manual rows and cached catalogs can lack a per-model endpoint.
      expect(resolveEffectiveEndpoint(provider, { ...model, endpointTypes: undefined })).toEqual(endpoint)
      const aiSdkProviderId = resolveAiSdkProviderId(provider, endpoint.endpointType)
      expect(aiSdkProviderId).toBe('openai-compatible')
      const namespace = resolveEndpointProviderOptionsKey(provider, endpoint)
      const providerOptions = buildCapabilityProviderOptions(
        model,
        provider,
        { enableReasoning: true, enableWebSearch: false, enableGenerateImage: false },
        {
          aiSdkProviderId,
          runtimeProviderId: aiSdkProviderId,
          providerOptionsKey: namespace,
          endpointType,
          reasoning: resolveReasoningInvocation({ selection, model, profile: profile.wire })
        }
      )
      const sdk = createOpenAICompatible({
        name: namespace,
        baseURL: `${endpoint.baseUrl}/v1`,
        fetch: async (input, init) => {
          expect(String(input)).toBe('https://api.fireworks.ai/inference/v1/chat/completions')
          expect(JSON.parse(String(init?.body))).toMatchObject({ model: apiModelId, reasoning_effort: selection })
          return Response.json({
            id: 'chat-test',
            object: 'chat.completion',
            created: 0,
            model: apiModelId,
            choices: [{ index: 0, message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }]
          })
        }
      })
      await sdk(apiModelId).doGenerate({
        prompt: [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }],
        providerOptions
      })
    }
  )
})
