import { CHURCH } from "@/lib/church";
/**
 * OECI Help & Tutorial Centre content.
 *
 * Everything a visitor, a member or an administrator needs in order to use the
 * platform, written as steps a person can follow without a video.
 *
 * Three rules govern this file, and `src/lib/help.test.ts` enforces them:
 *
 *   1. NOTHING INVENTED. No tutorial describes a feature the site does not have.
 *      Where a facility is awaiting church input (a tutorial video, screenshots),
 *      the model records that honestly instead of showing a placeholder that
 *      looks like content.
 *   2. NO SECRETS, NO SECURITY PROCEDURES. The administrator area explains how to
 *      reach the dashboard and what the permitted jobs are. It never describes
 *      credentials, recovery codes, session handling or how to bypass a check,
 *      because this page is public.
 *   3. WRITTEN FIRST. A video is an extra, never the only way to learn something,
 *      so every tutorial carries its steps whether or not a recording exists.
 */

export type HelpAudience = "visitors" | "members" | "administrators";

/**
 * A tutorial video the church intends to record later.
 *
 * `status: "not_recorded"` renders as an honest empty state. There is deliberately
 * no way to express a "coming soon" thumbnail that looks like a player, and no
 * sample or placeholder URL can be published: `video` is either a validated
 * recording or this object.
 */
export type HelpVideoSlot =
  | { status: "not_recorded"; plannedTitle: string; reason: string }
  | { status: "recorded"; url: string; provider: "youtube" | "vimeo" };

export type HelpStep = {
  /** One instruction, written as an action. */
  text: string;
  /** Optional in-app destination for the step. */
  href?: string;
};

export type HelpTutorial = {
  /** Stable slug, used as the anchor and in tests. */
  id: string;
  title: string;
  /** One sentence: what the reader will be able to do afterwards. */
  summary: string;
  steps: readonly HelpStep[];
  /** An image the church may supply later. No stock imagery stands in for it. */
  screenshot?: { status: "not_supplied"; subject: string };
  video: HelpVideoSlot;
  /** What to do when the steps do not solve it. */
  ifStuck: string;
};

export type HelpArea = {
  audience: HelpAudience;
  /** Heading shown to the reader. */
  title: string;
  /** Who this area is for, stated plainly. */
  whoFor: string;
  /** What this area deliberately does not cover, when it matters. */
  boundary?: string;
  tutorials: readonly HelpTutorial[];
};

const NOT_RECORDED = (plannedTitle: string): HelpVideoSlot => ({
  status: "not_recorded",
  plannedTitle,
  reason:
    "No recording has been supplied yet. The written steps below cover everything this tutorial would show.",
});

const STUCK_MEMBER =
  "If a step does not work, do not try again with a different password — that can lock the account. " +
  "Contact the church office and ask an administrator to check your account.";
const STUCK_ADMIN =
  "If a screen is missing or a button is disabled, your role does not include that permission. " +
  "Ask the Head Pastor's office to review your role rather than trying to work around it.";

/** A. Visitors — everything reachable without an account. */
const VISITORS: HelpArea = {
  audience: "visitors",
  title: "Visitors' guide",
  whoFor: "For anyone browsing this website. No account is needed for anything in this section.",
  tutorials: [
    {
      id: "reach-the-website",
      title: "How to reach the official website",
      summary: "Open the church's own site and recognise that it is the official one.",
      steps: [
        {
          text: "Open the address the church published (it ends in vercel.app until a custom domain is registered).",
        },
        {
          text: "The home page always shows the church name, the acronym OECI and the motto WE ARE ON TOP.",
        },
        {
          text: "This site never asks for a password to read public pages, and never asks for mobile-money details on a page you did not open from the menu.",
        },
        {
          text: "If you reach a page that asks for a card number or a PIN, close it: it is not this site.",
        },
      ],
      screenshot: { status: "not_supplied", subject: "Home page on a phone, showing the logo and motto" },
      video: NOT_RECORDED("A two-minute tour of the public website"),
      ifStuck: "Call the church office and describe what you see on screen before entering any details.",
    },
    {
      id: "service-times",
      title: "How to find service times",
      summary: "See the weekly gatherings, the days and the exact times.",
      steps: [
        { text: "Open Services from the main menu.", href: "/services" },
        {
          text: "Sunday Morning Service runs 8:20 AM – 10:30 AM; Wednesday Midweek Service runs 7:20 PM – 9:00 PM.",
        },
        {
          text: "All times are Ghana time (Africa/Accra). If you are outside Ghana, convert from that timezone — the site deliberately does not shift the hours.",
        },
        {
          text: "Special programmes with their own dates appear under Events, not in the weekly schedule.",
        },
      ],
      screenshot: { status: "not_supplied", subject: "Services page showing both weekly gatherings" },
      video: NOT_RECORDED("Where to find service times"),
      ifStuck: "Confirm the time on the Services page before travelling; it is the page the church updates.",
    },
    {
      id: "directions",
      title: "How to get directions to the church",
      summary: "Find the church in a maps application using the confirmed Plus Code.",
      steps: [
        { text: "Open Visit or the location panel on the home page.", href: "/visit" },
        {
          text: "The church is at Plus Code JWPW+398, Sakumono, Greater Accra Region, Ghana.",
        },
        {
          text: "Press Get directions. The search uses the full church name with Sakumono and Tema so the right site is found.",
        },
        {
          text: "If your maps app cannot read Plus Codes, search the church name with Sakumono instead of typing an address.",
        },
      ],
      screenshot: { status: "not_supplied", subject: "Location panel with the Get directions button" },
      video: NOT_RECORDED("Getting directions from the home page"),
      ifStuck: "Call the church office and ask for the landmark nearest the entrance.",
    },
    {
      id: "upcoming-programmes",
      title: "How to find upcoming programmes",
      summary: "Read the confirmed calendar and the details of a single programme.",
      steps: [
        { text: "Open Events from the menu.", href: "/events" },
        {
          text: "The list is ordered by date and shows only programmes the church has confirmed — a date with no details is not published as if it were final.",
        },
        { text: "Open a programme to read its times, venue, directions and any registration information." },
        {
          text: "Programmes that have already taken place remain readable under their own pages, marked as past.",
        },
      ],
      screenshot: { status: "not_supplied", subject: "Events listing with two upcoming programmes" },
      video: NOT_RECORDED("Reading the events calendar"),
      ifStuck: "If an event page shows no venue, the church has not supplied one yet — call before travelling.",
    },
    {
      id: "watch-sermons",
      title: "How to watch sermons",
      summary: "Find a message, read its passage and watch or listen to the recording.",
      steps: [
        { text: "Open Sermons from the menu.", href: "/sermons" },
        { text: "Choose a message by title, date or speaker." },
        {
          text: "Where a recording has been published, the player appears on the sermon page. Where it has not, the page says so instead of showing a broken player.",
        },
        {
          text: "Bible passages and teaching notes are shown as text, so the message can be followed without any media at all.",
        },
      ],
      screenshot: { status: "not_supplied", subject: "A sermon page with a player and passage" },
      video: NOT_RECORDED("Finding and watching a sermon"),
      ifStuck: "If a player shows an error, the recording is unavailable at that moment; the notes remain readable.",
    },
    {
      id: "use-the-assistant",
      title: "How to use the OECI AI Church Assistant",
      summary: "Ask the church's assistant a question in plain English and get an answer from what the church has published.",
      steps: [
        {
          text: "Look for the gold “Ask the Church Assistant” button in the bottom-right corner of any public page, and tap it.",
        },
        {
          text: "Type your question in the box at the bottom of the panel — for example “What time is Sunday service?” — and press Enter.",
        },
        {
          text: "The assistant answers only from the church's published information: service times, the Plus Code location, confirmed programmes, the two giving accounts, the Academy, member sign-in and these guides. It links to the page that has the detail.",
        },
        {
          text: "Tap a link in the answer to open that page, or the “×” to close the panel. The button stays in the corner so you can open it again.",
        },
        {
          text: "If the assistant cannot answer, or the information has not been supplied, it says so and points you to the church office. It never guesses.",
        },
        {
          text: "The assistant will never ask for your password, a mobile-money PIN, a one-time code or a card number, and it cannot take a payment or complete a registration for you.",
        },
      ],
      screenshot: { status: "not_supplied", subject: "The assistant answering a question about Sunday service" },
      video: NOT_RECORDED("Using the OECI AI Church Assistant"),
      ifStuck:
        `If the assistant is unavailable, the church office answers the same questions on ${CHURCH.contact.phone} (WhatsApp) or ${CHURCH.contact.email}.`,
    },
    {
      id: "contact-the-church",
      title: "How to contact the church",
      summary: "Send a message, call, or send a private prayer request.",
      steps: [
        { text: "Open Contact from the menu.", href: "/contact" },
        { text: `Email ${CHURCH.contact.email} or call ${CHURCH.contact.phone}.` },
        {
          text: "Prefer typing? The same number is the church's WhatsApp line — use the WhatsApp button on the Contact page to open a chat.",
          href: "/contact",
        },
        {
          text: "Use the contact form for general enquiries. It reaches the church office only and is never published.",
        },
        {
          text: "For prayer, use the prayer request form so it goes privately to the pastoral team. If you ask for privacy, it is not shown to anyone else.",
        },
      ],
      screenshot: { status: "not_supplied", subject: "Contact page with the office details" },
      video: NOT_RECORDED("Sending a message to the church office"),
      ifStuck: "If the form does not confirm your message, call the office instead of sending it twice.",
    },
    {
      id: "give-safely",
      title: "How to use the giving page safely",
      summary: "Give through the two approved accounts and verify the recipient name first.",
      steps: [
        { text: "Open Giving from the menu.", href: "/giving" },
        {
          text: "Two MTN Mobile Money accounts are published: 0244882105 (ROBERT DARKO FRIMPONG) and 0241062862 (OVERCOMERS EMBASSY CHURCH INTERNATIONAL).",
        },
        {
          text: "Before approving the transfer, check that the name your wallet shows matches the name beside the number. If it does not, stop.",
        },
        {
          text: "The church never asks for a mobile-money PIN, an OTP, a card number or a screenshot of your wallet. Anyone who does is not acting for the church.",
        },
        {
          text: "Add a reference (your name, or Tithe, Offering, Building, Missions) so the finance team can receipt the gift.",
        },
      ],
      screenshot: { status: "not_supplied", subject: "Giving page showing both accounts and the name check" },
      video: NOT_RECORDED("Giving safely with mobile money"),
      ifStuck: `Call ${CHURCH.contact.phone} and speak to the church office before sending anything.`,
    },
  ],
};

/** B. Members — anyone with an account. */
const MEMBERS: HelpArea = {
  audience: "members",
  title: "Members' guide",
  whoFor: "For registered members of the church who have an account on this site.",
  tutorials: [
    {
      id: "register",
      title: "How to register",
      summary: "Create your member account.",
      steps: [
        { text: "Open Create Account from the menu, or the Register link on the sign-in page.", href: "/register" },
        { text: "Enter your name, a working email address and a telephone number the church can reach you on." },
        {
          text: "Choose a password you do not use anywhere else. The site never emails your password or asks you to send it to anyone.",
        },
        { text: "Submit the form and wait for the confirmation on screen before signing in." },
      ],
      screenshot: { status: "not_supplied", subject: "Registration form" },
      video: NOT_RECORDED("Creating a member account"),
      ifStuck: STUCK_MEMBER,
    },
    {
      id: "log-in",
      title: "How to log in",
      summary: "Sign in to your account and get back to the portal.",
      steps: [
        { text: "Open Member Login from the menu.", href: "/login" },
        { text: "Enter the email address and password you registered with." },
        {
          text: "If your account has two-step verification enabled, enter the current code from your authenticator app when asked.",
        },
        {
          text: "Forgotten your password? Use the reset link on the sign-in page. Do not create a second account.",
        },
      ],
      screenshot: { status: "not_supplied", subject: "Sign-in form" },
      video: NOT_RECORDED("Signing in to the members' portal"),
      ifStuck: STUCK_MEMBER,
    },
    {
      id: "portal",
      title: "How to use the members' portal",
      summary: "Understand what the portal contains and where each thing lives.",
      steps: [
        { text: "After signing in you land on the portal dashboard.", href: "/portal" },
        {
          text: "The menu covers your progress, announcements, notifications, events, prayer requests and your profile.",
        },
        {
          text: "Your profile holds your own details. Update them there rather than asking an administrator.",
        },
        {
          text: "Nothing in the portal is public: your records, results and prayer requests are visible only to you and to the people whose role requires them.",
        },
      ],
      screenshot: { status: "not_supplied", subject: "Portal dashboard" },
      video: NOT_RECORDED("A tour of the members' portal"),
      ifStuck: STUCK_MEMBER,
    },
    {
      id: "teachings",
      title: "How to find teachings and study materials",
      summary: "Open a teaching, follow it and prepare for its assessment.",
      steps: [
        { text: "Open Academy from the menu, or Academy inside the portal.", href: "/academy" },
        { text: "Browse by series, or search the list by title." },
        {
          text: "Each teaching is a written study you can read at your own pace; the Bible passages are given in full reference form.",
        },
        {
          text: "When you are ready, start the assessment from the same teaching page — you will be asked to sign in first if you are not.",
        },
      ],
      screenshot: { status: "not_supplied", subject: "Academy list with series headings" },
      video: NOT_RECORDED("Finding a teaching and opening its quiz"),
      ifStuck: STUCK_MEMBER,
    },
    {
      id: "quizzes",
      title: "How to take a quiz",
      summary: "Answer a marked assessment and submit it once.",
      steps: [
        { text: "Open the teaching you have studied and press the start button for its assessment." },
        { text: "Answer every question, then review your answers before submitting." },
        {
          text: "Scores are calculated on the server, never in your browser, and a submission is recorded once — there is no way to resubmit from the page.",
        },
        { text: "If the connection drops mid-quiz, reopen the teaching and read the on-screen state before starting again." },
      ],
      screenshot: { status: "not_supplied", subject: "Quiz question screen with the review step" },
      video: NOT_RECORDED("Taking an assessment"),
      ifStuck: STUCK_MEMBER,
    },
    {
      id: "results",
      title: "How to view results and achievements",
      summary: "See your marks, progress and any recognition you have earned.",
      steps: [
        { text: "Open Results from the portal menu to see each submitted assessment and its mark." },
        {
          text: "Open Achievements to see what you have completed and any monthly recognition you have earned.",
        },
        {
          text: "Monthly rankings are published only after the Head Pastor approves them, and only for members who have consented to appear.",
        },
        { text: "If you believe a mark is wrong, contact the church office rather than retaking the quiz." },
      ],
      screenshot: { status: "not_supplied", subject: "Results page with marks by teaching" },
      video: NOT_RECORDED("Reading your results and achievements"),
      ifStuck: STUCK_MEMBER,
    },
    {
      id: "announcements-events",
      title: "How to access announcements and events",
      summary: "Keep up with what the church has published.",
      steps: [
        { text: "Announcements appear in the portal and, when marked important, on the public site as well." },
        { text: "Open Events in the portal for the same confirmed programmes as the public calendar.", href: "/portal/events" },
        {
          text: "Notifications collect the things that concern you — a result, an announcement, an event you registered for.",
        },
        {
          text: "Where an event offers registration, register from its page. The welcome team sees your name and can expect you.",
        },
      ],
      screenshot: { status: "not_supplied", subject: "Portal announcements and events" },
      video: NOT_RECORDED("Announcements, notifications and event registration"),
      ifStuck: STUCK_MEMBER,
    },
  ],
};

/** C. Administrators — authorised staff only. */
const ADMINISTRATORS: HelpArea = {
  audience: "administrators",
  title: "Administrators' guide",
  whoFor:
    "For staff and officers the church has authorised. Everything here needs an administrator account with the matching permission.",
  boundary:
    "This page is public, so it explains the work and where it happens — never credentials, recovery codes, session handling or how any permission check works. Those belong in the internal operations runbook held by the church office.",
  tutorials: [
    {
      id: "access-admin",
      title: "How authorised administrators reach the dashboard",
      summary: "Sign in and confirm what your role allows before starting work.",
      steps: [
        { text: "Sign in with your own administrator account — never a shared one.", href: "/login" },
        { text: "Open Administration from the menu, or go to /admin.", href: "/admin" },
        {
          text: "The dashboard shows only the areas your role includes. A missing area means a missing permission, not a fault.",
        },
        {
          text: "If you need wider access, ask the Head Pastor's office to change your role. Do not use another person's account.",
        },
      ],
      screenshot: { status: "not_supplied", subject: "Admin dashboard showing permitted areas" },
      video: NOT_RECORDED("Signing in to the administration dashboard"),
      ifStuck: STUCK_ADMIN,
    },
    {
      id: "create-events",
      title: "How to create and publish an event",
      summary: "Add a programme so it appears in the public calendar.",
      steps: [
        { text: "Open Events in the administration area.", href: "/admin/events" },
        { text: "Create a new event and give it a title, a description and its start and end date and time." },
        {
          text: "Add the venue and directions. Use the church's confirmed location rather than typing a new address.",
        },
        { text: "Save it as a draft while the details are still being confirmed." },
        {
          text: "When everything is confirmed, publish it. It then appears in the same public Events listing as every other programme — there is no separate administrator calendar.",
        },
        { text: "Past events stay readable; mark them as ended rather than deleting them." },
      ],
      screenshot: { status: "not_supplied", subject: "Event editor with draft and publish controls" },
      video: NOT_RECORDED("Creating and publishing a programme"),
      ifStuck: STUCK_ADMIN,
    },
    {
      id: "upload-media",
      title: "How to upload event posters and photographs",
      summary: "Attach a poster and photographs that display correctly and cost little to serve.",
      steps: [
        { text: "Open the event you are editing and use the poster field for the main image." },
        {
          text: "Use a JPG, PNG or WebP photograph of the church's own making. Do not use images found on the internet.",
        },
        {
          text: "Keep files modest: a poster around 1200 pixels wide and photographs around 2000 pixels on the long edge are enough for phones and projectors.",
        },
        {
          text: "Add several photographs where the church has them; they appear in the event gallery in the order added.",
        },
        { text: "Save, then open the public event page and check the images before announcing the programme." },
      ],
      screenshot: { status: "not_supplied", subject: "Poster and photograph fields on the event editor" },
      video: NOT_RECORDED("Uploading a poster and event photographs"),
      ifStuck: STUCK_ADMIN,
    },
    {
      id: "publish-sermons",
      title: "How to publish sermons and media",
      summary: "Publish a recording, or publish the notes when there is no recording.",
      steps: [
        { text: "Open Sermons in the administration area and create or edit the message." },
        { text: "Enter the title, date, speaker, Bible passage and the teaching notes." },
        {
          text: "Paste the recording's share link into the video field. Only links from the church's own channel are accepted; other links are shown as a plain reference instead of being embedded.",
        },
        {
          text: "If no recording exists yet, publish the notes alone — the public page then says the recording is not yet available instead of showing a broken player.",
        },
        { text: "Publish, then open the sermon on the public site to confirm it renders." },
      ],
      screenshot: { status: "not_supplied", subject: "Sermon editor with the video link field" },
      video: NOT_RECORDED("Publishing a sermon recording"),
      ifStuck: STUCK_ADMIN,
    },
    {
      id: "manage-members",
      title: "How to manage members and announcements",
      summary: "Use member records and announcements for their intended purposes only.",
      steps: [
        { text: "Open Members to find an account and see what the church actually needs to know about it.", href: "/admin/members" },
        {
          text: "Change a member's status only for a reason recorded in the church's own process; the change is written to the activity log with your name against it.",
        },
        {
          text: "Open Announcements to publish a notice. Keep it short, dated and factual, and choose whether it is public or portal-only.",
        },
        {
          text: "Never copy member details into an email, a chat or a spreadsheet outside the church's approved systems.",
        },
      ],
      screenshot: { status: "not_supplied", subject: "Member list with the status control" },
      video: NOT_RECORDED("Managing members and announcements"),
      ifStuck: STUCK_ADMIN,
    },
    {
      id: "other-duties",
      title: "How to manage the other permitted responsibilities",
      summary: "Know which area owns each job and where the record of it lives.",
      steps: [
        { text: "Teachings and quizzes are managed under Academy; publish a teaching before its assessment." },
        { text: "Prayer requests are read under Prayer and handled with the privacy the member chose." },
        {
          text: "Recognition is prepared under Recognition and becomes public only after the Head Pastor approves it.",
        },
        { text: "Branches, service times and contact details are managed under Content and Settings, not typed into pages." },
        {
          text: "Every administrative change is recorded in the activity log with the account that made it. If you did not make a change shown against your name, report it the same day.",
        },
      ],
      screenshot: { status: "not_supplied", subject: "Activity log with actor and action columns" },
      video: NOT_RECORDED("Where each administrative job lives"),
      ifStuck: STUCK_ADMIN,
    },
  ],
};

export const HELP_AREAS: readonly HelpArea[] = [VISITORS, MEMBERS, ADMINISTRATORS];

/** Area by audience key, or `undefined` for an unknown key. */
export function helpArea(audience: string): HelpArea | undefined {
  return HELP_AREAS.find((area) => area.audience === audience);
}

/** Every tutorial, in reading order, across all three areas. */
export function allTutorials(): readonly HelpTutorial[] {
  return HELP_AREAS.flatMap((area) => area.tutorials);
}

/**
 * True when a tutorial has a recording that may be embedded.
 *
 * The Help Centre shows written steps unconditionally, so this only decides
 * whether a player is added above them.
 */
export function tutorialHasVideo(tutorial: HelpTutorial): boolean {
  return tutorial.video.status === "recorded";
}

/**
 * The recorded website tour.
 *
 * This is the one recording that exists: real screenshots of the running site,
 * English narration, English captions, produced on 2026-12-13. Everything about
 * it is stated as fact — duration, resolution, language, file size — because a
 * Help Centre that overstates a video it cannot play is worse than one that has
 * no video at all.
 *
 * `src/lib/site-video.test.ts` closes the gap between this description and the
 * bytes on disk: if `public/media` ever loses the file, the build fails its tests
 * rather than shipping an empty player.
 */
export type SiteTourChapter = {
  n: number;
  title: string;
  /** Seconds from the start of the video; used for `#t=` deep links. */
  start: number;
};

export const SITE_TOUR_VIDEO = {
  title: "Official Website Video Tutorial",
  /** One sentence, used as the description under the player and in metadata. */
  summary:
    "A guided tour of the live OECI website: the address, the menu, service times, sermons, giving, WhatsApp contact, the Help Centre, member sign-in and the administrator entry point.",
  src: "/media/ocei-website-tutorial.mp4",
  poster: "/media/ocei-website-tutorial-poster.jpg",
  captions: "/media/ocei-website-tutorial.vtt",
  captionsSrt: "/media/ocei-website-tutorial.srt",
  /** 16:9 landscape, 1080p, H.264 with AAC narration. */
  width: 1920,
  height: 1080,
  /** 5 min 18 s at 30 fps; measured from the rendered master, not estimated. */
  durationSeconds: 318,
  language: "English",
  captionsLanguage: "English",
  recordedOn: "2026-12-13",
  chapters: [
    { n: 1, title: "Introduction and the address", start: 1.4 },
    { n: 2, title: "The home page", start: 25.0 },
    { n: 3, title: "The family, in the frame", start: 57.3 },
    { n: 4, title: "About the church", start: 83.5 },
    { n: 5, title: "Services and directions", start: 109.6 },
    { n: 6, title: "Sermons and the media library", start: 135.8 },
    { n: 7, title: "Giving, with integrity", start: 156.0 },
    { n: 8, title: "Contact and WhatsApp", start: 191.7 },
    { n: 9, title: "The Help and Tutorial Centre", start: 219.4 },
    { n: 10, title: "Member access", start: 243.1 },
    { n: 11, title: "Administration, entry only", start: 266.3 },
    { n: 12, title: "Closing", start: 289.6 },
  ] satisfies SiteTourChapter[],
} as const;

/** "5 min 18 s" — the duration as a reader would say it. */
export function formatVideoDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.round(seconds % 60);
  return `${mins} min ${String(secs).padStart(2, "0")} s`;
}
