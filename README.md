# Maple Street Bistro — Voice Booking Hotline

A voice-first AI booking agent for a small restaurant, built for the
**Twilio Voice AI Hackathon, Track 1: The Voice AI Agent**.
Callers phone in, say how many people, pick a day and time, hear whether the
slot is available (with alternatives when it is not), and get a confirmation
code — no app, no hold music, no staff time.

Zero-dependency Node.js (>= 18). The dialogue is a transport-agnostic state
machine, so the exact same conversation logic runs over a Conversation Relay
transcript stream (the submission transport), Twilio `<Gather>` speech
recognition (trial-account fallback), or the local simulator.

> **Status:** no Twilio account is connected yet and no real call has been
> made. The Conversation Relay handler is implemented and tested locally
> against Twilio's documented message shapes; live verification waits for
> the account upgrade (Relay is unavailable on trial accounts). See
> `DELIVERY_ASSESSMENT.md` for why Gather alone is not submittable.

> **Sample data notice:** availability comes from clearly-labelled SAMPLE
> slots in `src/availability.js`, not a real restaurant inventory. Swap
> `getSlots()` for a real booking-system adapter before production use.

## Run it locally (no phone, no Twilio account)

```bash
npm run simulate   # scripted end-to-end conversation, asserts a booking
npm test           # 34 tests: dialogue, webhooks/TwiML, Relay websocket
npm run demo:transcript  # regenerate video/demo-transcript.* from the state machine
npm start          # HTTP server on http://127.0.0.1:3000
```

Try the simulator endpoint:

```bash
curl -s -X POST localhost:3000/simulate -H 'Content-Type: application/json' \
  -d '{"sessionId":"demo","utterance":""}'
curl -s -X POST localhost:3000/simulate -H 'Content-Type: application/json' \
  -d '{"sessionId":"demo","utterance":"Table for four"}'
curl -s -X POST localhost:3000/simulate -H 'Content-Type: application/json' \
  -d '{"sessionId":"demo","utterance":"Tomorrow at 7 PM"}'
curl -s -X POST localhost:3000/simulate -H 'Content-Type: application/json' \
  -d '{"sessionId":"demo","utterance":"Alex Chen"}'
curl -s -X POST localhost:3000/simulate -H 'Content-Type: application/json' \
  -d '{"sessionId":"demo","utterance":"Yes"}'
```

## Connect a real Twilio number

1. Create a free Twilio trial account (no credit card required; trial includes
   75 voice minutes and expires after 30 days — see official rules).
2. Deploy this server somewhere with a public HTTPS URL (or tunnel to it).
3. In the Twilio Console, set the phone number's **"A call comes in"**
   webhook to `POST https://<your-host>/voice`.
4. Trial account: leave `VOICE_MODE=gather` and call the number.
   Upgraded account: set `VOICE_MODE=relay`,
   `PUBLIC_WSS_URL=wss://<your-host>/relay`, and optionally
   `TWILIO_AUTH_TOKEN` for websocket signature validation, then call.

Endpoints:

| Route | Purpose |
| --- | --- |
| `POST /voice` | Twilio voice webhook, returns TwiML |
| `POST /voice/gather` | `<Gather>` speech/dtmf result, one dialogue turn |
| `WS /relay` | Conversation Relay websocket (setup/prompt/dtmf/interrupt) |
| `POST /voice/relay-done` | `<Connect action>` callback after a Relay session |
| `POST /voice/status` | Optional call-status callback, frees the session |
| `POST /simulate` | Local text simulator (same state machine) |
| `GET /bookings` | Confirmed bookings (in-memory demo store) |
| `GET /` | Health / mode info |

## Voice modes (`VOICE_MODE`)

- `relay` (**submission transport**): Conversation Relay websocket at
  `WS /relay` (`PUBLIC_WSS_URL=wss://<host>/relay` required). Handles
  setup/prompt/dtmf/interrupt/error, replies with text tokens, ends with a
  handoff message; optional `X-Twilio-Signature` validation when
  `TWILIO_AUTH_TOKEN` is set. Per the official rules, Conversation Relay is
  **not available on trial accounts**; it needs the hackathon $25 promo
  code / an upgraded account.
- `gather` (default, fallback): `<Gather input="speech dtmf">` + `<Say>`
  loop with silence retries and keypad input. Works on a trial account,
  but Gather is not one of the transports named in the hackathon rules —
  fallback/testing only (see `DELIVERY_ASSESSMENT.md`).
- `stream`: TwiML for **Media Streams**. The raw-audio pipeline needs an
  external STT/TTS provider and is an explicit `426` stub in this build.

## Project layout

```
src/dialogue.js      booking state machine + speech parsers
src/availability.js  SAMPLE slots + availability check (replace for prod)
src/twiml.js         TwiML builders (gather / relay / stream)
src/relay.js         Conversation Relay message handler
src/websocket.js     minimal RFC 6455 websocket server (zero deps)
src/server.js        HTTP server, webhooks, simulator, WS routing
test/                dialogue, webhook/TwiML and Relay websocket tests
video/               demo transcripts, captions, voiceover, architecture
```

## License

MIT — see `LICENSE`.
