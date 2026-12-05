import { useEffect, useState } from 'react'
import { Building2, Clock3, MapPin, MonitorPlay, Settings, UserRound, Users } from 'lucide-react'
import { io } from 'socket.io-client'

async function getJson(url, options) {
  const response = await fetch(url, options)
  if (!response.ok) throw new Error('Request failed')
  return response.json()
}

export default function App() {
  const [view, setView] = useState(() => {
    const saved = JSON.parse(localStorage.getItem('jobfair-session') || 'null')
    if (window.location.hash === '#recruiter' && saved?.role === 'staff') return 'recruiter'
    if (window.location.hash === '#organizer' && saved?.role === 'organizer') return 'organizer'
    return 'display'
  })
  const [session, setSession] = useState(() => JSON.parse(localStorage.getItem('jobfair-session' || 'null')))
  const [loginRole, setLoginRole] = useState(null)
  const [pin, setPin] = useState('')
  const [loginError, setLoginError] = useState('')

  const navigate = nextView => {
    if (nextView !== 'display') {
      const role = nextView === 'organizer' ? 'organizer' : 'staff'
      if (!session || (session.role !== role && !(session.role === 'organizer' && role === 'staff'))) {
        setLoginRole(role)
        setLoginError('')
        return
      }
    }
    setView(nextView)
    window.location.hash = nextView === 'display' ? 'display' : nextView
  }

  const login = async event => {
    event.preventDefault()
    setLoginError('')
    const response = await fetch('/api/auth/pin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin, role: loginRole }) })
    const data = await response.json()
    if (!response.ok) return setLoginError(data.error || 'Unable to sign in')
    localStorage.setItem('jobfair-session', JSON.stringify(data))
    setSession(data)
    const nextView = loginRole === 'organizer' ? 'organizer' : 'recruiter'
    setView(nextView)
    window.location.hash = nextView
    setLoginRole(null)
    setPin('')
  }

  const signOut = () => {
    localStorage.removeItem('jobfair-session')
    setSession(null)
    setView('display')
    window.location.hash = 'display'
  }

  return (
    <main>
      <nav className="app-nav">
        <button className={view === 'display' ? 'active' : ''} onClick={() => navigate('display')}><MonitorPlay size={17}/>Live Display</button>
        <button className={view === 'recruiter' ? 'active' : ''} onClick={() => navigate('recruiter')}><UserRound size={17}/>Recruiter</button>
        <button className={view === 'organizer' ? 'active' : ''} onClick={() => navigate('organizer')}><Settings size={17}/>Organizer</button>
        {session && <button className="sign-out" onClick={signOut}>Sign out</button>}
      </nav>
      {view === 'display' && <DisplayBoard/>}
      {view === 'recruiter' && <RecruiterDashboard session={session}/>} 
      {view === 'organizer' && <OrganizerDashboard session={session}/>} 
      {loginRole && <div className="login-overlay"><form className="login-card" onSubmit={login}><span>{loginRole === 'organizer' ? 'Organizer' : 'Recruiter'} access</span><h2>Enter event PIN</h2><input aria-label="Event PIN" type="password" inputMode="numeric" value={pin} onChange={event => setPin(event.target.value)} autoFocus/><p className="login-error">{loginError}</p><div><button type="button" onClick={() => setLoginRole(null)}>Cancel</button><button type="submit">Sign in</button></div></form></div>}
    </main>
  )
}

function DisplayBoard() {
  const [companies, setCompanies] = useState([])
  const [clock, setClock] = useState(new Date())

  useEffect(() => {
    const timer = setInterval(() => setClock(new Date()), 1000)
    const refresh = async () => getJson('/api/display').then(setCompanies).catch(() => {})
    refresh()
    const socket = io()
    socket.on('queues:changed', refresh)
    const interval = setInterval(refresh, 30000)
    return () => { clearInterval(timer); clearInterval(interval); socket.disconnect() }
  }, [])

  return (
    <>
      <header className="topbar">
        <div className="brand"><div className="brand-mark">JF</div><div><strong>Campus Job Fair</strong><span>Interview Live Board</span></div></div>
        <div className="event-meta"><span><Clock3 size={18}/>20 December 2026</span><strong>{clock.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</strong></div>
      </header>
      <section className="summary">
        <div><Building2/><span><strong>{companies.length}</strong>Companies</span></div>
        <div><UserRound/><span><strong>{companies.filter(x => x.current).length}</strong>Interviews active</span></div>
        <div><Users/><span><strong>500</strong>Candidate capacity</span></div>
      </section>
      <section className="board">
        {companies.map(({ company, current, next }) => (
          <article className="company-card" key={company.id} style={{ '--accent': company.accent || '#2563eb' }}>
            <div className="company-head"><div><span>Recruiter</span><h2>{company.name}</h2><p className="company-roles">{company.roles?.map(role => typeof role === 'string' ? role : `${role.title} (${role.vacancies})`).join(' · ')}</p></div><div className="table"><MapPin size={17}/><span>Table</span><strong>{company.table}</strong></div></div>
            <div className="status-grid">
              <div className="now"><span className="label"><i/>Now interviewing</span>{current ? <><h3>{current.name}</h3><p>{current.role}</p><div className="time">Started · {current.time}</div></> : <><h3>Available</h3><p>Waiting for candidate</p></>}</div>
              <div className="next"><span className="label">Up next</span>{next ? <><h3>{next.name}</h3><p>{next.role}</p><div className="time">Expected · {next.time}</div></> : <><h3>Queue clear</h3></>}</div>
            </div>
          </article>
        ))}
      </section>
    </>
  )
}

function RecruiterDashboard({ session }) {
  const [eventData, setEventData] = useState(null)
  const [companyId, setCompanyId] = useState(session?.companyId || 'c1')
  const [queue, setQueue] = useState(null)
  const [saving, setSaving] = useState(false)
  const [roleFilter, setRoleFilter] = useState('All roles')

  useEffect(() => { getJson('/api/event').then(setEventData).catch(() => {}) }, [])

  useEffect(() => {
    let active = true
    const refresh = async () => getJson(`/api/recruiter/${companyId}`, { headers: { 'Authorization': `Bearer ${session?.token}` } }).then(data => active && setQueue(data)).catch(() => {})
    refresh()
    const interval = setInterval(refresh, 3000)
    return () => { active = false; clearInterval(interval) }
  }, [companyId])

  const setOutcome = async outcome => {
    if (!queue?.current || saving) return
    setSaving(true)
    try {
      const response = await fetch(`/api/recruiter/${companyId}/outcome`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${session?.token}` },
        body: JSON.stringify({ candidateId: queue.current.id, outcome })
      })
      if (!response.ok) {
        const data = await response.json()
        throw new Error(data.error || 'Unable to save outcome')
      }
      const updatedQueue = await getJson(`/api/recruiter/${companyId}`, { headers: { 'Authorization': `Bearer ${session?.token}` } })
      setQueue(updatedQueue)
    } catch (error) {
      alert(error.message || 'Unable to save outcome')
    } finally {
      setSaving(false)
    }
  }

  const startInterview = async () => {
    if (saving) return
    setSaving(true)
    await fetch(`/api/recruiter/${companyId}/start`, { method: 'POST', headers: { 'Authorization': `Bearer ${session?.token}` } }).then(r => r.ok ? r.json() : r.json().then(data => Promise.reject(data))).then(() => getJson(`/api/recruiter/${companyId}`, { headers: { 'Authorization': `Bearer ${session?.token}` } }).then(setQueue)).catch(() => {}).finally(() => setSaving(false))
  }

  if (!session) return null

  const assignedCompany = eventData?.companies.find(company => company.id === companyId)
  const filteredWaiting = queue?.waiting.filter(candidate => roleFilter === 'All roles' || candidate.role === roleFilter) || []

  return (
    <div className="dashboard-page">
      <header className="dashboard-header">
        <div><span>Recruiter workspace</span><h1>Interview Queue</h1></div>
        {eventData && <strong className="date-chip">{eventData.companies.find(company => company.id === companyId)?.name || 'Assigned company'}</strong>}
      </header>
      {queue && (
        <>
          <section className="recruiter-grid">
            <article className="current-panel">
              <span className="label"><i/>Currently interviewing</span>
              {queue.current ? (
                <>
                  <div className="candidate-avatar">{queue.current.name.split(' ').map(n => n[0]).join('')}</div>
                  <h2>{queue.current.name}</h2>
                  <p>{queue.current.role}</p>
                  <div className="candidate-meta">
                    <span>Candidate ID <strong>{queue.current.id}</strong></span>
                    <span>Table <strong>{queue.company.table}</strong></span>
                  </div>
                  <div className="outcome-actions">
                    <button className="shortlist" disabled={saving} onClick={() => setOutcome('Shortlisted')}>Shortlist for next round</button>
                    <button className="hire" disabled={saving} onClick={() => setOutcome('Hired')}>Hired</button>
                    <button className="reject" disabled={saving} onClick={() => setOutcome('Rejected')}>Rejected</button>
                  </div>
                </>
              ) : (
                <div className="empty-current">
                  <h2>No interview active</h2>
                  <p>The next candidate will appear when the queue advances.</p>
                  {queue.next && <button className="start-interview" disabled={saving} onClick={startInterview}>Start Interview</button>}
                </div>
              )}
            </article>
            <aside className="next-panel">
              <span className="label">Up next</span>
              {queue.next ? (
                <>
                  <div className="next-card"><strong>{queue.next.name}</strong><span>{queue.next.role}</span><small>{queue.next.time} · Table {queue.company.table}</small></div>
                </>
              ) : <p className="muted">No candidate waiting</p>}
              <h3>Waiting queue</h3>
              {filteredWaiting.length ? filteredWaiting.map((candidate, index) => (
                <div className="queue-row" key={candidate.id}>
                  <b>{index + 1}</b>
                  <div><strong>{candidate.name}</strong><span>{candidate.role}</span></div>
                  <small>{candidate.time}</small>
                </div>
              )) : <p className="muted">Queue is empty</p>}
            </aside>
          </section>
          {queue.completed.length > 0 && (
            <section className="completed">
              <h3>Completed interviews</h3>
              {queue.completed.map(candidate => (
                <div className="completed-row" key={candidate.id}>
                  <strong>{candidate.name}</strong><span>{candidate.role}</span><b className={`outcome-${String(candidate.outcome || '').toLowerCase()}`}>{candidate.outcome || 'Not recorded'}</b>
                </div>
              ))}
            </section>
          )}
        </>
      )}
    </div>
  )
}

function OrganizerDashboard({ session }) {
  const [eventData, setEventData] = useState(null)
  const [tables, setTables] = useState({})
  const [companyPinList, setCompanyPinList] = useState([])
  const [companyName, setCompanyName] = useState('')
  const [companyTable, setCompanyTable] = useState('')
  const [contactPerson, setContactPerson] = useState('')
  const [contactEmail, setContactEmail] = useState('')
  const [contactPhone, setContactPhone] = useState('')
  const [location, setLocation] = useState('')
  const [companyRoles, setCompanyRoles] = useState([])
  const [roleDraft, setRoleDraft] = useState({ title: '', vacancies: 1, minimumQualification: 'None', minimumExperience: 0, skills: '' })
  const [createdCompany, setCreatedCompany] = useState(null)
  const [organizerTab, setOrganizerTab] = useState('company')
  const [candidateList, setCandidateList] = useState([])
  const [bulkMessage, setBulkMessage] = useState('')
  const [editingCandidate, setEditingCandidate] = useState(null)
  const [misData, setMisData] = useState(null)

  useEffect(() => {
    getJson('/api/event').then(data => {
      setEventData(data)
      setTables(Object.fromEntries(data.companies.map(company => [company.id, company.table])))
    }).catch(() => {})
    fetch('/api/organizer/companies', { headers: { 'Authorization': `Bearer ${session?.token}` } }).then(response => response.ok ? response.json() : Promise.reject()).then(setCompanyPinList).catch(() => {})
    getJson('/api/candidates').then(setCandidateList).catch(() => {})
  }, [session])

  const saveTable = async companyId => {
    await fetch('/api/organizer/assignment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${session?.token}` },
      body: JSON.stringify({ companyId, table: tables[companyId] })
    }).then(response => response.ok ? response.json() : Promise.reject()).then(company => {
      setEventData(previous => ({ ...previous, companies: previous.companies.map(item => item.id === company.id ? company : item) }))
    }).catch(() => {})
  }

  const addCompany = async event => {
    event.preventDefault()
    const response = await fetch('/api/organizer/companies', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${session?.token}` },
      body: JSON.stringify({ name: companyName, table: companyTable, contactPerson, contactEmail, contactPhone, location, roles: companyRoles })
    })
    const company = await response.json()
    if (!response.ok) return
    setCompanyPinList(previous => [...previous, company])
    setCreatedCompany(company)
    setCompanyName('')
    setCompanyTable('')
    setContactPerson('')
    setContactEmail('')
    setContactPhone('')
    setLocation('')
    setCompanyRoles([])
    setRoleDraft({ title: '', vacancies: 1, minimumQualification: 'None', minimumExperience: 0, skills: '' })
  }

  const addRole = () => {
    if (!roleDraft.title.trim()) return
    const role = {
      title: roleDraft.title.trim(),
      vacancies: Math.max(1, Number(roleDraft.vacancies) || 1),
      minimumQualification: roleDraft.minimumQualification,
      minimumExperience: Math.max(0, Number(roleDraft.minimumExperience) || 0),
      skills: roleDraft.skills.split(',').map(skill => skill.trim()).filter(Boolean)
    }
    setCompanyRoles(previous => [...previous.filter(item => item.title !== role.title), role])
    setRoleDraft({ title: '', vacancies: 1, minimumQualification: 'None', minimumExperience: 0, skills: '' })
  }

  const downloadTemplate = (type) => {
    const csv = type === 'company'
      ? 'name,table,contactPerson,contactEmail,contactPhone,location,roleTitle,vacancies,minimumQualification,minimumExperience,skills\nNorthstar Tech,A-01,Anita Rao,jobs@northstar.example,+91 90000 00001,Bangalore,Software Engineer,5,Bachelor,1,"JavaScript, SQL, Communication"\n'
      : 'id,name,role,qualification,experienceYears,skills\njf-2001,Aarav Sharma,Software Engineer,Bachelor,2,"JavaScript, SQL, Communication"\n'
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `${type}-import-template.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  useEffect(() => {
    if (organizerTab !== 'mis') return
    getJson('/api/organizer/mis', { headers: { 'Authorization': `Bearer ${session?.token}` } }).then(setMisData).catch(() => {})
  }, [organizerTab, session])

  const downloadCsv = (filename, rows) => {
    if (!rows.length) return
    const headers = Object.keys(rows[0])
    const escape = value => `"${String(value ?? '').replaceAll('"', '""')}"`
    const csv = [headers.join(','), ...rows.map(row => headers.map(header => escape(row[header])).join(','))].join('\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    link.click()
    URL.revokeObjectURL(url)
  }

  const downloadMisReport = type => {
    if (type === 'candidate') {
      downloadCsv('candidate-list.csv', candidateList.map(candidate => ({ id: candidate.id, name: candidate.name, role: candidate.role, qualification: candidate.qualification, experienceYears: candidate.experienceYears, skills: (candidate.skills || []).join('; ') })))
    }
    if (type === 'attendance') {
      downloadCsv('attendance-report.csv', candidateList.map(candidate => ({ id: candidate.id, name: candidate.name, status: candidate.status || 'Waiting' })))
    }
    if (type === 'feedback') {
      const completed = []
      misData?.companyMetrics.forEach(company => completed.push({ company: company.name, shortlisted: company.shortlisted, hired: company.hired, rejected: company.rejected }))
      downloadCsv('interview-feedback.csv', completed)
    }
  }

  const saveCandidate = async event => {
    event.preventDefault()
    const response = await fetch(`/api/organizer/candidates/${editingCandidate.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${session?.token}` },
      body: JSON.stringify(editingCandidate)
    })
    if (!response.ok) return
    const updated = await response.json()
    setCandidateList(previous => previous.map(candidate => candidate.id === updated.id ? updated : candidate))
    setEditingCandidate(null)
  }

  const deleteCandidate = async candidate => {
    if (!window.confirm(`Delete ${candidate.name}?`)) return
    const response = await fetch(`/api/organizer/candidates/${candidate.id}`, {
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${session?.token}` }
    })
    if (!response.ok) return
    setCandidateList(previous => previous.filter(item => item.id !== candidate.id))
  }

  const uploadBulkFile = async (type, event) => {
    const file = event.target.files?.[0]
    if (!file) return
    const form = new FormData()
    form.append('file', file)
    setBulkMessage('Uploading...')
    const endpointType = type === 'candidate' ? 'candidates' : 'company'
    const response = await fetch(`/api/organizer/${endpointType}/import`, { method: 'POST', headers: { 'Authorization': `Bearer ${session?.token}` }, body: form })
    const data = await response.json()
    setBulkMessage(response.ok ? `Imported ${data.imported} ${type}${data.imported === 1 ? '' : 's'}` : data.error)
    if (response.ok) {
      if (type === 'candidate') getJson('/api/candidates').then(setCandidateList).catch(() => {})
      if (type === 'company') getJson('/api/organizer/companies', { headers: { 'Authorization': `Bearer ${session?.token}` } }).then(setCompanyPinList).catch(() => {})
    }
  }

  if (!session) return null

  return (
    <div className="dashboard-page">
      <header className="dashboard-header">
        <div><span>Organizer workspace</span><h1>Company and Recruiter Setup</h1></div>
        <strong className="date-chip">20 Dec · 9 AM–4 PM</strong>
      </header>

      <div className="organizer-tabs">
        <button className={organizerTab === 'company' ? 'active' : ''} onClick={() => setOrganizerTab('company')}>Company</button>
        <button className={organizerTab === 'candidate' ? 'active' : ''} onClick={() => setOrganizerTab('candidate')}>Candidate</button>
        <button className={organizerTab === 'mis' ? 'active' : ''} onClick={() => setOrganizerTab('mis')}>MIS</button>
      </div>

      {organizerTab === 'company' && (
        <section className="assignment-list">
          {eventData?.companies.map(company => (
            <article className="assignment-row" key={company.id}>
              <div className="company-dot" style={{ background: company.accent }}/>
              <div className="assignment-name"><strong>{company.name}</strong><span>Company ID · {company.id}</span></div>
              <label>Table number<input value={tables[company.id] || ''} onChange={event => setTables(previous => ({ ...previous, [company.id]: event.target.value }))}/></label>
              <button onClick={() => saveTable(company.id)}>Save assignment</button>
            </article>
          ))}
        </section>
      )}

      {organizerTab === 'candidate' && (
        <section className="candidate-list">
          <header>
            <h2>Candidate Database</h2>
            <button className="add-candidate">Add Candidate</button>
          </header>
          <div className="candidate-search">
            <input type="text" placeholder="Search candidates..." />
          </div>
          <div className="candidate-table">
            <div className="table-header">
              <div>ID</div>
              <div>Name</div>
              <div>Role</div>
              <div>Qualification</div>
              <div>Experience</div>
              <div>Skills</div>
              <div>Actions</div>
            </div>
            <div className="table-body">
              {candidateList.map(candidate => (
                <div className="table-row" key={candidate.id}>
                  <div>{candidate.id}</div>
                  <div>{candidate.name}</div>
                  <div>{candidate.role}</div>
                  <div>{candidate.qualification}</div>
                  <div>{candidate.experienceYears}</div>
                  <div>{(candidate.skills || []).join(', ')}</div>
                  <div className="action-buttons">
                    <button className="edit" onClick={() => setEditingCandidate({ ...candidate, skills: (candidate.skills || []).join(', ') })}>Edit</button>
                    <button className="delete" onClick={() => deleteCandidate(candidate)}>Delete</button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {editingCandidate && (
        <div className="login-overlay">
          <form className="candidate-edit-modal" onSubmit={saveCandidate}>
            <h2>Edit Candidate</h2>
            <label>Name<input value={editingCandidate.name || ''} onChange={event => setEditingCandidate(previous => ({ ...previous, name: event.target.value }))} required /></label>
            <label>Role<input value={editingCandidate.role || ''} onChange={event => setEditingCandidate(previous => ({ ...previous, role: event.target.value }))} required /></label>
            <label>Qualification<select value={editingCandidate.qualification || 'None'} onChange={event => setEditingCandidate(previous => ({ ...previous, qualification: event.target.value }))}><option>None</option><option>High School</option><option>Diploma</option><option>Bachelor</option><option>Master</option><option>PhD</option></select></label>
            <label>Experience (years)<input type="number" min="0" value={editingCandidate.experienceYears || 0} onChange={event => setEditingCandidate(previous => ({ ...previous, experienceYears: event.target.value }))} /></label>
            <label>Skills<input value={editingCandidate.skills || ''} onChange={event => setEditingCandidate(previous => ({ ...previous, skills: event.target.value }))} placeholder="SQL, Python, Communication" /></label>
            <div className="modal-actions"><button type="button" onClick={() => setEditingCandidate(null)}>Cancel</button><button type="submit">Save Candidate</button></div>
          </form>
        </div>
      )}

      {organizerTab === 'mis' && (
        <section className="mis-reports">
          <header><h2>Management Information System</h2></header>
          {misData ? (
            <>
              <div className="mis-metrics">
                <article><span>Companies</span><strong>{misData.companies}</strong></article>
                <article><span>Candidates</span><strong>{misData.candidates}</strong></article>
                <article><span>Active Interviews</span><strong>{misData.activeInterviews}</strong></article>
                <article><span>Waiting</span><strong>{misData.waiting}</strong></article>
                <article><span>Completed</span><strong>{misData.completed}</strong></article>
              </div>

              <div className="mis-charts">
                <article className="mis-chart"><h3>Interview Outcomes</h3>{Object.entries(misData.outcomes).map(([label, value]) => <div className="chart-row" key={label}><span>{label}</span><div><i style={{ width: `${Math.max(value ? 8 : 0, value * 12)}%` }} /></div><b>{value}</b></div>)}</article>
                <article className="mis-chart"><h3>Company Queue</h3>{misData.companyMetrics.map(company => <div className="chart-row" key={company.name}><span>{company.name}</span><div><i style={{ width: `${Math.max(company.candidates ? 8 : 0, company.candidates * 12)}%` }} /></div><b>{company.candidates}</b></div>)}</article>
              </div>

              <div className="report-options">
                <button className="report-button" onClick={() => downloadMisReport('attendance')}>Download Attendance Report</button>
                <button className="report-button" onClick={() => downloadMisReport('feedback')}>Download Interview Feedback</button>
                <button className="report-button" onClick={() => downloadMisReport('candidate')}>Download Candidate List</button>
              </div>
            </>
          ) : <p>Loading MIS data...</p>}
        </section>
      )}

      {organizerTab === 'company' && (
        <section className="recruiter-manager">
          <div className="manager-title"><span>Company recruiter access</span><h2>Add Company</h2></div>
          <form className="recruiter-form company-form" onSubmit={addCompany}>
            <label>Company name<input value={companyName} onChange={event => setCompanyName(event.target.value)} placeholder="Company name" required /></label>
            <label>Table number<input value={companyTable} onChange={event => setCompanyTable(event.target.value)} placeholder="Table number" required /></label>
            <label>Contact Person<input value={contactPerson} onChange={event => setContactPerson(event.target.value)} placeholder="Contact person" required /></label>
            <label>Contact Email<input type="email" value={contactEmail} onChange={event => setContactEmail(event.target.value)} placeholder="name@company.com" required /></label>
            <label>Contact Phone<input type="tel" value={contactPhone} onChange={event => setContactPhone(event.target.value)} placeholder="Phone number" required /></label>
            <label>Location<input value={location} onChange={event => setLocation(event.target.value)} placeholder="City or office location" required /></label>
            <div className="role-entry">
              <div className="role-detail-grid">
                <label>Job Title<input value={roleDraft.title} onChange={event => setRoleDraft(previous => ({ ...previous, title: event.target.value }))} placeholder="Software Engineer" /></label>
                <label>Vacancies<input type="number" min="1" value={roleDraft.vacancies} onChange={event => setRoleDraft(previous => ({ ...previous, vacancies: event.target.value }))} /></label>
                <label>Minimum Qualification<select value={roleDraft.minimumQualification} onChange={event => setRoleDraft(previous => ({ ...previous, minimumQualification: event.target.value }))}><option>None</option><option>High School</option><option>Diploma</option><option>Bachelor</option><option>Master</option><option>PhD</option></select></label>
                <label>Minimum Experience (years)<input type="number" min="0" value={roleDraft.minimumExperience} onChange={event => setRoleDraft(previous => ({ ...previous, minimumExperience: event.target.value }))} /></label>
                <label className="skills-field">Required Skills<input value={roleDraft.skills} onChange={event => setRoleDraft(previous => ({ ...previous, skills: event.target.value }))} placeholder="SQL, Python, Communication" /></label>
              </div>
              <button type="button" className="add-role-button" onClick={addRole}>Add Job Role</button>
              <div className="role-cards">{companyRoles.map(role => <article key={role.title}><div><strong>{role.title}</strong><span>{role.vacancies} vacancy · {role.minimumQualification} · {role.minimumExperience} years</span><small>{role.skills.join(', ')}</small></div><button type="button" onClick={() => setCompanyRoles(previous => previous.filter(item => item.title !== role.title))}>×</button></article>)}</div>
            </div>
            <button type="submit" disabled={!companyRoles.length}>Create company PIN</button>
          </form>

          {createdCompany && <div className="pin-created"><span>Company PIN created</span><strong>{createdCompany.pin}</strong><small>{createdCompany.name} · Table {createdCompany.table}</small></div>}

          <div className="recruiter-list">
            {companyPinList.map(company => (
              <article key={company.id}>
                <div className="recruiter-avatar">{company.name.split(' ').map(part => part[0]).join('')}</div>
                <div><strong>{company.name}</strong><span>{company.location} · Table {company.table}</span><small>{company.roles?.map(role => typeof role === 'string' ? role : `${role.title} (${role.vacancies})`).join(' · ')}</small></div>
                <b className="active-label">PIN {company.pin}</b>
              </article>
            ))}
            {!companyPinList.length && <p className="muted">No companies added yet.</p>}
          </div>
        </section>
      )}

      {organizerTab === 'company' && (
        <section className="bulk-upload">
          <div className="upload-card">
            <h2>Company Bulk Upload</h2>
            <div className="upload-options">
              <div className="upload-option">
                <h3>Companies</h3>
                <p>Download the company template and upload a CSV or Excel file.</p>
                <button className="download-template" onClick={() => downloadTemplate('company')}>Download template</button>
                <label className="upload-label">Upload file<input type="file" accept=".csv,.xlsx,.xls" onChange={event => uploadBulkFile('company', event)} /></label>
              </div>
            </div>
            {bulkMessage && <p className="bulk-message">{bulkMessage}</p>}
          </div>
        </section>
      )}

      {organizerTab === 'candidate' && (
        <section className="bulk-upload">
          <div className="upload-card">
            <h2>Candidate Bulk Upload</h2>
            <div className="upload-options">
              <div className="upload-option">
                <h3>Candidates</h3>
                <p>Download the candidate template and upload a CSV or Excel file.</p>
                <button className="download-template" onClick={() => downloadTemplate('candidate')}>Download template</button>
                <label className="upload-label">Upload file<input type="file" accept=".csv,.xlsx,.xls" onChange={event => uploadBulkFile('candidate', event)} /></label>
              </div>
            </div>
            {bulkMessage && <p className="bulk-message">{bulkMessage}</p>}
          </div>
        </section>
      )}
    </div>
  )
}
