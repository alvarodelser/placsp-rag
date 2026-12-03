// search-ui/scripts/build-spain-geo.mjs
// Fetch Eurostat Nuts2json, filter to Spain (ES*), convert to GeoJSON,
// and write compact files baked into the app. Geometry rarely changes — run on demand.
import { writeFileSync, mkdirSync } from 'node:fs'
import { feature } from 'topojson-client'
import { geoArea } from 'd3-geo'

const BASE = 'https://raw.githubusercontent.com/eurostat/Nuts2json/master/pub/v2/2024/4326/10M'
// Nuts2json's 4326 extent stops at the Iberian peninsula, so the Canary Islands
// (ES70*) come from GISCO's full-coverage distribution instead.
const GISCO = 'https://gisco-services.ec.europa.eu/distribution/v2/nuts/geojson'
const OUT = new URL('../src/geo/', import.meta.url)
mkdirSync(OUT, { recursive: true })

async function build(level, outName) {
  const res = await fetch(`${BASE}/${level}.json`)
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${BASE}/${level}.json`)
  const data = await res.json()

  // Robust: handle both TopoJSON and already-GeoJSON responses
  let features
  if (data.type === 'Topology') {
    const objName = Object.keys(data.objects)[0]
    const fc = feature(data, data.objects[objName])
    features = fc.features
  } else {
    // Already GeoJSON FeatureCollection
    features = data.features
  }

  const esFeatures = features
    .filter((f) => {
      const id = f.id ?? f.properties?.id ?? f.properties?.NUTS_ID ?? ''
      return String(id).startsWith('ES')
    })
    .map((f) => {
      const id = f.id ?? f.properties?.id ?? f.properties?.NUTS_ID
      const name =
        f.properties?.na ??
        f.properties?.name ??
        f.properties?.NAME_LATN ??
        ''
      return {
        type: 'Feature',
        id,
        properties: { name },
        geometry: f.geometry,
      }
    })

  esFeatures.push(...(await canarias(level)))

  const fc = { type: 'FeatureCollection', features: esFeatures }
  writeFileSync(new URL(outName, OUT), JSON.stringify(fc))
  console.log(`${outName}: ${esFeatures.length} ES features`)
}

// d3-geo wants clockwise exterior rings; GISCO ships RFC 7946 (counter-clockwise).
function rewind(geometry) {
  const polys = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates
  for (const rings of polys) {
    if (geoArea({ type: 'Polygon', coordinates: rings }) > 2 * Math.PI) rings.forEach((r) => r.reverse())
  }
  return geometry
}

async function canarias(level) {
  const url = `${GISCO}/NUTS_RG_10M_2024_4326_LEVL_${level}.geojson`
  const res = await fetch(url)
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`)
  const data = await res.json()
  return data.features
    .filter((f) => f.properties.NUTS_ID.startsWith('ES7'))
    .map((f) => ({
      type: 'Feature',
      id: f.properties.NUTS_ID,
      properties: { name: f.properties.NAME_LATN },
      geometry: rewind(f.geometry),
    }))
}

await build('2', 'spain-nuts2.json')
await build('3', 'spain-nuts3.json')
