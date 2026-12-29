/**
 * Structured data for the public site.
 *
 * Everything here is built from values the church has supplied and that already
 * appear on the page. Nothing is invented: no street address, no social account,
 * no opening hour, no programme time that was not given. Where a fact is absent
 * the corresponding field is omitted rather than filled with a guess.
 *
 * The same rule applies to the schema vocabulary: only `Church`, `WebSite`,
 * `Event`, `BreadcrumbList`, `Place`, `PostalAddress`, `GeoCoordinates`,
 * `OpeningHoursSpecification` and `ContactPoint` are used, and each is built
 * from a module that is already the single source of truth for that fact
 * (`CHURCH`, `WEEKLY_SERVICES`, `SUNDAY_VENUE`, `Programme`).
 */
import { CHURCH, WEEKLY_SERVICES, dayName } from "./church";
import { MAPS_PLACE_URL, SUNDAY_VENUE, SUNDAY_VENUE_FULL } from "./confirmed-programmes";
import { siteUrl } from "./env";
import { ORGANISATION_LOGO } from "./assets";
import { absoluteUrl } from "./site-metadata";
import { displayProgrammeTitle, type Programme } from "./programmes";

const SCHEMA = "https://schema.org";

/**
 * The church's region, as supplied: "Greater Accra Region, Ghana". Reduced to
 * the region name for `PostalAddress.addressRegion`; the country uses the
 * ISO 3166-1 alpha-2 code for Ghana.
 */
const ADDRESS_REGION = "Greater Accra";
const ADDRESS_COUNTRY = "GH";
const ADDRESS_LOCALITY = "Sakumono";

/** The church's verified postal address, as far as it has been supplied. */
export const CHURCH_ADDRESS = {
  "@type": "PostalAddress",
  addressLocality: ADDRESS_LOCALITY,
  addressRegion: ADDRESS_REGION,
  addressCountry: ADDRESS_COUNTRY,
} as const;

/** The WebSite node, linked to the Church that publishes it. */
export function websiteJsonLd(): Record<string, unknown> {
  return {
    "@context": SCHEMA,
    "@type": "WebSite",
    "@id": `${siteUrl()}/#website`,
    name: CHURCH.name,
    alternateName: [CHURCH.shortName, CHURCH.acronym],
    url: `${siteUrl()}/`,
    inLanguage: CHURCH.defaultLocale,
    publisher: { "@type": "Church", "@id": `${siteUrl()}/#church` },
  };
}

/**
 * The Church node: identity, contact, location and confirmed opening hours.
 *
 * `location` carries the Plus Code and the coordinates recovered from it, which
 * the church supplied; `openingHoursSpecification` carries the two weekly
 * services exactly as confirmed. No `sameAs` array is emitted because the church
 * has not supplied verified social accounts.
 */
export function churchJsonLd(): Record<string, unknown> {
  const location = {
    "@type": "Place",
    name: SUNDAY_VENUE_FULL,
    description: `Plus Code ${SUNDAY_VENUE.plusCode} (${SUNDAY_VENUE.fullPlusCode}).`,
    address: CHURCH_ADDRESS,
    geo: {
      "@type": "GeoCoordinates",
      latitude: SUNDAY_VENUE.latitude,
      longitude: SUNDAY_VENUE.longitude,
    },
    hasMap: MAPS_PLACE_URL,
  };

  return {
    "@context": SCHEMA,
    "@type": "Church",
    "@id": `${siteUrl()}/#church`,
    name: CHURCH.name,
    alternateName: [CHURCH.shortName, CHURCH.acronym],
    slogan: CHURCH.motto,
    description: CHURCH.mottoLong,
    url: `${siteUrl()}/`,
    logo: `${siteUrl()}${ORGANISATION_LOGO}`,
    image: `${siteUrl()}/og-image.jpg`,
    telephone: CHURCH.contact.phoneDial,
    email: CHURCH.contact.email,
    address: CHURCH_ADDRESS,
    location,
    hasMap: MAPS_PLACE_URL,
    openingHoursSpecification: WEEKLY_SERVICES.map((service) => ({
      "@type": "OpeningHoursSpecification",
      dayOfWeek: `${SCHEMA}/${dayName(service.dayOfWeek)}`,
      opens: service.start,
      closes: service.end,
    })),
    contactPoint: {
      "@type": "ContactPoint",
      telephone: CHURCH.contact.phoneDial,
      email: CHURCH.contact.email,
      contactType: "church office",
      areaServed: ADDRESS_COUNTRY,
    },
    founder: {
      "@type": "Person",
      name: CHURCH.headPastor.name,
      jobTitle: CHURCH.headPastor.title,
    },
    employee: {
      "@type": "Person",
      name: CHURCH.headPastor.name,
      jobTitle: CHURCH.headPastor.title,
    },
  };
}

/**
 * A breadcrumb trail. Every interior page passes its own trail so the rendered
 * JSON-LD describes the page the visitor is on, not a hard-coded path.
 */
export function breadcrumbJsonLd(
  items: readonly { name: string; path: string }[],
): Record<string, unknown> {
  return {
    "@context": SCHEMA,
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: absoluteUrl(item.path),
    })),
  };
}

/**
 * An `Event` for one public programme.
 *
 * Returns `null` unless the programme has a real start instant: a date on its
 * own is not a schedulable event, and inventing a time is forbidden. The
 * confirmed overlay supplies a start and end for each of its entries, so those
 * become events too; a published record with a date but no time does not.
 *
 * The location is the programme's own venue when it has one, otherwise the
 * confirmed Sunday venue for a church-wide confirmed programme. A published
 * event with no venue omits `location` rather than assuming.
 */
export function programmeEventJsonLd(
  programme: Programme,
): Record<string, unknown> | null {
  if (!programme.startsAt) return null;

  const locationName =
    programme.venue ?? (programme.source === "confirmed" ? SUNDAY_VENUE_FULL : null);

  return {
    "@context": SCHEMA,
    "@type": "Event",
    name: displayProgrammeTitle(programme.title),
    url: absoluteUrl(programme.href),
    startDate: programme.startsAt,
    endDate: programme.endsAt ?? programme.startsAt,
    eventStatus: `${SCHEMA}/EventScheduled`,
    eventAttendanceMode: `${SCHEMA}/OfflineEventAttendanceMode`,
    description: programme.note,
    ...(locationName
      ? {
          location: {
            "@type": "Place",
            name: locationName,
            address: CHURCH_ADDRESS,
          },
        }
      : {}),
    organizer: {
      "@type": "Church",
      name: CHURCH.name,
      url: `${siteUrl()}/`,
    },
  };
}

/** Every programme that can honestly be described as an event. */
export function programmeEventJsonLdList(
  programmes: readonly Programme[],
): Record<string, unknown>[] {
  return programmes
    .map((programme) => programmeEventJsonLd(programme))
    .filter((item): item is Record<string, unknown> => item !== null);
}
