/**
 * Sign-Speak returns timed segments, and one spoken sentence can span several of them
 * ("Hello," + "how are you today?"). People approve sentences, so segments are joined
 * until one ends like a sentence, or a long pause shows the signer had finished.
 */

export interface Segment {
  id: string
  start: number
  end: number
  text: string
}

export interface Sentence {
  start: number
  end: number
  text: string
  segmentIds: string[]
}

const SENTENCE_END = /[.!?…]["'”’)]*$/
const LONG_PAUSE_SECONDS = 1.5

export function toSentences(segments: readonly Segment[]): Sentence[] {
  const sentences: Sentence[] = []
  let open: Sentence | null = null

  for (const segment of [...segments].sort((a, b) => a.start - b.start)) {
    const text = segment.text.replace(/\s+/g, ' ').trim()
    if (!text) continue
    if (open && segment.start - open.end >= LONG_PAUSE_SECONDS) {
      sentences.push(open)
      open = null
    }
    if (open) {
      open.text = `${open.text} ${text}`
      open.end = Math.max(open.end, segment.end)
      open.segmentIds.push(segment.id)
    } else {
      open = { start: segment.start, end: segment.end, text, segmentIds: [segment.id] }
    }
    if (SENTENCE_END.test(text)) {
      sentences.push(open)
      open = null
    }
  }
  if (open) sentences.push(open)
  return sentences
}
