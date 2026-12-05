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
import * as XLSX from 'xlsx'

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
  { id: 'jf-1042', name: 'Aarav Sharma', role: 'Software Engineer', status: 'In Interview', outcome: null, companyId: 'c1', time: '10:30', table: 'A-01', skills: ['JavaScript', 'SQL', 'Communication'], qualification: 'Bachelor', experienceYears: 2 },
  { id: 'jf-1088', name: 'Priya Nair', role: 'Frontend Developer', status: 'Next', outcome: null, companyId: 'c1', time: '10:45', table: 'A-01', skills: ['JavaScript', 'React', 'CSS'], qualification: 'Bachelor', experienceYears: 1 },
  { id: 'jf-1121', name: 'Daniel Thomas', role: 'QA Analyst', status: 'Waiting', outcome: null, companyId: 'c1', time: '11:00', table: 'A-01', skills: ['Testing', 'Communication'], qualification: 'Diploma', experienceYears: 0 },
  { id: 'jf-1204', name: 'Sara Khan', role: 'Data Analyst', status: 'In Interview', outcome: null, companyId: 'c2', time: '10:30', table: 'A-02', skills: ['Excel', 'Data Visualization'], qualification: 'Bachelor', experienceYears: 3 },
  { id: 'jf-1237', name: 'Rohan Mehta', role: 'Backend Developer', status: 'Next', outcome: null, companyId: 'c2', time: '10:45', table: 'A-02', skills: ['Java', 'Spring', 'SQL'], qualification: 'Bachelor', experienceYears: 2 },
  { id: 'jf-1301', name: 'Maya Iyer', role: 'Finance Associate', status: 'Waiting', outcome: null, companyId: 'c3', time: '10:50', table: 'B-01', skills: ['Excel', 'Accounting'], qualification: 'Bachelor', experienceYears: 1 }
]

const candidateAssignments = []

const qualificationRank = { None: 0, 'High School': 1, Diploma: 2, Bachelor: 3, Master: 4, PhD: 5 }

function calculateMatch(candidate, role) {
  const candidateSkills = (candidate.skills || []).map(skill => skill.toLowerCase())
  const requiredSkills = (role.skills || []).map(skill => skill.toLowerCase())
  const skillMatches = requiredSkills.filter(skill => candidateSkills.includes(skill)).length
  const skillScore = requiredSkills.length ? (skillMatches / requiredSkills.length) * 50 : 25
  const titleMatch = candidate.role?.toLowerCase().includes(role.title?.toLowerCase()) || role.title?.toLowerCase().includes(candidate.role?.toLowerCase())
  const titleScore = titleMatch ? 25 : 0
  const qualificationMet = (qualificationRank[candidate.qualification] || 0) >= (qualificationRank[role.minimumQualification] || 0)
  const qualificationScore = qualificationMet ? 15 : -20
  const experienceMet = (candidate.experienceYears || 0) >= (role.minimumExperience || 0)
  const experienceScore = experienceMet ? 10 : -15
  return Math.max(0, Math.round(skillScore + titleScore + qualificationScore + experienceScore))
}

function assignCandidateToCompanies(candidate) {
  return companies.flatMap(company => (company.roles || []).map(role => ({
    candidateId: candidate.id,
    companyId: company.id,
    roleTitle: role.title,
    matchScore: calculateMatch(candidate, role)
  })).filter(match => match.matchScore >= 50)).sort((a, b) => b.matchScore - a.matchScore)
}

function formatQueueTime(queuePosition) {
  const minutes = 9 * 60 + Math.max(0, (Number(queuePosition) || 1) - 1) * 5
  const hours = Math.floor(minutes / 60)
  const mins = minutes % 60
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`
}

function rebuildCompanyQueue(companyId) {
  const queue = candidateAssignments
    .filter(item => item.companyId === companyId && item.status !== 'Completed')
    .sort((a, b) => b.matchScore - a.matchScore)

  let active = candidateAssignments.find(item => item.companyId === companyId && item.status === 'In Interview')
  queue.forEach((item, index) => {
    item.queuePosition = index + 1
    item.time = formatQueueTime(item.queuePosition)
  })

  if (!active) {
    const next = queue.find(item => item.status === 'Next') || queue[0]
    if (next) next.status = 'Next'
  }
}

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
  const data = companies.map(company => {
    const assignments = candidateAssignments.filter(item => item.companyId === company.id)
    const fromAssignment = assignment => candidates.find(candidate => candidate.id === assignment?.candidateId) || null
    return {
      company: publicCompany(company),
      current: fromAssignment(assignments.find(item => item.status === 'In Interview')),
      next: fromAssignment(assignments.find(item => item.status === 'Next')),
      waiting: assignments.filter(item => item.status === 'Waiting').map(fromAssignment).filter(Boolean)
    }
  })
  res.json(data)
})
app.get('/api/recruiter/:companyId', requireStaff('staff'), (req, res) => {
  if (req.session.type === 'recruiter' && req.session.companyId !== req.params.companyId) {
    return res.status(403).json({ error: 'You cannot access another recruiter company' })
  }
  const company = companies.find(item => item.id === req.params.companyId)
  if (!company) return res.status(404).json({ error: 'Company not found' })
  const assignments = candidateAssignments.filter(item => item.companyId === company.id)
  const queueCandidate = assignment => {
    const candidate = candidates.find(item => item.id === assignment?.candidateId)
    return candidate ? {
      ...candidate,
      role: assignment.roleTitle,
      matchScore: assignment.matchScore,
      status: assignment.status,
      outcome: assignment.outcome,
      time: formatQueueTime(assignment.queuePosition)
    } : null
  }
  res.json({
    company,
    current: queueCandidate(assignments.find(item => item.status === 'In Interview')),
    next: queueCandidate(assignments.find(item => item.status === 'Next')),
    waiting: assignments.filter(item => item.status === 'Waiting').map(queueCandidate).filter(Boolean),
    completed: assignments.filter(item => item.outcome).map(queueCandidate).filter(Boolean)
  })
})
app.post('/api/recruiter/:companyId/outcome', requireStaff('staff'), async (req, res) => {
  if (req.session.type === 'recruiter' && req.session.companyId !== req.params.companyId) {
    return res.status(403).json({ error: 'You cannot update another recruiter company' })
  }
  const { candidateId, outcome } = req.body
  const allowed = ['Shortlisted', 'Hired', 'Rejected']
  if (!allowed.includes(outcome)) return res.status(400).json({ error: 'Invalid outcome' })

  const assignment = candidateAssignments.find(item => item.candidateId === candidateId && item.companyId === req.params.companyId && item.status === 'In Interview')
  if (!assignment) return res.status(409).json({ error: 'Candidate is not currently in interview for this company' })

  const candidate = candidates.find(item => item.id === candidateId)
  assignment.status = 'Completed'
  assignment.outcome = outcome

  const waiting = candidateAssignments
    .filter(item => item.companyId === req.params.companyId && item.status === 'Waiting')
    .sort((a, b) => b.matchScore - a.matchScore)
  waiting.forEach((item, index) => {
    item.status = index === 0 ? 'Next' : 'Waiting'
  })
  rebuildCompanyQueue(req.params.companyId)

  if (pool) {
    await pool.query(`UPDATE candidate_assignments SET status='Completed', outcome=$1, updated_at=NOW() WHERE candidate_id=$2 AND company_id=$3`, [outcome, candidateId, req.params.companyId]).catch(error => console.error('Failed to persist assignment outcome:', error.message))
    for (const item of waiting) {
      await pool.query(`UPDATE candidate_assignments SET status=$1, queue_position=$2, updated_at=NOW() WHERE candidate_id=$3 AND company_id=$4`, [item.status, item.queuePosition, item.candidateId, req.params.companyId]).catch(error => console.error('Failed to persist next queue state:', error.message))
    }
  }

  io.emit('queues:changed', { companyId: req.params.companyId, source: 'outcome' })
  res.json({ ok: true, candidate, companyId: req.params.companyId })
})
app.post('/api/recruiter/:companyId/start', requireStaff('staff'), (req, res) => {
  if (req.session.type === 'recruiter' && req.session.companyId !== req.params.companyId) {
    return res.status(403).json({ error: 'You cannot start another recruiter company' })
  }

  if (candidateAssignments.some(item => item.companyId === req.params.companyId && item.status === 'In Interview')) {
    return res.status(409).json({ error: 'An interview is already active' })
  }

  let selected = candidateAssignments
    .filter(item => item.companyId === req.params.companyId && item.status === 'Next')
    .sort((a, b) => b.matchScore - a.matchScore)[0]

  if (!selected) {
    const waiting = candidateAssignments
      .filter(item => item.companyId === req.params.companyId && item.status === 'Waiting')
      .sort((a, b) => b.matchScore - a.matchScore)
    if (!waiting.length) return res.status(404).json({ error: 'No candidate available to start' })
    waiting.forEach((item, index) => { item.status = index === 0 ? 'Next' : 'Waiting' })
    selected = waiting[0]
  }

  selected.status = 'In Interview'
  if (pool) {
    pool.query(`UPDATE candidate_assignments SET status='In Interview', updated_at=NOW() WHERE candidate_id=$1 AND company_id=$2`, [selected.candidateId, selected.companyId]).catch(error => console.error('Failed to persist start:', error.message))
  }

  io.emit('queues:changed', { companyId: req.params.companyId, source: 'start-interview' })
  res.json({ ok: true, candidateId: selected.candidateId })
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

app.put('/api/organizer/candidates/:candidateId', requireStaff('organizer'), (req, res) => {
  const candidate = candidates.find(item => item.id === req.params.candidateId)
  if (!candidate) return res.status(404).json({ error: 'Candidate not found' })

  candidate.name = String(req.body.name || candidate.name).trim()
  candidate.role = String(req.body.role || candidate.role).trim()
  candidate.qualification = String(req.body.qualification || candidate.qualification || 'None').trim()
  candidate.experienceYears = Math.max(0, Number(req.body.experienceYears ?? candidate.experienceYears ?? 0))
  candidate.skills = Array.isArray(req.body.skills) ? req.body.skills.map(skill => String(skill).trim()).filter(Boolean) : String(req.body.skills || '').split(',').map(skill => skill.trim()).filter(Boolean)

  candidateAssignments.splice(0, candidateAssignments.length, ...candidateAssignments.filter(item => item.candidateId !== candidate.id))
  assignCandidateToCompanies(candidate).forEach((match, position) => {
    candidateAssignments.push({ ...match, status: position === 0 ? 'Next' : 'Waiting', outcome: null, queuePosition: position + 1 })
  })

  if (pool) {
    pool.query(`UPDATE candidates SET name=$1, role=$2, qualification=$3, experience_years=$4, skills=$5, updated_at=NOW() WHERE id=$6`, [candidate.name, candidate.role, candidate.qualification, candidate.experienceYears, candidate.skills, candidate.id]).catch(error => console.error('Failed to update candidate:', error.message))
    pool.query(`DELETE FROM candidate_assignments WHERE candidate_id=$1`, [candidate.id]).catch(error => console.error('Failed to reset candidate assignments:', error.message))
  }

  io.emit('queues:changed', { source: 'candidate-updated' })
  res.json(candidate)
})

app.delete('/api/organizer/candidates/:candidateId', requireStaff('organizer'), (req, res) => {
  const index = candidates.findIndex(item => item.id === req.params.candidateId)
  if (index === -1) return res.status(404).json({ error: 'Candidate not found' })

  const [deleted] = candidates.splice(index, 1)
  candidateAssignments.splice(0, candidateAssignments.length, ...candidateAssignments.filter(item => item.candidateId !== deleted.id))

  if (pool) {
    pool.query(`DELETE FROM candidate_assignments WHERE candidate_id=$1`, [deleted.id]).catch(error => console.error('Failed to delete candidate assignments:', error.message))
    pool.query(`DELETE FROM candidates WHERE id=$1`, [deleted.id]).catch(error => console.error('Failed to delete candidate:', error.message))
  }

  io.emit('queues:changed', { source: 'candidate-deleted' })
  res.json({ ok: true, deleted })
})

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
app.get('/api/organizer/mis', requireStaff('organizer'), (_req, res) => {
  const outcomeCounts = { Shortlisted: 0, Hired: 0, Rejected: 0 }
  candidateAssignments.forEach(item => {
    if (item.outcome && outcomeCounts[item.outcome] !== undefined) outcomeCounts[item.outcome] += 1
  })

  res.json({
    companies: companies.length,
    candidates: candidates.length,
    assignments: candidateAssignments.length,
    activeInterviews: candidateAssignments.filter(item => item.status === 'In Interview').length,
    waiting: candidateAssignments.filter(item => item.status === 'Waiting').length,
    next: candidateAssignments.filter(item => item.status === 'Next').length,
    completed: candidateAssignments.filter(item => item.status === 'Completed').length,
    outcomes: outcomeCounts,
    companyMetrics: companies.map(company => {
      const assignments = candidateAssignments.filter(item => item.companyId === company.id)
      return {
        name: company.name,
        table: company.table,
        candidates: assignments.length,
        active: assignments.filter(item => item.status === 'In Interview').length,
        waiting: assignments.filter(item => item.status === 'Waiting').length,
        completed: assignments.filter(item => item.status === 'Completed').length,
        hired: assignments.filter(item => item.outcome === 'Hired').length,
        shortlisted: assignments.filter(item => item.outcome === 'Shortlisted').length,
        rejected: assignments.filter(item => item.outcome === 'Rejected').length
      }
    })
  })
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
app.post('/api/organizer/candidates/import', requireStaff('organizer'), upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'CSV or Excel file is required' })
  try {
    const fileName = req.file.originalname.toLowerCase()
    let rows
    if (fileName.endsWith('.xlsx') || fileName.endsWith('.xls')) {
      const workbook = XLSX.read(req.file.buffer, { type: 'buffer' })
      rows = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], { defval: '' })
    } else {
      rows = parseCsv(req.file.buffer.toString('utf8'), { columns: true, skip_empty_lines: true, trim: true })
    }
    const imported = []
    for (const [index, row] of rows.entries()) {
      const candidate = {
        id: row.id || `jf-${String(candidates.length + index + 1).padStart(4, '0')}`,
        name: row.name,
        role: row.role || 'Candidate',
        status: row.status || 'Waiting',
        outcome: null,
        companyId: row.companyId || row.company_id || null,
        time: row.time || '09:00',
        table: row.table || '',
        qualification: row.qualification || 'None',
        experienceYears: Math.max(0, Number(row.experienceYears || row.experience_years || 0)),
        skills: String(row.skills || '').split(',').map(skill => skill.trim()).filter(Boolean)
      }
      if (!candidate.name) throw new Error(`Row ${index + 1} is missing name`)
      candidates.push(candidate)
      const matches = assignCandidateToCompanies(candidate)
      for (const [position, match] of matches.entries()) {
        candidateAssignments.push({ ...match, status: position === 0 ? 'Next' : 'Waiting', outcome: null, queuePosition: position + 1, time: formatQueueTime(position + 1) })
        if (pool) {
          await pool.query(`INSERT INTO candidate_assignments (event_id, candidate_id, company_id, role_title, match_score, status, queue_position) VALUES ('job-fair-2026',$1,$2,$3,$4,$5,$6) ON CONFLICT (candidate_id, company_id, role_title) DO UPDATE SET match_score=EXCLUDED.match_score, status=EXCLUDED.status, queue_position=EXCLUDED.queue_position`, [match.candidateId, match.companyId, match.roleTitle, match.matchScore, position === 0 ? 'Next' : 'Waiting', position + 1]).catch(error => console.error('Failed to persist assignment:', error.message))
        }
      }
      if (pool) {
        await pool.query(`INSERT INTO candidates (id, event_id, company_id, name, role, qualification, experience_years, skills, status, interview_time, table_number) VALUES ($1,'job-fair-2026',NULL,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, role=EXCLUDED.role, qualification=EXCLUDED.qualification, experience_years=EXCLUDED.experience_years, skills=EXCLUDED.skills, status=EXCLUDED.status, interview_time=EXCLUDED.interview_time, table_number=EXCLUDED.table_number`, [candidate.id, candidate.name, candidate.role, candidate.qualification, candidate.experienceYears, candidate.skills, candidate.status, candidate.time, candidate.table]).catch(error => console.error('Failed to persist candidate:', error.message))
      }
      imported.push(candidate)
    }
    io.emit('queues:changed', { source: 'candidate-import' })
    res.status(201).json({ imported: imported.length, candidates: imported })
  } catch (error) {
    res.status(400).json({ error: error.message })
  }
})
app.post('/api/organizer/company/import', requireStaff('organizer'), upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'CSV or Excel file is required' })
  try {
    const fileName = req.file.originalname.toLowerCase()
    let rows
    if (fileName.endsWith('.xlsx') || fileName.endsWith('.xls')) {
      const workbook = XLSX.read(req.file.buffer, { type: 'buffer' })
      rows = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], { defval: '' })
    } else {
      rows = parseCsv(req.file.buffer.toString('utf8'), { columns: true, skip_empty_lines: true, trim: true })
    }

    const grouped = new Map()
    rows.forEach(row => {
      const name = String(row.name || row.companyName || '').trim()
      if (!name) throw new Error('Company name is required')
      if (!grouped.has(name)) grouped.set(name, { name, table: String(row.table || row.tableNumber || 'TBD').trim(), contactPerson: String(row.contactPerson || '').trim(), contactEmail: String(row.contactEmail || '').trim(), contactPhone: String(row.contactPhone || '').trim(), location: String(row.location || '').trim(), roles: [] })
      const roleTitle = String(row.roleTitle || row.jobTitle || row.role || '').trim()
      if (roleTitle) grouped.get(name).roles.push({ title: roleTitle, vacancies: Math.max(1, Number(row.vacancies || 1)), minimumQualification: String(row.minimumQualification || 'None'), minimumExperience: Math.max(0, Number(row.minimumExperience || 0)), skills: String(row.skills || '').split(',').map(skill => skill.trim()).filter(Boolean) })
    })

    let imported = 0
    for (const company of grouped.values()) {
      if (!company.roles.length) throw new Error(`Company ${company.name} has no job role`)
      const id = `c${String(companies.length + 1).padStart(3, '0')}`
      let pin
      do pin = randomSixDigitPin(); while (companies.some(item => item.pin === pin))
      const insertedCompany = { id, ...company, accent: '#2563eb', pin }
      companies.push(insertedCompany)
      if (pool) {
        await pool.query(`INSERT INTO companies (id, event_id, name, contact_person, contact_email, contact_phone, location, table_number, accent, pin, roles) VALUES ($1,'job-fair-2026',$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, contact_person=EXCLUDED.contact_person, contact_email=EXCLUDED.contact_email, contact_phone=EXCLUDED.contact_phone, location=EXCLUDED.location, table_number=EXCLUDED.table_number, accent=EXCLUDED.accent, pin=EXCLUDED.pin, roles=EXCLUDED.roles`, [id, company.name, company.contactPerson, company.contactEmail, company.contactPhone, company.location, company.table, '#2563eb', pin, JSON.stringify(company.roles)]).catch(error => console.error('Failed to persist company import:', error.message))
      }
      imported += 1
    }

    io.emit('queues:changed', { source: 'company-import' })
    res.status(201).json({ imported })
  } catch (error) {
    res.status(400).json({ error: error.message })
  }
})

function rebuildCompanyQueues() {
  for (const company of companies) {
    const queue = candidateAssignments
      .filter(item => item.companyId === company.id)
      .sort((a, b) => b.matchScore - a.matchScore)
    queue.forEach((item, index) => {
      if (item.status !== 'Completed') {
        item.status = index === 0 ? 'Next' : 'Waiting'
        item.queuePosition = index + 1
      }
    })
  }
}

async function initializePersistentData() {
  if (!pool) return
  try {
    const companyResult = await pool.query(`SELECT id, name, contact_person, contact_email, contact_phone, location, table_number, accent, pin, roles FROM companies WHERE event_id = 'job-fair-2026' ORDER BY name`)
    if (companyResult.rowCount > 0) {
      companies.splice(0, companies.length, ...companyResult.rows.map(row => ({ id: row.id, name: row.name, contactPerson: row.contact_person || '', contactEmail: row.contact_email || '', contactPhone: row.contact_phone || '', location: row.location || '', table: row.table_number || 'TBD', accent: row.accent || '#2563eb', pin: row.pin, roles: row.roles || [] })))
    } else {
      companies.splice(0, companies.length)
    }

    const candidateResult = await pool.query(`SELECT id, company_id, name, role, qualification, experience_years, skills, status, outcome, interview_time, table_number FROM candidates WHERE event_id = 'job-fair-2026' ORDER BY interview_time, name`)
    if (candidateResult.rowCount > 0) {
      candidates.splice(0, candidates.length, ...candidateResult.rows.map(row => ({ id: row.id, name: row.name, role: row.role, qualification: row.qualification || 'None', experienceYears: row.experience_years || 0, skills: row.skills || [], status: row.status, outcome: row.outcome, companyId: row.company_id, time: row.interview_time || '09:00', table: row.table_number || '' })))
    } else {
      candidates.splice(0, candidates.length)
    }

    const assignmentResult = await pool.query(`SELECT candidate_id, company_id, role_title, match_score, status, outcome, queue_position FROM candidate_assignments WHERE event_id = 'job-fair-2026' ORDER BY match_score DESC`)
    candidateAssignments.splice(0, candidateAssignments.length, ...assignmentResult.rows.map((row, index) => ({ candidateId: row.candidate_id, companyId: row.company_id, roleTitle: row.role_title, matchScore: row.match_score, status: row.status, outcome: row.outcome, queuePosition: row.queue_position || index + 1, time: formatQueueTime(row.queue_position || index + 1) })))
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
