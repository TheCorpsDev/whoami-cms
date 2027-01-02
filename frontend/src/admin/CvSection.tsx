import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Icon } from '../components/Icon'
import { ApiError } from '../lib/api'
import { cvFileName } from '../lib/derived'
import type { CvDetails, Locale, Portfolio, Profile } from '../types'
import { ErrorsContext, useAdminApi, usePublishedCv, useToast } from './context'
import { ChoiceField, DateField, Panel, TextField, Toggle } from './fields'
import type { CvOptions } from './cv/buildCv'
import { publishCv } from './cv/publish'

/** Pre-filled in the form until the admin writes their own. */
const DEFAULT_PRIVACY_NOTICE = 'Autorizzo il trattamento dei miei dati personali presenti nel CV ai sensi dell’art. 13 d. lgs. 30 giugno 2003 n. 196 - “Codice in materia di protezione dei dati personali” e dell’art. 13 GDPR 679/16 - “Regolamento europeo sulla protezione dei dati personali”.'

const LOCALES = [
  { value: 'it', label: 'Italiano' },
  { value: 'en', label: 'English' },
]

const GENDERS = [
  { value: 'Maschile', label: 'Maschio' },
  { value: 'Femminile', label: 'Femmina' },
]

/** The full CV is only for the admin to send; the public one is the only version that can be published. */
type Version = 'full' | 'public'
type Action = 'preview' | 'download' | 'publish'

const formatDate = (iso: string) => new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(new Date(iso))

const formatSize = (bytes: number) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`)

/**
 * Builds the CV as a PDF from the published content, in two versions: full, with the
 * private details of the profile, and public, without them. It runs in the browser:
 * the PDF library is loaded only when needed.
 */
export function CvSection() {
  const call = useAdminApi()
  const notify = useToast()
  const published = usePublishedCv()
  const [data, setData] = useState<Portfolio | null>(null)
  const [admin, setAdmin] = useState<Profile | null>(null)
  const [locale, setLocale] = useState<Locale>('it')
  const [options, setOptions] = useState<CvOptions>({ photo: true, projects: true, certifications: true })
  const [busy, setBusy] = useState<`${Version}-${Action}` | null>(null)
  const [errors, setErrors] = useState<Record<string, string[]>>({})
  const [saving, setSaving] = useState(false)
  const loaded = useRef(false)

  useEffect(() => {
    if (loaded.current) return
    loaded.current = true
    Promise.all([call<Portfolio>('/api/portfolio'), call<Profile>('/api/admin/profile')])
      .then(([portfolio, profile]) => {
        setData(portfolio)
        if (profile.cv_source) {
          const { locale, photo, projects, certifications } = profile.cv_source
          setLocale(locale)
          setOptions({ photo, projects, certifications })
        }
        setAdmin({ ...profile, cv_details: { ...profile.cv_details, privacy_notice: profile.cv_details?.privacy_notice || DEFAULT_PRIVACY_NOTICE } })
      })
      .catch((err) => notify(err instanceof Error ? err.message : String(err), true))
  }, [call, notify])

  async function build(version: Version): Promise<Blob> {
    if (!data || !admin) throw new Error('Dati non ancora caricati')
    const { buildCv } = await import('./cv/buildCv')
    return buildCv({ data, details: version === 'full' ? admin.cv_details ?? {} : null, locale, options })
  }

  const fileName = () => cvFileName(data?.profile.name ?? '')

  async function run(version: Version, kind: Exclude<Action, 'publish'>): Promise<void>
  async function run(version: 'public', kind: 'publish'): Promise<void>
  async function run(version: Version, kind: Action) {
    setBusy(`${version}-${kind}`)
    // The preview opens a tab: do it now, inside the click, or the browser blocks it.
    const tab = kind === 'preview' ? window.open('', '_blank') : null
    try {
      if (kind === 'publish') {
        if (!data) throw new Error('Dati non ancora caricati')
        await publishCv(call, data, locale, options)
        notify(`CV ${locale === 'it' ? 'in italiano' : 'in inglese'} pubblicato sul sito`)
      } else {
        const url = URL.createObjectURL(await build(version))
        if (kind === 'preview' && tab) {
          tab.location.href = url
        } else {
          const link = document.createElement('a')
          link.href = url
          link.download = fileName()
          link.click()
          if (tab) tab.close()
        }
        setTimeout(() => URL.revokeObjectURL(url), 60_000)
      }
    } catch (err) {
      tab?.close()
      notify(err instanceof Error ? err.message : String(err), true)
    } finally {
      setBusy(null)
    }
  }

  const setDetail = (key: keyof CvDetails, value: string) => setAdmin((p) => (p ? { ...p, cv_details: { ...p.cv_details, [key]: value } } : p))

  async function saveDetails(e: FormEvent) {
    e.preventDefault()
    if (!admin) return
    setSaving(true)
    setErrors({})
    try {
      const { translation_warning: warning, ...saved } = await call<Profile>('/api/admin/profile', { method: 'PUT', json: admin })
      setAdmin(saved)
      notify(warning ? String(warning) : 'Dati per il CV salvati', !!warning)
    } catch (err) {
      if (err instanceof ApiError) setErrors(err.errors)
      notify(err instanceof Error ? err.message : String(err), true)
    } finally {
      setSaving(false)
    }
  }

  const details = admin?.cv_details ?? {}
  const missing = !details.birth_date && !details.phone && !details.address
  const toggle = (key: keyof CvOptions) => (value: boolean) => setOptions((o) => ({ ...o, [key]: value }))

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div className="page-head">
        <div>
          <span className="eyebrow" style={{ fontSize: 12 }}>// cv</span>
          <h1>CV</h1>
          <p>Genera il CV in PDF con i contenuti del sito: uno completo da inviare a chi vuoi, uno senza dati riservati per i visitatori.</p>
        </div>
      </div>

      <Panel title="Genera" hint="Il PDF nasce nel tuo browser: i dati riservati non lasciano questa pagina.">
        <div className="cv-options">
          <ChoiceField label="Lingua del CV" value={locale} onChange={(v) => setLocale(v as Locale)} options={LOCALES} clearable={false} />
          <div className="f">
            <span className="f-head">Includi</span>
            <div className="toggles">
              <Toggle label="Foto" checked={options.photo} onChange={toggle('photo')} />
              <Toggle label="Progetti personali" checked={options.projects} onChange={toggle('projects')} />
              <Toggle label="Certificazioni" checked={options.certifications} onChange={toggle('certifications')} />
            </div>
          </div>
        </div>
        {locale === 'en' && <span className="panel-hint">Se un testo inglese manca, nel CV compare quello italiano.</span>}
        <div className="cv-versions">
          <div className="cv-version">
            <h3>Completo</h3>
            <span className="panel-hint">Con email, telefono, indirizzo e gli altri dati riservati. Si può solo scaricare: lo invii tu a chi vuoi.</span>
            {missing && admin && (
              <div className="review-note">
                <span>Nessun dato riservato inserito (data di nascita, telefono, indirizzo): il CV li lascerà fuori. Compilali nel riquadro qui sotto.</span>
              </div>
            )}
            <div className="file-actions">
              <button type="button" className="btn btn-ghost" disabled={!data || busy !== null} onClick={() => run('full', 'preview')}>
                <Icon name="fileText" size={16} />{busy === 'full-preview' ? 'Creo il PDF…' : 'Anteprima'}
              </button>
              <button type="button" className="btn btn-primary" disabled={!data || busy !== null} onClick={() => run('full', 'download')}>
                <Icon name="download" size={16} />{busy === 'full-download' ? 'Creo il PDF…' : 'Scarica il PDF'}
              </button>
            </div>
          </div>
          <div className="cv-version">
            <h3>Pubblico</h3>
            <span className="panel-hint">Senza dati riservati: al loro posto la città e il rimando al modulo contatti. È quello che i visitatori scaricano dal sito: pubblicalo una volta, poi si aggiorna da solo.</span>
            <div className="file-actions">
              <button type="button" className="btn btn-ghost" disabled={!data || busy !== null} onClick={() => run('public', 'preview')}>
                <Icon name="fileText" size={16} />{busy === 'public-preview' ? 'Creo il PDF…' : 'Anteprima'}
              </button>
              <button type="button" className="btn btn-primary" disabled={!data || busy !== null} onClick={() => run('public', 'publish')}>
                <Icon name="upload" size={16} />{busy === 'public-publish' ? 'Pubblico…' : 'Pubblica sul sito'}
              </button>
            </div>
          </div>
        </div>
      </Panel>

      <Panel title="Dati per il CV" hint="Riservati: compaiono solo nel CV completo, mai nel sito né nel CV pubblico.">
        <form onSubmit={saveDetails} noValidate>
          <ErrorsContext.Provider value={errors}>
            <div className="fields">
              <DateField label="Data di nascita" path="cv_details.birth_date" value={details.birth_date ?? ''} onChange={(v) => setDetail('birth_date', v)} />
              <TextField label="Nazionalità" path="cv_details.nationality" value={details.nationality ?? ''} onChange={(v) => setDetail('nationality', v)} placeholder="Italiana" />
              <ChoiceField label="Sesso" path="cv_details.gender" value={details.gender ?? ''} onChange={(v) => setDetail('gender', v)} options={GENDERS} />
              <TextField label="Telefono" path="cv_details.phone" value={details.phone ?? ''} onChange={(v) => setDetail('phone', v)} placeholder="+39 …" />
              <TextField label="Indirizzo" path="cv_details.address" wide value={details.address ?? ''} onChange={(v) => setDetail('address', v)} placeholder="Via, CAP e città" />
              <TextField label="Patente di guida" path="cv_details.driving_license" value={details.driving_license ?? ''} onChange={(v) => setDetail('driving_license', v)} placeholder="B" />
              <TextField label="Trattamento dei dati (in fondo al CV)" path="cv_details.privacy_notice" wide multiline value={details.privacy_notice ?? ''} onChange={(v) => setDetail('privacy_notice', v)} hint="Facoltativo: per esempio la formula sul consenso al trattamento dei dati personali." />
            </div>
          </ErrorsContext.Provider>
          <div className="file-actions" style={{ marginTop: 18 }}>
            <button type="submit" className="btn btn-primary" disabled={!admin || saving}>{saving ? 'Salvataggio…' : 'Salva i dati'}</button>
            <span className="panel-hint">Il CV completo usa quello che vedi qui, anche prima di salvare.</span>
          </div>
        </form>
      </Panel>

      <Panel title="CV pubblicato">
        {published?.cv_url ? (
          <span className="panel-hint">
            <a href={published.cv_url} target="_blank" rel="noreferrer">Apri il CV attuale</a>{published.cv_size ? ` · ${formatSize(published.cv_size)}` : ''}.{' '}
            {published.cv_source
              ? `In ${published.cv_source.locale === 'it' ? 'italiano' : 'inglese'}, aggiornato il ${formatDate(published.cv_source.updated_at)}. Quando salvi una modifica ai contenuti del sito si aggiorna da solo.`
              : 'Caricato a mano: non si aggiorna da solo. Per averlo sempre aggiornato usa «Pubblica sul sito», che lo sostituisce.'}
          </span>
        ) : (
          <span className="panel-hint">Nessun CV pubblicato: il pulsante «Scarica il CV» del sito è nascosto.</span>
        )}
      </Panel>
    </div>
  )
}
