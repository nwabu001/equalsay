import { markFacts } from '../../../shared/facts.ts'

/** English with the words marked where a mistake would matter most. */
export function English({ text, mark = true }: { text: string; mark?: boolean }) {
  if (!mark) return <>{text}</>
  return (
    <>
      {markFacts(text).map((part, index) =>
        part.fact ? (
          <mark key={index} data-fact={part.fact}>
            {part.text}
          </mark>
        ) : (
          part.text
        ),
      )}
    </>
  )
}
