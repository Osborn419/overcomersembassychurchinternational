import { CHURCH } from "@/lib/church";
/**
 * OECI Help & Tutorial Centre content.
 *
 * Everything a visitor, a member or an administrator needs in order to use the
 * platform, written as steps a person can follow without a video.
 *
 * Three rules govern this file, and `src/lib/help.test.ts` enforces them:
 *
 *   1. Describe only features people can use now. Plans, screenshots to take,
 *      and videos to record belong in the internal tutorial revision plan.
 *   2. NO SECRETS, NO SECURITY PROCEDURES. The administrator area explains how to
 *      reach the dashboard and what the permitted jobs are. It never describes
 *      credentials, recovery codes, session handling or how to bypass a check,
 *      because this page is public.
 *   3. WRITTEN FIRST. A video is an extra, never the only way to learn something,
 *      so every tutorial carries its steps whether or not a recording exists.
 */

export type HelpAudience = "visitors" | "members" | "administrators";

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

const STUCK_MEMBER =
  "Check the message on screen before trying again. " +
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
          text: "Use the website address shared by the church office.",
        },
        {
          text: "The home page always shows the church name, the acronym OECI and the motto WE ARE ON TOP.",
        },
        {
          text: "You do not need to sign in to read public pages. The website does not take online payments.",
        },
        {
          text: "If you reach a page that asks for a card number or a PIN, close it: it is not this site.",
        },
      ],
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
          text: "Press Get directions to open the supplied Plus Code in your map app.",
        },
        {
          text: "If your maps app cannot read Plus Codes, search the church name with Sakumono instead of typing an address.",
        },
      ],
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
          text: "Check the Events page again before travelling in case the schedule changes.",
        },
      ],
      ifStuck: "If an event page does not yet show a venue, call the church office before travelling so you are not left guessing.",
    },
    {
      id: "watch-sermons",
      title: "How to watch sermons",
      summary: "Find a message, read its passage and watch or listen to the recording.",
      steps: [
        { text: "Open Sermons from the menu.", href: "/sermons" },
        { text: "Choose a published message from the list." },
        {
          text: "Where a recording has been published, the player appears on the sermon page. Where it has not, the page says so instead of showing a broken player.",
        },
        {
          text: "Bible passages and teaching notes are shown as text, so the message can be followed without any media at all.",
        },
      ],
      ifStuck: "If a player shows an error, the recording is unavailable at that moment; the notes remain readable.",
    },
    {
      id: "contact-the-church",
      title: "How to contact the church",
      summary: "Find the church office’s contact details and send a general enquiry.",
      steps: [
        { text: "Open Contact from the menu.", href: "/contact" },
        { text: `Email ${CHURCH.contact.email} or call ${CHURCH.contact.phone}.` },
        {
          text: "Prefer typing? The same number is the church's WhatsApp line — use the WhatsApp button on the Contact page to open a chat.",
          href: "/contact",
        },
        {
          text: "Use the contact form for general enquiries, and keep your reference number if the form gives you one.",
        },
        {
          text: "Use the Prayer page for prayer requests. For sensitive matters, call the church office rather than sending details online.",
        },
      ],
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
        { text: "Use Join in the menu or Create an account on the sign-in page.", href: "/register" },
        { text: "Enter your name and a working email address. Your phone number is optional." },
        {
          text: "Choose a password you do not use anywhere else. The site never emails your password or asks you to send it to anyone.",
        },
        { text: "Submit the form and follow the instructions on screen." },
      ],
      ifStuck: STUCK_MEMBER,
    },
    {
      id: "log-in",
      title: "How to log in",
      summary: "Sign in to your account and get back to the portal.",
      steps: [
        { text: "Use Sign in in the menu.", href: "/login" },
        { text: "Enter the email address and password you registered with." },
        {
          text: "If your account has two-step verification enabled, enter the current code from your authenticator app when asked.",
        },
        {
          text: "If you forget your password, contact the church office for help. There is no self-service reset.",
        },
      ],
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
          text: "Sign out when you finish, especially if you use a shared device.",
        },
      ],
      ifStuck: STUCK_MEMBER,
    },
    {
      id: "teachings",
      title: "How to find teachings and study materials",
      summary: "Open a teaching, follow it and prepare for its assessment.",
      steps: [
        { text: "Open Academy from the menu, or My learning inside the portal.", href: "/academy" },
        { text: "Browse the lists by series. Lessons marked Sample teaching are demonstrations, not official church teaching." },
        {
          text: "Open a lesson to read it and see any Scripture references.",
        },
        {
          text: "If the lesson has an assessment, sign in to start it from the lesson page.",
        },
      ],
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
      ifStuck: STUCK_MEMBER,
    },
    {
      id: "results",
      title: "How to view results and achievements",
      summary: "See your marks, progress and any recognition you have earned.",
      steps: [
        { text: "Open Quiz results from the portal menu to see each submitted assessment and its mark." },
        {
          text: "Open Achievements to see what you have completed and any monthly recognition you have earned.",
        },
        {
          text: "Open Monthly ranking in the portal. Your profile controls whether other signed-in members see your name there.",
        },
        { text: "If you believe a mark is wrong, contact the church office rather than retaking the quiz." },
      ],
      ifStuck: STUCK_MEMBER,
    },
    {
      id: "announcements-events",
      title: "How to access announcements and events",
      summary: "Keep up with what the church has published.",
      steps: [
        { text: "Open Announcements in the portal for active notices. Notices marked public can also appear on the website; recognition notices stay in the portal." },
        { text: "Open Events in the portal for the same confirmed programmes as the public calendar.", href: "/portal/events" },
        {
          text: "Check the Notifications page for notices sent to your account.",
        },
        {
          text: "Where an event offers registration, register from its page. The welcome team sees your name and can expect you.",
        },
      ],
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
        { text: "Open Administration from the portal or use the administration link here.", href: "/admin" },
        {
          text: "The dashboard shows only the areas your role includes. A missing area means a missing permission, not a fault.",
        },
        {
          text: "If you need wider access, ask the Head Pastor's office to change your role. Do not use another person's account.",
        },
      ],
      ifStuck: STUCK_ADMIN,
    },
    {
      id: "create-events",
      title: "How to create and publish an event",
      summary: "Add a programme so it appears in the public calendar.",
      steps: [
        { text: "Open Events in the administration area.", href: "/admin/events" },
        { text: "Enter the title, summary, confirmed start date and time, and venue. Use the end time only if confirmed." },
        {
          text: "Add only details the church has verified, including any guest-minister information.",
        },
        { text: "Keep unfinished programmes as drafts. Submit a finished programme for review if your role cannot publish it directly." },
        {
          text: "After the Super Administrator publishes it, open the public Events page to check the published details.",
        },
      ],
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
          text: "Open Announcements to prepare a notice. Choose Public website for information suitable for anyone, or Members only for the signed-in portal.",
        },
        {
          text: "Never copy member details into an email, a chat or a spreadsheet outside the church's approved systems.",
        },
      ],
      ifStuck: STUCK_ADMIN,
    },
    {
      id: "other-duties",
      title: "How to manage the other permitted responsibilities",
      summary: "Know which area owns each job and where the record of it lives.",
      steps: [
        { text: "Use Teachings & quizzes to manage lessons and assessments. Check the teaching and its assessment before publishing." },
        { text: "Use Prayer requests to review requests your role and the selected audience allow you to see in the application." },
        {
          text: "Use Monthly recognition to prepare the results for pastoral review. Learning rankings stay in the members’ portal.",
        },
        { text: "Manage branch records under Branches. Ask the church office to confirm changes to the headquarters contact details or weekly service times." },
        {
          text: "Open the Activity log if your role permits it. Report any action you do not recognise to the church office.",
        },
      ],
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
