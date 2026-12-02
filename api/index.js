// Vercel entry point. The Express app from backend/ is compiled by `npm run build`
// and served as one serverless function; vercel.json rewrites every /api/* path here,
// and Express sees the original URL, so the same routes work locally and on Vercel.
import { createApp } from '../backend/dist/src/app.js'

export default createApp()
