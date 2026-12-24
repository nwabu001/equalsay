/** Interface text people can also watch in ASL. Keep each entry short and in plain sentences. */
export const UI_TEXT = {
  home: 'EqualSay is a job interview you answer in ASL. Watch each question, sign your answer, and check the English before anyone sees it. You decide what is sent.',
  begin:
    'You will see one question at a time. Sign your answer to the camera. Then check the English, sentence by sentence. Nothing is sent until you say so.',
  record:
    'Put your phone or laptop down so both hands are free. Press the button. You have three seconds to get ready. Sign your answer. When you rest your hands, recording stops.',
  check:
    'Look at each English sentence. If it is right, approve it. If it is wrong, sign it again or type the change. The signing person on the screen is a computer, so it can make mistakes too.',
  send: 'This is what the hiring team will see. Your video, the English you approved, and the voice you chose. You can delete it at any time.',
  privacy:
    'Your video is saved so the hiring team can watch it. It is deleted after thirty days, or sooner if you delete it. It is not used to score you.',
} as const

export type UiTextKey = keyof typeof UI_TEXT
