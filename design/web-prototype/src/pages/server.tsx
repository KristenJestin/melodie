import { Check, CircleAlert, Clock, Copy, ExternalLink, FileX2, Files, Folder, KeyRound, LoaderCircle, Plus, RefreshCw, Send, Tag as TagIcon, X } from "lucide"
import type { IconNode } from "lucide"
import { createMemo, createSignal, For, Show } from "solid-js"
import { toast } from "solid-sonner"
import { Blank, Box, Field, Head, Page, Pick, Row, Section, Setting, T, Tabs, Tag, Toggle, type Tone } from "~/components/kit"
import { Button } from "~/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "~/components/ui/dialog"
import { Input } from "~/components/ui/input"
import { Progress } from "~/components/ui/progress"
import { Icon } from "~/lib/icon"
import { set, state } from "~/lib/store"
import { cn } from "~/lib/utils"
import { AccountRows, Planned } from "~/pages/admin"
import { Confirm } from "~/pages/settings"

const scan = () => state.jobs.find((j) => j.id === "scan")!
const rescan = () => { set((s) => { const j = s.jobs.find((x) => x.id === "scan")!; j.state = "running"; j.pct = 0; j.when = "à l’instant" }); toast("Analyse lancée") }
const ScanBox = () => (
  <Box><div class="px-4 py-3.5"><div class="flex items-center justify-between gap-4"><div class="min-w-0"><p class="font-medium">{scan().state === "running" ? "Analyse en cours" : "Analyse à jour"}</p><p class="tnum truncate text-xs/4 text-muted-foreground">{scan().state === "running" ? scan().detail : `Dernière : ${scan().when}. La prochaine dans l’heure, ou dès un import.`}</p></div><Button size="sm" variant="outline" disabled={scan().state === "running"} onClick={rescan}><Icon of={RefreshCw} />Analyser</Button></div><Show when={scan().state === "running"}><Progress value={scan().pct} aria-label="Avancement de l’analyse" class="mt-3" /></Show></div></Box>
)
export const Folders = () => {
  const [exc, setExc] = createSignal(["_a_trier/", "*.part"])
  return (
    <Page narrow><Head title="Dossiers et analyse" text="Le serveur lit tes fichiers et ne les modifie jamais." /><ScanBox />
      <Section title="Dossiers"><Box><Row icon={Folder} title="/musique" text="6 480 fichiers, 214 Go, lecture seule"><Tag tone="ok">Monté</Tag></Row></Box><p class="mt-2 text-xs text-muted-foreground">Les dossiers se choisissent dans la configuration du conteneur.</p></Section>
      <Section title="Dernières analyses"><Box><For each={[["Aujourd’hui, 17:40", "8 ajoutés, 2 changés", "4 s"], ["Aujourd’hui, 16:40", "Rien de nouveau", "3 s"], ["18 déc., 02:14", "Arrêtée : dossier absent, rien n’a été changé", "1 s"]]}>{([w, t, d]) => <Row title={w} text={t}><span class="tnum text-muted-foreground">{d}</span></Row>}</For></Box></Section>
      <Section title="Quand analyser"><Box><Setting title="Régulièrement" text="Ne relit que ce qui a changé : quelques secondes."><Pick label="Fréquence" value="1h" onChange={() => {}} options={[{ value: "15m", label: "Toutes les 15 min" }, { value: "1h", label: "Toutes les heures" }, { value: "24h", label: "Chaque nuit" }]} /></Setting><Setting title="Après un import" text="Music Manager prévient dès qu’un album est rangé."><Tag tone="ok">Actif</Tag></Setting><Setting title="Tout relire" text="Relit les tags de chaque fichier, environ 8 minutes."><Button size="sm" variant="outline" onClick={rescan}>Tout relire</Button></Setting></Box></Section>
      <Section title="À ignorer"><div class="flex flex-wrap gap-2"><For each={exc()}>{(x) => <Button size="sm" variant="outline" onClick={() => setExc((y) => y.filter((z) => z !== x))} aria-label={`Ne plus ignorer ${x}`}><code class="font-mono text-xs">{x}</code></Button>}</For><Input aria-label="Motif à ignorer" placeholder="Ajouter un motif" class="h-7 w-40" onKeyDown={(e: KeyboardEvent) => { const el = e.currentTarget as HTMLInputElement; if (e.key === "Enter" && el.value.trim()) { const v = el.value.trim(); setExc((x) => [...x, v]); el.value = "" } }} /></div></Section>
    </Page>
  )
}
const jobTone: Record<string, [Tone, string, IconNode]> = { running: ["info", "En cours", LoaderCircle], queued: ["none", "En attente", Clock], done: ["ok", "Terminée", Check], failed: ["bad", "En échec", CircleAlert] }
export const Jobs = () => {
  const [f, setF] = createSignal("toutes")
  const [open, setOpen] = createSignal<string | null>("ntfy")
  const list = createMemo(() => state.jobs.filter((j) => f() === "toutes" || j.state === f()))
  return (
    <Page><Head title="Tâches" text="Ce que le serveur fait en arrière-plan. Une tâche interrompue reprend où elle en était." />
      <Tabs value={f()} onChange={setF} items={[{ id: "toutes", label: "Toutes" }, { id: "running", label: "En cours" }, { id: "failed", label: "En échec", count: state.jobs.filter((j) => j.state === "failed").length }, { id: "done", label: "Terminées" }]} />
      <Show when={list().length} fallback={<Box><Blank icon={Check} title="Rien ici" text="Aucune tâche dans cet état." /></Box>}><Box><For each={list()}>{(j) => (
        <div class="border-b border-line last:border-b-0">
          <div class="flex min-h-14 items-center gap-3 px-4 py-2.5"><Icon of={jobTone[j.state][2]} class={cn("text-muted-foreground", j.state === "running" && "animate-spin", j.state === "failed" && "text-bad")} />
            <button type="button" aria-expanded={open() === j.id ? "true" : "false"} onClick={() => setOpen((x) => (x === j.id ? null : j.id))} class="min-w-0 flex-1 text-left"><span class="block truncate font-medium">{j.name}</span><span class="tnum block truncate text-xs/4 text-muted-foreground">{j.detail}</span></button>
            <Show when={j.state === "running"}><Progress value={j.pct} aria-label={j.name} class="w-28 max-sm:hidden" /></Show><span class="hidden text-muted-foreground md:block">{j.when}</span><Tag tone={jobTone[j.state][0]}>{jobTone[j.state][1]}</Tag>
            <Show when={j.state === "failed"}><Button size="sm" variant="outline" onClick={() => { set((s) => { const x = s.jobs.find((y) => y.id === j.id)!; x.state = "done"; x.pct = 100; x.detail = "Alerte de test reçue"; x.when = "à l’instant" }); toast("Relancée, c’est passé") }}>Relancer</Button></Show>
          </div>
          <Show when={open() === j.id}><dl class="grid grid-cols-[7rem_minmax(0,1fr)] gap-y-1.5 bg-raised/60 px-4 py-3 pl-11 text-xs/4"><dt class="text-muted-foreground">File</dt><dd>{j.queue}</dd><dt class="text-muted-foreground">Quand</dt><dd>{j.when}</dd><Show when={j.state === "failed"}><dt class="text-muted-foreground">Dernier essai</dt><dd>La connexion à l’adresse a expiré après 10 s. Prochain essai dans 14 min.</dd></Show></dl></Show>
        </div>)}</For></Box></Show>
      <Planned />
    </Page>
  )
}
/** One name per genre. The files keep theirs. */
export const GenresAdmin = () => {
  const settle = (id: string, join: boolean) => {
    const a = state.genreAsks.find((x) => x.id === id)!
    set((s) => {
      s.genreAsks = s.genreAsks.filter((x) => x.id !== id)
      if (!join) return
      const g = s.genreSets.find((x) => x.name === a.to)
      if (g) { g.from.push(a.from); g.n += a.n } else s.genreSets.push({ name: a.to, n: a.n, from: [a.from] })
    })
    toast(join ? `« ${a.from} » compte maintenant comme ${a.to}` : `« ${a.from} » reste un genre à part`)
  }
  const split = (name: string, w: string) => { set((s) => { const g = s.genreSets.find((x) => x.name === name)!; g.from = g.from.filter((x) => x !== w) }); toast(`« ${w} » redevient un genre à part`) }
  return (
    <Page narrow><Head title="Genres" text="Chaque écriture trouvée dans tes tags est rattachée à un seul genre. Tes fichiers ne sont pas modifiés." />
      <Section title="À trancher" text="Le serveur a un doute et n’a rien changé."><Show when={state.genreAsks.length} fallback={<Box><Blank icon={Check} title="Rien à trancher" text="Les prochains doutes arriveront ici après une analyse." /></Box>}><Box><For each={state.genreAsks}>{(a) => (
        <Row stack icon={TagIcon} title={<><span class="tnum">« {a.from} », {a.n} morceaux</span></>} text={a.why}><Button size="sm" variant="ghost" onClick={() => settle(a.id, false)}>Garder à part</Button><Button size="sm" variant="outline" onClick={() => settle(a.id, true)}>Réunir avec {a.to}</Button></Row>
      )}</For></Box></Show></Section>
      <Section title="Réunis tout seuls" text="Clique sur une écriture pour la détacher."><Box><For each={state.genreSets}>{(g) => (
        <div class="grid gap-x-6 gap-y-2 border-b border-line px-4 py-3 last:border-b-0 sm:grid-cols-[11rem_minmax(0,1fr)]"><div><p class="font-medium">{g.name}</p><p class="tnum text-xs/4 text-muted-foreground">{g.n} morceaux</p></div>
          <div class="flex flex-wrap items-center gap-1.5"><For each={g.from}>{(w) => <Button size="sm" variant="outline" class="font-normal" aria-label={`Détacher ${w}`} onClick={() => split(g.name, w)}>{w}<Icon of={X} class="size-3 text-tertiary" /></Button>}</For></div></div>
      )}</For></Box></Section>
    </Page>
  )
}
const kinds: Record<string, [string, IconNode, string]> = { manquant: ["Manquants", FileX2, "Oublier"], illisible: ["Illisibles", CircleAlert, "Demander un nouveau fichier"], doublon: ["Doublons", Files, "Comparer"], tags: ["Sans tags", TagIcon, "Corriger"] }
export const Problems = () => {
  const [f, setF] = createSignal("tous")
  const done = (id: string, msg: string) => { set((s) => { s.problems = s.problems.filter((x) => x.id !== id) }); toast(msg) }
  const [cmp, setCmp] = createSignal<string | null>(null)
  const one = () => state.problems.find((p) => p.id === cmp())
  const list = createMemo(() => state.problems.filter((p) => f() === "tous" || p.kind === f()))
  return (
    <Page><Head title="Problèmes" text="Rien n’est supprimé tout seul. Tes favoris et tes écoutes restent attachés à un morceau manquant." />
      <Tabs value={f()} onChange={setF} items={[{ id: "tous", label: "Tous", count: state.problems.length }, ...Object.entries(kinds).map(([id, [label]]) => ({ id, label, count: state.problems.filter((p) => p.kind === id).length }))]} />
      <Show when={list().length} fallback={<Box><Blank icon={Check} title="Aucun problème" text="Tous les fichiers se lisent et tous ont un titre et un artiste." /></Box>}><Box><For each={list()}>{(p) => (
        <Row stack icon={kinds[p.kind][1]} title={p.title} text={<>{p.detail}<span class="block break-all text-tertiary">{p.path}</span></>}><Button size="sm" variant="outline" onClick={() => (p.kind === "doublon" ? setCmp(p.id) : done(p.id, p.kind === "illisible" ? "Demande envoyée à Music Manager" : p.kind === "tags" ? "Envoyé à Music Manager pour correction" : "Morceaux oubliés, repris s’ils reviennent"))}>{kinds[p.kind][2]}</Button><Button size="sm" variant="ghost" onClick={() => done(p.id, "Ignoré")}>Ignorer</Button></Row>)}</For></Box></Show>
      <Dialog open={!!cmp()} onOpenChange={(o: boolean) => { if (!o) setCmp(null) }}><DialogContent class="sm:max-w-lg"><DialogTitle>{one()?.title}</DialogTitle><DialogDescription>Choisis la version que Mélodie doit jouer. L’autre fichier reste sur le disque.</DialogDescription>
        <Box><Row title="FLAC 24/48" text="Album, 58 Mo, ajouté aujourd’hui"><Button size="sm" onClick={() => { const id = cmp()!; setCmp(null); done(id, "La version FLAC sera jouée") }}>Garder celle-ci</Button></Row><Row title="MP3 320" text="Single, 9 Mo, ajouté en 2025"><Button size="sm" variant="outline" onClick={() => { const id = cmp()!; setCmp(null); done(id, "La version MP3 sera jouée") }}>Garder celle-ci</Button></Row></Box>
        <div class="flex justify-end"><Button variant="ghost" onClick={() => { const id = cmp()!; setCmp(null); done(id, "Les deux restent visibles") }}>Garder les deux</Button></div></DialogContent></Dialog>
    </Page>
  )
}
export const Alerts = () => (
  <Page narrow><Head title="Alertes" text="Toujours visibles ici. Envoyées sur ton téléphone si tu branches ntfy." />
    <Box><div class="grid grid-cols-[minmax(0,1fr)_4rem_4rem] items-center border-b px-4 py-2 text-xs text-muted-foreground"><span>Prévenir pour</span><span class="text-center">Ici</span><span class="text-center">ntfy</span></div>
      <For each={state.alerts}>{(a) => <div class="grid min-h-14 grid-cols-[minmax(0,1fr)_4rem_4rem] items-center border-b border-line px-4 py-2.5 last:border-b-0"><div><div class="font-medium">{a.name}</div><div class="text-xs/4 text-muted-foreground">{a.detail}</div></div><span class="flex justify-center"><Toggle label={`${a.name}, ici`} checked={a.web} onChange={(v) => set((s) => { s.alerts.find((x) => x.id === a.id)!.web = v })} /></span><span class="flex justify-center"><Toggle label={`${a.name}, ntfy`} checked={a.push} disabled={!state.ntfy} onChange={(v) => set((s) => { s.alerts.find((x) => x.id === a.id)!.push = v })} /></span></div>}</For></Box>
    <Section title="ntfy"><form class="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); toast("Adresse enregistrée") }}><div class="min-w-64 flex-1"><Field label="Adresse du sujet" help="Laisse vide pour ne rien envoyer dehors."><Input type="url" value={state.ntfy} onValueChange={(v: string) => { set((s) => { s.ntfy = v }) }} /></Field></div><div class="flex gap-2 pb-6"><Button type="button" variant="outline" disabled={!state.ntfy} onClick={() => toast("Alerte de test envoyée")}><Icon of={Send} />Tester</Button><Button type="submit">Enregistrer</Button></div></form></Section>
    <Section title="Dernières alertes"><Box><Row icon={CircleAlert} title="Dossier de musique absent" text="Le 18 décembre à 02:14, réglé à 02:31"><Tag tone="ok">Réglé</Tag></Row><Row icon={KeyRound} title="Nouvel appareil : Ce navigateur" text="Aujourd’hui à 08:10"><Tag>Lu</Tag></Row></Box></Section>
  </Page>
)
export const Accounts = () => {
  const [inv, setInv] = createSignal(false)
  return (
    <Page narrow><Head title="Comptes" text="Chacun a ses favoris, ses playlists, son historique et sa propre écoute."><Button onClick={() => setInv(true)}><Icon of={Plus} />Inviter</Button></Head>
      <AccountRows />
      <p class="mt-3 max-w-[66ch] text-muted-foreground">Un membre écoute, crée ses playlists et demande des ajouts. Il ne voit ni les pages du serveur, ni les écoutes des autres.</p>
      <Dialog open={inv()} onOpenChange={(o: boolean) => setInv(o)}><DialogContent class="sm:max-w-sm"><DialogTitle>Inviter quelqu’un</DialogTitle><DialogDescription>Le lien ouvre la création de compte. Il marche une fois, pendant 7 jours.</DialogDescription><Field label="Nom"><Input autofocus placeholder="Camille" /></Field><div class="flex justify-end gap-2"><Button variant="ghost" onClick={() => setInv(false)}>Annuler</Button><Button onClick={() => { setInv(false); toast("Lien d’invitation copié") }}><Icon of={Copy} />Copier le lien</Button></div></DialogContent></Dialog>
    </Page>
  )
}
export const SignIns = () => {
  const rows: [string, string, string, string, Tone, string][] = [["Aujourd’hui, 08:10", "Alex Martin", "Navigateur, Linux", "réseau de la maison", "ok", "Réussie"], ["Hier, 21:32", "Camille", "Mélodie sur Android", "réseau de la maison", "ok", "Réussie"], ["Hier, 21:31", "Camille", "Mélodie sur Android", "réseau de la maison", "bad", "Refusée"], ["18 déc., 09:04", "Alex Martin", "Mélodie sur Linux", "Tailscale", "ok", "Réussie"], ["2 nov., 14:20", "Alex Martin", "Mélodie sur Android", "Tailscale", "ok", "Réussie"]]
  const [ask, setAsk] = createSignal(false)
  return (
    <Page><Head title="Connexions" text="Les 90 derniers jours. Les adresses complètes restent dans Rauthy."><Button variant="outline" onClick={() => setAsk(true)}>Déconnecter tous les appareils</Button></Head>
      <Box><div class="hidden grid-cols-[10rem_9rem_minmax(0,1fr)_minmax(0,1fr)_6rem] gap-3 border-b px-4 py-2.5 text-xs text-muted-foreground lg:grid"><span>Quand</span><span>Compte</span><span>Appareil</span><span>Depuis</span><span>Résultat</span></div><For each={rows}>{([a, b, c, d, t, l]) => <div class="grid min-h-12 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 border-b border-line px-4 py-2.5 last:border-b-0 lg:grid-cols-[10rem_9rem_minmax(0,1fr)_minmax(0,1fr)_6rem]"><span class="tnum text-muted-foreground max-lg:order-2 max-lg:col-span-2 max-lg:text-xs">{a}<span class="lg:hidden">, {c}, {d}</span></span><span class="font-medium">{b}</span><span class="hidden truncate lg:block">{c}</span><span class="hidden truncate text-muted-foreground lg:block">{d}</span><span><Tag tone={t}>{l}</Tag></span></div>}</For></Box>
      <Section title="Qui vérifie l’identité" text="Mélodie ne garde aucun mot de passe."><Box><Row stack icon={KeyRound} title="Rauthy" text="connexion.exemple.fr, répond en 11 ms. Clés d’accès et mots de passe s’y règlent."><Tag tone="ok">Répond</Tag><Button size="sm" variant="outline" onClick={() => toast("Ouvrirait Rauthy dans un onglet")}><Icon of={ExternalLink} />Ouvrir</Button></Row></Box></Section>
      <Confirm open={ask()} title="Déconnecter tous les appareils ?" text="Chacun devra se reconnecter, y compris celui qui joue en ce moment. Utile si un appareil a été perdu." yes="Tout déconnecter" onClose={() => setAsk(false)} onYes={() => toast("Tous les appareils sont déconnectés")} />
    </Page>
  )
}
export const Extension = () => {
  const [on, setOn] = createSignal(true)
  return (
    <Page narrow><Head title="Music Manager" text="Un programme à part qui importe et range la musique. Sans lui, Mélodie marche, mais les boutons d’ajout disparaissent."><Button variant="outline" onClick={() => toast("Ouvrirait sa console dans un onglet")}><Icon of={ExternalLink} />Ouvrir sa console</Button></Head>
      <Box><Setting title="Relié" text={on() ? "Dernier échange il y a 9 min" : "Coupé : plus aucune demande ne part"}><Tag tone={on() ? "ok" : "none"}>{on() ? "Répond" : "Coupé"}</Tag><Toggle label="Music Manager" checked={on()} onChange={setOn} /></Setting><Setting title="Adresse"><Input aria-label="Adresse" defaultValue="http://music-manager:3000" class="w-64" /></Setting><Setting title="Clé" text="Limitée aux demandes et aux réponses."><Button size="sm" variant="outline" onClick={() => toast("Un champ s’ouvrirait pour la nouvelle clé")}>Remplacer</Button></Setting></Box>
      <Section title="Ce qu’il peut faire ici"><Box><Setting title="Demander un album" text="Pour tous les comptes."><Toggle label="Demander un album" checked onChange={() => {}} /></Setting><Setting title="Corriger les tags" text="Pour les administrateurs seulement."><Toggle label="Corriger les tags" checked onChange={() => {}} /></Setting></Box></Section>
      <p class="mt-4 text-muted-foreground"><T to="/ajouter" class="text-foreground">Voir les demandes en cours</T></p>
    </Page>
  )
}
