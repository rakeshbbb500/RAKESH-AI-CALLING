# RAKESH AI CALLING

Gujarati-first AI voice calling dashboard for RAKESH BARAIYA.

## Current status

The repository contains an initial dashboard prototype and Supabase schema.

- New-call dashboard with phone input
- Script 1 permission flow UI: yes continues, no ends
- Script 2 editor and business knowledge settings
- Browser-only draft saving
- Initial Supabase tables and owner-scoped row-level security policies
- Call History screen placeholder

**Important:** Call Now is intentionally disabled. This prototype cannot place real calls yet. Live calling requires a compliant telephony provider, approved caller ID, an AI voice service, secure server-side credentials, webhook handling, and regulatory review.

## Deploy with GitHub Pages

1. Open repository Settings → Pages.
2. Choose Deploy from a branch.
3. Select `main` and `/ (root)`, then Save.
4. Wait for deployment to complete.

## Supabase

Review `supabase/schema.sql` and run it in Supabase SQL Editor. Configure Auth before enabling user-specific dashboard access. Keep service-role keys and provider secrets in server-side Edge Function secrets only.

## Planned call behavior

1. The agent identifies itself as an AI assistant and asks permission to continue.
2. A clear yes continues to Script 2.
3. No, an opt-out request, or an unclear answer must not proceed with the sales script; end politely.
4. The AI answers from approved business knowledge only; unknown answers are escalated to a human.
5. Save transcripts only with appropriate notice, lawful basis, and safeguards.

## Not implemented yet

Supabase Auth/live sync, telephony, Gujarati speech recognition and female voice, AI conversation runtime, signed provider webhooks, live end-call control, and transcript/history integration.

Provider availability and pricing must be confirmed; live calls should not be assumed free. Never put API keys in frontend code.