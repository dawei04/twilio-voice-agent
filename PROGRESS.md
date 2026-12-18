# PROGRESS — Twilio Voice AI Hackathon

Updated: 2026-12-19 (Beijing), overnight session. Deadline: 2027-01-26
09:00 Beijing (Jan 25, 2027, 5:00 PM PT). Entrant will not appear on
camera or microphone; all video is screen recording + AI voiceover +
captions. **No Twilio account exists yet, no real call has been made,
nothing submitted or uploaded.** Availability is SAMPLE data throughout.

## Official rules verified (https://twilio.devpost.com/rules, read 2026-12-19)

- Track 1: real-time interactive Voice AI agent / automated phone hotline,
  built with Conversation Relay or Agent Connect (recommended), or Media
  Streams / Elastic SIP Trunking. Must provide a phone number judges can
  dial OR an outbound-call trigger. **Gather is not a named transport.**
- Free trial account: no credit card required, expires 30 days after
  signup, includes 75 voice minutes. **Conversation Relay is NOT
  available on trial accounts.**
- $25 promo code: request via form by Jan 22, 2027, 12:00 PM PT
  (Jan 23, 04:00 Beijing); first-come first-served, not guaranteed, ~3
  business days processing, no fulfillment Dec 23–Jan 4; expires at the
  submission deadline. Whether upgrading requires a payment method on
  file is NOT stated in the rules — verify before redeeming; stop and
  ask the user if a card is required.
- Submission: public open-source repo (GitHub/GitLab/Bitbucket) with
  license visible in About; English text description; demo video < 3 min
  showing the project functioning, public on YouTube; the phone number
  used; optional architecture diagram. All materials in English or with
  English translation.
- Video rules do NOT require the entrant to appear or narrate in person.

## Delivery decision (see DELIVERY_ASSESSMENT.md)

- **Gather-only is not safely submittable**: not a named transport
  (eligibility risk) and scores near zero on the real-time/interruption
  judging criterion. Gather stays as trial fallback/testing path.
- **Submit on Conversation Relay.** Handler implemented locally tonight;
  switching is `VOICE_MODE=relay` + `PUBLIC_WSS_URL=wss://<host>/relay`.
- Media Streams not built (needs paid STT/TTS providers); explicit 426
  stub. No LLM in the loop yet — deterministic booking core, stated
  honestly; optional LLM normalizer only if a free/no-card key appears.

## Done (verified locally 2026-12-19)

- [x] Dialogue state machine hardened: party → day/time → availability
      (SAMPLE, labelled) with nearest alternatives → name with spelling
      read-back → confirm/change menu → code. Edge cases: silence and
      low-confidence retries (4 strikes, polite goodbye), repeat/help,
      honest no-transfer answer, cancel at every step, mid-flow changes
      (party/time/name, incl. "no, it's Alicia"), one-shot utterances,
      keypad digits, oversized groups, past date/time, full vs
      not-offered slots. Spoken date/time parsing ("half past seven",
      "day after tomorrow", "January 5", weekday this/next).
- [x] Gather webhook: speech+dtmf, hints, `actionOnEmptyResult` silence
      retries, Confidence handling, duplicate-booking guard, session
      TTL, status callback, spoken error fallback instead of dead call.
- [x] **Conversation Relay handler** (`src/relay.js`) + zero-dependency
      RFC 6455 websocket server (`src/websocket.js`): setup/prompt
      (partial transcripts ignored)/dtmf/interrupt/error, text tokens,
      end handoff, `<Connect action>` goodbye, optional
      `X-Twilio-Signature` validation. Tested over a real local
      websocket with documented message shapes; **not live-tested**.
- [x] `npm test` — **34/34 pass** (dialogue paths, TwiML/webhooks,
      Relay websocket). `npm run simulate` books end-to-end.
      Relay-mode server smoke test: `/`, `/voice`, `/voice/relay-done`.
- [x] Video assets: `VIDEO_ASSETS.md` storyboard/checklist,
      `video/captions.srt`, `video/voiceover.txt` (AI TTS script),
      `video/demo-transcript.md/.json` generated from the real state
      machine (labelled simulator output), `video/architecture.svg`.
- [x] README / DEVPOST.md / VIDEO_SCRIPT.md updated to match reality
      (Relay implemented locally, Gather = fallback, sample data).

## Still missing / blocked on user authorization

- [ ] Twilio account registration (user identity). Trial is free/no-card
      but expires 30 days after signup — **sign up no earlier than
      ~Dec 27** so the number stays alive through judging (Feb 4–16),
      or plan the promo upgrade.
- [ ] $25 promo code request (by Jan 23 04:00 Beijing; fulfillment
      resumes Jan 4 — request early January). Check card requirement at
      upgrade; stop and ask the user if a card is required.
- [ ] Real Twilio phone number + public HTTPS/WSS hosting, then
      first-live-call checklist in DELIVERY_ASSESSMENT.md.
- [ ] Public GitHub/GitLab/Bitbucket repo push (user's account).
- [ ] Demo video: real-call footage + AI voiceover render + public
      YouTube upload (user's channel).
- [ ] Final Devpost submission (phone number, repo URL, video URL).

## Suggested schedule

- Dec 27+: Twilio trial signup (user), Gather smoke test on real number.
- Early Jan (after Jan 4): request $25 promo code; upgrade; Relay live.
- By Jan 13: Cloud9 entry submitted; switch focus here.
- By Jan 20: Relay end-to-end call test from an external phone.
- By Jan 23: video recorded/uploaded, repo public, Devpost draft filled.
- Jan 24: submit, keep 1+ day buffer. Keep hosting/number alive
  through judging end Feb 16.
