/**
 * Marks the words where a wrong translation changes the meaning most: numbers, dates,
 * names and negatives. The signer is asked to look at these before approving.
 * This is plain pattern matching, so it is quick, predictable and runs on the device.
 */

export type FactKind = 'number' | 'date' | 'negative' | 'name'

export interface TextPart {
  text: string
  fact: FactKind | null
}

const NUMBER_WORDS =
  'one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|half|dozen'
const DATES =
  'january|february|march|april|june|july|august|september|october|november|december|monday|tuesday|wednesday|thursday|friday|saturday|sunday'
const NEGATIVES =
  "not|never|no|none|nobody|nothing|without|cannot|can't|don't|doesn't|didn't|won't|wouldn't|isn't|aren't|wasn't|weren't|haven't|hasn't|hadn't|shouldn't|couldn't"

// Capitalised words that are ordinary English and not somebody's name.
const NOT_NAMES = new Set(['I', "I'm", "I've", "I'd", "I'll", 'English', 'ASL', 'OK'])

const WORD = /[\p{L}\p{N}][\p{L}\p{N}'’.,:%$-]*[\p{L}\p{N}%]|[\p{L}\p{N}]/gu

function classify(word: string, startsSentence: boolean): FactKind | null {
  const plain = word.replace(/’/g, "'")
  const lower = plain.toLowerCase()
  if (/\d/.test(plain) || new RegExp(`^(${NUMBER_WORDS})(-(${NUMBER_WORDS}))?$`).test(lower)) return 'number'
  if (new RegExp(`^(${DATES})$`).test(lower)) return 'date'
  if (new RegExp(`^(${NEGATIVES})$`).test(lower)) return 'negative'
  if (!startsSentence && /^\p{Lu}/u.test(plain) && !NOT_NAMES.has(plain)) return 'name'
  return null
}

export function markFacts(text: string): TextPart[] {
  const parts: TextPart[] = []
  let cursor = 0
  let startsSentence = true
  for (const match of text.matchAll(WORD)) {
    const word = match[0]
    const between = text.slice(cursor, match.index)
    if (/[.!?]\s*["“]?\s*$/.test(between)) startsSentence = true
    const fact = classify(word, startsSentence)
    if (between) parts.push({ text: between, fact: null })
    parts.push({ text: word, fact })
    cursor = match.index + word.length
    startsSentence = false
  }
  if (cursor < text.length) parts.push({ text: text.slice(cursor), fact: null })
  return join(parts)
}

function join(parts: TextPart[]): TextPart[] {
  const out: TextPart[] = []
  for (const part of parts) {
    const last = out.at(-1)
    if (last && last.fact === part.fact && part.fact === null) last.text += part.text
    else out.push({ ...part })
  }
  return out
}

export function hasFacts(text: string): boolean {
  return markFacts(text).some((part) => part.fact !== null)
}
