# RAKESH AI CALLING — Integration status

## What is in this repository
- Gujarati-first dashboard prototype
- Sarvam JS SDK chat smoke-test script
- `.env.example` and `.gitignore` (never commit `.env`)
- Supabase SQL schema for call sessions, consent records and transcripts
- Edge Function source scaffold at `supabase/functions/rakesh-ai-call/index.ts`

## Important: not live yet
The Edge Function source is an integration scaffold, not a verified production voicebot. Do not use it for real calls until the Exotel request/AgentStream protocol and Sarvam audio payloads have been tested against your account and current provider documentation. The dashboard has not yet been wired to Supabase Auth, consent CRUD, or the call endpoint in this commit. No live calls have been placed.

## Required server-side Supabase secrets
Set these only in Supabase Edge Function Secrets, never in GitHub, browser JavaScript, or GitHub Pages:
- `SARVAM_API_KEY`
- `EXOTEL_API_KEY`
- `EXOTEL_API_TOKEN`
- `EXOTEL_ACCOUNT_SID`
- `EXOTEL_CALLER_ID`
- `EXOTEL_STREAM_TOKEN` (generate a long random value)
- `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `SUPABASE_ANON_KEY` are provided by the Supabase Edge Runtime in standard projects.

## Exotel setup still required
1. Confirm your Exotel account's API region/base URL, outbound calling permissions, verified caller ID, and account SID.
2. Create/configure the Exotel voice application/flow for a bidirectional AgentStream WebSocket, and verify its exact supported call-initiation fields with Exotel support/docs for your account.
3. Configure the stream URL to the deployed Edge Function's `?mode=stream&token=...` route only after the function has been deployed and tested.
4. Configure terminal/answered status callbacks to `?mode=status&token=...`.
5. Run a test call only to your own phone, then test consent acceptance, refusal, interruption, hangup, and transcript storage.

## Sarvam setup still required
Verify the current Sarvam speech-to-text and text-to-speech endpoints, language support, voice identifiers, streaming format, sample rate, and codecs. Confirm the exact supported Gujarati female voice before enabling outbound calls. API usage is metered; do not assume it is free.

## Compliance
Use only contacts with documented, specific permission for this type of automated call. Identify the caller as an AI assistant, respect refusal immediately, honour opt-outs, follow applicable TRAI/DND and telemarketing rules, and do not record/store transcripts without required notice and lawful basis.
