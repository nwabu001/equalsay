<img src="docs/brand/logo.png" alt="EqualSay" width="300">

**The job interview you answer in ASL.** Watch each question signed, sign your answer, and approve the English before the hiring team sees it.

![A candidate checks the English next to their own signing](docs/screens/check.png)

**Live:** https://equalsay.pages.dev · Built for the Sign-Speak IRIS 5 Hackathon, December 2026

## The problem

Many companies start with a one-way video interview: talk to a camera, and software writes down what it hears. If you sign, it hears nothing.

- In March 2025 the ACLU of Colorado filed a complaint for a Deaf woman who was turned down for a promotion after a recorded interview. She had asked for human captions and says she was refused. Both companies deny the claims ([HR Dive](https://www.hrdive.com/news/ai-intuit-hirevue-deaf-indigenous-employee-discrimination-aclu/743273/)).
- 72% of hearing adults in the US have a job. For Deaf adults it is 55% (National Deaf Center, US Census data, 2020 to 2024, reported by [Disability Scoop](https://www.disabilityscoop.com/2026/07/07/for-deaf-workers-a-long-road-to-closing-an-employment-gap/32073/)).
- In a survey of 32 Deaf and hard of hearing ASL users, professional settings were among the top places they wanted translation tools built for ([Microsoft Research](https://www.microsoft.com/en-us/research/uploads/prod/2023/10/Automatic_Sign_Language_Translation_Perspectives.pdf)).

## What it does

**For the candidate.** Watch the question in ASL. Sign the answer hands-free: a countdown, live English while you sign, and a stop that notices when your hands rest. Then check the English one sentence at a time. Each sentence plays your own signing and shows the English signed back to you. Numbers, names, dates and words like "not" are marked, because a mistake there changes the most. Fix a sentence by signing it again or typing it. Nothing is sent until you approve every sentence.

**You do not need the employer to sign up.** Paste the questions from any invitation, answer in ASL, and send a link with a ready-made note.

**For the hiring team.** The original signing, the approved English as captions, and a voice the candidate chose, all in step. One scoring guide for everyone. Replies written in English reach the candidate in ASL.

**What it refuses to do.** No computer scores, ranks or rejects anyone. The original signing is never dropped. It does not replace an interpreter, and it says so.

## How it uses the Sign-Speak API

| Step                                                  | API                                                                                                                              |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Questions, instructions, read-back and replies in ASL | `POST /sign/generations` with `slg.3.md`, saved and reused                                                                       |
| Reading an answer                                     | `POST /files`, then `POST /sign/translations` with **`iris.5.gaze`** and a `hint` holding the names a candidate will fingerspell |
| English while signing                                 | `POST /realtime/client_secrets` and WebRTC, `iris.5.glance` with `iris.5.glimpse` filling in, continuous mode                    |
| Voice for the hiring team                             | `POST /audio/speech` with timed `segments`, so the MP3 lines up with the signing                                                 |
| Teaching the model                                    | `POST /feedback` with the signer's correction, only if they agreed                                                               |
| Clearing up                                           | `DELETE /files/{id}` as soon as an answer is read                                                                                |

The API key stays on the server. The browser only ever gets a one-minute client secret for the live preview. If the preview fails, the recording carries on, and the final English always comes from the recorded video.

## Run it

You need Node 22.12 or newer.

```bash
npm install
cp .env.example .env     # add your Sign-Speak key
npm run dev              # http://localhost:5173
```

No key yet? `npm run dev:practice` runs everything against a stand-in for the API, with made-up signing and English. A yellow bar says so on every page.

`npm run doctor` checks your key against the real API with one short sentence.

## How it is built

```
client/   React screens. lib/ holds the camera, live preview and API calls.
server/   Hono API. signspeak.ts is the only file that talks to Sign-Speak.
          takes.ts and asl.ts are the two background jobs. Each step is saved, so a restart carries on.
shared/   Types, sentence joining and the word marking used by both sides.
test/     unit, integration (real app and database, practice API) and browser (real Chromium with a camera file).
```

- **Signing videos:** the API sends H.264 4:4:4 at about 14 Mbit/s, which many phones cannot play. If `ffmpeg` is installed, the server converts each clip to ordinary H.264, about 25 times smaller. Without it, the original is kept.
- **Address:** the app runs on Render, but some mobile networks cannot reach `onrender.com`. So `equalsay.pages.dev` is a small Cloudflare Pages front door (`deploy/pages/_worker.js`) that passes every request to it. A small Cloudflare Workflow (`deploy/keep-awake`) visits the app every 10 minutes until the results are out, because Render's free plan stops an app nobody is using.
- **Storage:** any Postgres through `DATABASE_URL`. Without one, an embedded Postgres keeps data in `.data`.
- **No accounts:** each person holds a private link, signed for one purpose. The link a candidate holds never shows the hiring team's scores.
- **Privacy:** answers are deleted after 30 days, or when the candidate presses delete.
- **Protecting the credit:** a daily limit in seconds, an hourly limit per visitor, and only text the server signed can be turned into ASL.

## Tests

```bash
npm run check            # types, lint, unit and integration tests, build, browser tests
npm run live-check -- https://your-site.example   # walks the demo path on the live site three times
```

The browser tests record from a camera file, make a real WebRTC call to the practice API, and check every screen at 375 px and 1440 px with axe (WCAG 2.2 AA).

## Limits

- It reads American Sign Language and writes English, because that is what IRIS 5 supports.
- Automatic translation makes mistakes, and so can the signing avatar. That is why the signer approves the words and the video always travels with them.
- For a live interview, a job offer or anything legal, book a qualified ASL interpreter.
- The sample candidate is Sign-Speak's avatar, not a person. No one's video is used without consent.

## Built during the hackathon

Everything in this repository was written for the hackathon in December 2026. It uses open-source libraries (React, Hono, Vite, PGlite, Lucide icons and the Atkinson Hyperlegible typeface) under their own licenses.

MIT license.
