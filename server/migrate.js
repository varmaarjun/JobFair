import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import pg from 'pg'

if (!process.env.DATABASE_URL) {
  console.log('DATABASE_URL is not set; PostgreSQL migration skipped.')
  process.exit(0)
}

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.PGSSL === 'false' ? false : { rejectUnauthorized: false }
})

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const schema = await fs.readFile(path.join(__dirname, 'schema.sql'), 'utf8')
await pool.query(schema)
await pool.end()
console.log('PostgreSQL schema initialized.')
