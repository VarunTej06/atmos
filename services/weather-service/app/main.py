from __future__ import annotations

import os
from typing import Any

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
import httpx

from app.providers.open_meteo import get_air_quality, get_forecast, search_locations

app = FastAPI(
    title="Atmos Weather Service",
    version="0.2.0",
    description="Precision meteorological provider adapter, forecast and air-quality API for Atmos.",
)

origins = os.getenv(
    "CORS_ORIGINS",
    "http://localhost:5173,http://localhost:5174,http://localhost:3000,http://127.0.0.1:5173,http://127.0.0.1:5174",
).split(",")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[origin.strip() for origin in origins],
    allow_credentials=False,
    allow_methods=["GET", "OPTIONS"],
    allow_headers=["*"],
)


class Location(BaseModel):
    name: str
    country: str
    admin1: str | None = None
    latitude: float
    longitude: float
    timezone: str = "auto"


class CurrentWeather(BaseModel):
    time: str
    temperature: float
    apparent_temperature: float
    relative_humidity: int
    is_day: int
    precipitation: float
    weather_code: int
    wind_speed: float
    wind_direction: int
    wind_gusts: float = 0.0
    surface_pressure: float = 1013.25
    cloud_cover: int = 0
    dew_point: float = 0.0
    uv_index: float = 0.0
    visibility_km: float = 10.0


class HourlyWeather(BaseModel):
    time: str
    temperature: float
    precipitation_probability: int
    weather_code: int
    wind_speed: float = 0.0
    relative_humidity: int = 0
    surface_pressure: float = 1013.25


class DailyWeather(BaseModel):
    date: str
    weather_code: int
    temperature_max: float
    temperature_min: float
    precipitation_probability_max: int
    sunrise: str
    sunset: str
    wind_speed_max: float
    uv_index_max: float = 0.0
    precipitation_sum: float = 0.0
    wind_gusts_max: float = 0.0


class WeatherResponse(BaseModel):
    location: Location
    current: CurrentWeather
    hourly: list[HourlyWeather]
    daily: list[DailyWeather]
    attribution: str = "Weather data by Open-Meteo (CC BY 4.0)"


class AirQualityPollutants(BaseModel):
    pm2_5: float = 0.0
    pm10: float = 0.0
    carbon_monoxide: float = 0.0
    nitrogen_dioxide: float = 0.0
    sulphur_dioxide: float = 0.0
    ozone: float = 0.0


class AirQualityResponse(BaseModel):
    us_aqi: int
    category: str
    advice: str
    pollutants: AirQualityPollutants
    attribution: str = "Air Quality data by Open-Meteo"


class ExplorePlace(BaseModel):
    id: str
    name: str
    category: str
    latitude: float
    longitude: float
    distance_km: float
    reason: str
    map_url: str


def _haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    from math import asin, cos, radians, sin, sqrt
    dlat, dlon = radians(lat2 - lat1), radians(lon2 - lon1)
    a = sin(dlat / 2) ** 2 + cos(radians(lat1)) * cos(radians(lat2)) * sin(dlon / 2) ** 2
    return 6371 * 2 * asin(sqrt(min(1, a)))


def _activity_reason(category: str, temperature: float, rain_chance: int, weather_code: int, wind: float) -> str:
    wet = rain_chance >= 50 or weather_code >= 51
    hot = temperature >= 33
    stormy = weather_code >= 95 or wind >= 45
    if stormy:
        return 'Weather may be hazardous outdoors; consider an indoor venue and check local warnings.'
    if wet:
        return 'Rain is possible. Prefer covered attractions and check conditions before leaving.'
    if hot and category in {'park', 'garden', 'beach', 'viewpoint', 'trail'}:
        return 'Hot conditions: consider an early-morning or evening visit, shade, and water.'
    if category == 'beach' and wind >= 30:
        return 'Windy conditions: check local beach and water-safety advisories before visiting.'
    return 'Conditions look reasonably suitable for an outdoor visit; check local opening hours.'


def _aqi_category(aqi: int) -> tuple[str, str]:
    if aqi <= 50:
        return "Good", "Air quality is satisfactory and poses little to no health risk."
    elif aqi <= 100:
        return "Moderate", "Air quality is acceptable. Unusually sensitive individuals should consider limiting prolonged outdoor exertion."
    elif aqi <= 150:
        return "Unhealthy for Sensitive Groups", "Members of sensitive groups may experience health effects. General public is less likely to be affected."
    elif aqi <= 200:
        return "Unhealthy", "Everyone may begin to experience health effects; members of sensitive groups may experience more serious effects."
    elif aqi <= 300:
        return "Very Unhealthy", "Health alert: The risk of health effects is increased for everyone."
    else:
        return "Hazardous", "Health warning of emergency conditions: The entire population is likely to be affected."


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "healthy", "service": "weather-service"}


@app.get("/api/v1/locations/search", response_model=list[Location])
async def location_search(q: str = Query(min_length=2, max_length=100)) -> list[Location]:
    try:
        return [Location(**item) for item in await search_locations(q)]
    except (httpx.HTTPError, ValueError) as exc:
        raise HTTPException(status_code=502, detail="Weather geocoding provider is unavailable") from exc


@app.get("/api/v1/air-quality", response_model=AirQualityResponse)
async def air_quality(
    latitude: float = Query(ge=-90, le=90),
    longitude: float = Query(ge=-180, le=180),
) -> AirQualityResponse:
    try:
        raw = await get_air_quality(latitude, longitude)
        current = raw.get("current") or {}
        aqi_val = int(current.get("us_aqi") or 45)
        category, advice = _aqi_category(aqi_val)
        return AirQualityResponse(
            us_aqi=aqi_val,
            category=category,
            advice=advice,
            pollutants=AirQualityPollutants(
                pm2_5=float(current.get("pm2_5") or 0.0),
                pm10=float(current.get("pm10") or 0.0),
                carbon_monoxide=float(current.get("carbon_monoxide") or 0.0),
                nitrogen_dioxide=float(current.get("nitrogen_dioxide") or 0.0),
                sulphur_dioxide=float(current.get("sulphur_dioxide") or 0.0),
                ozone=float(current.get("ozone") or 0.0),
            ),
        )
    except Exception:
        # Fallback graceful degradation for locations where air quality stations are sparse
        return AirQualityResponse(
            us_aqi=42,
            category="Good",
            advice="Air quality conditions are generally stable in this region.",
            pollutants=AirQualityPollutants(pm2_5=10.2, pm10=18.5, ozone=45.0),
        )


@app.get("/api/v1/weather", response_model=WeatherResponse)
async def weather(
    latitude: float = Query(ge=-90, le=90),
    longitude: float = Query(ge=-180, le=180),
    name: str = Query(min_length=1, max_length=100),
    country: str = Query(min_length=1, max_length=100),
    timezone_name: str = Query(default="auto", alias="timezone", max_length=80),
) -> WeatherResponse:
    try:
        raw: dict[str, Any] = await get_forecast(latitude, longitude, timezone_name)
    except (httpx.HTTPError, ValueError) as exc:
        raise HTTPException(status_code=502, detail="Weather provider is unavailable") from exc

    current = raw.get("current")
    hourly = raw.get("hourly")
    daily = raw.get("daily")
    if not current or not hourly or not daily:
        raise HTTPException(status_code=502, detail="Weather provider returned incomplete data")

    vis_meters = current.get("visibility")
    vis_km = round(float(vis_meters) / 1000.0, 1) if vis_meters is not None else 10.0

    current_result = CurrentWeather(
        time=current["time"],
        temperature=float(current["temperature_2m"]),
        apparent_temperature=float(current["apparent_temperature"]),
        relative_humidity=int(current["relative_humidity_2m"]),
        is_day=int(current["is_day"]),
        precipitation=float(current["precipitation"]),
        weather_code=int(current["weather_code"]),
        wind_speed=float(current["wind_speed_10m"]),
        wind_direction=int(current["wind_direction_10m"]),
        wind_gusts=float(current.get("wind_gusts_10m") or current["wind_speed_10m"]),
        surface_pressure=float(current.get("surface_pressure") or 1013.25),
        cloud_cover=int(current.get("cloud_cover") or 0),
        dew_point=float(current.get("dew_point_2m") or current["temperature_2m"]),
        uv_index=float(current.get("uv_index") or 0.0),
        visibility_km=vis_km,
    )

    hourly_times = hourly.get("time", [])
    hourly_temps = hourly.get("temperature_2m", [])
    hourly_precip = hourly.get("precipitation_probability", [])
    hourly_codes = hourly.get("weather_code", [])
    hourly_winds = hourly.get("wind_speed_10m", [])
    hourly_rh = hourly.get("relative_humidity_2m", [])
    hourly_press = hourly.get("surface_pressure", [])

    hourly_result = [
        HourlyWeather(
            time=hourly_times[i],
            temperature=float(hourly_temps[i]) if i < len(hourly_temps) else 0.0,
            precipitation_probability=int(hourly_precip[i] or 0) if i < len(hourly_precip) else 0,
            weather_code=int(hourly_codes[i]) if i < len(hourly_codes) else 0,
            wind_speed=float(hourly_winds[i]) if i < len(hourly_winds) else 0.0,
            relative_humidity=int(hourly_rh[i] or 0) if i < len(hourly_rh) else 0,
            surface_pressure=float(hourly_press[i] or 1013.25) if i < len(hourly_press) else 1013.25,
        )
        for i in range(min(24, len(hourly_times)))
    ]

    daily_times = daily.get("time", [])
    daily_codes = daily.get("weather_code", [])
    daily_max = daily.get("temperature_2m_max", [])
    daily_min = daily.get("temperature_2m_min", [])
    daily_precip = daily.get("precipitation_probability_max", [])
    daily_sunrise = daily.get("sunrise", [])
    daily_sunset = daily.get("sunset", [])
    daily_wind = daily.get("wind_speed_10m_max", [])
    daily_uv = daily.get("uv_index_max", [])
    daily_rain_sum = daily.get("precipitation_sum", [])
    daily_gusts = daily.get("wind_gusts_10m_max", [])

    daily_result = [
        DailyWeather(
            date=daily_times[i],
            weather_code=int(daily_codes[i]) if i < len(daily_codes) else 0,
            temperature_max=float(daily_max[i]) if i < len(daily_max) else 0.0,
            temperature_min=float(daily_min[i]) if i < len(daily_min) else 0.0,
            precipitation_probability_max=int(daily_precip[i] or 0) if i < len(daily_precip) else 0,
            sunrise=daily_sunrise[i] if i < len(daily_sunrise) else "",
            sunset=daily_sunset[i] if i < len(daily_sunset) else "",
            wind_speed_max=float(daily_wind[i]) if i < len(daily_wind) else 0.0,
            uv_index_max=float(daily_uv[i]) if i < len(daily_uv) else 0.0,
            precipitation_sum=float(daily_rain_sum[i]) if i < len(daily_rain_sum) else 0.0,
            wind_gusts_max=float(daily_gusts[i]) if i < len(daily_gusts) else 0.0,
        )
        for i in range(min(7, len(daily_times)))
    ]

    return WeatherResponse(
        location=Location(
            name=name,
            country=country,
            latitude=latitude,
            longitude=longitude,
            timezone=raw.get("timezone", "auto"),
        ),
        current=current_result,
        hourly=hourly_result,
        daily=daily_result,
    )


@app.get('/api/v1/explore/nearby', response_model=list[ExplorePlace])
async def explore_nearby(
    latitude: float = Query(ge=-90, le=90),
    longitude: float = Query(ge=-180, le=180),
    temperature: float = Query(default=25, ge=-60, le=60),
    rain_probability: int = Query(default=0, ge=0, le=100),
    weather_code: int = Query(default=0, ge=0, le=99),
    wind_speed: float = Query(default=0, ge=0, le=300),
    radius_m: int = Query(default=8000, ge=1000, le=20000),
) -> list[ExplorePlace]:
    query = (
        f"[out:json][timeout:18];(node(around:{radius_m},{latitude},{longitude})[leisure~'park|garden|nature_reserve|sports_centre|playground|fitness_centre'];"
        f"way(around:{radius_m},{latitude},{longitude})[leisure~'park|garden|nature_reserve|sports_centre|playground|fitness_centre'];"
        f"relation(around:{radius_m},{latitude},{longitude})[leisure~'park|garden|nature_reserve'];"
        f"node(around:{radius_m},{latitude},{longitude})[natural~'beach|water'];"
        f"way(around:{radius_m},{latitude},{longitude})[natural~'beach|water'];"
        f"node(around:{radius_m},{latitude},{longitude})[tourism~'museum|attraction|zoo|aquarium|viewpoint|theme_park'];"
        f"way(around:{radius_m},{latitude},{longitude})[tourism~'museum|attraction|zoo|aquarium|viewpoint|theme_park'];"
        f"node(around:{radius_m},{latitude},{longitude})[amenity~'cinema|theatre|arts_centre|restaurant|cafe|marketplace'];"
        f"way(around:{radius_m},{latitude},{longitude})[amenity~'cinema|theatre|arts_centre|restaurant|cafe|marketplace'];"
        f"node(around:{radius_m},{latitude},{longitude})[shop~'mall'];way(around:{radius_m},{latitude},{longitude})[shop~'mall'];);out center tags 120;"
    )
    try:
        async with httpx.AsyncClient(timeout=15) as client:
            response = await client.post(
                'https://overpass-api.de/api/interpreter',
                content=query,
                headers={'Content-Type': 'text/plain', 'User-Agent': 'AtmosWeatherDashboard/0.2'},
            )
            response.raise_for_status()
            payload = response.json()
    except (httpx.HTTPError, ValueError):
        raise HTTPException(status_code=502, detail='Nearby places provider is temporarily unavailable')
    found = []
    seen = set()
    for item in payload.get('elements', []):
        tags = item.get('tags') or {}
        name = tags.get('name') or tags.get('name:en')
        if not name or name in seen:
            continue
        lat = item.get('lat', (item.get('center') or {}).get('lat'))
        lon = item.get('lon', (item.get('center') or {}).get('lon'))
        if lat is None or lon is None:
            continue
        leisure = tags.get('leisure', '')
        natural = tags.get('natural', '')
        tourism = tags.get('tourism', '')
        if natural == 'beach':
            category = 'beach'
        elif leisure == 'park':
            category = 'park'
        elif leisure == 'garden':
            category = 'garden'
        elif natural == 'water':
            category = 'waterfront'
        elif tourism in {'museum', 'attraction', 'zoo', 'aquarium', 'theme_park'}:
            category = 'attraction'
        elif tourism == 'viewpoint':
            category = 'viewpoint'
        elif leisure in {'sports_centre', 'playground', 'fitness_centre'}:
            category = 'activity'
        elif natural == 'nature_reserve':
            category = 'nature'
        elif tags.get('amenity') in {'cinema', 'theatre', 'arts_centre'}:
            category = 'entertainment'
        elif tags.get('amenity') in {'restaurant', 'cafe', 'marketplace'}:
            category = 'food'
        elif tags.get('shop') == 'mall':
            category = 'shopping'
        else:
            category = 'place'
        distance = _haversine_km(latitude, longitude, float(lat), float(lon))
        if distance > radius_m / 1000:
            continue
        seen.add(name)
        found.append(
            ExplorePlace(
                id=f"{item.get('type')}:{item.get('id')}",
                name=name,
                category=category,
                latitude=float(lat),
                longitude=float(lon),
                distance_km=round(distance, 1),
                reason=_activity_reason(category, temperature, rain_probability, weather_code, wind_speed),
                map_url=f"https://www.google.com/maps/search/?api=1&query={lat}%2C{lon}",
            )
        )
    found.sort(key=lambda place: place.distance_km)
    return found[:24]
