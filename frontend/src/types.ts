export type LocationResult = {
  name: string
  country: string
  admin1?: string | null
  latitude: number
  longitude: number
  timezone?: string
}

export type CurrentWeather = {
  time: string
  temperature: number
  apparent_temperature: number
  relative_humidity: number
  is_day: number
  precipitation: number
  weather_code: number
  wind_speed: number
  wind_direction: number
  wind_gusts?: number
  surface_pressure?: number
  cloud_cover?: number
  dew_point?: number
  uv_index?: number
  visibility_km?: number
}

export type HourlyForecast = {
  time: string
  temperature: number
  precipitation_probability: number
  weather_code: number
  wind_speed?: number
  relative_humidity?: number
  surface_pressure?: number
}

export type DailyForecast = {
  date: string
  weather_code: number
  temperature_max: number
  temperature_min: number
  precipitation_probability_max: number
  sunrise: string
  sunset: string
  wind_speed_max: number
  uv_index_max?: number
  precipitation_sum?: number
  wind_gusts_max?: number
}

export type WeatherResponse = {
  location: LocationResult
  current: CurrentWeather
  hourly: HourlyForecast[]
  daily: DailyForecast[]
  attribution: string
}

export type AirQualityPollutants = {
  pm2_5: number
  pm10: number
  carbon_monoxide: number
  nitrogen_dioxide: number
  sulphur_dioxide: number
  ozone: number
}

export type AirQualityResponse = {
  us_aqi: number
  category: string
  advice: string
  pollutants: AirQualityPollutants
  attribution: string
}
