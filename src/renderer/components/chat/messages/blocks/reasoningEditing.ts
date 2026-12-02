import { requiresTextReasoningReplay } from '@renderer/utils/message/partsHelpers'
import type { CherryMessagePart } from '@shared/data/types/message'

const THINK_REPLAY_MARKER = 'think'

/**
 * Replace the text of a single reasoning part in place, preserving the part's
 * position, cherry timing metadata, and every other part untouched.
 *
 * The provider metadata is dropped on purpose: it carries the ids, thought
 * signatures and encrypted payloads that sign the ORIGINAL text (see
 * `openaiResponsesItemId`, `grokReasoningReplay`, Gemini thought signatures).
 * Replaying an edited text under the old signature can be rejected by the
 * provider or silently ignored.
 *
 * Signed reasoning is instead marked for replay as plain `<think>` text: the
 * main-process message pipeline renders the marker into an assistant text part
 * before serialization, so the model still sees the corrected thought without
 * an invalid signature. Unsigned reasoning keeps its native replay and gets no
 * marker. The `cherry` sub-object also keeps duration/start time.
 *
 * Returns the very same array when nothing changes so callers can skip a write.
 */
export function replaceReasoningPartText(
  parts: CherryMessagePart[],
  partIndex: number,
  text: string
): CherryMessagePart[] {
  const target = parts[partIndex]
  if (!target || target.type !== 'reasoning' || target.text === text) return parts

  const { providerMetadata, ...rest } = target as typeof target & {
    providerMetadata?: { cherry?: unknown }
  }
  const cherry = (providerMetadata?.cherry ?? {}) as Record<string, unknown>
  const replayAsThink = requiresTextReasoningReplay(target)
  const nextCherry = replayAsThink ? { ...cherry, editedReasoningReplay: THINK_REPLAY_MARKER } : cherry

  return parts.map((part, index) => {
    if (index !== partIndex) return part
    return {
      ...rest,
      text,
      state: 'done',
      ...(Object.keys(nextCherry).length > 0 ? { providerMetadata: { cherry: nextCherry } } : {})
    } as CherryMessagePart
  })
}
