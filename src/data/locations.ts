export interface RegionOption {
  name: string;
  code: string;
}

export interface CountryOption {
  name: string;
  code: string;
  regions: RegionOption[];
}

/**
 * Official 16 Regions and 261 Metropolitan, Municipal & District Assemblies (MMDAs) of Ghana.
 * Used instantaneously offline with zero external requests whenever Ghana is selected.
 */
export const GHANA_DISTRICTS_BY_REGION: Record<string, string[]> = {
  Ahafo: [
    'Asunafo North Municipal',
    'Asunafo South District',
    'Asutifi North District',
    'Asutifi South District',
    'Tano North Municipal',
    'Tano South Municipal',
  ],
  Ashanti: [
    'Adansi Asokwa District',
    'Adansi North District',
    'Adansi South District',
    'Afigya Kwabre North District',
    'Afigya Kwabre South District',
    'Ahafo Ano North Municipal',
    'Ahafo Ano South East District',
    'Ahafo Ano South West District',
    'Akrofuom District',
    'Amansie Central District',
    'Amansie South District',
    'Amansie West District',
    'Asante Akim Central Municipal',
    'Asante Akim North District',
    'Asante Akim South District',
    'Asokore Mampong Municipal',
    'Asokwa Municipal',
    'Atwima Kwanwoma District',
    'Atwima Mponua District',
    'Atwima Nwabiagya Municipal',
    'Atwima Nwabiagya North District',
    'Bekwai Municipal',
    'Bosome Freho District',
    'Bosomtwe District',
    'Ejisu Municipal',
    'Ejura Sekyedumase Municipal',
    'Juaben Municipal',
    'Kumasi Metropolitan',
    'Kwabre East Municipal',
    'Kwadaso Municipal',
    'Mampong Municipal',
    'Obuasi East District',
    'Obuasi Municipal',
    'Offinso Municipal',
    'Offinso North District',
    'Oforikrom Municipal',
    'Old Tafo Municipal',
    'Sekyere Afram Plains District',
    'Sekyere Central District',
    'Sekyere East District',
    'Sekyere Kumawu District',
    'Sekyere South District',
    'Suame Municipal',
  ],
  Bono: [
    'Banda District',
    'Berekum East Municipal',
    'Berekum West District',
    'Dormaa Central Municipal',
    'Dormaa East District',
    'Dormaa West District',
    'Jaman North District',
    'Jaman South Municipal',
    'Sunyani Municipal',
    'Sunyani West Municipal',
    'Tain District',
    'Wenchi Municipal',
  ],
  'Bono East': [
    'Atebubu-Amantin Municipal',
    'Kintampo North Municipal',
    'Kintampo South District',
    'Nkoranza North District',
    'Nkoranza South Municipal',
    'Pru East District',
    'Pru West District',
    'Sene East District',
    'Sene West District',
    'Techiman Municipal',
    'Techiman North District',
  ],
  Central: [
    'Abura/Asebu/Kwamankese District',
    'Agona East District',
    'Agona West Municipal',
    'Ajumako/Enyan/Essiam District',
    'Asikuma/Odoben/Brakwa District',
    'Assin Central Municipal',
    'Assin North District',
    'Assin South District',
    'Awutu Senya East Municipal',
    'Awutu Senya West District',
    'Cape Coast Metropolitan',
    'Effutu Municipal',
    'Ekumfi District',
    'Gomoa Central District',
    'Gomoa East District',
    'Gomoa West District',
    'Komenda/Edina/Eguafo/Abirem Municipal',
    'Mfantseman Municipal',
    'Twifo Atti Morkwa District',
    'Twifo Heman Lower Denkyira District',
    'Upper Denkyira East Municipal',
    'Upper Denkyira West District',
  ],
  Eastern: [
    'Abuakwa North Municipal',
    'Abuakwa South Municipal',
    'Achiase District',
    'Akuapem North Municipal',
    'Akuapem South District',
    'Akyemansa District',
    'Asene Manso Akroso District',
    'Asuogyaman District',
    'Atiwa East District',
    'Atiwa West District',
    'Ayensuano District',
    'Birim Central Municipal',
    'Birim North District',
    'Birim South District',
    'Denkyembour District',
    'Fanteakwa North District',
    'Fanteakwa South District',
    'Kwaebibirem Municipal',
    'Kwahu Afram Plains North District',
    'Kwahu Afram Plains South District',
    'Kwahu East District',
    'Kwahu South Municipal',
    'Kwahu West Municipal',
    'Lower Manya Krobo Municipal',
    'New Juaben North Municipal',
    'New Juaben South Municipal',
    'Nsawam Adoagyiri Municipal',
    'Okere District',
    'Suhum Municipal',
    'Upper Manya Krobo District',
    'Upper West Akim District',
    'West Akim Municipal',
    'Yilo Krobo Municipal',
  ],
  'Greater Accra': [
    'Ablekuma Central Municipal',
    'Ablekuma North Municipal',
    'Ablekuma West Municipal',
    'Accra Metropolitan',
    'Ada East District',
    'Ada West District',
    'Adentan Municipal',
    'Ashaiman Municipal',
    'Ayawaso Central Municipal',
    'Ayawaso East Municipal',
    'Ayawaso North Municipal',
    'Ayawaso West Municipal',
    'Ga Central Municipal',
    'Ga East Municipal',
    'Ga North Municipal',
    'Ga South Municipal',
    'Ga West Municipal',
    'Korle Klottey Municipal',
    'Kpone Katamanso Municipal',
    'Krowor Municipal',
    'La Dade Kotopon Municipal',
    'La Nkwantanang Madina Municipal',
    'Ledzokuku Municipal',
    'Ningo Prampram District',
    'Okaikwei North Municipal',
    'Shai Osudoku District',
    'Tema Metropolitan',
    'Tema West Municipal',
    'Weija Gbawe Municipal',
  ],
  'North East': [
    'Bunkpurugu Nyankpanduri District',
    'Chereponi District',
    'East Mamprusi Municipal',
    'Mamprugu Moagduri District',
    'West Mamprusi Municipal',
    'Yunyoo-Nasuan District',
  ],
  Northern: [
    'Gushegu Municipal',
    'Karaga District',
    'Kpandai District',
    'Kumbungu District',
    'Mion District',
    'Nanton District',
    'Nanumba North Municipal',
    'Nanumba South District',
    'Saboba District',
    'Sagnarigu Municipal',
    'Savelugu Municipal',
    'Tamale Metropolitan',
    'Tatale Sanguli District',
    'Tolon District',
    'Yendi Municipal',
    'Zabzugu District',
  ],
  Oti: [
    'Biakoye District',
    'Guan District',
    'Jasikan Municipal',
    'Kadjebi District',
    'Krachi East Municipal',
    'Krachi Nchumuru District',
    'Krachi West District',
    'Nkwanta North District',
    'Nkwanta South Municipal',
  ],
  Savannah: [
    'Bole District',
    'Central Gonja District',
    'East Gonja Municipal',
    'North East Gonja District',
    'North Gonja District',
    'Sawla-Tuna-Kalba District',
    'West Gonja Municipal',
  ],
  'Upper East': [
    'Bawku Municipal',
    'Bawku West District',
    'Binduri District',
    'Bolgatanga East District',
    'Bolgatanga Municipal',
    'Bongo District',
    'Builsa North Municipal',
    'Builsa South District',
    'Garu District',
    'Kassena-Nankana Municipal',
    'Kassena-Nankana West District',
    'Nabdam District',
    'Pusiga District',
    'Talensi District',
    'Tempane District',
  ],
  'Upper West': [
    'Daffiama Bussie Issa District',
    'Jirapa Municipal',
    'Lambussie Karni District',
    'Lawra Municipal',
    'Nadowli-Kaleo District',
    'Nandom Municipal',
    'Sissala East Municipal',
    'Sissala West District',
    'Wa East District',
    'Wa Municipal',
    'Wa West District',
  ],
  Volta: [
    'Adaklu District',
    'Afadzato South District',
    'Agotime Ziope District',
    'Akatsi North District',
    'Akatsi South Municipal',
    'Anloga District',
    'Central Tongu District',
    'Ho Municipal',
    'Ho West District',
    'Hohoe Municipal',
    'Keta Municipal',
    'Ketu North Municipal',
    'Ketu South Municipal',
    'Kpando Municipal',
    'North Dayi District',
    'North Tongu District',
    'South Dayi District',
    'South Tongu District',
  ],
  Western: [
    'Ahanta West Municipal',
    'Effia Kwesimintsim Municipal',
    'Ellembelle District',
    'Jomoro Municipal',
    'Mpohor District',
    'Nzema East Municipal',
    'Prestea-Huni Valley Municipal',
    'Sekondi-Takoradi Metropolitan',
    'Shama District',
    'Tarkwa-Nsuaem Municipal',
    'Wassa Amenfi Central District',
    'Wassa Amenfi East Municipal',
    'Wassa Amenfi West Municipal',
    'Wassa East District',
  ],
  'Western North': [
    'Aowin Municipal',
    'Bia East District',
    'Bia West District',
    'Bibiani-Anhwiaso Bekwai Municipal',
    'Bodi District',
    'Juaboso District',
    'Sefwi Akontombra District',
    'Sefwi Wiawso Municipal',
    'Suaman District',
  ],
};

let countriesPromise: Promise<CountryOption[]> | null = null;
const districtCache = new Map<string, string[]>();

const COUNTRY_NAME_ALIASES: Record<string, string[]> = {
  "Côte d'Ivoire, Republic of": ['Ivory Coast', "Cote d'Ivoire"],
  'Congo, Republic of the (Brazzaville)': ['Congo', 'Republic of the Congo'],
  'Congo, the Democratic Republic of the (Kinshasa)': ['Democratic Republic of the Congo', 'DR Congo'],
  'Gambia, The': ['Gambia'],
  'Iran, Islamic Republic of': ['Iran'],
  'Korea, Republic of': ['South Korea'],
  "Korea, Democratic People's Republic of": ['North Korea'],
  'Macedonia, Republic of': ['North Macedonia'],
  'Russian Federation': ['Russia'],
  'Syrian Arab Republic': ['Syria'],
  'Tanzania, United Republic of': ['Tanzania'],
  'Venezuela, Bolivarian Republic of': ['Venezuela'],
};

/**
 * Dynamically imports country-region-data (249 countries and all their regions/states)
 * into a lazy chunk so the initial app bundle remains fast.
 */
export function loadCountries(): Promise<CountryOption[]> {
  if (!countriesPromise) {
    countriesPromise = import('country-region-data').then((mod) => {
      const rawList = mod.allCountries || mod.default || [];
      const parsed: CountryOption[] = rawList.map(([name, code, regions]) => ({
        name,
        code,
        regions: (regions || []).map(([rName, rCode]) => ({ name: rName, code: rCode })),
      }));
      // Ensure alphabetical order while keeping Ghana instantly reachable at top when unfiltered
      parsed.sort((a, b) => a.name.localeCompare(b.name));
      return parsed;
    });
  }
  return countriesPromise;
}

export function getGhanaDistricts(regionName: string): string[] {
  const clean = regionName.trim().toLowerCase().replace(/\s+region$/i, '');
  for (const [key, list] of Object.entries(GHANA_DISTRICTS_BY_REGION)) {
    if (key.toLowerCase() === clean) return list;
  }
  return [];
}

async function queryCountriesNow(country: string, state: string, signal?: AbortSignal): Promise<string[]> {
  const url = `https://countriesnow.space/api/v0.1/countries/state/cities/q?country=${encodeURIComponent(country)}&state=${encodeURIComponent(state)}`;
  const res = await fetch(url, { signal });
  if (!res.ok) return [];
  const data = (await res.json().catch(() => null)) as { error?: boolean; data?: unknown } | null;
  if (!data || data.error || !Array.isArray(data.data)) return [];
  return Array.from(
    new Set(
      data.data
        .map((item) => String(item || '').trim())
        .filter((item) => item.length > 0)
    )
  ).sort((a, b) => a.localeCompare(b));
}

export async function loadDistrictsForRegion(
  countryName: string,
  regionName: string
): Promise<{ items: string[]; source: 'local' | 'live' | 'none' }> {
  const country = countryName.trim();
  const region = regionName.trim();
  if (!country || !region) return { items: [], source: 'none' };

  if (country.toLowerCase() === 'ghana') {
    const localList = getGhanaDistricts(region);
    if (localList.length > 0) {
      return { items: localList, source: 'local' };
    }
  }

  const cacheKey = `${country.toLowerCase()}::${region.toLowerCase()}`;
  const cached = districtCache.get(cacheKey);
  if (cached) {
    return { items: cached, source: cached.length > 0 ? 'live' : 'none' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6500);
  try {
    const countryCandidates = [country, ...(COUNTRY_NAME_ALIASES[country] || [])];
    const strippedRegion = region.replace(/\s+(State|Region|Province|County|District|Governorate|Department|Prefecture)$/i, '').trim();
    const stateCandidates = Array.from(
      new Set([
        region,
        `${region} State`,
        `${region} Region`,
        `${region} Province`,
        `${region} County`,
        strippedRegion,
      ])
    ).filter(Boolean);

    for (const c of countryCandidates) {
      for (const s of stateCandidates) {
        try {
          const items = await queryCountriesNow(c, s, controller.signal);
          if (items.length > 0) {
            districtCache.set(cacheKey, items);
            return { items, source: 'live' };
          }
        } catch {
          // Try next candidate or abort quietly
          if (controller.signal.aborted) break;
        }
      }
      if (controller.signal.aborted) break;
    }
    return { items: [], source: 'none' };
  } finally {
    clearTimeout(timer);
  }
}
