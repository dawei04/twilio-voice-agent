# Delivery Assessment — Gather vs Conversation Relay vs Media Streams

Assessed 2026-12-19 (Beijing) against the official rules
(https://twilio.devpost.com/rules) and Twilio's Conversation Relay
WebSocket documentation. **No Twilio account exists yet and no real call
has been made.** Everything below separates verified facts from risks.

## What the rules actually require

- "Build a real-time, interactive Voice AI agent **using Twilio
  Conversation Relay or Twilio Agent Connect (recommended), or Media
  Streams or Elastic SIP Trunking**" (Project Requirements, Track 1).
- Judging criterion 1 (Technological Implementation): "How well does the
  project use Twilio Conversation Relay, Agent Connect, or Media Streams
  or Elastic SIP? Does it handle real-time speech, interruptions, and
  latency well? … Does it effectively integrate an AI model…?"
- Deliverables: working agent on one of those transports, English text
  description, public repo with visible open-source license, demo video
  < 3 min public on YouTube, phone number judges can dial (or outbound
  trigger), optional architecture diagram.
- Trial account: free, no card, 75 voice minutes, expires 30 days after
  signup. **Conversation Relay is not available on trial accounts.**
- $25 promo code: request by Jan 22, 2027 12:00 PM PT (Jan 23 04:00
  Beijing), first-come first-served, ~3 business days, no fulfillment
  Dec 23–Jan 4. Whether redeeming/upgrading requires a payment method
  is not stated in the rules — must be checked live; stop and ask the
  user if a card is required (user boundary: no card binding).

## Can we submit Gather-only? — No, not safely

`<Gather input="speech">` + `<Say>` is **not in the named transport
list**. A Gather-only entry therefore risks:

1. **Eligibility**: failing the literal "built using …" requirement.
   Disqualification is possible; at minimum it invites a rules challenge.
2. **Judging**: criterion 1 names the four transports and asks about
   interruptions/latency. Gather is turn-based with fixed prompts and no
   barge-in over TTS, so it scores near zero on that criterion even if
   accepted.
3. **Positioning**: it looks like a classic IVR menu, the opposite of
   the "real-time, interactive, natural" brief.

Gather's only advantages: works on a free trial today, no websocket
hosting. That makes it a good **fallback and pre-upgrade test path**,
not a submission transport.

## Gap analysis

| Aspect | Gather (fallback) | Conversation Relay (chosen) | Media Streams |
| --- | --- | --- | --- |
| Named in rules | **No** | Yes (recommended) | Yes |
| Trial account | Works | **Not available** — needs promo upgrade | Voice minutes only; still needs STT/TTS provider |
| Caller experience | Turn-based, no interruption | Streaming TTS, barge-in, DTMF events | Full control, but we build the pipeline |
| Our code today | Implemented + tested | **Implemented locally** (`src/relay.js`, zero-dep WS in `src/websocket.js`), tested against documented message shapes, **not live-tested** | TwiML builder + explicit 426 stub only |
| Extra external deps | None | None (Twilio does STT/TTS) | STT + TTS provider accounts/keys, mu-law audio handling, latency tuning |
| Main risk | Eligibility + low score | Account upgrade path (card requirement unknown), first-live-call protocol surprises | Most work, most failure modes, likely paid APIs |

## Recommended plan

1. **Submit on Conversation Relay.** The handler is already built and
   locally tested (setup/prompt/dtmf/interrupt/error in, text/end out,
   optional `X-Twilio-Signature` validation). Switching is one env
   change: `VOICE_MODE=relay`, `PUBLIC_WSS_URL=wss://<host>/relay`.
2. **Keep Gather as the trial-period fallback** so the number can be
   smoke-tested before the upgrade lands, and as a degradation path.
3. **Do not build Media Streams** unless Relay onboarding fails; it adds
   paid-provider and audio-pipeline risk for no rules advantage.
4. **AI-model criterion**: the dialogue core is currently a deterministic
   state machine (no LLM). That is honest and reliable for bookings, but
   criterion 1 asks about AI-model integration. Mitigation options, in
   order of cost: (a) frame the agent accurately as a real-time voice
   agent with a deterministic booking core — weaker on that sub-point;
   (b) add an optional LLM utterance-normalizer behind an env flag if a
   free/no-card API key becomes available. Do not claim LLM use that
   does not exist.
5. **First-live-call checklist** (once account + hosting exist): verify
   welcomeGreeting plays, prompt `last` semantics, `interruptible` /
   `hints` / `dtmfDetection` attribute acceptance, whether the `end`
   message clips the final TTS (the `<Connect action>` goodbye covers
   this), signature validation against the real public URL, and call
   the number from an external phone exactly as a judge would.

## Judge-risk summary

- Gather-only: **high** (eligibility + criterion 1).
- Relay implemented but never live-tested at submission: **medium** —
  the phone number must actually answer during judging (Feb 4–16), so
  hosting and account validity through Feb 16 are part of delivery.
- Sample availability data: **low** if labelled (it is, in code, README,
  health endpoint, and Devpost draft); never present it as real.
- No LLM in the loop: **low–medium** on one judging sub-point; honesty
  beats a fake claim.
