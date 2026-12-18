# Devpost Submission Draft — Twilio Voice AI Hackathon

> Draft only. Nothing has been submitted. Fill the bracketed fields at
> submission time. Track 1: The Voice AI Agent.
> Deadline: Jan 25, 2027, 5:00 PM PT (Jan 26, 2027, 09:00 Beijing).

## Project name
Maple Street Bistro — Voice Booking Hotline

## Tagline
Call, talk, booked: a voice-first AI agent that takes restaurant reservations
over a real phone line.

## What it does
Callers dial the restaurant's Twilio number and book a table by voice: party
size, day and time, live availability check with spoken alternatives when a
slot is full, name capture, read-back confirmation, and a confirmation code.
No app, no hold queue, no staff interrupted mid-service.

## How we built it
- Zero-dependency Node.js service; the booking dialogue is a
  transport-agnostic state machine (`src/dialogue.js`).
- Conversation Relay is the live transport: Twilio streams caller speech
  as JSON prompts over a websocket, the state machine replies with text
  tokens, and callers can interrupt, use the keypad, change their mind,
  or cancel mid-call. [Confirm wording after the first live call.]
- A `<Gather>` fallback with the identical dialogue runs on a free trial
  account for testing before the Relay account upgrade.
- Availability uses clearly-labelled sample slots behind an adapter
  interface, ready to swap for a real booking system.
- A local simulator (`npm run simulate`, `POST /simulate`) runs the identical
  state machine without a phone, which made testing fast and free.

## Challenges
- Parsing spoken times ("tomorrow at seven thirty") robustly without an LLM
  in the loop, while keeping every turn confirmable by the caller.
- Designing one dialogue core that behaves identically across Gather,
  Conversation Relay transcripts, and text simulation.

## Accomplishments
- End-to-end booking in four spoken turns, with graceful recovery when a
  requested slot is unavailable, misheard, or changed mid-call.
- 34 automated tests cover the dialogue, TwiML webhooks, and the Relay
  websocket protocol.
- Runs anywhere Node runs; no build step, no dependencies to audit.

## What we learned
- Confirmation read-backs matter more than clever parsing on a phone call.
- Trial-account limits shape architecture: design for Gather first, upgrade
  the transport later without touching dialogue logic.

## What's next
- Optional LLM utterance understanding behind the deterministic booking
  core, and multi-language prompts.
- Real booking-system integration, SMS confirmation, and outbound reminder
  calls.
- Multi-language prompts.

## Built with
Twilio Voice, TwiML, Node.js

## Links (fill at submission)
- Code repository (public, MIT): [TODO: GitHub/GitLab/Bitbucket URL]
- Demo video (public YouTube, < 3 min): [TODO: YouTube URL]
- Phone number to dial: [TODO: Twilio number]
- Architecture diagram (optional): video/architecture.svg (ready)
