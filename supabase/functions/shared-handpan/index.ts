/**
 * shared-handpan (deploy to STAGING and PRODUCTION, with --no-verify-jwt)
 *
 * Public, read-only. Lets the other environment's app copy a shared handpan
 * (js/handpan-import.js): { token } → the handpan as get_shared_handpan gives
 * it, plus a short-lived download link for each recording when it's shared
 * with its sounds (the handpan-audio bucket is private).
 */

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { serviceClient } from '../_shared/admin.ts'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const LINK_SECONDS = 600

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const { token } = await req.json().catch(() => ({}))
    if (typeof token !== 'string' || !/^[A-Za-z0-9]{8,64}$/.test(token)) return reply({ error: 'Not a share link' }, 400)

    const admin = serviceClient()
    const { data: handpan, error } = await admin.rpc('get_shared_handpan', { p_token: token })
    if (error) throw error
    if (!handpan) return reply({ error: 'This handpan is no longer shared' }, 404)

    // note_map already has audio_url only when the sounds are shared
    const paths = [...new Set((handpan.note_map ?? []).map((t: { audio_url?: string }) => t.audio_url).filter(Boolean))] as string[]
    const sounds: Record<string, { url: string, sha256: string | null }> = {}
    if (paths.length) {
      const { data: rows } = await admin.from('sound_samples').select('storage_path, sha256').in('storage_path', paths)
      const hashes = new Map((rows ?? []).map(r => [r.storage_path, r.sha256]))
      const { data: links, error: linkError } = await admin.storage.from('handpan-audio').createSignedUrls(paths, LINK_SECONDS)
      if (linkError) throw linkError
      for (const l of links ?? []) {
        if (l.signedUrl && l.path) sounds[l.path] = { url: l.signedUrl, sha256: hashes.get(l.path) ?? null }
      }
    }
    delete handpan.is_own // meaningless here: there's no signed-in user
    return reply({ handpan, sounds })
  } catch (err) {
    console.error('shared-handpan:', err)
    return reply({ error: (err as Error).message ?? 'Something went wrong' }, 500)
  }
})
