import { cvFileName } from '../../lib/derived'
import type { CvSource, Locale, Portfolio, Profile } from '../../types'
import type { Call } from '../context'
import type { CvOptions } from './buildCv'

/** Raise it when the layout of the CV changes: the published one is rebuilt at the next visit to the admin. */
const LAYOUT = 1

/** Contents the public CV is made from. The CV itself is left out, or publishing it would count as a change. */
const CONTENT = /^\/api\/admin\/(profile|profile\/photo|experiences|projects|education|certifications|skill-groups)(\/(\d+|reorder))?$/

export const changesCv = (path: string, method = 'GET') => method !== 'GET' && CONTENT.test(path)

/** Fingerprint of everything that ends up in the public CV. */
async function fingerprint(data: Portfolio, locale: Locale, { photo, projects, certifications }: CvOptions): Promise<string> {
  const profile = { ...data.profile, cv_url: null, cv_size: null }
  const text = JSON.stringify([LAYOUT, locale, photo, projects, certifications, { ...data, profile }])
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** Builds the public CV, without private details, and puts it on the site. */
export async function publishCv(call: Call, data: Portfolio, locale: Locale, options: CvOptions): Promise<void> {
  const { buildCv } = await import('./buildCv')
  const blob = await buildCv({ data, details: null, locale, options })
  const body = new FormData()
  body.append('cv', new File([blob], cvFileName(data.profile.name), { type: 'application/pdf' }))
  const source: Omit<CvSource, 'updated_at'> = { locale, photo: options.photo, projects: options.projects, certifications: options.certifications, hash: await fingerprint(data, locale, options) }
  for (const [key, value] of Object.entries(source)) body.append(`source[${key}]`, typeof value === 'boolean' ? String(Number(value)) : value)
  await call('/api/admin/profile/cv', { method: 'POST', body })
}

/**
 * Keeps the published CV in step with the content. It compares fingerprints, so it also
 * catches up with changes made elsewhere (a restored backup, a tab closed too early) the
 * next time the admin is opened. A CV uploaded by hand has no source and is never touched.
 */
export function createCvSync(call: Call, onError: (error: unknown) => void) {
  let timer: number | undefined
  let running = false
  let again = false
  let waiting = false

  async function run() {
    if (running) {
      again = true
      return
    }
    running = true
    try {
      const { cv_source: source, cv_size: size } = await call<Profile>('/api/admin/profile')
      if (source) {
        const data = await call<Portfolio>('/api/portfolio')
        if (!size || source.hash !== (await fingerprint(data, source.locale, source))) await publishCv(call, data, source.locale, source)
      }
    } catch (error) {
      onError(error)
    } finally {
      running = false
      if (again) {
        again = false
        schedule()
      } else {
        waiting = false
      }
    }
  }

  // Short pause: moving a project up three places is one update, not three.
  function schedule() {
    window.clearTimeout(timer)
    timer = window.setTimeout(run, 800)
  }

  const warn = (event: BeforeUnloadEvent) => {
    if (waiting) event.preventDefault()
  }

  return {
    start() {
      window.addEventListener('beforeunload', warn)
      schedule()
    },
    stop() {
      window.removeEventListener('beforeunload', warn)
      window.clearTimeout(timer)
    },
    /** To call after every saved change. */
    changed() {
      waiting = true
      schedule()
    },
  }
}
