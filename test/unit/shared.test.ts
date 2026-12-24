import { describe, expect, it } from 'vitest'
import { hasFacts, markFacts } from '../../shared/facts.ts'
import { type Segment, toSentences } from '../../shared/sentences.ts'

const segment = (text: string, start: number, end: number): Segment => ({ id: `s${start}`, text, start, end })

describe('toSentences', () => {
  it('joins segments until a sentence ends', () => {
    const result = toSentences([
      segment('Hello,', 0, 1.8),
      segment('how are you today?', 1.8, 3.5),
      segment('Good.', 3.5, 4),
    ])
    expect(result.map((entry) => entry.text)).toEqual(['Hello, how are you today?', 'Good.'])
    expect(result[0]).toMatchObject({ start: 0, end: 3.5, segmentIds: ['s0', 's1.8'] })
  })
  it('starts a new sentence after a long pause even without a full stop', () => {
    expect(toSentences([segment('I moved', 0, 1), segment('to Ohio', 3, 4)])).toHaveLength(2)
  })
  it('puts segments in time order and drops empty ones', () => {
    const result = toSentences([segment('Second.', 2, 3), segment('  ', 1.5, 2), segment('First.', 0, 1)])
    expect(result.map((entry) => entry.text)).toEqual(['First.', 'Second.'])
  })
  it('keeps the last sentence when it has no full stop', () => {
    expect(toSentences([segment('Thank you', 0, 1)])).toHaveLength(1)
  })
  it('treats a closing quote after the full stop as an ending', () => {
    expect(toSentences([segment('He said "yes."', 0, 1), segment('Then he left.', 1, 2)])).toHaveLength(2)
  })
  it('returns nothing for nothing', () => expect(toSentences([])).toEqual([]))
})

describe('markFacts', () => {
  const facts = (text: string) =>
    markFacts(text)
      .filter((part) => part.fact)
      .map((part) => `${part.fact}:${part.text}`)

  it('marks numbers as digits and as words', () =>
    expect(facts('I led 40 people for twenty-five weeks and saved $1,200.')).toEqual([
      'number:40',
      'number:twenty-five',
      'number:1,200',
    ]))
  it('marks negatives, including ones with a curly apostrophe', () =>
    expect(facts('We did not stop. I didn’t leave.')).toEqual(['negative:not', 'negative:didn’t']))
  it('marks names and dates but not the first word or "I"', () =>
    expect(facts('Then I met Rosa in March. She works at Kronos.')).toEqual(['name:Rosa', 'date:March', 'name:Kronos']))
  it('keeps every character of the text', () => {
    const text = 'Wait... “Really?” Yes, 3 times — in Room 4B!'
    expect(
      markFacts(text)
        .map((part) => part.text)
        .join(''),
    ).toBe(text)
  })
  it('knows when there is nothing to check', () => expect(hasFacts('We worked hard together.')).toBe(false))
})
