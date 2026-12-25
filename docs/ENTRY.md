# Entry text for the IRIS 5 Hackathon form

Paste each part into the field with the same name. Fill the blank marked `[ ]`. An entry cannot be changed after you send it, so read it once more on the form.

**Project name**
EqualSay

**One-line pitch**
The recorded job interview you answer in ASL, and approve before anyone reads it.

**What problem does it solve?**
Many companies now start hiring with a one-way video interview: you talk to a camera, and software writes down what it hears. If you sign, it hears nothing. In 2025 the ACLU of Colorado filed a complaint for a Deaf woman who was turned down for a promotion after a recorded interview. She had asked for human captions and says she was refused. (Both companies deny the claims.) In the US, 72% of hearing adults have a job. For Deaf adults it is 55%.

Asking for an interpreter for a recording can mean waiting and asking again while other candidates have already answered. And a translation someone else checks still leaves the candidate wondering: what did they read about me?

**What did you build?**
EqualSay lets a Deaf candidate take that first interview in ASL.

- Each question is signed. The candidate signs an answer hands-free, with live English while they sign and a stop that notices when their hands rest.
- Then they check the English one sentence at a time, next to their own signing, and can watch that English signed back to them. Numbers, names, dates and words like "not" are marked, because a mistake there changes the most. They fix a sentence by signing it again or typing it. Nothing is sent until every sentence is approved.
- The hiring team gets the original signing, the approved English as captions, and a voice the candidate chose, all in step. They score with one guide for everyone, and their reply reaches the candidate in ASL.

A candidate does not have to wait for an employer to adopt it. They paste the questions from any invitation, answer in ASL, and send a link with a ready-made note.

No computer scores or rejects anyone. The original signing always stays with the English. EqualSay says plainly that it is not an interpreter, and it asks hiring teams to book one for the next step.

**Who is it for?**
Deaf job seekers in the US who use ASL, and the hiring teams who want to interview them fairly.

**Which parts are new?**
All of it. EqualSay was started and built during the hackathon, in December 2026.

**Try it**
https://equalsay.onrender.com
No sign-up. Press "Try a sample interview". With no camera, press "Use a sample answer": Sign-Speak's avatar signs it and IRIS 5 reads it live. "See a finished interview" shows the hiring team's side.

**Demo video**
https://youtu.be/BiwjT872NM0

**How does it use the Sign-Speak API and IRIS 5?**
EqualSay does not work without it.

- `iris.5.gaze` reads each recorded answer through `/files` and `/sign/translations`. We chose the most accurate long-form model because this is the English a person signs off on. A `hint` carries the names the candidate says they will fingerspell.
- `iris.5.glance`, with `iris.5.glimpse` filling in, shows English while the person signs, over a WebRTC session in continuous mode. The browser only gets a one-minute client secret. If the preview fails, the recording carries on.
- Timed segments are joined into sentences. That is what lets a signer jump to the exact moment they signed something, approve it, or sign only that sentence again.
- `slg.3.md` signs the questions, the app's own instructions, every sentence that is read back, and the hiring team's replies. Each clip is made once and reused.
- `/audio/speech` with timed segments makes one MP3 that lines up with the signing.
- `/feedback` sends the signer's correction back, only if they agreed to share it. Uploads are deleted from Sign-Speak as soon as they are read.

**Technical verification**
Hosted demo at the address above, and the full source with tests: https://github.com/nwabu001/equalsay

**API ease of use, 1 to 5, and feedback**
Give your own number after you have used the live API. These are the points that came up while building. Keep the ones you agree with.

- The docs are clear and complete. The error codes and the idempotency key made safe retries easy.
- The Inputs page does not list the video formats that uploads accept. Browsers record WebM or fragmented MP4, so a short list would help.
- Segments do not always match sentences. A sentence-level option, or a confidence score for each segment, would help apps where a person approves the text.
- An official practice key or mock server would let people build before their key arrives. We wrote our own from the docs.
- Prices are not in the docs, so it is hard to plan how long the credit lasts.
