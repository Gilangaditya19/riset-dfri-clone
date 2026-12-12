import { createClient } from '@supabase/supabase-js'
import { createDfriData } from './dfri-data.mjs'

const { VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: key } = import.meta.env
export const dfri = url && key ? createDfriData(createClient(url, key)) : null
