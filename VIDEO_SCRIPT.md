# Demo Video Script (< 3 minutes, screen recording + AI voiceover + captions)

Rules check: video must be < 3 min, show the project functioning, be public
on YouTube, English (or English translation), no third-party trademarks or
copyrighted music. No requirement for the entrant to appear or narrate in
person — AI voiceover + burned-in English captions are used, so the entrant
never appears on camera or microphone.

Target runtime: ~2:20. Record at 1080p, captions on every line.

| Time | Screen | Voiceover (AI TTS) / caption |
| --- | --- | --- |
| 0:00–0:15 | Title card: project name + "Track 1: Voice AI Agent" | "Small restaurants miss bookings when staff can't reach the phone. This is a voice AI hotline that takes reservations by phone." |
| 0:15–0:35 | Terminal: `npm run simulate` running | "The same dialogue engine runs locally with no phone at all. Watch it book a table in four turns." |
| 0:35–1:20 | Real phone call on speaker / call recording UI; show Twilio console number (blur account IDs) | Caller: "Table for four." Agent asks day and time. Caller: "Tomorrow at 7 PM." Agent confirms availability, asks name, reads back, issues confirmation code. Caption each exchange. |
| 1:20–1:45 | Second short call: request a full slot | "When a slot is full, the agent offers alternatives instead of a dead end." Caller picks another time. |
| 1:45–2:05 | Code tour: `src/dialogue.js` state machine, `src/twiml.js`, README voice modes | "Zero-dependency Node. One state machine drives Twilio Conversation Relay in real time, with a Gather fallback and a local simulator sharing the exact same logic." |
| 2:05–2:20 | `GET /bookings` output + closing card with repo URL and phone number | "Bookings land in the system instantly. Call the number on screen and try it. Thanks for watching." |

Production notes:
- Use royalty-free silence, no background music (avoids copyright issues).
- Blur Twilio account SID, auth tokens, and personal phone numbers.
- Export captions as a sidecar .srt as well as burned-in.
- Upload as public (not unlisted) on YouTube; paste link into Devpost.

See `VIDEO_ASSETS.md` for the full shot list and `video/` for captions
(`captions.srt`), the AI voiceover script (`voiceover.txt`), generated
demo transcripts, and the architecture diagram.
