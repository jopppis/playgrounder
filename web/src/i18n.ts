// The UI's strings in Finnish and English. TypeScript checks that both have the same keys.
// A string that depends on a number or a date is a function.
//
// t() reads the language signal, so a component that shows a string renders again when the
// language changes.

import { signal } from '@preact/signals';

export type Lang = 'fi' | 'en';

/**
 * The language the browser prefers: the first of Finnish and English in its list, and English
 * for a browser that lists neither.
 */
export function browserLang(languages: readonly string[]): Lang {
  for (const tag of languages) {
    const primary = tag.toLowerCase().split('-')[0];
    if (primary === 'fi' || primary === 'en') return primary;
  }
  return 'en';
}

export function isLang(value: unknown): value is Lang {
  return value === 'fi' || value === 'en';
}

/** The UI language. The user's choice is saved as the `language` setting. */
export const lang = signal<Lang>(
  browserLang(typeof navigator === 'object' ? navigator.languages : []),
);

/** The locale for numbers, dates and lists. British English writes dates day first. */
const LOCALES: Record<Lang, string> = { fi: 'fi-FI', en: 'en-GB' };

const countFi = (n: number) => `${formatNumber(n)} ${n === 1 ? 'leikkipaikka' : 'leikkipaikkaa'}`;
const starsFi = (n: number) => (n === 1 ? '1 tähti' : `${n} tähteä`);
const countEn = (n: number) => `${formatNumber(n)} ${n === 1 ? 'playground' : 'playgrounds'}`;
const starsEn = (n: number) => (n === 1 ? '1 star' : `${n} stars`);
const visitsFi = (n: number) => (n === 1 ? '1 vierailu' : `${formatNumber(n)} vierailua`);
const visitsEn = (n: number) => (n === 1 ? '1 visit' : `${formatNumber(n)} visits`);

const fi = {
  loadFailed: 'Kartan tietoja ei saatu ladattua. Yritä myöhemmin uudelleen.',
  base: 'Taustakartta',
  'base.map': 'Kartta',
  'base.aerial': 'Ilmakuva',

  sidebar: 'Haku, suodattimet ja tilastot',
  // The chevron at the end of the search field, which collapses the panel to the field.
  collapse: 'Pienennä paneeli',
  back: 'Takaisin',
  stats: 'Tilastot',
  noStats: 'Tilastot kunnittain ja vuosittain näkyvät, kun olet merkinnyt käyntejä.',
  editsCount: (n: number) => (n === 1 ? '1 muutos' : `${formatNumber(n)} muutosta`),
  // The row that changes the language, in the other language.
  otherLanguage: 'In English',
  // The home page's shortcuts to the pages, and the button that lists the rest.
  pages: 'Sivut',
  menu: 'Valikko',
  // Read after Suodattimet while filters hide playgrounds. Its badge shows the number.
  filtersOn: (n: number) => `${formatNumber(n)} käytössä`,
  backupDue: 'varmuuskopio kannattaa tehdä',
  closeReminder: 'Sulje muistutus',
  search: 'Hae leikkipaikkaa',
  searchPlaceholder: 'Hae nimellä tai kunnalla',
  clearSearch: 'Tyhjennä haku',
  matches: (n: number) =>
    n === 0 ? 'Ei osumia' : n === 1 ? '1 osuma' : `${formatNumber(n)} osumaa`,
  firstMatches: (n: number) => `Näytetään ${n} ensimmäistä.`,
  municipalityMatch: (n: number) => `Kunta, ${countFi(n)}`,
  // The page that lists the playgrounds on the map, nearest to the map's centre first.
  nearestTitle: 'Lähimmät leikkipaikat',
  // The nearest list's shortcut on the home page, where the title is too long.
  nearestShort: 'Lähimmät',
  nearestText: 'Kartan keskikohtaa lähimmät ensin.',
  noneShown: 'Suodattimet piilottavat kaikki leikkipaikat.',
  // 21–40 / 6 400
  range: (first: number, last: number, total: number) =>
    `${formatNumber(first)}–${formatNumber(last)} / ${formatNumber(total)}`,
  previousPage: 'Edelliset',
  nextPage: 'Seuraavat',
  distance: formatDistance,
  visitedTitle: 'Vieraillut leikkipaikat',
  finland: 'Koko Suomi',
  fraction,
  // The progress on the home page: Vierailtu 7 / 304.
  visitedFraction: (visited: number, total: number) => `Vierailtu ${fraction(visited, total)}`,
  // Under the progress on the home page, while filters are on.
  onlyFiltered: 'Vain suodattimien mukaiset leikkipaikat.',
  // The statistics page's checkbox, while filters are on.
  countOnlyFiltered: 'Käytä suodattimia',
  // The legend of the map's symbols, a page of the sidebar.
  legendTitle: 'Karttamerkit',
  legendUnvisited: 'Vierailematon leikkipaikka',
  legendVisited: 'Vierailtu leikkipaikka',
  legendUnnamed: 'Nimetön leikkipaikka',
  legendNoneVisited: (n: number) => `${countFi(n)}, kaikki vierailemattomia`,
  legendSomeVisited: (n: number) => `${countFi(n)}, osa vierailtuja`,
  legendAllVisited: (n: number) => `${countFi(n)}, kaikki vierailtuja`,
  filters: 'Suodattimet',
  onMap: (shown: number, total: number) =>
    shown === total
      ? `Kartalla ${countFi(total)}`
      : `Kartalla ${formatNumber(shown)} / ${countFi(total)}`,
  clearFilters: 'Poista suodattimet',
  'filter.visits': 'Vierailut',
  'filter.all': 'Kaikki',
  'filter.unvisited': 'Vierailemattomat',
  'filter.visited': 'Vieraillut',
  'filter.atLeast': (n: number) => (n === 5 ? starsFi(5) : `Vähintään ${starsFi(n)}`),
  'filter.noRating': 'Ei arviota',
  'filter.has': 'Leikkipaikalla on',
  'filter.reviewed': 'Arvio toisella sivustolla',
  'filter.reviewed.all': 'Kaikki leikkipaikat',
  'filter.reviewed.any': 'Millä tahansa sivustolla',
  'filter.allMunicipalities': 'Kaikki kunnat',
  'filter.source': 'Lähde',
  'filter.allSources': 'Kaikki lähteet',
  'filter.source.osm': 'OpenStreetMap',
  'filter.source.municipality': 'Kunnan avoin data',
  'filter.source.manual': 'Käyttäjien lisäämät',
  'filter.unnamed': 'Nimettömät leikkipaikat',
  'filter.unnamed.all': 'Näytä aina',
  'filter.unnamed.default': 'Oletus',
  'filter.unnamed.none': 'Piilota aina',
  'filter.unnamed.hint':
    'Piilottaa OpenStreetMapin nimettömät leikkipaikat kunnista, joilla on omaa avointa dataa. Ne, joissa olet käynyt, näkyvät silti.',

  // The page about the app.
  aboutTitle: 'Tietoa Leikkipuistokartasta',
  aboutText:
    'Leikkipuistokartta auttaa perheitä löytämään uusia leikkipaikkoja. Voit etsiä uusia leikkipaikkoja, arvioida niitä ja pitää kirjaa käynneistäsi ilman maksuja, mainoksia tai seurantaa.',
  openSource: 'Leikkipuistokartta on avointa lähdekoodia MIT-lisenssillä.',
  sourceCode: 'Lähdekoodi GitHubissa',
  // Followed by the version, such as 2026.12.13, then its commit's hash.
  version: 'Versio',
  // In place of the version, in a build with changes that no release has yet. Followed by its
  // commit's hash.
  unreleasedVersion: 'Julkaisematon versio',
  // Followed by the address to send them to.
  contact: 'Lähetä palautetta ja ilmoita tietoturvaongelmista sähköpostilla:',
  // The credits and licences of the data and the libraries, a page the about page links to.
  licencesTitle: 'Lähteet ja lisenssit',
  'credit.playgrounds': 'Leikkipaikat',
  'credit.osm': '© OpenStreetMapin tekijät',
  'credit.helsinki':
    'Helsinki, Espoo, Vantaa ja Kauniainen: pääkaupunkiseudun palvelukartta, ylläpitäjä Helsingin kaupunginkanslia',
  'credit.tampere': 'Tampere: Tampereen kaupunki',
  'credit.turku': 'Turku ja Kaarina: Turun kaupunki',
  'credit.oulu': 'Oulu: Oulun kaupunki',
  'credit.reviews': 'Linkit arvioihin',
  'credit.reviewSites':
    'Pienten Helsinki, Sandis, Tampereen leikkipaikat ja Turun seudun leikkipaikat',
  'credit.boundaries': 'Kuntarajat',
  'credit.statFi': 'Tilastokeskus',
  'credit.baseMap': 'Taustakartta',
  'credit.protomaps': 'Protomaps, © OpenStreetMapin tekijät',
  'credit.font': 'Fontti: Noto Sans',
  'credit.mapIcons': 'Kuvakkeet: Protomaps',
  'credit.aerial': 'Ilmakuva',
  'credit.esri':
    'Esri, i-cubed, USDA, USGS, AEX, GeoEye, Getmapping, Aerogrid, IGN, IGP, UPR-EGP ja GIS User Community',
  libraries: 'Avoimen lähdekoodin kirjastot',
  // The privacy notice, a page the about page links to (src/sidebar/privacy.tsx).
  privacyTitle: 'Tietosuoja',
  'privacy.updated': 'Päivitetty 17.12.2026.',
  'privacy.controller': 'Rekisterinpitäjä',
  // Followed by the address.
  'privacy.controllerText':
    'Leikkipuistokarttaa ylläpitää yksityishenkilö Ville Joensuu. Tietosuojaa koskevat kysymykset sähköpostilla:',
  'privacy.browser': 'Omat tietosi pysyvät selaimessasi',
  'privacy.browserText':
    'Vierailusi, arviosi, muistiinpanosi, muutoksesi karttaan ja asetuksesi tallentuvat vain tähän selaimeen. Niitä ei lähetetä minnekään. Varmuuskopio on tiedosto, jonka tallennat ja säilytät itse. Voit poistaa tiedot Omat tiedot -sivulla tai tyhjentämällä sivuston tiedot selaimesta.',
  'privacy.location': 'Sijaintisi',
  'privacy.locationText':
    'Jos sallit sen, sovellus näyttää sijaintisi kartalla. Sovellus ei lähetä sijaintiasi minnekään. Ilmakuvassa Esri kuitenkin näkee, minkä alueen kuvia katsot, ja kun kartta näyttää sijaintisi, se on alue sinun ympärilläsi.',
  'privacy.logs': 'Palvelimen lokit',
  'privacy.logsText':
    'Sivuston palvelee bunny.net (BunnyWay d.o.o., Slovenia). Kuten mikä tahansa verkkosivusto, palvelin saa IP-osoitteesi, kun selaimesi lataa sivuston. bunny.net kirjaa jokaisesta pyynnöstä lokiin pyydetyn osoitteen, ajan, selaimen, viittaavan sivun, maan ja IP-osoitteen, josta on poistettu viimeinen osa. Lokit säilytetään 3 päivää, ja niillä etsitään virheitä ja seurataan sivuston käytön määrää.',
  'privacy.logsBasis':
    'Käsittelyn peruste on oikeutettu etu pitää sivusto toiminnassa (tietosuoja-asetuksen 6 artiklan 1 kohdan f alakohta). bunny.net käsittelee tietoja ylläpitäjän puolesta tietojenkäsittelysopimuksensa mukaisesti. Sivusto palvellaan vain bunny.netin Euroopassa olevilta palvelimilta.',
  'privacy.bunnyPolicy': 'bunny.netin tietosuojaseloste',
  'privacy.tracking': 'Ei evästeitä eikä seurantaa',
  'privacy.trackingText':
    'Sivusto ei käytä evästeitä, analytiikkaa, mainoksia eikä seurantaa. Selain tallentaa sovelluksen tiedostot, jotta se toimii ilman verkkoyhteyttä.',
  'privacy.others': 'Muut palvelut',
  'privacy.esriText':
    'Ilmakuvat ladataan suoraan Esriltä Yhdysvalloista, joten Esri saa IP-osoitteesi ja tiedon katsomastasi alueesta, kun avaat taustakartan valikon tai valitset ilmakuvan.',
  'privacy.esriPolicy': 'Esrin tietosuojaseloste',
  'privacy.othersText':
    'Linkit karttasovelluksiin, arvioihin ja GitHubiin avaavat muita palveluita, joiden omat tietosuojakäytännöt koskevat niitä. Karttaan ehdottamasi muutos on julkinen GitHub-issue GitHub-tililläsi. Jos lähetät sähköpostia, viestiä säilytetään niin kauan kuin sen käsittely vaatii.',
  'privacy.rights': 'Oikeutesi',
  'privacy.rightsText':
    'Sinulla on oikeus saada pääsy tietoihisi, oikaista ja poistaa ne, rajoittaa niiden käsittelyä tai vastustaa sitä sekä tehdä valitus tietosuojavaltuutetun toimistolle. Selaimesi tiedot ovat omissa käsissäsi. Lokeista ei näe, kuka olet, joten yleensä niistä ei voi löytää juuri sinun pyyntöjäsi.',
  'privacy.ombudsman': 'Tietosuojavaltuutetun toimisto',
  municipality: 'Kunta',
  byMunicipality: 'Kunnittain',
  byYear: 'Vuosittain',
  year: 'Vuosi',
  visits: 'Käyntejä',
  newPlaygrounds: 'Uusia leikkipaikkoja',

  details: 'Leikkipaikan tiedot',
  close: 'Sulje',
  loading: 'Ladataan…',
  unnamed: 'Nimetön leikkipaikka',
  notFound: 'Leikkipaikkaa ei löydy',
  notFoundText: 'Sitä ei ole kartalla. Se on ehkä poistettu.',
  'supervised.yes': 'Ohjattua toimintaa',
  'supervised.no': 'Ei ohjattua toimintaa',
  'source.osm': 'Lähde: OpenStreetMap',
  'source.municipality': 'Lähde: kunnan avoin data',
  'source.manual': 'Lähde: käyttäjän lisäämä',
  // Above the links to reviews of the playground on other sites, each named after its site.
  reviews: 'Arviot muilla sivustoilla',

  visited: 'Vierailtu',
  // Opens a visited playground's days, note, source and edit mode.
  allDetails: 'Kaikki tiedot',
  markVisited: 'Merkitse käydyksi',
  rating: 'Oma arvio',
  stars: starsFi,
  removeRating: 'Poista arvio',
  visitDates: 'Käyntipäivät',
  removeDate: (day: string) => `Poista ${formatDate(day)}`,
  visitDate: 'Käyntipäivä',
  addVisit: 'Lisää käynti',
  note: 'Muistiinpano',
  removeVisitTitle: 'Poistetaanko vierailu?',
  // Tämä poistaa 3 käyntipäivää, arviosi ja muistiinpanosi.
  removeVisitText: (dates: string[], rating: boolean, note: boolean) =>
    `Tämä poistaa ${formatList([
      dates.length === 1
        ? `käyntipäivän ${formatDate(dates[0] ?? '')}`
        : `${dates.length} käyntipäivää`,
      ...(rating ? ['arviosi'] : []),
      ...(note ? ['muistiinpanosi'] : []),
    ])}.`,
  remove: 'Poista',
  cancel: 'Peruuta',
  storageFailed: 'Muutoksia ei voitu tallentaa. Ne katoavat, kun suljet sivun.',
  chooseMapApp: 'Valitse karttasovellus',
  'showIn.apple': 'Näytä Apple Kartoissa',
  'showIn.google': 'Näytä Google Mapsissa',
  'showIn.geo': 'Näytä karttasovelluksessa',
  'showIn.osm': 'Näytä OpenStreetMapissa',
  'mapApp.apple': 'Apple Kartat',
  'mapApp.google': 'Google Maps',
  'mapApp.geo': 'Puhelimen karttasovellus',
  'mapApp.osm': 'OpenStreetMap',

  editMode: 'Muokkaustila',
  edit: 'Muokkaa tietoja',
  move: 'Muuta sijaintia',
  addedHere: 'Lisäsit tämän leikkipaikan. Se näkyy vain tässä selaimessa.',
  changedHere: 'Olet muuttanut tätä leikkipaikkaa. Muutokset näkyvät vain tässä selaimessa.',
  discardChanges: 'Hylkää muutokset',
  discardTitle: 'Hylätäänkö muutokset?',
  discardText: 'Leikkipaikka palaa sellaiseksi kuin se on kartalla kaikille.',
  discardAddText: 'Lisäämäsi leikkipaikka poistuu kartalta.',
  formDiscardText: 'Lomake sulkeutuu, eikä sen muutoksia tallenneta.',
  discard: 'Hylkää',
  name: 'Nimi',
  nameHint: 'Jätä tyhjäksi, jos leikkipaikalla ei ole nimeä.',
  supervisedTitle: 'Ohjattua toimintaa',
  yes: 'Kyllä',
  no: 'Ei',
  unknown: 'Ei tiedossa',
  save: 'Tallenna',
  deletePlayground: 'Poista leikkipaikka',
  deleteTitle: 'Poistetaanko leikkipaikka?',
  deleteText:
    'Poista leikkipaikka vain, jos sitä ei enää ole. Se poistuu kartalta tässä selaimessa.',
  placeHint: 'Vedä tai napauta karttaa niin, että merkki on leikkipaikan kohdalla.',
  zoomIn: 'Lähennä karttaa, jotta sijainti on tarkka.',
  saveLocation: 'Tallenna sijainti',
  addTitle: 'Uusi leikkipaikka',
  add: 'Lisää',
  editsTitle: 'Muutoksesi karttaan',
  editsText: 'Muutoksesi näkyvät vain tässä selaimessa.',
  addPlayground: 'Lisää leikkipaikka',
  sendChanges:
    'Jotta muutokset päivittyvät kartalle kaikille, vie ne tiedostoon ja liitä tiedosto uuteen ilmoitukseen (issue) Leikkipuistokartan GitHub-sivulla. Siihen tarvitset GitHub-tunnuksen.',
  exportChanges: 'Vie muutokset',
  newIssue: 'Tee ilmoitus GitHubissa',
  // The new issue's title.
  issueTitle: 'Muutoksia leikkipaikkoihin',
  'change.add': 'Lisätty',
  'change.delete': 'Poistettu',
  // Muutettu: sijainti ja nimi
  'change.update': (fields: string[]) => `Muutettu: ${formatList(fields)}`,
  'field.geometry': 'sijainti',
  'field.name': 'nimi',
  'field.supervised': 'ohjattu toiminta',
  'field.reviews': 'linkit arvioihin',
  // The edit form's links to reviews on other sites, below t('reviews').
  reviewUrl: 'Arvion osoite',
  reviewUrlHint:
    'Arvion osoite Pienten Helsingissä, Sandiksessa, Tampereen leikkipaikoissa tai Turun seudun leikkipaikoissa.',
  reviewUrlInvalid:
    'Osoite ei ole arvio näillä sivustoilla: Pienten Helsinki, Sandis, Tampereen leikkipaikat tai Turun seudun leikkipaikat.',
  addReview: 'Lisää linkki',
  removeReview: (site: string) => `Poista linkki: ${site}`,
  discardEdit: (name: string) => `Hylkää muutos: ${name}`,

  myData: 'Omat tiedot',
  backupTitle: 'Varmuuskopio',
  deleteSection: 'Tietojen poistaminen',
  deleteSectionText:
    'Tuonti yhdistää varmuuskopion tämän selaimen tietoihin. Jos haluat tähän selaimeen vain varmuuskopion tiedot, poista ensin nykyiset.',
  savedHere:
    'Vierailusi, arviosi, muistiinpanosi ja muutoksesi karttaan ovat tallessa vain tässä selaimessa. Varmuuskopiolla voit siirtää ne toiseen selaimeen tai palauttaa ne, jos selaimen tiedot poistetaan.',
  // Viimeisin varmuuskopio tehtiin eilen.
  lastBackup: (days: number) => `Viimeisin varmuuskopio tehtiin ${daysAgo(days)}.`,
  noBackup: 'Et ole vielä tehnyt varmuuskopiota.',
  unsaved: (n: number) =>
    n === 1
      ? '1 muutos ei ole varmuuskopiossa.'
      : `${formatNumber(n)} muutosta ei ole varmuuskopiossa.`,
  exportBackup: 'Vie varmuuskopio',
  importBackup: 'Tuo varmuuskopio',
  importTitle: 'Tuodaanko varmuuskopio?',
  backupMade: (day: string, n: number) =>
    `Varmuuskopio on tehty ${formatDate(day)}, ja siinä on ${visitsFi(n)}.`,
  importAdded: (n: number) => (n === 1 ? '1 uusi vierailu' : `${formatNumber(n)} uutta vierailua`),
  importUpdated: (n: number) => `${visitsFi(n)} päivittyy`,
  importRemoved: (n: number) => `${visitsFi(n)} poistuu`,
  importEdits: (n: number) =>
    n === 1 ? '1 muutos leikkipaikkaan' : `${formatNumber(n)} muutosta leikkipaikkoihin`,
  importKept: (n: number) =>
    n === 1
      ? '1 vierailu on tässä selaimessa uudempi, ja se säilyy.'
      : `${formatNumber(n)} vierailua on tässä selaimessa uudempia, ja ne säilyvät.`,
  importStayRemoved: (n: number) =>
    n === 1
      ? '1 vierailu on poistettu tässä selaimessa myöhemmin, ja se pysyy poistettuna.'
      : `${formatNumber(n)} vierailua on poistettu tässä selaimessa myöhemmin, ja ne pysyvät poistettuina.`,
  importNothing: 'Tuonti ei muuta tämän selaimen tietoja.',
  import: 'Tuo',
  export: 'Vie',
  imported: 'Varmuuskopio tuotiin.',
  importInvalid: 'Tiedosto ei ole Leikkipuistokartan varmuuskopio, tai se on vioittunut.',
  importNewer:
    'Varmuuskopio on tehty Leikkipuistokartan uudemmalla versiolla. Lataa sivu uudelleen ja tuo se sitten.',
  clearData: 'Poista tiedot',
  clearTitle: 'Poistetaanko tiedot?',
  clearText:
    'Tämä poistaa tästä selaimesta kaikki vierailusi, arviosi, muistiinpanosi ja muutoksesi karttaan.',
  dataCleared: 'Tiedot poistettiin.',
  // On an iPhone or iPad, until the user adds the app to the Home Screen.
  installHint:
    'Selain voi poistaa tietosi, jos et käytä Leikkipuistokarttaa viikkoon. Kun lisäät sen Koti-valikkoon, tiedot säilyvät.',
  installHow: 'Valitse selaimen Jaa-valikosta Lisää Koti-valikkoon.',
  installMove:
    'Koti-valikosta avattu Leikkipuistokartta ei näe tämän selaimen tietoja. Siirrä ne varmuuskopiolla: vie se täällä ja tuo se siellä.',
  hide: 'Piilota',
};

type Strings = typeof fi;

const en: Strings = {
  loadFailed: 'The map data could not be loaded. Try again later.',
  base: 'Base map',
  'base.map': 'Map',
  'base.aerial': 'Aerial',

  sidebar: 'Search, filters and statistics',
  collapse: 'Collapse panel',
  back: 'Back',
  stats: 'Statistics',
  noStats: 'Statistics by municipality and by year show once you have recorded visits.',
  editsCount: (n) => (n === 1 ? '1 change' : `${formatNumber(n)} changes`),
  otherLanguage: 'Suomeksi',
  pages: 'Pages',
  menu: 'Menu',
  filtersOn: (n) => `${formatNumber(n)} on`,
  backupDue: 'time to make a backup',
  closeReminder: 'Close reminder',
  search: 'Search for a playground',
  searchPlaceholder: 'Search by name or municipality',
  clearSearch: 'Clear search',
  matches: (n) => (n === 0 ? 'No matches' : n === 1 ? '1 match' : `${formatNumber(n)} matches`),
  firstMatches: (n) => `Showing the first ${n}.`,
  municipalityMatch: (n) => `Municipality, ${countEn(n)}`,
  nearestTitle: 'Nearest playgrounds',
  nearestShort: 'Nearest',
  nearestText: 'Nearest to the map’s centre first.',
  noneShown: 'The filters hide all playgrounds.',
  range: (first, last, total) =>
    `${formatNumber(first)}–${formatNumber(last)} of ${formatNumber(total)}`,
  previousPage: 'Previous',
  nextPage: 'Next',
  distance: formatDistance,
  visitedTitle: 'Visited playgrounds',
  finland: 'All of Finland',
  fraction,
  visitedFraction: (visited, total) => `Visited ${fraction(visited, total)}`,
  onlyFiltered: 'Only playgrounds that pass the filters.',
  countOnlyFiltered: 'Use the filters',
  legendTitle: 'Map symbols',
  legendUnvisited: 'Unvisited playground',
  legendVisited: 'Visited playground',
  legendUnnamed: 'Unnamed playground',
  legendNoneVisited: (n) => `${countEn(n)}, all unvisited`,
  legendSomeVisited: (n) => `${countEn(n)}, some visited`,
  legendAllVisited: (n) => `${countEn(n)}, all visited`,
  filters: 'Filters',
  onMap: (shown, total) =>
    shown === total
      ? `${countEn(total)} on the map`
      : `${formatNumber(shown)} of ${countEn(total)} on the map`,
  clearFilters: 'Clear filters',
  'filter.visits': 'Visits',
  'filter.all': 'All',
  'filter.unvisited': 'Not visited',
  'filter.visited': 'Visited',
  'filter.atLeast': (n) => (n === 5 ? starsEn(5) : `At least ${starsEn(n)}`),
  'filter.noRating': 'No rating',
  'filter.has': 'The playground has',
  'filter.reviewed': 'A review on another site',
  'filter.reviewed.all': 'All playgrounds',
  'filter.reviewed.any': 'On any site',
  'filter.allMunicipalities': 'All municipalities',
  'filter.source': 'Source',
  'filter.allSources': 'All sources',
  'filter.source.osm': 'OpenStreetMap',
  'filter.source.municipality': 'Municipal open data',
  'filter.source.manual': 'Added by users',
  'filter.unnamed': 'Unnamed playgrounds',
  'filter.unnamed.all': 'Always show',
  'filter.unnamed.default': 'Default',
  'filter.unnamed.none': 'Always hide',
  'filter.unnamed.hint':
    'Hides unnamed OpenStreetMap playgrounds in municipalities with their own open data. Those you have visited still show.',

  aboutTitle: 'About Leikkipuistokartta',
  aboutText:
    'Leikkipuistokartta helps families find new playgrounds. You can find new playgrounds, rate them and keep track of your visits, with no fees, ads or tracking.',
  openSource: 'Leikkipuistokartta is open source, under the MIT licence.',
  sourceCode: 'Source code on GitHub',
  version: 'Version',
  unreleasedVersion: 'Unreleased version',
  contact: 'Send feedback and report security issues by email:',
  licencesTitle: 'Sources and licences',
  'credit.playgrounds': 'Playgrounds',
  'credit.osm': '© OpenStreetMap contributors',
  'credit.helsinki':
    'Helsinki, Espoo, Vantaa and Kauniainen: Helsinki region service map, maintained by the City of Helsinki Executive Office',
  'credit.tampere': 'Tampere: City of Tampere',
  'credit.turku': 'Turku and Kaarina: City of Turku',
  'credit.oulu': 'Oulu: City of Oulu',
  'credit.reviews': 'Links to reviews',
  'credit.reviewSites':
    'Pienten Helsinki, Sandis, Tampereen leikkipaikat and Turun seudun leikkipaikat',
  'credit.boundaries': 'Municipal boundaries',
  'credit.statFi': 'Statistics Finland',
  'credit.baseMap': 'Base map',
  'credit.protomaps': 'Protomaps, © OpenStreetMap contributors',
  'credit.font': 'Font: Noto Sans',
  'credit.mapIcons': 'Icons: Protomaps',
  'credit.aerial': 'Aerial imagery',
  'credit.esri':
    'Esri, i-cubed, USDA, USGS, AEX, GeoEye, Getmapping, Aerogrid, IGN, IGP, UPR-EGP and the GIS User Community',
  libraries: 'Open source libraries',
  privacyTitle: 'Privacy',
  'privacy.updated': 'Updated 17 December 2026.',
  'privacy.controller': 'Controller',
  'privacy.controllerText':
    'Leikkipuistokartta is run by Ville Joensuu, a private person. Send questions about privacy by email:',
  'privacy.browser': 'Your data stays in your browser',
  'privacy.browserText':
    'Your visits, ratings, notes, changes to the map and settings are saved only in this browser. They are not sent anywhere. A backup is a file that you save and keep yourself. You can delete the data on Your data, or by clearing the site’s data in your browser.',
  'privacy.location': 'Your location',
  'privacy.locationText':
    'If you allow it, the app shows your location on the map. The app doesn’t send your location anywhere. In the aerial view, though, Esri sees which area’s images you view, and when the map shows your location, that is the area around you.',
  'privacy.logs': 'Server logs',
  'privacy.logsText':
    'The site is served by bunny.net (BunnyWay d.o.o., Slovenia). As with any website, the server receives your IP address when your browser loads the site. bunny.net logs each request: the address requested, the time, the browser, the referring page, the country and the IP address with its last part removed. The logs are kept for 3 days, and are used to find errors and to follow how much the site is used.',
  'privacy.logsBasis':
    'The legal basis is the legitimate interest in keeping the site working (GDPR Article 6(1)(f)). bunny.net processes the data on the controller’s behalf, under its data processing agreement. The site is served only from bunny.net’s servers in Europe.',
  'privacy.bunnyPolicy': 'bunny.net’s privacy policy',
  'privacy.tracking': 'No cookies or tracking',
  'privacy.trackingText':
    'The site uses no cookies, analytics, ads or tracking. The browser stores the app’s files so that it works offline.',
  'privacy.others': 'Other services',
  'privacy.esriText':
    'Aerial images load directly from Esri, in the United States, so Esri receives your IP address and the area you view when you open the base map menu or choose the aerial view.',
  'privacy.esriPolicy': 'Esri’s privacy statement',
  'privacy.othersText':
    'Links to map apps, reviews and GitHub open other services, whose own privacy policies apply. A change to the map that you suggest is a public GitHub issue, under your GitHub account. If you send an email, it is kept as long as needed to deal with it.',
  'privacy.rights': 'Your rights',
  'privacy.rightsText':
    'You have the right to access, correct and delete your data, to restrict or object to its processing, and to complain to the Data Protection Ombudsman. The data in your browser is in your own hands. The logs don’t show who you are, so your requests usually can’t be found in them.',
  'privacy.ombudsman': 'Office of the Data Protection Ombudsman',
  municipality: 'Municipality',
  byMunicipality: 'By municipality',
  byYear: 'By year',
  year: 'Year',
  visits: 'Visits',
  newPlaygrounds: 'New playgrounds',

  details: 'Playground details',
  close: 'Close',
  loading: 'Loading…',
  unnamed: 'Unnamed playground',
  notFound: 'Playground not found',
  notFoundText: 'It is not on the map. It may have been removed.',
  'supervised.yes': 'Supervised activities',
  'supervised.no': 'No supervised activities',
  'source.osm': 'Source: OpenStreetMap',
  'source.municipality': 'Source: municipal open data',
  'source.manual': 'Source: added by a user',
  reviews: 'Reviews on other sites',

  visited: 'Visited',
  allDetails: 'All details',
  markVisited: 'Mark as visited',
  rating: 'Your rating',
  stars: starsEn,
  removeRating: 'Remove rating',
  visitDates: 'Visit dates',
  removeDate: (day) => `Remove ${formatDate(day)}`,
  visitDate: 'Visit date',
  addVisit: 'Add visit',
  note: 'Note',
  removeVisitTitle: 'Remove the visit?',
  removeVisitText: (dates, rating, note) =>
    `This removes ${formatList([
      dates.length === 1
        ? `the visit date ${formatDate(dates[0] ?? '')}`
        : `${dates.length} visit dates`,
      ...(rating ? ['your rating'] : []),
      ...(note ? ['your note'] : []),
    ])}.`,
  remove: 'Remove',
  cancel: 'Cancel',
  storageFailed: 'Your changes could not be saved. They will be lost when you close the page.',
  chooseMapApp: 'Choose map app',
  'showIn.apple': 'Show in Apple Maps',
  'showIn.google': 'Show in Google Maps',
  'showIn.geo': 'Show in map app',
  'showIn.osm': 'Show in OpenStreetMap',
  'mapApp.apple': 'Apple Maps',
  'mapApp.google': 'Google Maps',
  'mapApp.geo': 'Phone’s map app',
  'mapApp.osm': 'OpenStreetMap',

  editMode: 'Edit mode',
  edit: 'Edit details',
  move: 'Change location',
  addedHere: 'You added this playground. It shows only in this browser.',
  changedHere: 'You have changed this playground. Your changes show only in this browser.',
  discardChanges: 'Discard changes',
  discardTitle: 'Discard the changes?',
  discardText: 'The playground goes back to how it is on the map for everyone.',
  discardAddText: 'The playground you added is removed from the map.',
  formDiscardText: "The form closes, and its changes aren't saved.",
  discard: 'Discard',
  name: 'Name',
  nameHint: 'Leave it empty if the playground has no name.',
  supervisedTitle: 'Supervised activities',
  yes: 'Yes',
  no: 'No',
  unknown: 'Unknown',
  save: 'Save',
  deletePlayground: 'Delete playground',
  deleteTitle: 'Delete the playground?',
  deleteText:
    'Delete a playground only if it no longer exists. It is removed from the map in this browser.',
  placeHint: 'Drag or tap the map to put the pin on the playground.',
  zoomIn: 'Zoom in so that the location is exact.',
  saveLocation: 'Save location',
  addTitle: 'New playground',
  add: 'Add',
  editsTitle: 'Your changes to the map',
  editsText: 'Your changes show only in this browser.',
  addPlayground: 'Add playground',
  sendChanges:
    'To update the map for everyone, export your changes to a file and attach the file to a new issue on Leikkipuistokartta’s GitHub page. You need a GitHub account for that.',
  exportChanges: 'Export changes',
  newIssue: 'Open an issue on GitHub',
  issueTitle: 'Changes to playgrounds',
  'change.add': 'Added',
  'change.delete': 'Deleted',
  'change.update': (fields) => `Changed: ${formatList(fields)}`,
  'field.geometry': 'location',
  'field.name': 'name',
  'field.supervised': 'supervised activities',
  'field.reviews': 'links to reviews',
  reviewUrl: 'Review address',
  reviewUrlHint:
    'The review’s address on Pienten Helsinki, Sandis, Tampereen leikkipaikat or Turun seudun leikkipaikat.',
  reviewUrlInvalid:
    'That address isn’t on Pienten Helsinki, Sandis, Tampereen leikkipaikat or Turun seudun leikkipaikat.',
  addReview: 'Add link',
  removeReview: (site) => `Remove the link: ${site}`,
  discardEdit: (name) => `Discard change: ${name}`,

  myData: 'Your data',
  backupTitle: 'Backup',
  deleteSection: 'Deleting your data',
  deleteSectionText:
    'Importing merges a backup with this browser’s data. To have only the backup’s data in this browser, delete the current data first.',
  savedHere:
    'Your visits, ratings, notes and changes to the map are saved in this browser only. With a backup you can move them to another browser, or get them back if the browser’s data is deleted.',
  lastBackup: (days) => `Your last backup was ${daysAgo(days)}.`,
  noBackup: 'You haven’t made a backup yet.',
  unsaved: (n) =>
    n === 1 ? '1 change is not in a backup.' : `${formatNumber(n)} changes are not in a backup.`,
  exportBackup: 'Export backup',
  importBackup: 'Import backup',
  importTitle: 'Import the backup?',
  backupMade: (day, n) => `The backup was made on ${formatDate(day)} and has ${visitsEn(n)}.`,
  importAdded: (n) => (n === 1 ? '1 new visit' : `${formatNumber(n)} new visits`),
  importUpdated: (n) => `${visitsEn(n)} ${n === 1 ? 'is' : 'are'} updated`,
  importRemoved: (n) => `${visitsEn(n)} ${n === 1 ? 'is' : 'are'} removed`,
  importEdits: (n) =>
    n === 1 ? '1 change to a playground' : `${formatNumber(n)} changes to playgrounds`,
  importKept: (n) =>
    n === 1
      ? '1 visit is newer in this browser and is kept.'
      : `${formatNumber(n)} visits are newer in this browser and are kept.`,
  importStayRemoved: (n) =>
    n === 1
      ? '1 visit was removed later in this browser and stays removed.'
      : `${formatNumber(n)} visits were removed later in this browser and stay removed.`,
  importNothing: 'Importing changes nothing in this browser.',
  import: 'Import',
  export: 'Export',
  imported: 'The backup was imported.',
  importInvalid: 'The file is not a Leikkipuistokartta backup, or it is damaged.',
  importNewer:
    'The backup was made with a newer version of Leikkipuistokartta. Reload the page, then import it.',
  clearData: 'Delete data',
  clearTitle: 'Delete your data?',
  clearText:
    'This deletes all your visits, ratings, notes and changes to the map from this browser.',
  dataCleared: 'Your data was deleted.',
  installHint:
    'Your browser may delete your data if you don’t use Leikkipuistokartta for a week. Add it to your Home Screen to keep your data.',
  installHow: 'In the browser’s Share menu, choose Add to Home Screen.',
  installMove:
    'Opened from the Home Screen, Leikkipuistokartta doesn’t see this browser’s data. Move it with a backup: export it here and import it there.',
  hide: 'Hide',
};

// MapLibre's own controls. It falls back to its English strings for keys left out.
const maplibreFi: Record<string, string> = {
  'AttributionControl.ToggleAttribution': 'Näytä tai piilota lähteet',
  'GeolocateControl.FindMyLocation': 'Näytä sijaintini',
  'GeolocateControl.LocationNotAvailable': 'Sijainti ei ole saatavilla',
  'Map.Title': 'Kartta',
  'NavigationControl.ZoomIn': 'Lähennä',
  'NavigationControl.ZoomOut': 'Loitonna',
};

const STRINGS: Record<Lang, Strings> = { fi, en };
const MAPLIBRE: Record<Lang, Record<string, string>> = { fi: maplibreFi, en: {} };

export function t<K extends keyof Strings>(key: K): Strings[K] {
  return STRINGS[lang.value][key];
}

/**
 * The sites with reviews of playgrounds (tools/src/pgtools/schema.py, REVIEW_SITES), by their
 * names in the data. Their names are the same in both languages.
 */
const SITE_NAMES: Record<string, string> = {
  pientenhelsinki: 'Pienten Helsinki',
  pientensuomi: 'Pienten Suomi',
  sandis: 'Sandis',
  tampereenleikkipaikat: 'Tampereen leikkipaikat',
  turunseudunleikkipaikat: 'Turun seudun leikkipaikat',
};

/** A review site's name, or for a site this version doesn't know, the link's host. */
export function siteName(site: string, url: string): string {
  if (Object.hasOwn(SITE_NAMES, site)) return SITE_NAMES[site] as string;
  try {
    return new URL(url).host;
  } catch {
    return site;
  }
}

/** The `locale` option for MapLibre. */
export function maplibreLocale(): Record<string, string> {
  return MAPLIBRE[lang.value];
}

/** A day as YYYY-MM-DD, written as 3.6.2026 in Finnish and 3 Jun 2026 in English. */
export function formatDate(day: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString(LOCALES[lang.value], {
    dateStyle: 'medium',
    timeZone: 'UTC',
  });
}

/** 0 as today, 1 as yesterday and 41 as 41 days ago. */
function daysAgo(days: number): string {
  return new Intl.RelativeTimeFormat(LOCALES[lang.value], { numeric: 'auto' }).format(-days, 'day');
}

export function formatNumber(n: number): string {
  return n.toLocaleString(LOCALES[lang.value]);
}

/** 350 m below 1 km, to the nearest 10 m, then 1,0 km, and 15 km from 10 km. */
function formatDistance(km: number): string {
  const metres = Math.round(km * 100) * 10;
  const [value, unit, digits] =
    metres < 1000 ? [metres, 'meter', 0] : [km, 'kilometer', km < 10 ? 1 : 0];
  return new Intl.NumberFormat(LOCALES[lang.value], {
    style: 'unit',
    unit,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

/** 23 / 6 688 */
function fraction(part: number, whole: number): string {
  return `${formatNumber(part)} / ${formatNumber(whole)}`;
}

function formatList(items: string[]): string {
  return new Intl.ListFormat(LOCALES[lang.value], { type: 'conjunction' }).format(items);
}
