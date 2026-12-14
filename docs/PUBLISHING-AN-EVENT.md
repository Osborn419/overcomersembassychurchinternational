# Publishing an event — with its poster, photographs and video

A one-page guide for the church office. It assumes you are signed in at
**/admin** as a **Super Administrator** with **two-step verification** turned on
(**Admin → Settings → Security**). Media is deliberately restricted to that role:
a poster or a video is published the moment the event is saved, so the hand that
uploads it has to be a known, fully signed-in one.

You do not need a developer for any step below.

---

## 1. Prepare the files first

| | What to use | Limit |
|---|---|---|
| **Poster** | JPG, PNG or WebP — portrait or square works best | 6 MB |
| **Photographs** | JPG, PNG or WebP, up to **12** per event | 6 MB each |
| **Video** | MP4 (H.264 + AAC) or WebM — or paste a YouTube / Vimeo / Facebook link | 40 MB as a file; any length as a link |

Practical notes:

* **A phone photograph is usually 3–8 MB.** Before uploading, send it to yourself
  on WhatsApp ("Document" keeps the quality) or resize it — the site will refuse
  anything over 6 MB and say so plainly: *"That file is 9.4 MB. The limit for
  images is 6 MB."*
* **For a full service recording, use a link, not a file.** Upload the video to
  the church's YouTube channel, set it to *Unlisted* if it is not for the public
  channel feed, and paste the link into the event. A 40 MB file is only about two
  to three minutes of phone video; a link has no practical limit and does not slow
  the page down for someone on mobile data.
* **Name files so you can recognise them later**: `2026-12-carols-night-poster.jpg`,
  `carols-01-choir.jpg`. The file name is not shown to the public; it is for you.

---

## 2. Create the event

**Admin → Events & programmes → New event** (or **Edit** beside an existing one).

1. **Event title** — what the congregation will read. Keep it short and specific.
2. **Summary** — one or two lines, shown on the events list.
3. **Starts / Ends** — the times are Africa/Accra. Leave **Ends** blank if the
   finishing time is not yet known.
4. **Venue** — the actual place, e.g. *Main Auditorium, OECI, Accra*.
5. **Category** — Service, Programme, Conference, Outreach or Training.
6. **Description** — the detail. Blank lines separate paragraphs on the page.
7. Tick **Requires registration** only if people must sign up; if so, a
   **Capacity** fills in, and guests count against it.
8. **Leave "Publish to the public site" unticked for now.** Save the event.

The event now exists as a **draft**: it is visible to administrators only. Nothing
is announced yet.

> **Why publish is separate:** an event becomes public only when it is published
> *and* has a date/time and a venue. The form refuses to publish without both, so
> an unconfirmed programme can never appear on the site as a real diary entry.

---

## 3. Add the poster, the photographs and the video

Still in the event editor, in the **Event media** panel:

1. **Choose a poster image** — click the dashed box, pick the file, wait for
   *"Poster uploaded."* The poster appears as a thumbnail with **Replace** and
   **Remove** beneath it.
2. **Choose photographs to add** — you can select several at once. Each uploads in
   turn and the counter reads *Photographs (3/12)*. The order you add them is the
   order they appear; **Remove photograph n** takes one out.
3. **Video** — either **Upload a video file** (MP4/WebM, up to 40 MB) or paste a
   link into **Link to a hosted video**. A file plays inside the page; a link is
   shown as a link to the host.

Uploads are sent in small parts, so a drop in the connection mid-way does not
leave half a file behind: the upload either finishes completely or is discarded
and you are asked to try again. The progress line names what is uploading —
*"Uploading photograph 4 of 8 — 62%"*.

**Nothing is published yet.** Uploaded files sit in the media library until you
save the event. If you close the editor without saving, the files you chose are
simply unused — they never appear anywhere on the site.

---

## 4. Publish

1. Tick **Publish to the public site**.
2. Click **Save event**.
3. The badge in the event list changes from **draft** to **published**.

---

## 5. Look at it the way a visitor will

Before you tell anyone, check your own work:

- Open **/events** on the public site and confirm the event is there, with the
  right date, time and venue.
- Open the event itself and confirm: the poster is sharp, the photographs load in
  the order you wanted, and the video plays (or the link opens).
- **Open it on your phone.** This is how most of the church will see it.
- Check the spelling of the title, the venue and the date.

If something is wrong, edit the event, change it and **Save** again — the public
page changes immediately.

---

## 6. Changing media later

| You want to | Do this |
|---|---|
| Swap the poster | **Replace** beside the poster, choose the new file, then **Save event** |
| Add more photographs | **Choose photographs to add**, then **Save event** |
| Remove a photograph | **Remove photograph n**, then **Save event** |
| Change the video | **Replace video** (file) or edit the link, then **Save event** |
| Take the event off the site | Untick **Publish to the public site** and **Save** |

A file that a saved event still uses cannot be deleted from the library — the site
refuses and says *"That file is still used by a saved event, so it has been kept."*
Replace it on the event and save first; the old file then becomes unused.

---

## 7. Rules the site enforces (and why)

- **Only a Super Administrator with two-step verification** can upload or remove
  media. Anyone else sees the panel disabled, and the server refuses the request
  even if the button is faked in a browser.
- **Image ≤ 6 MB, video ≤ 40 MB, 12 photographs per event.** The browser checks
  first; the server repeats the identical check on the bytes it actually received.
- **Only JPG/PNG/WebP and MP4/WebM.** The file's real type is inspected, not its
  extension — renaming `virus.exe` to `poster.jpg` does not get through.
- **Draft until published, and published only with a date and a venue.**
- **Deleting a file that is still in use is refused.**

---

## 8. If something goes wrong

| What you see | What it means | What to do |
|---|---|---|
| *"That file is 9.4 MB. The limit for images is 6 MB."* | File too large | Resize or re-save it smaller; for video, use a link |
| *"That file is not an image we can use."* | Not a real JPG/PNG/WebP | Re-save it as JPG or PNG |
| *"Two-step verification must be enabled before media can be uploaded."* | Your account is missing 2FA | Turn it on in **Admin → Settings → Security**, sign in again |
| *"Only a Super Administrator can upload or remove event media."* | You are an Editor/Admin, not a Super Administrator | Ask a Super Administrator to upload it, or to promote your role |
| The upload stops at a percentage and the file is not added | Connection dropped | Nothing was saved — try again, ideally on a better connection |
| *"That upload expired. Please start it again."* | The upload was left open too long | Choose the file again |
| Video downloads instead of playing | Wrong format or codec | Re-export as MP4 (H.264 + AAC), or host it and paste the link |
| The poster looks old on the page | A cached image in the browser | Pull to refresh; check with another phone before changing anything |
| Someone cannot see the event | It is still a draft, or has no venue | Tick **Publish**, fill in the venue, **Save** |

---

## 9. One rule about test content

Never use a real-looking event, poster or photograph as a test. If you must try
the uploader, label it unmistakably — **"TEST — please ignore"** — keep it
unpublished, and delete it when you are done. A temporary test event must never
be left in a state where it could be read as a church announcement.

---

*Related: `docs/ADMIN-GUIDE.md` §6 (Events), `docs/OPERATIONS.md` (backups and
routine checks).*
