export type CropRuleDefinition = {
  cropName: string
  season: string
  // Comfortable temperature during the growing season, degrees C
  minTemperature: number
  maxTemperature: number
  // Yearly rainfall the crop can grow on without irrigation, mm
  minRainfall: number
  maxRainfall: number
  // Relative humidity, %
  minHumidity?: number
  maxHumidity?: number
  preferredLand: string[]
  notes: string
}

// Ranges follow the usual school-geography figures for Indian crops (e.g. rice needs
// above 100 cm of rain), written here in mm.
export const cropRules: CropRuleDefinition[] = [
  {
    cropName: 'Rice',
    season: 'Kharif',
    minTemperature: 22,
    maxTemperature: 35,
    minRainfall: 1000,
    maxRainfall: 2400,
    minHumidity: 55,
    preferredLand: ['Cropland', 'Herbaceous wetland', 'Wet agricultural belt'],
    notes: 'Best where humidity and monsoon rainfall are high.',
  },
  {
    cropName: 'Wheat',
    season: 'Rabi',
    minTemperature: 12,
    maxTemperature: 28,
    minRainfall: 350,
    maxRainfall: 1200,
    preferredLand: ['Cropland', 'Agricultural mosaic', 'Alluvial plain'],
    notes: 'Good winter crop in plains with moderate rainfall.',
  },
  {
    cropName: 'Maize',
    season: 'Kharif/Rabi',
    minTemperature: 18,
    maxTemperature: 32,
    minRainfall: 500,
    maxRainfall: 1600,
    preferredLand: ['Cropland', 'Shrubland', 'Agricultural mosaic'],
    notes: 'Flexible crop for warm, moderately wet regions.',
  },
  {
    cropName: 'Mustard',
    season: 'Rabi',
    minTemperature: 10,
    maxTemperature: 28,
    minRainfall: 200,
    maxRainfall: 900,
    preferredLand: ['Cropland', 'Agricultural mosaic', 'Alluvial plain'],
    notes: 'Works well in cooler dry-season conditions.',
  },
  {
    cropName: 'Sugarcane',
    season: 'Annual',
    minTemperature: 24,
    maxTemperature: 36,
    minRainfall: 1200,
    maxRainfall: 2600,
    minHumidity: 60,
    preferredLand: ['Cropland', 'Wet agricultural belt', 'Alluvial plain'],
    notes: 'High water-demand crop for warm humid belts.',
  },
  {
    cropName: 'Pulses',
    season: 'Rabi/Kharif',
    minTemperature: 18,
    maxTemperature: 32,
    minRainfall: 350,
    maxRainfall: 1250,
    preferredLand: ['Cropland', 'Shrubland', 'Bare sparse vegetation'],
    notes: 'Lower water demand and useful where rainfall is moderate.',
  },
]
