/**
 * ============================================================================
 *  CLUB-ADAPTER
 * ============================================================================
 *
 * Data die de club zelf beheert en die dus niet uit Sportlink of Facebook
 * komt: agenda, vrijwillige diensten, sponsoren, bestuur en commissies,
 * ereleden, contributie, minutenspel en Kwiek Inside.
 *
 * Waarom een derde module en niet alles in sportlink.ts: de drie modules
 * staan een-op-een voor de drie bronnen die er straks zijn.
 *
 *   sportlink.ts  ->  Sportlink API        (wedstrijden, teams, standen, leden)
 *   nieuws.ts     ->  Facebook Graph API   (nieuwsberichten)
 *   club.ts       ->  eigen beheer         (de rest)
 *
 * Pagina's importeren nooit rechtstreeks een JSON-bestand, altijd via een van
 * deze drie. Zo verandert er bij het aansluiten van een bron niets aan de
 * pagina's zelf.
 *
 * Voor deze module is er geen externe API voorzien. Wil de club dit zelf gaan
 * bijhouden, dan is de logische stap een headless CMS achter dezelfde
 * functies. De aanroepen in de pagina's blijven dan gelijk.
 */

import ruweDiensten from '../data/diensten.json';
import ruweSponsoren from '../data/sponsoren.json';
import ruwBestuur from '../data/bestuur.json';
import ruweEreleden from '../data/ereleden.json';
import ruweContributie from '../data/contributie.json';
import ruwMinutenspel from '../data/minutenspel.json';
import ruweVideos from '../data/videos.json';
import ruweBalsponsoren from '../data/balsponsoren.json';
import eigenAgenda from '../data/eigen-agenda.json';
import ruwTrainingsschema from '../data/trainingsschema.json';
import type {
  AgendaItem, Balsponsor, Dienst, DienstSoort, Sponsor, SponsorNiveau,
  Bestuurslid, Erelid, MinutenspelClaim, Video, Contributie, SchemaTraining,
} from './types';

/* De agenda bestaat uit de evenementen op de Facebookpagina, bij elke build
   opgehaald door scripts/facebook-ophalen.mjs. Zonder token bestaat het
   bestand niet en is de agenda leeg. */
const vanFacebook = import.meta.glob<{ default: unknown }>('../data/facebook/agenda.json', { eager: true });
const agenda = [
  ...((vanFacebook['../data/facebook/agenda.json']?.default ?? []) as AgendaItem[]),
  ...(eigenAgenda as AgendaItem[]),
];
const diensten = ruweDiensten as Dienst[];
const sponsoren = ruweSponsoren as Sponsor[];
const balsponsoren = ruweBalsponsoren as {
  standaard?: string;
  sponsoren: (Balsponsor & { id: string })[];
  perWedstrijd: Record<string, string[]>;
};
const bestuur = ruwBestuur as Bestuurslid[];
const ereleden = ruweEreleden as Erelid[];
const contributie = ruweContributie as Contributie;
const minutenspel = ruwMinutenspel as MinutenspelClaim[];
const videos = ruweVideos as Video[];
const trainingsschema = ruwTrainingsschema as SchemaTraining[];

/* ==========================================================================
   Demoschakelaar
   ========================================================================== */

/**
 * Staat deze site nog als demo online?
 *
 * Zolang dit `true` is krijgt elke pagina een noindex mee en houdt robots.txt
 * de zoekmachines tegen. Dat is nodig omdat de bestaande clubsite nog gewoon
 * in Google staat: twee sites over dezelfde club die om dezelfde zoekwoorden
 * vechten kost de club posities.
 *
 * Bij oplevering zet je dit op `false`. Dat is de enige plek waar het staat.
 */
export const IS_DEMO = false;

/* ==========================================================================
   Vaste clubgegevens
   ========================================================================== */

export const CLUBGEGEVENS = {
  naam: "v.v. Kwiek '78",
  opgericht: 1978,
  plaats: 'Avenhorn',
  provincie: 'Noord-Holland',
  straat: 'Het Veer 92',
  postcode: '1633 DH',
  sportpark: 'Sportpark Het Veer',
  knvbClubcode: 'BBFW592',
  telefoon: '0229 54 14 70',
  email: 'info@kwiek78.nl',
  facebook: 'https://www.facebook.com/vvkwiek78',
  /* 471 berichten, 608 volgers. Hun eigen site linkt hier niet naar en noemt in
     de metadata zelfs het Instagram van een andere club. */
  instagram: 'https://www.instagram.com/vvkwiek78',
  x: 'https://x.com/kwiek78',
  youtube: 'https://www.youtube.com/@VoetbalverenigingKwiek78',
  clubwinkel: 'https://kwiek78.clubwereld.nl/',
} as const;

/** Volledig adres op een regel. */
export const ADRES = `${CLUBGEGEVENS.straat}, ${CLUBGEGEVENS.postcode} ${CLUBGEGEVENS.plaats}`;

/** Routelink naar het sportpark. Opent in Google Maps of de kaart-app. */
export function routeLink(accommodatie: string = CLUBGEGEVENS.sportpark): string {
  const doel = accommodatie === CLUBGEGEVENS.sportpark ? ADRES : accommodatie;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(doel)}`;
}

/* ==========================================================================
   Agenda
   ========================================================================== */

/** Alle agendapunten, chronologisch. */
export function getAgenda(): AgendaItem[] {
  return [...agenda].sort((a, b) => new Date(a.datum).getTime() - new Date(b.datum).getTime());
}

/** De eerstvolgende activiteiten, voor het agendablok op de homepage. */
export function getKomendeAgenda(aantal = 4, vanaf: Date = new Date()): AgendaItem[] {
  const grens = vanaf.getTime();
  // Geen terugval op activiteiten die al geweest zijn: op de homepage lijken
  // die nog te komen. Staat er niets, dan zegt het blok dat.
  return getAgenda()
    .filter((item) => new Date(item.eindDatum ?? item.datum).getTime() >= grens)
    .slice(0, aantal);
}

/* ==========================================================================
   Vrijwillige diensten
   ========================================================================== */

export const DIENSTLABELS: Record<DienstSoort, string> = {
  'kantine-zaterdag': 'Kantinedienst zaterdag',
  'kantine-zondag': 'Kantinedienst zondag',
  'bestuursdienst': 'Bestuursdienst',
  'schoonmaak': 'Schoonmaak',
};

/** Alle diensten van een soort, chronologisch. */
export function getDiensten(soort: DienstSoort): Dienst[] {
  return diensten
    .filter((d) => d.soort === soort)
    .sort((a, b) => a.datum.localeCompare(b.datum));
}

/** Het complete rooster, gegroepeerd per soort en in menuvolgorde. Soorten
    waarvoor de club (nog) geen rooster heeft aangeleverd vallen weg. */
export function getDienstenrooster(): { soort: DienstSoort; label: string; diensten: Dienst[] }[] {
  const volgorde: DienstSoort[] = ['kantine-zaterdag', 'kantine-zondag', 'bestuursdienst', 'schoonmaak'];
  return volgorde
    .map((soort) => ({ soort, label: DIENSTLABELS[soort], diensten: getDiensten(soort) }))
    .filter((blok) => blok.diensten.length > 0);
}

/**
 * De eerste datum die vanaf vandaag nog komt. De dienstenpagina zet daar de
 * scheiding tussen "komende weken" en "rest van het seizoen".
 */
export function eersteKomendeDienstDatum(vanaf: Date = new Date()): string {
  const vandaag = vanaf.toISOString().slice(0, 10);
  const komend = diensten.map((d) => d.datum).filter((d) => d >= vandaag).sort();
  return komend[0] ?? vandaag;
}

/* ==========================================================================
   Sponsoren
   ========================================================================== */

export const SPONSORLABELS: Record<SponsorNiveau, string> = {
  hoofdsponsor: 'Hoofdsponsoren',
  partner: 'Partners van de club',
};

/** Alle sponsoren. */
export function getSponsoren(): Sponsor[] {
  return sponsoren;
}

/** Sponsoren van een niveau. */
export function getSponsorenPerNiveau(niveau: SponsorNiveau): Sponsor[] {
  return sponsoren.filter((s) => s.niveau === niveau);
}

/** Alle niveaus met hun sponsoren, in de volgorde waarin ze op de pagina staan. */
export function getSponsorNiveaus(): { niveau: SponsorNiveau; label: string; sponsoren: Sponsor[] }[] {
  const volgorde: SponsorNiveau[] = ['hoofdsponsor', 'partner'];
  return volgorde.map((niveau) => ({
    niveau,
    label: SPONSORLABELS[niveau],
    sponsoren: getSponsorenPerNiveau(niveau),
  }));
}

/** De sponsoren die meedraaien in de carousel op de homepage. */
export function getCarouselSponsoren(): Sponsor[] {
  return sponsoren.filter((s) => s.inCarousel);
}

/**
 * De wedstrijdbalsponsoren van een wedstrijd van het eerste elftal.
 *
 * In balsponsoren.json staat een standaardsponsor en per wedstrijdcode de
 * eigen balsponsoren van die wedstrijd. Gebruik het id uit sponsoren.json, of
 * uit "sponsoren" in balsponsoren.json voor wie alleen de bal sponsort en dus
 * niet op de sponsorpagina hoort: dan komen logo en link mee. Anders de naam,
 * die als tekst getoond wordt: { "20869701": ["pronk-belkom", "Lou Lou"] }.
 */
export function getBalsponsoren(wedstrijdcode: string): Balsponsor[] {
  const eigen = balsponsoren.perWedstrijd[wedstrijdcode];
  const lijst = eigen ?? (balsponsoren.standaard ? [balsponsoren.standaard] : []);
  const bekend: (Balsponsor & { id: string })[] = [...sponsoren, ...balsponsoren.sponsoren];
  return lijst.map((sponsor) => bekend.find((s) => s.id === sponsor) ?? { naam: sponsor });
}

/* ==========================================================================
   Bestuur en commissies
   ========================================================================== */

/** Alle bestuurs- en commissieleden, gegroepeerd per commissie. */
export function getCommissies(): { commissie: string; leden: Bestuurslid[] }[] {
  const volgorde = [
    'Bestuur',
    'Jeugdcommissie',
    'Wedstrijdsecretariaat',
    'Ledenadministratie',
    'Sponsorcommissie',
    'Scheidsrechters en consul',
  ];
  return volgorde
    .map((commissie) => ({ commissie, leden: bestuur.filter((l) => l.commissie === commissie) }))
    .filter((groep) => groep.leden.length > 0);
}

/** Het dagelijks bestuur, voor de contactpagina. */
export function getDagelijksBestuur(): Bestuurslid[] {
  return bestuur.filter((l) => l.commissie === 'Bestuur');
}

/** Zoekt een contactpersoon op functie. Voor de contactpagina. */
export function getContactpersoon(functie: string): Bestuurslid | undefined {
  return bestuur.find((l) => l.functie === functie);
}

/* ==========================================================================
   Ereleden, contributie, minutenspel, video
   ========================================================================== */

/**
 * Ereleden en leden van verdienste, in de volgorde waarin de club ze zelf
 * op het bord in de kantine heeft staan. Bewust niet alfabetisch gesorteerd:
 * die volgorde is er een van benoeming en dat hoort zo te blijven.
 */
export function getEreleden(): Erelid[] {
  return ereleden;
}

/**
 * Het trainingsschema per dag, in de volgorde van de week. Binnen een dag
 * staan de trainingen op begintijd. Komt uit de Excel van de club, omgezet
 * naar src/data/trainingsschema.json.
 */
export function getTrainingsschema(): { dag: string; trainingen: SchemaTraining[] }[] {
  const dagen: { dag: string; trainingen: SchemaTraining[] }[] = [];
  for (const training of trainingsschema) {
    let groep = dagen.find((d) => d.dag === training.dag);
    if (!groep) dagen.push((groep = { dag: training.dag, trainingen: [] }));
    groep.trainingen.push(training);
  }
  for (const groep of dagen) groep.trainingen.sort((a, b) => a.van.localeCompare(b.van));
  return dagen;
}

/* Seniorenteams heten in het schema anders dan in Sportlink. */
const SCHEMANAAM_SENIOREN: Record<string, string> = {
  'kwiek-78-1': 'Heren 1',
  'kwiek-78-2': 'Heren 2',
  'kwiek-78-vr1': 'Dames',
};

/**
 * De teams in een regel van het schema, los. "JO8, JO9 en MO9" wordt
 * JO8, JO9 en MO9, en "Heren 1 en 2" wordt Heren 1 en Heren 2.
 */
function teamsInRegel(regel: string): string[] {
  const teams: string[] = [];
  for (const deel of regel.split(/,| en /).map((d) => d.trim()).filter(Boolean)) {
    const vorige = teams[teams.length - 1];
    teams.push(/^\d+$/.test(deel) && vorige ? vorige.replace(/\d+$/, deel) : deel);
  }
  return teams.map((t) => t.toLowerCase());
}

/**
 * De trainingen van een team uit het clubschema. De jeugd heet in Sportlink
 * O12-1, in het schema JO12-1 of soms alleen JO12; beide tellen. Teams die er
 * niet in staan (zaal, 35+, het derde) krijgen een lege lijst.
 */
export function getTrainingenVoorTeam(team: { id: string; korteNaam: string; isJeugd: boolean }): SchemaTraining[] {
  const namen = team.isJeugd
    ? [team.korteNaam.replace(/^O/, 'JO'), team.korteNaam.replace(/^O/, 'JO').replace(/-1$/, '')]
    : [SCHEMANAAM_SENIOREN[team.id]].filter(Boolean);
  const gezocht = namen.map((n) => n.toLowerCase());
  return trainingsschema.filter((t) => teamsInRegel(t.team).some((naam) => gezocht.includes(naam)));
}

/**
 * De contributie zoals die in het informatiebulletin staat: een basisbedrag
 * per leeftijdscategorie voor veld en zaal, inclusief de bijdrage voor het
 * kledingplan. Bedragen wijzigen per seizoen, de opbouw niet.
 */
export function getContributie(): Contributie {
  return contributie;
}

/**
 * Het minutenspel: negentig minuten, waarvan een deel verkocht.
 * Geeft altijd alle negentig terug, met `naam` op null als de minuut vrij is.
 */
export function getMinutenspel(): { minuut: number; naam: string | null }[] {
  const geclaimd = new Map(minutenspel.map((c) => [c.minuut, c.naam]));
  return Array.from({ length: 90 }, (_, i) => ({
    minuut: i + 1,
    naam: geclaimd.get(i + 1) ?? null,
  }));
}

/** Hoeveel minuten zijn er verkocht en hoeveel zijn er nog vrij? */
export function getMinutenspelStand(): { verkocht: number; vrij: number; totaal: number } {
  const verkocht = minutenspel.length;
  return { verkocht, vrij: 90 - verkocht, totaal: 90 };
}

/** De afleveringen van Kwiek Inside, nieuwste eerst. */
export function getVideos(): Video[] {
  return [...videos].sort((a, b) => b.datum.localeCompare(a.datum));
}
