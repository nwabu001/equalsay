# Test results, Dec 24, 2026

Run in the build environment (Linux, Node 22.24, Chromium 158) against the practice Sign-Speak API in `test/mock`, which follows the public docs. The real API, a real phone and a real signer were not available there.

**Checked later against the real API, Dec 25 (Windows 11, Node 26.9, Chrome):** `npm run doctor` answers on every line, the sample interview is built and read correctly apart from one fingerspelled name, a recording made in Chrome is accepted and read, English appears while signing, and the voice stays within a tenth of a second of the signing. The camera was a file of Sign-Speak's avatar signing. A real phone and a real signer are still to be tested.

| Suite                                   | Result        | Command                                          |
| --------------------------------------- | ------------- | ------------------------------------------------ |
| Types and lint                          | Clean         | `npm run typecheck`, `npm run lint`              |
| Unit and integration, embedded Postgres | 54 of 54 pass | `npm test`                                       |
| Integration on a real Postgres 16.16    | 27 of 27 pass | `TEST_DATABASE_URL=… npx vitest run integration` |
| Browser                                 | 24 of 24 pass | `npm run test:browser`                           |
| Settings check against the practice API | 6 of 6 answer | `npm run doctor`                                 |

## What the browser tests cover

Real Chromium records video from a camera file and makes a real WebRTC call to the practice API.

- **The candidate's full path, on a phone (375 px) and a laptop (1440 px):** start, watch the question, record, watch back, check, see the English in ASL, sign one sentence again, approve, second question, send, open the hiring team's link.
- **The hiring team's full path:** set up, invite, a candidate answers on a phone, voice in step with the video (under half a second apart), score, notes kept after a reload, reply, and the candidate gets it in ASL.
- **Hands-free stop:** warns when hands rest, then stops. Does not stop when that is turned off.
- **Failures on purpose:** blocked camera, connection lost while sending, live preview refused, no signing seen, credit gone, ASL video that cannot be made, wrong address, deleted interview.
- **Access:** axe rules for WCAG 2.0 to 2.2 A and AA plus best practice on every main screen at both sizes, buttons at least 43 px high, and the whole path by keyboard alone.
- **No browser errors** and nothing wider than the screen.

## Demo path, three runs in a row on the production build

| Run | First screen | Reading each answer | Whole path |
| --- | ------------ | ------------------- | ---------- |
| 1   | 0.3 s        | 8 s, 9 s, 9 s       | 29 s       |
| 2   | 0.1 s        | 8 s, 9 s, 9 s       | 28 s       |
| 3   | 0.1 s        | 8 s, 9 s, 9 s       | 27 s       |

These times come from the practice API. The real reading time depends on Sign-Speak: its docs give about 67 seconds for a 2-minute video with `iris.5.gaze`.

## Demo path on the live site, three runs in a row

`npm run live-check -- https://equalsay.onrender.com`, Dec 25, with the real Sign-Speak API. No browser errors.

| Run | First screen | Reading each answer | Whole path |
| --- | ------------ | ------------------- | ---------- |
| 1   | 2.2 s        | 31 s, 35 s, 33 s    | 112 s      |
| 2   | 2.3 s        | 32 s, 32 s, 32 s    | 106 s      |
| 3   | 2.5 s        | 31 s, 33 s, 26 s    | 103 s      |

The same path through the front door, `https://equalsay.pages.dev`, later that day. The three runs were side by side. No browser errors.

| Run | First screen | Reading each answer | Whole path |
| --- | ------------ | ------------------- | ---------- |
| 1   | 2.7 s        | 37 s, 34 s, 32 s    | 119 s      |
| 2   | 2.7 s        | 37 s, 33 s, 29 s    | 114 s      |
| 3   | 2.7 s        | 35 s, 32 s, 32 s    | 113 s      |

An upload, video seeking, deleting and the hourly limit per visitor were also checked there. The new address opened on a phone whose mobile network had timed out on `onrender.com`.

The pictures in `docs/screens` were taken on the live site the same day. The candidate's camera was a file of Sign-Speak's avatar signing. In `sent.png` part of the link is covered. In `phone-camera-blocked.png` the browser was told to refuse the camera.

## Also checked by hand

- The server was stopped while it was making the sample interview, then started again. It finished the work.
- Memory in use on the production build: 84 MB. Render's free plan has 512 MB.
- The link preview uses the site's own address behind a proxy.
- The `Dockerfile` was not built here. Render does not use it (`render.yaml` builds with Node directly).
