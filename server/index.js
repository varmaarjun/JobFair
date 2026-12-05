import express from 'express'
import cors from 'cors'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import http from 'node:http'
import jwt from 'jsonwebtoken'
import multer from 'multer'
import { parse as parseCsv } from 'csv-parse/sync'
import pg from 'pg'
import { Server as SocketServer } from 'socket.io'

const app = express()
app.use(cors({ origin: process.env.CORS_ORIGIN?.split(',') || true }))
app.use(express.json({ limit: '1mb' }))

const pool = process.env.DATABASE_URL
  ? new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.PGSSL === 'false' ? false : { rejectUnauthorized: false } })
  : null
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } })
const jwtSecret = process.env.JWT_SECRET || 'development-only-change-me'
const organizerPin = process.env.ORGANIZER_PIN || '1234'

function requireStaff(role) {
  return (req, res, next) => {
    const token = req.headers.authorization?.replace(/^Bearer /, '')
    if (!token) return res.status(401).json({ error: 'Authentication required' })
    try {
      const session = jwt.verify(token, jwtSecret)
      if (role && role !== 'staff' && session.role !== role && session.role !== 'organizer') {
        return res.status(403).json({ error: 'Insufficient permissions' })
      }
      req.session = session
      next()
    } catch {
      res.status(401).json({ error: 'Invalid or expired session' })
    }
  }
}

const event = { date: '2026-12-20', start: '09:00', end: '16:00' }
const companies = [
  { id: 'c1', name: 'Northstar Tech', contactPerson: 'Anita Rao', contactEmail: 'jobs@northstar.example', contactPhone: '+91 90000 00001', location: 'Bangalore', table: 'A-01', accent: '#2563eb', pin: '482615', roles: [{ title: 'Software Engineer', vacancies: 5, minimumQualification: 'Bachelor', minimumExperience: 1, skills: ['JavaScript', 'SQL', 'Communication'] }, { title: 'QA Analyst', vacancies: 3, minimumQualification: 'Diploma', minimumExperience: 0, skills: ['Testing', 'Communication'] }] },
  { id: 'c2', name: 'GreenGrid Energy', contactPerson: 'Vikram Singh', contactEmail: 'careers@greengrid.example', contactPhone: '+91 90000 00002', location: 'Pune', table: 'A-02', accent: '#059669', pin: '731402', roles: [{ title: 'Electrical Engineer', vacancies: 4, minimumQualification: 'Bachelor', minimumExperience: 2, skills: ['Electrical Systems', 'Safety'] }] },
  { id: 'c3', name: 'Meridian Finance', contactPerson: 'Meera Shah', contactEmail: 'hiring@meridian.example', contactPhone: '+91 90000 00003', location: 'Mumbai', table: 'B-01', accent: '#7c3aed', pin: '659208', roles: [{ title: 'Finance Associate', vacancies: 6, minimumQualification: 'Bachelor', minimumExperience: 0, skills: ['Excel', 'Accounting'] }] }
]
const candidates = [
  { id: 'jf-1042', name: 'Aarav Sharma', role: 'Software Engineer', status: 'In Interview', outcome: null, companyId: 'c1', time: '10:30', table: 'A-01' },
  { id: 'jf-1088', name: 'Priya Nair', role: 'Frontend Developer', status: 'Next', outcome: null, companyId: 'c1', time: '10:45', table: 'A-01' },
  { id: 'jf-1121', name: 'Daniel Thomas', role: 'QA Analyst', status: 'Waiting', outcome: null, companyId: 'c1', time: '11:00', table: 'A-01' },
  { id: 'jf-1204', name: 'Sara Khan', role: 'Data Analyst', status: 'In Interview', outcome: null, companyId: 'c2', time: '10:30', table: 'A-02' },
  { id: 'jf-1237', name: 'Rohan Mehta', role: 'Backend Developer', status: 'Next', outcome: null, companyId: 'c2', time: '10:45', table: 'A-02' },
  { id: 'jf-1301', name: 'Maya Iyer', role: 'Finance Associate', status: 'Waiting', outcome: null, companyId: 'c3', time: '10:50', table: 'B-01' }
]

function randomSixDigitPin() {
  let pin
  do pin = String(Math.floor(100000 + Math.random() * 900000)); while (companies.some(company => company.pin === pin))
  return pin
}

function advanceQueue(companyId) {
  const waiting = candidates
    .filter(candidate => candidate.companyId === companyId && candidate.status === 'Waiting')
    .sort((a, b) => a.time.localeCompare(b.time))

  waiting.forEach((candidate, index) => {
    candidate.status = index === 0 ? 'Next' : 'Waiting'
  })
}

const publicCompany = company => ({ id: company.id, name: company.name, contactPerson: company.contactPerson || '', contactEmail: company.contactEmail || '', contactPhone: company.contactPhone || '', location: company.location || '', table: company.table, accent: company.accent, roles: company.roles || [] })

app.get('/api/health', (_req, res) => res.json({ ok: true, database: pool ? 'postgresql' : 'in-memory' }))
app.get('/api/event', (_req, res) => res.json({ event, companies: companies.map(publicCompany) }))
app.get('/api/display', (_req, res) => {
  const data = companies.map(company => ({
    company: publicCompany(company),
    current: candidates.find(candidate => candidate.companyId === company.id && candidate.status === 'In Interview') || null,
    next: candidates.find(candidate => candidate.companyId === company.id && candidate.status === 'Next') || null,
    waiting: candidates.filter(candidate => candidate.companyId === company.id && candidate.status === 'Waiting')
  }))
  res.json(data)
})
app.get('/api/recruiter/:companyId', requireStaff('staff'), (req, res) => {
  if (req.session.type === 'recruiter' && req.session.companyId !== req.params.companyId) {
    return res.status(403).json({ error: 'You cannot access another recruiter company' })
  }
  const company = companies.find(item => item.id === req.params.companyId)
  if (!company) return res.status(404).json({ error: 'Company not found' })
  const queue = candidates.filter(candidate => candidate.companyId === company.id)
  res.json({
    company,
    current: queue.find(candidate => candidate.status === 'In Interview') || null,
    next: queue.find(candidate => candidate.status === 'Next') || null,
    waiting: queue.filter(candidate => candidate.status === 'Waiting'),
    completed: queue.filter(candidate => candidate.outcome)
  })
})
app.post('/api/recruiter/:companyId/outcome', requireStaff('staff'), async (req, res) => {
  if (req.session.type === 'recruiter' && req.session.companyId !== req.params.companyId) {
    return res.status(403).json({ error: 'You cannot update another recruiter company' })
  }
  const { candidateId, outcome } = req.body
  const allowed = ['Shortlisted', 'Hired', 'Rejected']
  if (!allowed.includes(outcome)) return res.status(400).json({ error: 'Invalid outcome' })

  const candidate = candidates.find(item => item.id === candidateId && item.companyId === req.params.companyId)
  if (!candidate) return res.status(404).json({ error: 'Candidate not found' })
  if (candidate.status !== 'In Interview') return res.status(409).json({ error: 'Candidate is not currently in interview' })

  candidate.status = 'Completed'
  candidate.outcome = outcome

  const next = candidates
    .filter(item => item.companyId === req.params.companyId && item.status === 'Next')
    .sort((a, b) => a.time.localeCompare(b.time))[0]

  if (next) {
    next.status = 'In Interview'
  }
  advanceQueue(req.params.companyId)

  const waitingNext = candidates
    .find(item => item.companyId === req.params.companyId && item.status === 'Next')
  if (!next && waitingNext) waitingNext.status = 'In Interview'

  io.emit('queues:changed', { companyId: req.params.companyId, source: 'outcome' })
  if (pool) {
    await pool.query(`UPDATE candidates SET status='Completed', outcome=$1, updated_at=NOW() WHERE id=$2 AND event_id='job-fair-2026'`, [candidate.outcome, candidate.id]).catch(error => console.error('Failed to persist outcome:', error.message))
    const activeCandidate = candidates.find(item => item.companyId === req.params.companyId && item.status === 'In Interview')
    if (activeCandidate) await pool.query(`UPDATE candidates SET status='In Interview', updated_at=NOW() WHERE id=$1`, [activeCandidate.id]).catch(error => console.error('Failed to persist next candidate:', error.message))
  }
  res.json({ ok: true, candidate, companyId: req.params.companyId })
})
app.post('/api/organizer/assignment', requireStaff('organizer'), (req, res) => {
  const { companyId, table } = req.body
  const company = companies.find(item => item.id === companyId)
  if (!company) return res.status(404).json({ error: 'Company not found' })
  if (!table?.trim()) return res.status(400).json({ error: 'Table is required' })

  company.table = table.trim().toUpperCase()
  candidates.filter(candidate => candidate.companyId === companyId).forEach(candidate => {
    candidate.table = company.table
  })
  if (pool) {
    pool.query(`UPDATE companies SET table_number = $1 WHERE id = $2`, [company.table, companyId]).catch(error => console.error('Failed to persist table:', error.message))
  }
  io.emit('queues:changed', { companyId, source: 'table-assignment' })
  res.json(company)
})
app.get('/api/candidates', (_req, res) => res.json(candidates))
app.post('/api/check-in/:candidateId', (req, res) => {
  const candidate = candidates.find(item => item.id === req.params.candidateId)
  if (!candidate) return res.status(404).json({ error: 'Candidate not found' })
  candidate.status = candidate.status === 'Waiting' ? 'Waiting' : 'Checked In'
  res.json(candidate)
})
app.post('/api/auth/pin', (req, res) => {
  const { pin, role = 'staff' } = req.body
  if (!['staff', 'organizer'].includes(role)) return res.status(400).json({ error: 'Invalid role' })

  if (role === 'organizer') {
    if (pin !== organizerPin) return res.status(401).json({ error: 'Invalid organizer PIN' })
    const token = jwt.sign({ role, type: 'staff' }, jwtSecret, { expiresIn: '12h' })
    return res.json({ token, role })
  }

  const company = companies.find(item => item.pin === pin)
  if (!company) return res.status(401).json({ error: 'Invalid company recruiter PIN' })
  const token = jwt.sign({ role: 'staff', companyId: company.id, type: 'recruiter' }, jwtSecret, { expiresIn: '12h' })
  res.json({ token, role: 'staff', companyId: company.id, companyName: company.name })
})
app.get('/api/organizer/companies', requireStaff('organizer'), (_req, res) => {
  res.json(companies.map(company => ({ ...publicCompany(company), pin: company.pin })))
})
app.post('/api/organizer/companies', requireStaff('organizer'), async (req, res) => {
  const { name, table, contactPerson, contactEmail, contactPhone, location, roles } = req.body
  const normalizedRoles = Array.isArray(roles) ? roles.map(role => ({
    title: String(role.title || '').trim(),
    vacancies: Math.max(0, Number(role.vacancies) || 0),
    minimumQualification: String(role.minimumQualification || 'None'),
    minimumExperience: Math.max(0, Number(role.minimumExperience) || 0),
    skills: Array.isArray(role.skills) ? role.skills.map(skill => String(skill).trim()).filter(Boolean) : String(role.skills || '').split(',').map(skill => skill.trim()).filter(Boolean)
  })).filter(role => role.title) : []
  if (!name?.trim()) return res.status(400).json({ error: 'Company name is required' })
  if (!normalizedRoles.length) return res.status(400).json({ error: 'Add at least one open role' })

  const id = `c${String(companies.length + 1).padStart(3, '0')}`
  let pin
  do pin = randomSixDigitPin(); while (companies.some(company => company.pin === pin))
  const company = {
    id,
    name: name.trim(),
    contactPerson: contactPerson?.trim() || '',
    contactEmail: contactEmail?.trim() || '',
    contactPhone: contactPhone?.trim() || '',
    location: location?.trim() || '',
    table: table?.trim().toUpperCase() || 'TBD',
    accent: '#2563eb',
    pin,
    roles: normalizedRoles
  }
  companies.push(company)
  if (pool) {
    try {
      await pool.query(`INSERT INTO companies (id, event_id, name, contact_person, contact_email, contact_phone, location, table_number, accent, pin, roles) VALUES ($1,'job-fair-2026',$2,$3,$4,$5,$6,$7,$8,$9,$10)`, [company.id, company.name, company.contactPerson, company.contactEmail, company.contactPhone, company.location, company.table, company.accent, company.pin, JSON.stringify(company.roles)])
    } catch (error) {
      console.error('Failed to persist company:', error.message)
    }
  }
  io.emit('queues:changed', { companyId: id, source: 'company-added' })
  res.status(201).json(company)
})
app.post('/api/organizer/candidates/import', requireStaff('organizer'), upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'CSV file is required' })
  try {
    const rows = parseCsv(req.file.buffer.toString('utf8'), { columns: true, skip_empty_lines: true, trim: true })
    const imported = rows.map((row, index) => {
      const candidate = {
        id: row.id || `jf-${String(candidates.length + index + 1).padStart(4, '0')}`,
        name: row.name,
        role: row.role || 'Candidate',
        status: row.status || 'Waiting',
        outcome: null,
        companyId: row.companyId || row.company_id || null,
        time: row.time || '09:00',
        table: row.table || ''
      }
      if (!candidate.name) throw new Error(`Row ${index + 1} is missing name`)
      candidates.push(candidate)
      if (pool) {
        pool.query(`INSERT INTO candidates (id, event_id, company_id, name, role, status, interview_time, table_number) VALUES ($1,'job-fair-2026',$2,$3,$4,$5,$6,$7) ON CONFLICT (id) DO UPDATE SET company_id=EXCLUDED.company_id, name=EXCLUDED.name, role=EXCLUDED.role, status=EXCLUDED.status, interview_time=EXCLUDED.interview_time, table_number=EXCLUDED.table_number`, [candidate.id, candidate.companyId, candidate.name, candidate.role, candidate.status, candidate.time, candidate.table]).catch(error => console.error('Failed to persist candidate:', error.message))
      }
      return candidate
    })
    io.emit('queues:changed', { source: 'candidate-import' })
    res.status(201).json({ imported: imported.length, candidates: imported })
  } catch (error) {
    res.status(400).json({ error: error.message })
  }
})

async function initializePersistentData() {
  if (!pool) return
  try {
    const companyResult = await pool.query(`SELECT id, name, contact_person, contact_email, contact_phone, location, table_number, accent, pin, roles FROM companies WHERE event_id = 'job-fair-2026' ORDER BY name`)
    if (companyResult.rowCount > 0) {
      companies.splice(0, companies.length, ...companyResult.rows.map(row => ({ id: row.id, name: row.name, contactPerson: row.contact_person || '', contactEmail: row.contact_email || '', contactPhone: row.contact_phone || '', location: row.location || '', table: row.table_number || 'TBD', accent: row.accent || '#2563eb', pin: row.pin, roles: row.roles || [] })))
    } else {
      companies.splice(0, companies.length)
    }

    const candidateResult = await pool.query(`SELECT id, company_id, name, role, status, outcome, interview_time, table_number FROM candidates WHERE event_id = 'job-fair-2026' ORDER BY interview_time, name`)
    if (candidateResult.rowCount > 0) {
      candidates.splice(0, candidates.length, ...candidateResult.rows.map(row => ({ id: row.id, name: row.name, role: row.role, status: row.status, outcome: row.outcome, companyId: row.company_id, time: row.interview_time || '09:00', table: row.table_number || '' })))
    } else {
      candidates.splice(0, candidates.length)
    }
  } catch (error) {
    console.error('PostgreSQL initialization failed:', error.message)
  }
}

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const dist = path.join(__dirname, '..', 'dist')
app.use(express.static(dist))
app.use((_req, res) => res.sendFile(path.join(dist, 'index.html')))

const port = process.env.PORT || 3001
const httpServer = http.createServer(app)
const io = new SocketServer(httpServer, {
  cors: { origin: process.env.CORS_ORIGIN?.split(',') || true, methods: ['GET', 'POST'] }
})

io.on('connection', socket => {
  socket.on('disconnect', () => {})
})

await initializePersistentData()
httpServer.listen(port, () => {
  console.log(`Job Fair server listening on port ${port}`)
})
