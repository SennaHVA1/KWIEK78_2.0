/**
 * POST /api/clubvan78, een Cloudflare Pages Function. Verwerkt de aanmelding
 * voor de Club van '78 (src/pages/clubvan78.astro) en verstuurt via Resend:
 *
 *   1. de aanmelding met de SEPA-machtiging naar het bestuur, met datum, tijd
 *      en IP-adres als bewijs van de afgegeven machtiging
 *   2. een bevestiging naar de aanmelder, zonder IBAN
 *
 * Er wordt niets opgeslagen en het IBAN komt niet in de logs.
 *
 * Instellingen, lokaal in .dev.vars en op Cloudflare onder Settings >
 * Variables and Secrets:
 *
 *   RESEND_API_KEY     Secret, API-sleutel van Resend
 *   TURNSTILE_SECRET   Secret, geheime sleutel van Cloudflare Turnstile
 *   MAIL_AFZENDER      bijv. Website Kwiek '78 <formulieren@kwiek78.nl>, het
 *                      domein moet in Resend geverifieerd zijn
 *   MAIL_CLUBVAN78     ontvanger, meerdere met komma's
 *
 * Ontbreekt er een, dan verstuurt het formulier niets. Ook zonder Turnstile
 * niet: anders kan iedereen via dit adres bevestigingsmails laten versturen.
 */
import { ibanKlopt } from '../../src/lib/iban';

interface Env {
  RESEND_API_KEY?: string;
  TURNSTILE_SECRET?: string;
  MAIL_AFZENDER?: string;
  MAIL_CLUBVAN78?: string;
}

const BESTUUR = 'bestuur@clubvan78.nl';
const MANDAAT =
  'Door te ondertekenen geeft u toestemming aan Vereniging Club van 78 om doorlopend ' +
  'incasso-opdrachten te sturen naar uw bank om € 78 per jaar van uw rekening af te schrijven, ' +
  'en aan uw bank om dat bedrag van uw rekening af te schrijven. Incassant-ID NL18ZZZ371253030000.';

/** De velden die we aannemen, met hun label in de mail en de maximale lengte. */
const VELDEN = {
  soort: ['Lidmaatschap', 20],
  bedrijfsnaam: ['Bedrijfsnaam', 120],
  naam: ['Naam', 100],
  adres: ['Adres', 150],
  postcode: ['Postcode', 12],
  woonplaats: ['Woonplaats', 80],
  telefoon: ['Telefoon', 30],
  emailadres: ['E-mailadres', 150],
  opmerking: ['Opmerking', 2000],
  iban: ['IBAN', 45],
  tenaamstelling: ['Ten name van', 100],
} as const;
type Veld = keyof typeof VELDEN;

const VERPLICHT: Veld[] = ['naam', 'adres', 'postcode', 'woonplaats', 'emailadres', 'iban'];

function antwoord(status: number, gegevens: { success: boolean; fout?: string; bevestigd?: boolean }) {
  return new Response(JSON.stringify(gegevens), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

function escape(tekst: string): string {
  return tekst.replace(/[&<>"']/g, (teken) => `&#${teken.charCodeAt(0)};`);
}

async function captchaKlopt(geheim: string, token: unknown, ip: string | null): Promise<boolean> {
  if (typeof token !== 'string' || !token) return false;
  const body = new FormData();
  body.append('secret', geheim);
  body.append('response', token);
  if (ip) body.append('remoteip', ip);
  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body });
    return ((await res.json()) as { success?: boolean }).success === true;
  } catch {
    return false;
  }
}

async function mail(sleutel: string, bericht: Record<string, unknown>): Promise<boolean> {
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${sleutel}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(bericht),
    });
    /* Alleen de status: het antwoord zelf kan gegevens van de aanmelder bevatten. */
    if (!res.ok) console.error(`Resend gaf ${res.status}.`);
    return res.ok;
  } catch {
    console.error('Resend is niet bereikbaar.');
    return false;
  }
}

export async function onRequestPost({ request, env }: { request: Request; env: Env }): Promise<Response> {
  const { RESEND_API_KEY, TURNSTILE_SECRET, MAIL_AFZENDER } = env;
  const bestuur = (env.MAIL_CLUBVAN78 ?? '').split(',').map((adres) => adres.trim()).filter(Boolean);
  if (!RESEND_API_KEY || !TURNSTILE_SECRET || !MAIL_AFZENDER || !bestuur.length) {
    console.error('Een instelling voor /api/clubvan78 ontbreekt.');
    return antwoord(503, { success: false, fout: 'Mail is niet ingesteld.' });
  }

  let invoer: Record<string, unknown>;
  try {
    const json: unknown = await request.json();
    if (!json || typeof json !== 'object') throw new Error();
    invoer = json as Record<string, unknown>;
  } catch {
    return antwoord(400, { success: false, fout: 'Geen geldige JSON.' });
  }

  /* Een veld dat mensen niet zien en bots wel invullen. */
  if (invoer.website) return antwoord(400, { success: false, fout: 'Ongeldige aanmelding.' });

  const veld = {} as Record<Veld, string>;
  for (const naam of Object.keys(VELDEN) as Veld[]) {
    const waarde = invoer[naam];
    let tekst = typeof waarde === 'string' ? waarde.trim().slice(0, VELDEN[naam][1]) : '';
    /* Alleen de opmerking mag uit meer regels bestaan. */
    if (naam !== 'opmerking') tekst = tekst.replace(/\s+/g, ' ');
    veld[naam] = tekst;
  }
  if (veld.soort !== 'Bedrijf') {
    veld.soort = 'Particulier';
    veld.bedrijfsnaam = '';
  }
  veld.iban = veld.iban.toUpperCase();

  const fouten: string[] = VERPLICHT.filter((naam) => !veld[naam]);
  if (veld.soort === 'Bedrijf' && !veld.bedrijfsnaam) fouten.push('bedrijfsnaam');
  if (!/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(veld.emailadres)) fouten.push('emailadres');
  if (!ibanKlopt(veld.iban)) fouten.push('iban');
  /* De naam staat in de bevestiging, dus daar mag geen link of adres in. */
  if (/[<>/\\@]|www\./i.test(veld.naam)) fouten.push('naam');
  if (invoer.machtiging !== 'ja') fouten.push('machtiging');
  if (fouten.length) {
    return antwoord(400, { success: false, fout: `Niet in orde: ${[...new Set(fouten)].join(', ')}.` });
  }

  const ip = request.headers.get('CF-Connecting-IP');
  if (!(await captchaKlopt(TURNSTILE_SECRET, invoer.captcha, ip))) {
    return antwoord(403, { success: false, fout: 'Captcha klopt niet.' });
  }

  const moment = new Date().toLocaleString('nl-NL', {
    timeZone: 'Europe/Amsterdam',
    dateStyle: 'full',
    timeStyle: 'long',
  });

  const regels: [string, string][] = (Object.keys(VELDEN) as Veld[])
    .filter((naam) => veld[naam])
    .map((naam) => [VELDEN[naam][0], veld[naam]]);
  regels.push(
    ['Machtiging', 'Ja, gegeven via het aanmeldformulier op de website'],
    ['Datum en tijd', moment],
    ['IP-adres', ip ?? 'onbekend'],
    ['Tekst machtiging', MANDAAT],
  );

  const aangekomen = await mail(RESEND_API_KEY, {
    from: MAIL_AFZENDER,
    to: bestuur,
    reply_to: veld.emailadres,
    subject: `Aanmelding Club van '78: ${veld.bedrijfsnaam || veld.naam}`,
    text: regels.map(([label, waarde]) => `${label}:\n${waarde}`).join('\n\n'),
    html: `<table cellpadding="6" style="border-collapse:collapse;font-family:Arial,sans-serif;font-size:14px">${regels
      .map(
        ([label, waarde]) =>
          `<tr><td style="vertical-align:top;font-weight:bold;white-space:nowrap">${escape(label)}</td><td style="white-space:pre-wrap">${escape(waarde)}</td></tr>`,
      )
      .join('')}</table>`,
  });
  if (!aangekomen) return antwoord(502, { success: false, fout: 'Versturen mislukt.' });

  const alineas = [
    `Beste ${veld.naam},`,
    "Bedankt voor je aanmelding bij de Club van '78! Het bestuur heeft je aanmelding en je machtiging ontvangen.",
    'De contributie is € 78 per jaar en wordt eind november automatisch afgeschreven. Je machtiging loopt door tot je opzegt, en dat kan altijd.',
    `Je lidnummer krijg je van het bestuur${veld.soort === 'Bedrijf' ? ', samen met de factuur' : ''}.`,
    `Klopt er iets niet, of heb je je niet zelf aangemeld? Mail dan naar ${BESTUUR}.`,
    "Met vriendelijke groet,\nHet bestuur van de Club van '78",
  ];
  /* Mislukt alleen de bevestiging, dan is de aanmelding wel binnen. Een fout
     teruggeven zou ervoor zorgen dat iemand zich twee keer aanmeldt. */
  const bevestigd = await mail(RESEND_API_KEY, {
    from: MAIL_AFZENDER,
    to: [veld.emailadres],
    reply_to: BESTUUR,
    subject: "Je aanmelding bij de Club van '78",
    text: alineas.join('\n\n'),
    html: `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6">${alineas
      .map((alinea) => `<p>${escape(alinea).replace(/\n/g, '<br>')}</p>`)
      .join('')}</div>`,
  });

  return antwoord(200, { success: true, bevestigd });
}
