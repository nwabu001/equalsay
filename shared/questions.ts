/** Structured questions a hiring team can start from. Each asks for one real example. */
export const QUESTION_BANK = [
  'Tell us about yourself and why you want this job.',
  'Tell us about a problem you solved at work. What did you do?',
  'Tell us about a time you worked with a team. What was your part?',
  'Tell us about a time a customer was unhappy. How did you help?',
  'Tell us about a time you made a mistake. What did you change after?',
  'Tell us about a time you learned something new quickly.',
  'What are you most proud of in your work so far?',
  'What do you need from a manager to do your best work?',
] as const

export const SCORE_GUIDE = [
  { score: 1, label: 'No example', detail: 'The answer does not give a real example.' },
  { score: 2, label: 'Some detail', detail: 'There is an example, but their own part is unclear.' },
  { score: 3, label: 'Clear example', detail: 'You can tell what happened, what they did and how it ended.' },
  { score: 4, label: 'Strong example', detail: 'Clear, close to this job, and they say what they learned.' },
] as const

export const SAMPLE_INTERVIEW = {
  role: 'Customer support specialist',
  company: 'Northwind Outdoor (sample)',
  candidateName: 'Sample candidate',
  answers: [
    {
      question: 'Tell us about yourself and why you want this job.',
      answer:
        'My name is Maya. I worked in customer support for six years. I like fixing problems and staying calm when people are upset. I want this job because your team helps people get outside.',
    },
    {
      question: 'Tell us about a problem you solved at work. What did you do?',
      answer:
        'Last year many customers did not get their refunds. I made a list and found that forty orders had the same mistake. I showed my manager and we fixed it in two days. After that, refunds were not late again.',
    },
    {
      question: 'Tell us about a time you worked with a team. What was your part?',
      answer:
        'Three of us moved our help pages to a new website. I wrote the pages about returns and checked every link. We finished one week early.',
    },
  ],
} as const
