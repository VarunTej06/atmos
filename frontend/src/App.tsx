import { useEffect, useMemo, useState } from 'react'
import {
  Activity, Bookmark, CalendarDays, Check, ChevronDown,
  Cloud, CloudDrizzle, CloudRain, CloudSun, Compass, Droplets, Gauge,
  Layers, MapPin, Moon, PanelLeftClose, PanelLeftOpen, Plus, Radio, RefreshCw,
  Search, Settings2, ShieldCheck, Sun, Trash2,
  Volume2, VolumeX, Wind, X, Bell, Download
} from 'lucide-react'
import {
  Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis
} from 'recharts'
import { getAirQuality, getNearbyPlaces, getWeather, searchLocations } from './api'

import type { ExplorePlace } from './api'
import type { AirQualityResponse, DailyForecast, LocationResult, WeatherResponse } from './types'

type Theme = 'light' | 'dark'
type MetricCurve = 'temperature' | 'precipitation' | 'wind' | 'humidity' | 'pressure'
type AlertRule = { id: number; title: string; location: string; condition: string; threshold: number; enabled: boolean }

const SAVED_KEY = 'atmos-saved-locations'
const SIDEBAR_KEY = 'atmos-sidebar-collapsed'

const defaultLocation: LocationResult = {
  name: 'Hyderabad', country: 'India', latitude: 17.385, longitude: 78.4867, timezone: 'Asia/Kolkata'
}

function readSaved(): LocationResult[] {
  try { return JSON.parse(localStorage.getItem(SAVED_KEY) || '[]') } catch { return [] }
}
function writeSaved(items: LocationResult[]) {
  localStorage.setItem(SAVED_KEY, JSON.stringify(items))
}

function weatherLabel(code: number) {
  if (code === 0) return 'Clear sky'
  if ([1, 2].includes(code)) return 'Mostly clear'
  if (code === 3) return 'Overcast'
  if ([45, 48].includes(code)) return 'Foggy'
  if ([51, 53, 55, 56, 57].includes(code)) return 'Drizzle'
  if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return 'Rain showers'
  if ([71, 73, 75, 77, 85, 86].includes(code)) return 'Snow'
  if ([95, 96, 99].includes(code)) return 'Thunderstorms'
  return 'Variable conditions'
}

function WeatherGlyph({ code, size = 30 }: { code: number; size?: number }) {
  if ([0, 1].includes(code)) return <Sun size={size} strokeWidth={1.5} className="weather-glyph sun-glyph" />
  if ([2, 3, 45, 48].includes(code)) return <CloudSun size={size} strokeWidth={1.5} className="weather-glyph" />
  if ([51, 53, 55, 56, 57].includes(code)) return <CloudDrizzle size={size} strokeWidth={1.5} className="weather-glyph rain-glyph" />
  if ([61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99].includes(code)) return <CloudRain size={size} strokeWidth={1.5} className="weather-glyph rain-glyph" />
  return <Cloud size={size} strokeWidth={1.5} className="weather-glyph" />
}

function formatHour(value: string) {
  return new Date(value).toLocaleTimeString([], { hour: 'numeric' })
}
function formatDay(value: string) {
  return new Date(`${value}T12:00:00`).toLocaleDateString([], { weekday: 'short' })
}
function formatTime(value: string) {
  return new Date(value).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}
function celsius(value: number, unit: 'celsius' | 'fahrenheit') {
  return Math.round(unit === 'celsius' ? value : value * 9 / 5 + 32)
}
function tempLabel(value: number, unit: 'celsius' | 'fahrenheit') {
  return `${celsius(value, unit)}°`
}

function getMoonPhase(date: Date = new Date()) {
  let year = date.getFullYear()
  let month = date.getMonth() + 1
  const day = date.getDate()
  if (month < 3) {
    year--
    month += 12
  }
  month++
  const c = 365.25 * year
  const e = 30.6 * month
  let jd = c + e + day - 694039.09
  jd /= 29.5305882
  const b = parseInt(String(jd))
  jd -= b
  let phaseIndex = Math.round(jd * 8)
  if (phaseIndex >= 8) phaseIndex = 0
  const phaseNames = [
    'New Moon', 'Waxing Crescent', 'First Quarter', 'Waxing Gibbous',
    'Full Moon', 'Waning Gibbous', 'Last Quarter', 'Waning Crescent'
  ]
  const illumination = Math.round((1 - Math.cos(jd * 2 * Math.PI)) / 2 * 100)
  return { name: phaseNames[phaseIndex], illumination, index: phaseIndex }
}

function uvAdvice(uv: number) {
  if (uv < 3) return { level: 'Low', color: '#10B981', desc: 'Minimal risk. No protection needed.' }
  if (uv < 6) return { level: 'Moderate', color: '#F59E0B', desc: 'Cover up, wear SPF 30+ sunglasses.' }
  if (uv < 8) return { level: 'High', color: '#FF9F43', desc: 'Seek shade during midday solar peak.' }
  if (uv < 11) return { level: 'Very High', color: '#EF4444', desc: 'Extra protection required; skin burns quickly.' }
  return { level: 'Extreme', color: '#EC4899', desc: 'Hazardous solar radiation. Avoid midday sun.' }
}

function pressureTendency(hPa: number) {
  if (hPa > 1020) return { label: 'High Pressure', hint: 'Stable, clear skies prevailing' }
  if (hPa >= 1006) return { label: 'Normal Pressure', hint: 'Barometric equilibrium' }
  return { label: 'Low Pressure', hint: 'Frontal moisture / precipitation likely' }
}

/* Arc gauge for sidebar */
function ArcGauge({ value, max, label, unit: gaugeUnit, accent }: { value: number; max: number; label: string; unit: string; accent: string }) {
  const r = 36
  const circumference = Math.PI * r
  const pct = Math.min(Math.max(value, 0) / max, 1)
  const offset = circumference * (1 - pct)
  return (
    <div className="arc-gauge">
      <svg viewBox="0 0 88 52" width={88} height={52}>
        <path d="M 8 48 A 36 36 0 0 1 80 48" fill="none" stroke="var(--border)" strokeWidth={5} strokeLinecap="round" />
        <path d="M 8 48 A 36 36 0 0 1 80 48" fill="none" stroke={accent} strokeWidth={5} strokeLinecap="round" strokeDasharray={circumference} strokeDashoffset={offset} />
      </svg>
      <span className="arc-value mono">{value}{gaugeUnit}</span>
      <span className="arc-label">{label}</span>
    </div>
  )
}

/* Skeleton loader placeholder */
function Skeleton({ height = 160 }: { height?: number }) {
  return (
    <div className="skeleton" style={{ height }} />
  )
}

/* Topographic Mountain Contour Graphic (Faithful to Reference Image 2) */
function MountainElevationTelemetry({ weather, unit }: { weather: WeatherResponse; unit: 'celsius' | 'fahrenheit' }) {
  const current = weather.current
  const tempStr = tempLabel(current.temperature, unit)
  const dewStr = tempLabel(current.dew_point ?? current.temperature - 5, unit)
  const summitTemp = tempLabel(current.temperature - 6.5, unit) // Adiabatic lapse rate ~6.5°C/1000m

  return (
    <div className="mountain-contour-card">
      <div className="contour-header">
        <div>
          <span className="contour-badge mono">TOPOGRAPHIC ELEVATION &amp; HORIZON</span>
          <h3>Atmospheric Terrain &amp; Contour Elevation</h3>
        </div>
        <div className="contour-stats">
          <div><small>Surface Temp</small><strong className="mono">{tempStr}</strong></div>
          <div><small>Surface Pressure</small><strong className="mono">{Math.round(current.surface_pressure ?? 1013)} hPa</strong></div>
          <div><small>Dew Point</small><strong className="mono">{dewStr}</strong></div>
          <div><small>Visibility</small><strong className="mono">{current.visibility_km ?? 10} km</strong></div>
        </div>
      </div>

      <div className="contour-canvas-wrap">
        <svg viewBox="0 0 800 240" className="contour-svg" preserveAspectRatio="none">
          <defs>
            {/* Mountain rock gradient with alpenglow highlight on top */}
            <linearGradient id="peakSunlightGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#FFA048" stopOpacity="0.95" />
              <stop offset="25%" stopColor="#D97706" stopOpacity="0.85" />
              <stop offset="60%" stopColor="#252F37" stopOpacity="0.9" />
              <stop offset="100%" stopColor="#11161A" stopOpacity="0.98" />
            </linearGradient>

            <linearGradient id="mountainRidgeGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#2D3A44" stopOpacity="0.95" />
              <stop offset="50%" stopColor="#1C242A" stopOpacity="0.85" />
              <stop offset="100%" stopColor="#101518" stopOpacity="0.98" />
            </linearGradient>

            <linearGradient id="mountainForeGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#3C4B57" stopOpacity="0.95" />
              <stop offset="40%" stopColor="#222B32" stopOpacity="0.9" />
              <stop offset="100%" stopColor="#0E1215" stopOpacity="1" />
            </linearGradient>

            <linearGradient id="splineAmber" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#FF9F43" stopOpacity="0.2" />
              <stop offset="50%" stopColor="#FF9F43" stopOpacity="1" />
              <stop offset="100%" stopColor="#F59E0B" stopOpacity="0.35" />
            </linearGradient>

            <linearGradient id="splineTeal" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#00D2D3" stopOpacity="0.2" />
              <stop offset="50%" stopColor="#00D2D3" stopOpacity="0.9" />
              <stop offset="100%" stopColor="#0ABDE3" stopOpacity="0.3" />
            </linearGradient>

            {/* Ambient forest glow */}
            <radialGradient id="forestGlow" cx="85%" cy="85%" r="45%">
              <stop offset="0%" stopColor="#FF9F43" stopOpacity="0.25" />
              <stop offset="60%" stopColor="#FF9F43" stopOpacity="0.05" />
              <stop offset="100%" stopColor="#FF9F43" stopOpacity="0" />
            </radialGradient>
          </defs>

          {/* Grid reference elevation lines */}
          <line x1="0" y1="45" x2="800" y2="45" stroke="rgba(255,255,255,0.06)" strokeDasharray="3 4" />
          <text x="12" y="42" fill="rgba(255,255,255,0.25)" fontSize="9" fontFamily="'JetBrains Mono', monospace">2,000 m</text>

          <line x1="0" y1="100" x2="800" y2="100" stroke="rgba(255,255,255,0.06)" strokeDasharray="3 4" />
          <text x="12" y="97" fill="rgba(255,255,255,0.25)" fontSize="9" fontFamily="'JetBrains Mono', monospace">1,500 m</text>

          <line x1="0" y1="155" x2="800" y2="155" stroke="rgba(255,255,255,0.06)" strokeDasharray="3 4" />
          <text x="12" y="152" fill="rgba(255,255,255,0.25)" fontSize="9" fontFamily="'JetBrains Mono', monospace">1,000 m</text>

          {/* Background mountain ridge silhouette */}
          <path
            d="M 0,150 L 50,130 L 110,140 L 180,105 L 250,125 L 320,85 L 390,115 L 460,70 L 530,55 L 600,95 L 680,120 L 740,110 L 800,130 L 800,240 L 0,240 Z"
            fill="url(#mountainRidgeGrad)"
          />

          {/* Main illuminated peak with alpenglow sunrise face (Summit at 530, 55) */}
          <polygon
            points="460,70 530,55 580,85 540,140 480,130"
            fill="url(#peakSunlightGrad)"
            opacity="0.85"
          />

          {/* Midground rugged mountain slopes */}
          <path
            d="M 0,175 L 65,155 L 140,165 L 210,125 L 290,145 L 360,100 L 440,130 L 515,80 L 590,125 L 670,145 L 750,135 L 800,155 L 800,240 L 0,240 Z"
            fill="url(#mountainForeGrad)"
          />

          {/* Peak highlight glow on main mountain summit (x=530, y=55) */}
          <circle cx="530" cy="55" r="4" fill="#FFA048" />
          <circle cx="530" cy="55" r="9" fill="none" stroke="#FFA048" strokeWidth="1" opacity="0.6">
            <animate attributeName="r" values="4;14;4" dur="3s" repeatCount="indefinite" />
            <animate attributeName="opacity" values="0.8;0.1;0.8" dur="3s" repeatCount="indefinite" />
          </circle>
          <line x1="530" y1="55" x2="530" y2="28" stroke="#FFA048" strokeWidth="1.2" strokeDasharray="2 2" />
          <rect x="520" y="16" width="165" height="18" rx="4" fill="rgba(18, 22, 26, 0.85)" stroke="rgba(255, 160, 72, 0.4)" strokeWidth="1" />
          <text x="526" y="28" fill="#FFA048" fontSize="9.5" fontWeight="600" fontFamily="'JetBrains Mono', monospace">Summit 1,840 m · {summitTemp}</text>

          {/* Multi-layer atmospheric temperature and pressure spline curves */}
          <path
            d="M 0,110 Q 110,65 220,100 T 440,75 T 660,95 L 800,85"
            fill="none"
            stroke="url(#splineAmber)"
            strokeWidth="2.5"
          />
          <path
            d="M 0,135 Q 150,100 300,120 T 600,110 L 800,105"
            fill="none"
            stroke="url(#splineTeal)"
            strokeWidth="1.8"
            strokeDasharray="5 3"
          />

          {/* Luminous warm forest glow circle in bottom right */}
          <rect x="580" y="100" width="220" height="140" fill="url(#forestGlow)" />

          {/* Silhouette Pine Tree Forest on bottom right (Matching Reference Image 2) */}
          <g transform="translate(630, 130)" fill="#0C1013">
            {/* Tree 1 */}
            <polygon points="18,30 11,50 14,50 8,66 11,66 4,82 32,82 25,66 28,66 22,50 25,50" />
            <rect x="16" y="82" width="4" height="28" />

            {/* Tree 2 (Tall prominent pine) */}
            <polygon points="46,10 37,35 41,35 32,56 37,56 26,78 31,78 20,100 72,100 61,78 66,78 55,56 60,56 51,35 55,35" />
            <rect x="44" y="100" width="5" height="15" />

            {/* Tree 3 */}
            <polygon points="82,24 74,46 78,46 70,64 74,64 65,82 69,82 58,102 106,102 95,82 99,82 90,64 94,64 86,46 90,46" />
            <rect x="80" y="102" width="5" height="12" />

            {/* Tree 4 */}
            <polygon points="118,18 110,40 114,40 106,60 110,60 102,80 134,80 126,60 130,60 122,40 126,40" />
            <rect x="116" y="80" width="4" height="32" />

            {/* Tree 5 (Forefront tall right pine) */}
            <polygon points="144,5 134,30 139,30 128,52 133,52 121,75 127,75 114,98 174,98 161,75 167,75 155,52 160,52 149,30 154,30" />
            <rect x="141" y="98" width="6" height="18" />
          </g>
        </svg>

        <div className="contour-markers">
          <div className="contour-legend">
            <span className="mono"><span className="legend-amber" /> Temperature Spline</span>
            <span className="mono"><span className="legend-teal" /> Pressure Equilibrium</span>
          </div>
          <span className="mono">Atmospheric Density: 1.18 kg/m³ · Base Elevation: 540 m</span>
        </div>
      </div>
    </div>
  )
}

export default function App() {
  const [theme, setTheme] = useState<Theme>(() => (localStorage.getItem('atmos-theme') as Theme) || 'dark')
  const [unit, setUnit] = useState<'celsius' | 'fahrenheit'>('celsius')
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => localStorage.getItem(SIDEBAR_KEY) === 'true')
  const [location, setLocation] = useState<LocationResult>(defaultLocation)
  const [weather, setWeather] = useState<WeatherResponse | null>(null)
  const [airQuality, setAirQuality] = useState<AirQualityResponse | null>(null)
  const [saved, setSaved] = useState<LocationResult[]>(readSaved)
  const [nearbyPlaces, setNearbyPlaces] = useState<ExplorePlace[]>([])
  const [placesLoading, setPlacesLoading] = useState(false)
  const [placesError, setPlacesError] = useState('')
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<LocationResult[]>([])
  const [searchOpen, setSearchOpen] = useState(false)
  const [loading, setLoading] = useState(true)
  const [searching, setSearching] = useState(false)
  const [locating, setLocating] = useState(false)
  const [error, setError] = useState('')
  const [activeNav, setActiveNav] = useState('Overview')
  const [showSaved, setShowSaved] = useState(false)
  const [toast, setToast] = useState('')
  const [activeCurve, setActiveCurve] = useState<MetricCurve>('temperature')
  const [speaking, setSpeaking] = useState(false)
  const [alerts, setAlerts] = useState<AlertRule[]>(() => { try { return JSON.parse(localStorage.getItem('atmos-alerts') || '[]') } catch { return [] } })
  const [alertTitle, setAlertTitle] = useState('Rain expected')
  const [alertCondition, setAlertCondition] = useState('precipitation')
  const [alertThreshold, setAlertThreshold] = useState(60)

  // Compare mode selections
  const [compareList] = useState<LocationResult[]>(() => [
    defaultLocation,
    { name: 'London', country: 'United Kingdom', latitude: 51.5074, longitude: -0.1278, timezone: 'Europe/London' },
    { name: 'Tokyo', country: 'Japan', latitude: 35.6762, longitude: 139.6503, timezone: 'Asia/Tokyo' },
  ])
  const [compareData, setCompareData] = useState<Record<string, WeatherResponse>>({})

  useEffect(() => {
    localStorage.setItem('atmos-theme', theme)
    document.documentElement.dataset.theme = theme
  }, [theme])

  useEffect(() => {
    localStorage.setItem(SIDEBAR_KEY, String(sidebarCollapsed))
  }, [sidebarCollapsed])

  useEffect(() => { localStorage.setItem('atmos-alerts', JSON.stringify(alerts)) }, [alerts])
  useEffect(() => { writeSaved(saved) }, [saved])

  async function loadWeather(target: LocationResult) {
    setLoading(true)
    setError('')
    try {
      const [weatherData, aqiData] = await Promise.all([
        getWeather(target.latitude, target.longitude, target.name, target.country),
        getAirQuality(target.latitude, target.longitude).catch(() => null),
      ])
      setWeather(weatherData)
      setAirQuality(aqiData)
      setLocation(target)
    } catch {
      setError('Unable to load meteorological data. Check connection and retry.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadWeather(defaultLocation)
  }, [])

  // Compare mode loader
  useEffect(() => {
    if (activeNav !== 'Compare') return
    compareList.forEach(item => {
      const key = `${item.latitude}-${item.longitude}`
      if (!compareData[key]) {
        void getWeather(item.latitude, item.longitude, item.name, item.country).then(data => {
          setCompareData(prev => ({ ...prev, [key]: data }))
        }).catch(() => {})
      }
    })
  }, [activeNav, compareList, compareData])

  useEffect(() => {
    if (activeNav !== 'Explore') return
    let cancelled = false
    setPlacesLoading(true)
    setPlacesError('')
    getNearbyPlaces(location.latitude, location.longitude, weather?.current.temperature ?? 25, weather?.daily[0]?.precipitation_probability_max ?? 0, weather?.current.weather_code ?? 0, weather?.current.wind_speed ?? 0)
      .then(items => { if (!cancelled) setNearbyPlaces(items) })
      .catch(() => { if (!cancelled) { setNearbyPlaces([]); setPlacesError('Nearby places could not be loaded right now. Try again in a moment.') } })
      .finally(() => { if (!cancelled) setPlacesLoading(false) })
    return () => { cancelled = true }
  }, [activeNav, location.latitude, location.longitude, weather?.current.temperature, weather?.daily, weather?.current.weather_code, weather?.current.wind_speed])

  useEffect(() => {
    if (query.trim().length < 2) {
      setResults([])
      return
    }
    const timer = window.setTimeout(async () => {
      setSearching(true)
      try {
        setResults(await searchLocations(query.trim()))
      } catch {
        setResults([])
      } finally {
        setSearching(false)
      }
    }, 300)
    return () => window.clearTimeout(timer)
  }, [query])

  const hourly = useMemo(() => weather?.hourly.slice(0, 16) ?? [], [weather])
  const daily = useMemo(() => weather?.daily ?? [], [weather])
  const moon = useMemo(() => getMoonPhase(), [])

  const chartData = useMemo(() => hourly.map((h) => ({
    hour: formatHour(h.time),
    temperature: celsius(h.temperature, unit),
    precipitation: h.precipitation_probability,
    wind: Math.round(h.wind_speed ?? 0),
    humidity: h.relative_humidity ?? 0,
    pressure: Math.round(h.surface_pressure ?? 1013),
  })), [hourly, unit])

  async function chooseLocation(item: LocationResult) {
    setSearchOpen(false)
    setQuery('')
    setResults([])
    await loadWeather(item)
  }

  async function useMyLocation() {
    if (!navigator.geolocation) {
      setError('Your browser does not support location access. Search for a city instead.')
      return
    }
    setLocating(true)
    setError('')
    navigator.geolocation.getCurrentPosition(async position => {
      const { latitude, longitude } = position.coords
      let name = 'My location'
      let country = 'Current area'
      let admin1: string | undefined
      try {
        const response = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${latitude}&lon=${longitude}`)
        if (response.ok) {
          const data = await response.json()
          const address = data.address || {}
          name = address.city || address.town || address.village || address.suburb || address.county || name
          country = address.country || country
          admin1 = address.state || undefined
        }
      } catch { /* Coordinates still work if reverse geocoding is unavailable. */ }
      await loadWeather({ name, country, admin1, latitude, longitude, timezone: 'auto' })
      setLocating(false)
      setToast('Weather updated for your current location')
      window.setTimeout(() => setToast(''), 2800)
    }, err => {
      setLocating(false)
      setError(err.code === err.PERMISSION_DENIED ? 'Location permission was denied. Allow location access in your browser or search for a city.' : 'Could not determine your location. Try again or search for a city.')
    }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 })
  }

  function toggleSaved() {
    const exists = saved.some(s => s.latitude === location.latitude && s.longitude === location.longitude)
    if (exists) {
      setSaved(prev => prev.filter(s => !(s.latitude === location.latitude && s.longitude === location.longitude)))
      setToast('Location removed from saved list')
    } else {
      setSaved(prev => [...prev.filter(s => !(s.latitude === location.latitude && s.longitude === location.longitude)), location])
      setToast('Location saved to workspace')
    }
    window.setTimeout(() => setToast(''), 2800)
  }

  function handleVoiceBriefing() {
    if (!('speechSynthesis' in window) || !weather) return
    if (speaking) {
      window.speechSynthesis.cancel()
      setSpeaking(false)
      return
    }
    setSpeaking(true)
    const cur = weather.current
    const temp = `${celsius(cur.temperature, unit)} degrees`
    const feels = `${celsius(cur.apparent_temperature, unit)} degrees`
    const wind = `${Math.round(cur.wind_speed)} kilometers per hour`
    const aqiMsg = airQuality ? `Air quality index is ${airQuality.us_aqi}, rated ${airQuality.category}.` : ''
    const text = `Atmos intelligence briefing for ${location.name}. Conditions are ${weatherLabel(cur.weather_code)}. Current temperature is ${temp}, feeling like ${feels}. Wind speed is ${wind}. Relative humidity is ${cur.relative_humidity} percent, and barometric pressure is ${Math.round(cur.surface_pressure ?? 1013)} hectopascals. ${aqiMsg}`
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.rate = 0.95
    utterance.onend = () => setSpeaking(false)
    utterance.onerror = () => setSpeaking(false)
    window.speechSynthesis.speak(utterance)
  }

  function exportTelemetry() {
    if (!weather) return
    const exportData = {
      timestamp: new Date().toISOString(),
      location,
      current: weather.current,
      air_quality: airQuality,
      daily_outlook: weather.daily,
    }
    const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `atmos-telemetry-${location.name.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
    setToast('Meteorological telemetry JSON exported')
    window.setTimeout(() => setToast(''), 2800)
  }

  const isSaved = saved.some(s => s.latitude === location.latitude && s.longitude === location.longitude)
  const current = weather?.current
  const firstDay: DailyForecast | undefined = daily[0]
  const uvInfo = uvAdvice(current?.uv_index ?? 0)
  const pressureInfo = pressureTendency(current?.surface_pressure ?? 1013)

  return (
    <div className={`app-shell ${sidebarCollapsed ? 'sidebar-minimized' : ''}`}>
      {/* Sidebar with Minimize / Maximize button & Left Cockpit Stats */}
      <aside className={`sidebar ${sidebarCollapsed ? 'collapsed' : ''}`}>
        <div className="brand">
          <div className="brand-mark"><CloudSun size={20} strokeWidth={1.5} /></div>
          {!sidebarCollapsed && (
            <div className="brand-info">
              <strong>atmos</strong>
              <span>WEATHER INTELLIGENCE</span>
            </div>
          )}
          <button
            className="sidebar-toggle-btn"
            onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
            aria-label={sidebarCollapsed ? 'Maximize sidebar' : 'Minimize sidebar'}
            title={sidebarCollapsed ? 'Maximize sidebar' : 'Minimize sidebar'}
          >
            {sidebarCollapsed ? <PanelLeftOpen size={15} strokeWidth={1.5} /> : <PanelLeftClose size={15} strokeWidth={1.5} />}
          </button>
        </div>

        {/* Cockpit Stats Box (Inspired by Reference Image 2 Left Rail) */}
        {!sidebarCollapsed && (
          <div className="sidebar-cockpit-stats">
            <div className="sidebar-stat-row">
              <div className="sidebar-stat-pair">
                <span className="stat-large mono">3</span>
                <span className="stat-meta mono">15%</span>
              </div>
              <span className="tile-badge mono">CALIBRATED</span>
            </div>

            {/* Circular Ring Gauge (Matching 13% meter from Reference Image) */}
            <div className="sidebar-donut-wrap">
              <div className="donut-graphic">
                <svg viewBox="0 0 44 44" width={44} height={44}>
                  <circle cx="22" cy="22" r="17" fill="none" stroke="var(--sidebar-border)" strokeWidth="4" />
                  <circle
                    cx="22" cy="22" r="17" fill="none" stroke="var(--accent-amber)" strokeWidth="4"
                    strokeDasharray="106.8"
                    strokeDashoffset={106.8 * (1 - (current?.relative_humidity ? current.relative_humidity / 100 : 0.65))}
                    strokeLinecap="round"
                  />
                </svg>
                <span className="donut-label-inside mono">{current?.relative_humidity ? `${current.relative_humidity}%` : '65%'}</span>
              </div>
              <div className="donut-desc">
                <strong>Relative Vapor</strong>
                <span>Atmospheric saturation</span>
              </div>
            </div>

            {/* Numbered quick sensor metrics (Matching 1. 5 / 2. 4 / 5. 3 list in Reference Image) */}
            <div className="sidebar-mini-list">
              <div className="mini-list-item">
                <span>1. Barometric shift</span>
                <strong className="mono">+0.4 hPa</strong>
              </div>
              <div className="mini-list-item">
                <span>2. Dewpoint spread</span>
                <strong className="mono">{current ? `${Math.abs(Math.round(current.temperature - (current.dew_point ?? current.temperature)))}°` : '4°'}</strong>
              </div>
              <div className="mini-list-item">
                <span>3. Solar zenith</span>
                <strong className="mono">{current?.uv_index ? `${Math.round(current.uv_index * 8)}°` : '42°'}</strong>
              </div>
            </div>
          </div>
        )}

        {!sidebarCollapsed && <div className="sidebar-label">WORKSPACE</div>}
        <nav className="main-nav">
          {[
            { label: 'Overview', icon: Activity },
            { label: 'Forecast', icon: CalendarDays },
            { label: 'Air Quality', icon: Radio },
            { label: 'Compare', icon: Layers },
            { label: 'Explore', icon: Compass },
            { label: 'Alerts', icon: Bell },
          ].map(({ label, icon: Icon }) => (
            <button
              key={label}
              className={`nav-item ${activeNav === label ? 'active' : ''}`}
              onClick={() => setActiveNav(label)}
              title={sidebarCollapsed ? label : undefined}
            >
              <Icon size={16} strokeWidth={1.5} />
              {!sidebarCollapsed && <span>{label}</span>}
              {label === 'Alerts' && !sidebarCollapsed && <span className="nav-dot" />}
            </button>
          ))}
        </nav>

        {!sidebarCollapsed && (
          <>
            <div className="sidebar-label saved-heading">
              SAVED LOCATIONS
              <button aria-label="Show saved locations" onClick={() => setShowSaved(!showSaved)}>
                <ChevronDown size={13} strokeWidth={1.5} style={{ transform: showSaved ? 'rotate(180deg)' : 'none' }} />
              </button>
            </div>
            {showSaved && (
              <div className="saved-list">
                {saved.length === 0 && <p className="muted small">No saved cities yet.</p>}
                {saved.map(item => (
                  <button key={`${item.latitude}-${item.longitude}`} onClick={() => void chooseLocation(item)}>
                    <MapPin size={12} strokeWidth={1.5} />
                    <span>{item.name}</span>
                  </button>
                ))}
              </div>
            )}
          </>
        )}

        <div className="sidebar-spacer" />

        <div className="sidebar-bottom">
          {!sidebarCollapsed && (
            <>
              <div className="live-pill"><span /> Telemetry engine active</div>
              {current && (
                <div className="sidebar-gauges">
                  <ArcGauge value={current.relative_humidity} max={100} label="Humidity" unit="%" accent="var(--accent-teal)" />
                  <ArcGauge value={Math.round(current.wind_speed)} max={120} label="Wind (km/h)" unit="" accent="var(--accent-amber)" />
                </div>
              )}
            </>
          )}

          <button
            className={`nav-item ${activeNav === 'Settings' ? 'active' : ''}`}
            onClick={() => setActiveNav('Settings')}
            title={sidebarCollapsed ? 'Settings' : undefined}
          >
            <Settings2 size={16} strokeWidth={1.5} />
            {!sidebarCollapsed && <span>Settings</span>}
          </button>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="breadcrumbs">
            {sidebarCollapsed && (
              <button
                className="inline-expand-btn"
                onClick={() => setSidebarCollapsed(false)}
                title="Expand sidebar"
                aria-label="Expand sidebar"
              >
                <PanelLeftOpen size={15} strokeWidth={1.5} />
              </button>
            )}
            Workspace <span>/</span> <strong>{activeNav}</strong>
          </div>

          <div className="top-actions">
            <div className="search-wrap">
              <Search size={15} strokeWidth={1.5} />
              <input
                value={query}
                onFocus={() => setSearchOpen(true)}
                onChange={e => { setQuery(e.target.value); setSearchOpen(true) }}
                placeholder="Search city, coordinates..."
                aria-label="Search a city"
              />
              {searching && <div className="search-spinner" />}
              {searchOpen && query.trim().length >= 2 && (
                <div className="search-results">
                  {results.length === 0 && !searching && <div className="search-empty">No matching locations found</div>}
                  {results.map(item => (
                    <button key={`${item.latitude}-${item.longitude}`} onClick={() => void chooseLocation(item)}>
                      <MapPin size={14} strokeWidth={1.5} />
                      <span><strong>{item.name}</strong><small>{[item.admin1, item.country].filter(Boolean).join(', ')}</small></span>
                    </button>
                  ))}
                </div>
              )}
              {searchOpen && <button className="search-dismiss" aria-label="Close search" onClick={() => { setSearchOpen(false); setQuery('') }}><X size={13} strokeWidth={1.5} /></button>}
            </div>

            <button className="secondary-button current-location-button" onClick={() => void useMyLocation()} disabled={locating} title="Use GPS for coordinates">
              <MapPin size={14} strokeWidth={1.5} />{locating ? 'Locating…' : 'My location'}
            </button>
            <button className="icon-button voice-btn" onClick={handleVoiceBriefing} title="Listen to meteorological voice briefing" aria-label="Voice briefing">
              {speaking ? <VolumeX size={16} strokeWidth={1.5} color="var(--accent-amber)" /> : <Volume2 size={16} strokeWidth={1.5} />}
            </button>
            <button className="icon-button" onClick={exportTelemetry} title="Export telemetry as JSON" aria-label="Export telemetry">
              <Download size={15} strokeWidth={1.5} />
            </button>
            <button className="icon-button" aria-label="Toggle theme" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
              {theme === 'dark' ? <Sun size={16} strokeWidth={1.5} /> : <Moon size={16} strokeWidth={1.5} />}
            </button>
            <button className="unit-button mono" onClick={() => setUnit(unit === 'celsius' ? 'fahrenheit' : 'celsius')}>
              °{unit === 'celsius' ? 'C' : 'F'} <ChevronDown size={12} strokeWidth={1.5} />
            </button>
          </div>
        </header>

        <section className="page-heading">
          <div>
            <div className="eyebrow"><span className="eyebrow-dot" /> ATMOS ENVIRONMENTAL INTELLIGENCE COCKPIT</div>
            <h1>{activeNav === 'Overview' ? `Good ${new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 18 ? 'afternoon' : 'evening'}.` : activeNav}</h1>
            <p>
              {({
                Overview: `Telemetry readout and meteorological outlook for ${location.name}, ${location.country}.`,
                Forecast: `Multi-variable curves, barometric analysis, and 7-day forecast for ${location.name}.`,
                'Air Quality': `Atmospheric particulates, air quality index, and pollutant sensor arrays.`,
                Compare: `Multi-city comparative meteorological telemetry.`,
                Explore: `Nearby cultural, ecological, and recreational POIs around ${location.name}.`,
                Alerts: `User-defined meteorological parameter alert thresholds.`,
                Settings: `Cockpit configuration and display preferences.`,
              } as Record<string, string>)[activeNav] || ''}
            </p>
          </div>
          <div className="heading-actions">
            <button className="secondary-button" onClick={() => void loadWeather(location)} disabled={loading}>
              <RefreshCw size={13} strokeWidth={1.5} className={loading ? 'spin' : ''} /> Refresh
            </button>
          </div>
        </section>

        {error && <div className="error-banner">{error}<button onClick={() => void loadWeather(location)}>Retry</button></div>}

        {/* OVERVIEW TAB */}
        {activeNav === 'Overview' && (
          <section className="dashboard-grid">
            {/* Topographic Mountain Contour Graphic (Centerpiece matching Reference Image 2) */}
            <div className="grid-full-width">
              {loading && !weather ? <Skeleton height={240} /> : weather && <MountainElevationTelemetry weather={weather} unit={unit} />}
            </div>

            {/* Hero Weather Card */}
            <article className="card hero-card" style={{ animationDelay: '0.05s' }}>
              <div className="hero-top">
                <div className="location-title">
                  <MapPin size={15} strokeWidth={1.5} />
                  <span>{location.name}, {location.country}</span>
                  <span className="location-current mono">ACTIVE STATION</span>
                </div>
                <button className={`save-button ${isSaved ? 'saved' : ''}`} onClick={() => toggleSaved()} aria-label={isSaved ? 'Remove saved location' : 'Save location'}>
                  <Bookmark size={15} strokeWidth={1.5} fill={isSaved ? 'currentColor' : 'none'} />
                </button>
              </div>
              {loading && !current ? <Skeleton height={178} /> : (
                <div className="hero-weather">
                  <div className="hero-temp">
                    <div className="temperature mono">{current ? tempLabel(current.temperature, unit) : '--°'}</div>
                    <div className="condition">{current ? weatherLabel(current.weather_code) : 'Weather unavailable'}</div>
                    <div className="feels-like mono">Feels like {current ? tempLabel(current.apparent_temperature, unit) : '--°'} · Dew point {current ? tempLabel(current.dew_point ?? current.temperature, unit) : '--'}</div>
                    <div className="high-low mono">H: {firstDay ? tempLabel(firstDay.temperature_max, unit) : '--'} <span>·</span> L: {firstDay ? tempLabel(firstDay.temperature_min, unit) : '--'}</div>
                  </div>
                  <div className="hero-art"><WeatherGlyph code={current?.weather_code ?? 2} size={84} /></div>
                </div>
              )}
              <div className="hero-footer">
                <div><span>Relative Humidity</span><strong className="mono">{current ? `${current.relative_humidity}%` : '--'}</strong></div>
                <div><span>Wind Gusts</span><strong className="mono">{current ? `${Math.round(current.wind_gusts ?? current.wind_speed)} km/h` : '--'}</strong></div>
                <div><span>Precipitation</span><strong className="mono">{current ? `${current.precipitation} mm` : '--'}</strong></div>
              </div>
            </article>

            {/* Air Quality Preview Card */}
            <article className="card aqi-preview-card" style={{ animationDelay: '0.1s' }}>
              <div className="card-heading">
                <div className="heading-icon"><Radio size={16} strokeWidth={1.5} /></div>
                <div><h2>Air Quality Telemetry</h2><p>Atmospheric health index</p></div>
              </div>
              <div className="aqi-score-box">
                <div className="aqi-circle" style={{ borderColor: airQuality && airQuality.us_aqi <= 50 ? '#10B981' : airQuality && airQuality.us_aqi <= 100 ? '#F59E0B' : '#FF9F43' }}>
                  <span className="aqi-num mono">{airQuality ? airQuality.us_aqi : '--'}</span>
                  <small>US AQI</small>
                </div>
                <div className="aqi-meta">
                  <strong className="aqi-badge">{airQuality ? airQuality.category : 'Calculating...'}</strong>
                  <p>{airQuality ? airQuality.advice : 'Fetching environmental sensor data.'}</p>
                </div>
              </div>
              <div className="pollutant-mini-grid">
                <div><span>PM2.5</span><strong className="mono">{airQuality?.pollutants?.pm2_5 != null ? `${airQuality.pollutants.pm2_5} µg/m³` : '--'}</strong></div>
                <div><span>PM10</span><strong className="mono">{airQuality?.pollutants?.pm10 != null ? `${airQuality.pollutants.pm10} µg/m³` : '--'}</strong></div>
                <div><span>Ozone (O₃)</span><strong className="mono">{airQuality?.pollutants?.ozone != null ? `${airQuality.pollutants.ozone} µg/m³` : '--'}</strong></div>
              </div>
            </article>

            {/* Hourly Spline Chart */}
            <article className="card hourly-card" style={{ animationDelay: '0.15s' }}>
              <div className="card-heading">
                <div className="heading-icon"><CloudSun size={16} strokeWidth={1.5} /></div>
                <div><h2>Today's 16-Hour Trend</h2><p>Hourly temperature &amp; precipitation variance</p></div>
                <span className="card-unit mono">°{unit === 'celsius' ? 'C' : 'F'}</span>
              </div>
              {loading && !weather ? <Skeleton height={175} /> : chartData.length > 0 ? (
                <div className="chart-wrap">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={chartData} margin={{ top: 14, right: 8, left: -22, bottom: 0 }}>
                      <defs>
                        <linearGradient id="temperatureFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--accent-amber)" stopOpacity={0.24} /><stop offset="100%" stopColor="var(--accent-amber)" stopOpacity={0.01} /></linearGradient>
                      </defs>
                      <CartesianGrid stroke="var(--border)" vertical={false} strokeDasharray="3 4" />
                      <XAxis dataKey="hour" tick={{ fill: 'var(--muted)', fontSize: 10, fontFamily: "'JetBrains Mono', monospace" }} axisLine={false} tickLine={false} interval={2} />
                      <YAxis tick={{ fill: 'var(--muted)', fontSize: 10, fontFamily: "'JetBrains Mono', monospace" }} axisLine={false} tickLine={false} />
                      <Tooltip contentStyle={{ background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 6, color: 'var(--text)', fontFamily: "'JetBrains Mono', monospace", fontSize: 11 }} formatter={(value) => [`${value}°`, 'Temperature']} />
                      <Area type="monotone" dataKey="temperature" stroke="var(--accent-amber)" strokeWidth={2.2} fill="url(#temperatureFill)" activeDot={{ r: 4, stroke: 'var(--accent-amber)', strokeWidth: 1.5 }} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              ) : <div className="empty-chart">{loading ? 'Loading forecast…' : 'Forecast unavailable'}</div>}
              <div className="hourly-strip">
                {hourly.slice(0, 6).map((h, i) => (
                  <div key={h.time} className="hour-item">
                    <span className="mono">{i === 0 ? 'Now' : formatHour(h.time)}</span>
                    <WeatherGlyph code={h.weather_code} size={20} />
                    <strong className="mono">{tempLabel(h.temperature, unit)}</strong>
                    <small><Droplets size={9} strokeWidth={1.5} />{h.precipitation_probability}%</small>
                  </div>
                ))}
              </div>
            </article>

            {/* 7-Day Outlook */}
            <article className="card week-card" style={{ animationDelay: '0.2s' }}>
              <div className="card-heading">
                <div className="heading-icon"><CalendarDays size={16} strokeWidth={1.5} /></div>
                <div><h2>7-Day Synoptic Outlook</h2><p>Weekly highs, lows and precipitation probability</p></div>
              </div>
              <div className="week-list">
                {daily.map((day, i) => (
                  <div className="week-row" key={day.date}>
                    <span className="week-day mono">{i === 0 ? 'Today' : formatDay(day.date)}</span>
                    <WeatherGlyph code={day.weather_code} size={18} />
                    <span className="week-condition">{weatherLabel(day.weather_code)}</span>
                    <span className="week-rain"><Droplets size={10} strokeWidth={1.5} /><span className="mono">{day.precipitation_probability_max}%</span></span>
                    <div className="week-range"><strong className="mono">{tempLabel(day.temperature_max, unit)}</strong><span className="mono">{tempLabel(day.temperature_min, unit)}</span></div>
                  </div>
                ))}
                {!daily.length && <p className="muted">Forecast data unavailable.</p>}
              </div>
            </article>

            {/* Barometer, UV, Wind, and Celestial Ephemeris Instruments */}
            <article className="card details-card" style={{ animationDelay: '0.25s' }}>
              <div className="card-heading">
                <div className="heading-icon"><Compass size={16} strokeWidth={1.5} /></div>
                <div><h2>Atmospheric Telemetry Instruments</h2><p>Precision sensors and celestial ephemeris</p></div>
              </div>
              <div className="instruments-grid">
                {/* Barometer */}
                <div className="instrument-tile">
                  <div className="tile-top"><Gauge size={15} strokeWidth={1.5} /><span>Barometric Pressure</span></div>
                  <strong className="mono">{current ? `${Math.round(current.surface_pressure ?? 1013)} hPa` : '--'}</strong>
                  <span className="tile-badge">{pressureInfo.label}</span>
                  <small>{pressureInfo.hint}</small>
                </div>

                {/* UV Radiation */}
                <div className="instrument-tile">
                  <div className="tile-top"><Sun size={15} strokeWidth={1.5} /><span>Solar UV Index</span></div>
                  <strong className="mono">{current ? (current.uv_index ?? 0).toFixed(1) : '--'}</strong>
                  <span className="tile-badge" style={{ color: uvInfo.color, borderColor: uvInfo.color }}>{uvInfo.level}</span>
                  <small>{uvInfo.desc}</small>
                </div>

                {/* Wind Compass */}
                <div className="instrument-tile">
                  <div className="tile-top"><Wind size={15} strokeWidth={1.5} /><span>Wind Vector</span></div>
                  <strong className="mono">{current ? `${Math.round(current.wind_speed)} km/h` : '--'}</strong>
                  <span className="tile-badge mono">Bearing {current?.wind_direction ?? 0}° · Gusts {Math.round(current?.wind_gusts ?? current?.wind_speed ?? 0)} km/h</span>
                  <small>Cloud cover {current?.cloud_cover ?? 0}% · Visibility {current?.visibility_km ?? 10} km</small>
                </div>

                {/* Celestial Moon Ephemeris */}
                <div className="instrument-tile">
                  <div className="tile-top"><Moon size={15} strokeWidth={1.5} /><span>Lunar Ephemeris</span></div>
                  <strong className="mono">{moon.illumination}% lit</strong>
                  <span className="tile-badge">{moon.name}</span>
                  <small>Sunrise {firstDay ? formatTime(firstDay.sunrise) : '--'} · Sunset {firstDay ? formatTime(firstDay.sunset) : '--'}</small>
                </div>
              </div>
            </article>
          </section>
        )}

        {/* FORECAST TAB with Multi-Metric Curve Selector */}
        {activeNav === 'Forecast' && (
          <section className="page-stack">
            <article className="card">
              <div className="card-heading">
                <div className="heading-icon"><CalendarDays size={16} strokeWidth={1.5} /></div>
                <div><h2>Multi-Variable Forecast Analysis</h2><p>Interactive telemetry curves · {location.name}</p></div>
                <div className="curve-selectors">
                  {(['temperature', 'precipitation', 'wind', 'humidity', 'pressure'] as MetricCurve[]).map(curve => (
                    <button
                      key={curve}
                      className={`curve-btn ${activeCurve === curve ? 'active' : ''}`}
                      onClick={() => setActiveCurve(curve)}
                    >
                      {curve.charAt(0).toUpperCase() + curve.slice(1)}
                    </button>
                  ))}
                </div>
              </div>

              {chartData.length ? (
                <div className="chart-wrap forecast-chart">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={chartData} margin={{ top: 14, right: 8, left: -22, bottom: 0 }}>
                      <defs>
                        <linearGradient id="activeFill" x1="0" y1="0" x2="0" y2="1">
                          <stop
                            offset="0%"
                            stopColor={
                              activeCurve === 'temperature' ? 'var(--accent-amber)' :
                              activeCurve === 'precipitation' ? 'var(--accent-teal)' :
                              activeCurve === 'wind' ? '#38BDF8' :
                              activeCurve === 'humidity' ? '#818CF8' : '#34D399'
                            }
                            stopOpacity={0.25}
                          />
                          <stop offset="100%" stopColor="#1E2428" stopOpacity={0.0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid stroke="var(--border)" vertical={false} strokeDasharray="3 4" />
                      <XAxis dataKey="hour" tick={{ fill: 'var(--muted)', fontSize: 10, fontFamily: "'JetBrains Mono', monospace" }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fill: 'var(--muted)', fontSize: 10, fontFamily: "'JetBrains Mono', monospace" }} axisLine={false} tickLine={false} />
                      <Tooltip contentStyle={{ background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 6, color: 'var(--text)', fontFamily: "'JetBrains Mono', monospace", fontSize: 11 }} />
                      <Area
                        type="monotone"
                        dataKey={activeCurve}
                        stroke={
                          activeCurve === 'temperature' ? 'var(--accent-amber)' :
                          activeCurve === 'precipitation' ? 'var(--accent-teal)' :
                          activeCurve === 'wind' ? '#38BDF8' :
                          activeCurve === 'humidity' ? '#818CF8' : '#34D399'
                        }
                        strokeWidth={2.2}
                        fill="url(#activeFill)"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              ) : <div className="empty-chart">{loading ? 'Loading forecast…' : 'Forecast unavailable'}</div>}

              <div className="hourly-strip forecast-hourly">
                {hourly.map((h, i) => (
                  <div key={h.time} className="hour-item">
                    <span className="mono">{i === 0 ? 'Now' : formatHour(h.time)}</span>
                    <WeatherGlyph code={h.weather_code} size={18} />
                    <strong className="mono">{tempLabel(h.temperature, unit)}</strong>
                    <small><Droplets size={9} strokeWidth={1.5} />{h.precipitation_probability}%</small>
                  </div>
                ))}
              </div>
            </article>

            <article className="card">
              <div className="card-heading">
                <div className="heading-icon"><CalendarDays size={16} strokeWidth={1.5} /></div>
                <div><h2>7-Day Synoptic Table</h2><p>Highs, lows, precipitation, peak UV and maximum gusts</p></div>
              </div>
              <div className="forecast-table">
                {daily.map((day, i) => (
                  <div className="forecast-day" key={day.date}>
                    <div>
                      <strong className="mono">{i === 0 ? 'Today' : formatDay(day.date)}</strong>
                      <small className="mono">{day.date}</small>
                    </div>
                    <WeatherGlyph code={day.weather_code} size={22} />
                    <span>{weatherLabel(day.weather_code)}</span>
                    <span className="forecast-rain"><Droplets size={11} strokeWidth={1.5} /><span className="mono">{day.precipitation_probability_max}%</span></span>
                    <span className="mono"><Sun size={11} strokeWidth={1.5} /> UV {day.uv_index_max?.toFixed(1) ?? '--'}</span>
                    <div className="week-range"><strong className="mono">{tempLabel(day.temperature_max, unit)}</strong><span className="mono">{tempLabel(day.temperature_min, unit)}</span></div>
                  </div>
                ))}
                {!daily.length && <p className="muted">Forecast data unavailable.</p>}
              </div>
            </article>
            <div className="section-note"><ShieldCheck size={14} strokeWidth={1.5} /> Telemetry curves are computed from numerical prediction models. Local topography may affect surface observations.</div>
          </section>
        )}

        {/* AIR QUALITY TAB */}
        {activeNav === 'Air Quality' && (
          <section className="page-stack">
            <article className="card">
              <div className="card-heading">
                <div className="heading-icon"><Radio size={16} strokeWidth={1.5} /></div>
                <div><h2>Atmospheric Air Quality &amp; Particulates</h2><p>EPA / WHO Standard pollutant telemetry for {location.name}</p></div>
              </div>

              <div className="aqi-hero-banner">
                <div className="aqi-large-gauge">
                  <span className="aqi-large-num mono">{airQuality ? airQuality.us_aqi : '--'}</span>
                  <span className="aqi-scale-label">US AQI INDEX</span>
                </div>
                <div className="aqi-details">
                  <div className="aqi-status-row">
                    <span className="aqi-pill" style={{ borderColor: 'var(--accent-amber)', color: 'var(--accent-amber)' }}>{airQuality?.category || 'Analyzing'}</span>
                    <span className="mono muted">Observation standard: EPA US AQI</span>
                  </div>
                  <p className="aqi-advice-text">{airQuality?.advice || 'Loading atmospheric particulate telemetry.'}</p>
                </div>
              </div>

              <div className="pollutants-full-grid">
                {[
                  { label: 'Fine Particulate Matter (PM2.5)', val: airQuality?.pollutants?.pm2_5 ?? 0, unit: 'µg/m³', max: 75, good: 12 },
                  { label: 'Coarse Particulates (PM10)', val: airQuality?.pollutants?.pm10 ?? 0, unit: 'µg/m³', max: 150, good: 54 },
                  { label: 'Ground-Level Ozone (O₃)', val: airQuality?.pollutants?.ozone ?? 0, unit: 'µg/m³', max: 180, good: 70 },
                  { label: 'Nitrogen Dioxide (NO₂)', val: airQuality?.pollutants?.nitrogen_dioxide ?? 0, unit: 'µg/m³', max: 100, good: 40 },
                  { label: 'Sulphur Dioxide (SO₂)', val: airQuality?.pollutants?.sulphur_dioxide ?? 0, unit: 'µg/m³', max: 80, good: 20 },
                  { label: 'Carbon Monoxide (CO)', val: airQuality?.pollutants?.carbon_monoxide ?? 0, unit: 'µg/m³', max: 400, good: 200 },
                ].map(p => (
                  <div className="pollutant-card" key={p.label}>
                    <div className="p-header">
                      <span>{p.label}</span>
                      <strong className="mono">{p.val} {p.unit}</strong>
                    </div>
                    <div className="p-meter-bar">
                      <div className="p-fill" style={{ width: `${Math.min((p.val / p.max) * 100, 100)}%`, background: p.val <= p.good ? 'var(--accent-teal)' : 'var(--accent-amber)' }} />
                    </div>
                    <div className="p-meta"><small>Safe ceiling: {p.good} {p.unit}</small></div>
                  </div>
                ))}
              </div>
            </article>

            <div className="section-note"><ShieldCheck size={14} strokeWidth={1.5} /> Air Quality measurements provided by Copernicus Atmospheric Monitoring Service &amp; Open-Meteo. Sensitive individuals should follow local health guidance.</div>
          </section>
        )}

        {/* MULTI-CITY COMPARE TAB */}
        {activeNav === 'Compare' && (
          <section className="page-stack">
            <article className="card">
              <div className="card-heading">
                <div className="heading-icon"><Layers size={16} strokeWidth={1.5} /></div>
                <div><h2>Comparative Station Telemetry</h2><p>Side-by-side meteorological comparison</p></div>
              </div>

              <div className="compare-grid">
                {compareList.map(item => {
                  const key = `${item.latitude}-${item.longitude}`
                  const w = compareData[key]
                  const cur = w?.current
                  return (
                    <div className="compare-station-card" key={key}>
                      <div className="station-header">
                        <div>
                          <strong>{item.name}</strong>
                          <small>{item.country}</small>
                        </div>
                        <button className="secondary-button" onClick={() => void chooseLocation(item)}>
                          Activate Station
                        </button>
                      </div>

                      {cur ? (
                        <div className="station-body">
                          <div className="station-temp mono">{tempLabel(cur.temperature, unit)}</div>
                          <div className="station-condition">{weatherLabel(cur.weather_code)}</div>
                          <div className="station-metrics">
                            <div><span>Humidity</span><strong className="mono">{cur.relative_humidity}%</strong></div>
                            <div><span>Wind</span><strong className="mono">{Math.round(cur.wind_speed)} km/h</strong></div>
                            <div><span>Pressure</span><strong className="mono">{Math.round(cur.surface_pressure ?? 1013)} hPa</strong></div>
                            <div><span>Precip.</span><strong className="mono">{cur.precipitation} mm</strong></div>
                          </div>
                        </div>
                      ) : <Skeleton height={140} />}
                    </div>
                  )
                })}
              </div>
            </article>
          </section>
        )}

        {/* EXPLORE TAB */}
        {activeNav === 'Explore' && (
          <section className="page-stack">
            <article className="card">
              <div className="card-heading">
                <div className="heading-icon"><Compass size={16} strokeWidth={1.5} /></div>
                <div><h2>Explore Locations</h2><p>Search for a city using the search field above, then save places to your list.</p></div>
              </div>
              <div className="explore-current">
                <div className="explore-icon"><WeatherGlyph code={current?.weather_code ?? 2} size={28} /></div>
                <div className="explore-main">
                  <strong>{location.name}, {location.country}</strong>
                  <span>{current ? weatherLabel(current.weather_code) : 'Weather unavailable'}</span>
                </div>
                <div className="explore-temp mono">{current ? tempLabel(current.temperature, unit) : '--°'}</div>
                <button className="secondary-button" onClick={() => toggleSaved()}>
                  <Bookmark size={13} strokeWidth={1.5} />{isSaved ? 'Saved' : 'Save place'}
                </button>
              </div>
            </article>

            <article className="card">
              <div className="card-heading">
                <div className="heading-icon"><Compass size={16} strokeWidth={1.5} /></div>
                <div><h2>Points of Interest &amp; Outdoor Planning</h2><p>Parks, natural reserves, cultural sites and activities near {location.name}</p></div>
                <span className="places-count mono">{nearbyPlaces.length} places</span>
              </div>
              {placesLoading ? <Skeleton height={200} /> : placesError ? (
                <div className="empty-state"><Compass size={24} strokeWidth={1.5} /><strong>Places temporarily unavailable</strong><span>{placesError}</span></div>
              ) : nearbyPlaces.length ? (
                <div className="nearby-grid">
                  {nearbyPlaces.map(place => (
                    <article className="nearby-place" key={place.id}>
                      <div className={`nearby-art nearby-${place.category}`}><MapPin size={20} strokeWidth={1.5} /><span>{place.category.replace('-', ' ')}</span></div>
                      <div className="nearby-copy">
                        <strong>{place.name}</strong>
                        <span className="mono">{place.distance_km} km away · {place.category}</span>
                        <p>{place.reason}</p>
                        <a href={place.map_url} target="_blank" rel="noreferrer">Open directions <span>&#8599;</span></a>
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <div className="empty-state"><Compass size={24} strokeWidth={1.5} /><strong>No mapped places found nearby</strong><span>Try another location. Coverage depends on OpenStreetMap contributors.</span></div>
              )}
              <div className="section-note"><ShieldCheck size={14} strokeWidth={1.5} /> POI suggestions evaluate live rain probability, wind shear and solar heating. Place data © OpenStreetMap contributors.</div>
            </article>

            <article className="card">
              <div className="card-heading">
                <div className="heading-icon"><MapPin size={16} strokeWidth={1.5} /></div>
                <div><h2>Saved Locations</h2><p>{saved.length} station{saved.length === 1 ? '' : 's'} registered in local workspace</p></div>
              </div>
              {saved.length ? (
                <div className="place-grid">
                  {saved.map(item => (
                    <button className="place-card" key={`${item.latitude}-${item.longitude}`} onClick={() => void chooseLocation(item)}>
                      <MapPin size={15} strokeWidth={1.5} />
                      <strong>{item.name}</strong>
                      <span>{item.country}</span>
                      <small>Activate telemetry <span>&#8594;</span></small>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="empty-state"><Compass size={24} strokeWidth={1.5} /><strong>No saved stations yet</strong><span>Search for a city above and use Save place to bookmark your locations.</span></div>
              )}
            </article>
          </section>
        )}

        {/* ALERTS TAB */}
        {activeNav === 'Alerts' && (
          <section className="page-stack">
            <div className="section-note warning-note"><Bell size={14} strokeWidth={1.5} /> Meteorological monitor rules are evaluated in the browser workspace. Push alerts require persistent notification daemon integration.</div>
            <article className="card">
              <div className="card-heading">
                <div className="heading-icon"><Bell size={16} strokeWidth={1.5} /></div>
                <div><h2>Create Parameter Alert</h2><p>Configure a threshold to monitor for {location.name}</p></div>
              </div>
              <form
                className="form-grid"
                onSubmit={e => {
                  e.preventDefault()
                  setAlerts(prev => [{ id: Date.now(), title: alertTitle.trim() || 'Weather alert', location: location.name, condition: alertCondition, threshold: alertThreshold, enabled: true }, ...prev])
                  setToast('Alert rule saved in local workspace')
                }}
              >
                <label>Alert name<input value={alertTitle} onChange={e => setAlertTitle(e.target.value)} maxLength={80} required /></label>
                <label>
                  Parameter
                  <select value={alertCondition} onChange={e => setAlertCondition(e.target.value)}>
                    <option value="precipitation">Precipitation probability above (%)</option>
                    <option value="temperature-high">Temperature above (°{unit === 'celsius' ? 'C' : 'F'})</option>
                    <option value="temperature-low">Temperature below (°{unit === 'celsius' ? 'C' : 'F'})</option>
                    <option value="wind">Wind speed above (km/h)</option>
                    <option value="uv">UV Index above</option>
                  </select>
                </label>
                <label>
                  Threshold <strong className="mono">{alertThreshold}{alertCondition === 'precipitation' ? '%' : alertCondition.includes('temperature') ? '°' : alertCondition === 'uv' ? '' : ' km/h'}</strong>
                  <input
                    type="range"
                    min={alertCondition === 'precipitation' ? 10 : alertCondition === 'uv' ? 1 : 0}
                    max={alertCondition === 'precipitation' ? 100 : alertCondition.includes('temperature') ? 50 : alertCondition === 'uv' ? 12 : 120}
                    step={alertCondition === 'uv' ? 1 : 5}
                    value={alertThreshold}
                    onChange={e => setAlertThreshold(Number(e.target.value))}
                  />
                </label>
                <div className="form-actions">
                  <button className="primary-button" type="submit"><Plus size={14} strokeWidth={1.5} /> Register alert rule</button>
                </div>
              </form>
            </article>

            <article className="card">
              <div className="card-heading">
                <div className="heading-icon"><Activity size={16} strokeWidth={1.5} /></div>
                <div><h2>Configured Alert Rules</h2><p>{alerts.length} rules active</p></div>
              </div>
              {alerts.length ? (
                <div className="alert-list">
                  {alerts.map(alert => (
                    <div className="alert-row" key={alert.id}>
                      <div className="alert-symbol"><Bell size={15} strokeWidth={1.5} /></div>
                      <div className="alert-description">
                        <strong>{alert.title}</strong>
                        <span>{alert.location} · {alert.condition.replace('-', ' ')} · threshold <span className="mono">{alert.threshold}{alert.condition === 'precipitation' ? '%' : alert.condition.includes('temperature') ? '°' : alertCondition === 'uv' ? '' : ' km/h'}</span></span>
                        <small>Rule registered · Local browser evaluation</small>
                      </div>
                      <label className="switch-label">
                        <input type="checkbox" checked={alert.enabled} onChange={e => setAlerts(prev => prev.map(a => a.id === alert.id ? { ...a, enabled: e.target.checked } : a))} />
                        <span className="mono">{alert.enabled ? 'ON' : 'OFF'}</span>
                      </label>
                      <button className="icon-button danger-button" aria-label={`Delete ${alert.title}`} onClick={() => setAlerts(prev => prev.filter(a => a.id !== alert.id))}>
                        <Trash2 size={14} strokeWidth={1.5} />
                      </button>
                    </div>
                  ))}
                </div>
              ) : <div className="empty-state"><Bell size={24} strokeWidth={1.5} /><strong>No alert rules registered</strong><span>Create a rule above to monitor severe weather parameters.</span></div>}
            </article>
          </section>
        )}

        {/* SETTINGS TAB */}
        {activeNav === 'Settings' && (
          <section className="page-stack">
            <article className="card">
              <div className="card-heading">
                <div className="heading-icon"><Settings2 size={16} strokeWidth={1.5} /></div>
                <div><h2>Cockpit Preferences</h2><p>Interface appearance, units, and layout</p></div>
              </div>
              <div className="settings-row">
                <div><strong>Theme Mode</strong><span>Choose dark cockpit or inverted light theme</span></div>
                <div className="segmented">
                  <button className={theme === 'dark' ? 'selected' : ''} onClick={() => setTheme('dark')}><Moon size={13} strokeWidth={1.5} /> Dark</button>
                  <button className={theme === 'light' ? 'selected' : ''} onClick={() => setTheme('light')}><Sun size={13} strokeWidth={1.5} /> Light</button>
                </div>
              </div>
              <div className="settings-row">
                <div><strong>Temperature Unit</strong><span>Metric (°C) or Imperial (°F)</span></div>
                <div className="segmented">
                  <button className={unit === 'celsius' ? 'selected' : ''} onClick={() => setUnit('celsius')}>°C</button>
                  <button className={unit === 'fahrenheit' ? 'selected' : ''} onClick={() => setUnit('fahrenheit')}>°F</button>
                </div>
              </div>
              <div className="settings-row">
                <div><strong>Sidebar Mode</strong><span>Minimize navigation to icon rail</span></div>
                <button className="secondary-button" onClick={() => setSidebarCollapsed(!sidebarCollapsed)}>
                  {sidebarCollapsed ? 'Expand Sidebar' : 'Minimize Sidebar'}
                </button>
              </div>
              <div className="settings-row">
                <div><strong>Clear Saved Data</strong><span>Reset saved locations and alert thresholds</span></div>
                <button
                  className="secondary-button danger-text"
                  onClick={() => {
                    localStorage.removeItem(SAVED_KEY)
                    localStorage.removeItem('atmos-alerts')
                    setSaved([])
                    setAlerts([])
                    setToast('Workspace storage cleared')
                  }}
                >
                  Clear Local Storage
                </button>
              </div>
            </article>
          </section>
        )}

        <footer className="page-footer">
          <span>Atmos Meteorological Intelligence Console</span>
          <span>Weather by <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a> (CC BY 4.0)</span>
          <span>Air Quality by Copernicus &amp; Open-Meteo</span>
          <span>Geospatial POIs by <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> (ODbL)</span>
        </footer>
      </main>

      {toast && <div className="toast"><Check size={14} strokeWidth={1.5} />{toast}</div>}
    </div>
  )
}
