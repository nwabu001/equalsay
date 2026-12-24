import type { ReplyKind } from './types.ts'

export const REPLY_KINDS: Array<{ kind: ReplyKind; label: string; starter: (company: string) => string }> = [
  {
    kind: 'next-step',
    label: 'Invite to the next step',
    starter: (company) =>
      `Thank you for your interview. We would like to meet you. ${company} will book a qualified ASL interpreter for the meeting. Please email us two times that work for you.`,
  },
  {
    kind: 'question',
    label: 'Ask one more thing',
    starter: () => 'Thank you for your interview. We have one more question before we decide.',
  },
  {
    kind: 'decision',
    label: 'Share a decision',
    starter: (company) =>
      `Thank you for your time and your answers. ${company} chose another person for this job. We would be glad to see you apply again.`,
  },
]
