# Entry text for the IRIS 5 Hackathon form

Each heading is a field on the form, in its order. An entry cannot be changed after you send it, so read it once more on the form. Boxes marked "1000" take at most 1000 characters.

**Project name**

EqualSay

**Short description**

The recorded job interview you answer in ASL. Watch each question signed, sign your answer, and approve the English one sentence at a time before the hiring team reads it.

**What problem does it solve, and who is it for? (1000)**

Many companies now start hiring with a recorded video interview: you talk to a camera, and software writes down what it hears. If you sign, it hears nothing. In 2025 the ACLU of Colorado filed a complaint for a Deaf woman who was turned down for a promotion after one. She had asked for human captions and says she was refused. (Both companies deny the claims.) In the US, 72% of hearing adults have a job. For Deaf adults it is 55%.

EqualSay is for Deaf job seekers who use ASL, and for hiring teams who want to interview them fairly. A candidate does not have to wait for an employer to adopt it: they paste the questions from any invitation, answer in ASL and send a link.

Translation can be wrong, so the signer has the last word. Nothing is sent until they approve every sentence, and the original signing always stays with the English. No computer scores anyone. EqualSay is not an interpreter, and it asks hiring teams to book one for the next step.

**Which parts are new? (1000)**

All of it. EqualSay was started and built during the hackathon, in December 2026:

- Signed questions, hands-free recording with live English, and a stop that notices when your hands rest.
- A check screen. Each English sentence sits next to your own signing, and you can watch that English signed back to you. Numbers, names, dates and words like "not" are marked. Fix a sentence by signing it again or typing it.
- A page for the hiring team: the signing, the approved English as captions and a voice you chose, all in step. They score with one guide for everyone, and their reply reaches you in ASL.

It uses open-source libraries (React, Hono, Vite, PGlite).

**Working prototype**

https://equalsay.pages.dev

**Demo video**

https://youtu.be/BiwjT872NM0

**How is Sign-Speak's technology integrated? (1000)**

EqualSay does not work without it. It calls the REST API directly.

- iris.5.gaze reads each recorded answer through /files and /sign/translations. It is the most accurate long-form model, and a person signs off on this English. A hint carries the names the candidate will fingerspell.
- iris.5.glance, with iris.5.glimpse filling in, shows English while the person signs, over WebRTC in continuous mode. The browser only gets a one-minute client secret.
- Timed segments are joined into sentences, so a signer can jump to the moment they signed something, approve it, or sign only that sentence again.
- slg.3.md signs the questions, the app's instructions, every sentence that is read back, and the hiring team's replies.
- /audio/speech with timed segments makes one MP3 that lines up with the signing.
- /feedback sends the signer's correction back, only if they agreed to share it. Uploads are deleted from Sign-Speak as soon as they are read.

**Technical verification (1000)**

Public repository with the full source and tests: https://github.com/nwabu001/equalsay

Hosted demo: https://equalsay.pages.dev. No sign-up. Press "Try a sample interview". With no camera, press "Use a sample answer": Sign-Speak's avatar signs it, and IRIS 5 reads it live in about 30 to 40 seconds. "See a finished interview" shows the hiring team's side.

Every reading, signed video and voice comes from a real API call, so you can check them against our usage. The calls are in server/signspeak.ts. Test results are in docs/TEST-RESULTS.md.

**Code repository link**

https://github.com/nwabu001/equalsay

**How easy was the Sign-Speak API to use?**

4 - Easy

**What worked well?**

The docs are clear. The error codes and the idempotency key made safe retries easy. Timed segments made it possible to line up the signing, the English and the voice.

**What should we improve?**

- List the video formats that uploads accept. Browsers record WebM or fragmented MP4.
- Segments do not always match sentences. A sentence-level option, or a confidence score for each segment as well as the whole answer, would help apps where a person approves the text.
- An official practice key or mock server would let people build before their key arrives.
- Put prices in the docs, so it is easier to plan how long the credit lasts.
