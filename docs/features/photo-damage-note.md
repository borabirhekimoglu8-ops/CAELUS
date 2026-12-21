# Damage or rust note from a photo (prompt 27, Part A.8)

Flag: `photo_damage_note` (off by default). When on, each ship photo in the fleet registry gets a **Damage and rust note** block.

## Model check

The prompt allowed Gemma 4 only if its Workers AI model card lists image input. The card for `@cf/google/gemma-4-26b-a4b-it` lists **Vision: Yes** (checked 21 Dec 2026 at developers.cloudflare.com/workers-ai/models/gemma-4-26b-a4b-it/). It runs through the existing `AI` binding; no key or new service.

## How it works

1. A fleet manager presses **Draft from photo**. The browser downscales the stored photo to at most 1024 px and sends it to `POST /api/v1/companies/:cid/ships/:sid/photos/:pid/note-draft`.
2. The Worker checks membership (fleet manager or above) and the `vision` paid-call guard (same-origin, per-IP limit, daily cap of 300), then asks Gemma 4 for `{kind, note}` in the user's language. The reply says `stored: false`; nothing is saved.
3. The draft is shown as a draft. The member edits it or writes their own note and presses **Confirm and save** (`PUT .../note`). Only then is it stored in `ship_photo_notes` (migration `0015`) with who confirmed it, when, and which model drafted it.
4. Deleting the photo deletes its note.

The prompt tells the model to describe only what is visible and to say when the photo is unclear; it does not guess causes, costs or class rules.

Contract: `src/contracts/photoNote.ts`.
