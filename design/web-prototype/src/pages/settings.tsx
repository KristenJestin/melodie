import { useNavigate } from "@tanstack/solid-router"
import { Download, ExternalLink, KeyRound, LogOut, Pencil, Trash2, Upload } from "lucide"
import { createSignal, For, Show } from "solid-js"
import { toast } from "solid-sonner"
import { Box, Head, IconButton, Page, Pick, Row, Section, Setting, Tag, Toggle } from "~/components/kit"
import { deviceIcon } from "~/components/player"
import { ThemeSwitch } from "~/components/shell"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "~/components/ui/alert-dialog"
import { Button } from "~/components/ui/button"
import { Input } from "~/components/ui/input"
import { Progress } from "~/components/ui/progress"
import { Icon } from "~/lib/icon"
import { set, state } from "~/lib/store"

const bool = (k: string) => state.prefs[k] as boolean
const put = (k: string) => (v: boolean | string) => set((s) => { s.prefs[k] = v })
/** Narrow column: forms and settings read better in one measure. */
const Narrow = (props: { children: unknown }) => <Page narrow>{props.children as never}</Page>

/** One confirmation, for what cannot be taken back. */
export const Confirm = (props: { open: boolean; title: string; text: string; yes: string; onYes: () => void; onClose: () => void }) => (
  <AlertDialog open={props.open} onOpenChange={(o: boolean) => { if (!o) props.onClose() }}>
    <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{props.title}</AlertDialogTitle><AlertDialogDescription>{props.text}</AlertDialogDescription></AlertDialogHeader>
      <AlertDialogFooter><AlertDialogCancel>Annuler</AlertDialogCancel><AlertDialogAction variant="destructive" onClick={() => { props.onYes(); props.onClose() }}>{props.yes}</AlertDialogAction></AlertDialogFooter></AlertDialogContent>
  </AlertDialog>
)

export const Profile = () => {
  const go = useNavigate()
  return (
    <Narrow><Head title="Profil" />
      <Box><Setting title="Nom affiché" text="Visible sur tes appareils et par les autres comptes du serveur."><Input aria-label="Nom affiché" defaultValue="Alex Martin" class="w-56" /></Setting><Setting title="Adresse e-mail" text="Donnée par ton compte de connexion."><span class="text-muted-foreground">alex@exemple.fr</span></Setting></Box>
      <Section title="Connexion" text="Mélodie ne garde aucun mot de passe : tout passe par Rauthy, le gestionnaire de comptes."><Box><Row icon={KeyRound} title="Clés d’accès et mot de passe" text="2 clés d’accès enregistrées"><Button size="sm" variant="outline" onClick={() => toast("Ouvrirait Rauthy dans un onglet")}><Icon of={ExternalLink} />Gérer</Button></Row><Row icon={LogOut} title="Se déconnecter de ce navigateur" text="Tes autres appareils restent connectés"><Button size="sm" variant="outline" onClick={() => void go({ to: "/connexion" as never })}>Se déconnecter</Button></Row></Box></Section>
      <Section title="Vie privée"><Box><Setting title="Écoute privée" text="Rien n’est noté tant que c’est actif : ni historique, ni mixes. S’arrête seule après 6 heures."><Toggle label="Écoute privée" checked={state.privateMode} onChange={(v) => set((s) => { s.privateMode = v })} /></Setting></Box></Section>
    </Narrow>
  )
}
export const Appearance = () => (
  <Narrow><Head title="Apparence et langue" text="Pour ce navigateur seulement." /><Box>
    <Setting title="Thème" text="Clair, sombre, ou comme l’appareil."><ThemeSwitch /></Setting>
    <Setting title="Langue"><Pick label="Langue" value={state.prefs.lang as string} onChange={put("lang")} options={[{ value: "fr", label: "Français" }, { value: "en", label: "English" }]} /></Setting>
    <Setting title="Réduire les animations" text="Activé tout seul si ton appareil le demande."><Toggle label="Réduire les animations" checked={bool("motion")} onChange={put("motion")} /></Setting>
  </Box></Narrow>
)
const q = [{ value: "original", label: "Fichier d’origine" }, { value: "opus", label: "Opus 160 kb/s" }, { value: "leger", label: "Opus 96 kb/s" }]
export const PlaybackPage = () => (
  <Narrow><Head title="Lecture" />
    <Section title="Qualité" text="Chaque appareil garde son réglage."><Box><Setting title="En Wi-Fi ou par câble"><Pick label="Qualité en Wi-Fi" value={state.prefs.wifi as string} onChange={put("wifi")} options={q} /></Setting><Setting title="En données mobiles" text="Opus à 160 kb/s : environ 1,2 Mo par minute."><Pick label="Qualité en données mobiles" value={state.prefs.mobile as string} onChange={put("mobile")} options={q} /></Setting></Box></Section>
    <Section title="Son"><Box><Setting title="Volume égal" text="Rapproche le volume des morceaux. Un album lu en entier garde ses écarts."><Toggle label="Volume égal" checked={bool("gain")} onChange={put("gain")} /></Setting><Setting title="Enchaîner sans blanc" text="Indispensable pour les lives et les albums d’un seul tenant."><Toggle label="Enchaîner sans blanc" checked={bool("gapless")} onChange={put("gapless")} /></Setting></Box></Section>
    <Section title="File"><Box><Setting title="Demander avant de remplacer la file" text="Sinon, un bouton permet de reprendre l’ancienne."><Toggle label="Demander avant de remplacer la file" checked={bool("confirmQueue")} onChange={put("confirmQueue")} /></Setting><Setting title="Reprendre après une mise en veille" text="La musique se met toujours en pause quand le PC s’endort."><Toggle label="Reprendre après une mise en veille" checked={bool("resumeSleep")} onChange={put("resumeSleep")} /></Setting></Box></Section>
  </Narrow>
)
export const DevicesPage = () => {
  const [edit, setEdit] = createSignal<string | null>(null)
  const [kill, setKill] = createSignal<string | null>(null)
  const name = () => state.devices.find((d) => d.id === kill())?.name ?? ""
  return (
    <Narrow><Head title="Appareils" text="Tout ce qui est connecté à ton compte. Un appareil retiré doit se reconnecter pour jouer." />
      <Box><For each={state.devices}>{(d) => (
        <Row icon={deviceIcon[d.kind]} text={<>{d.online ? "En ligne" : `Vu ${d.seen}`}, version {d.version}, connecté {d.signedIn}. Téléchargé : {d.stored.charAt(0).toLowerCase() + d.stored.slice(1)}</>}
          title={<Show when={edit() === d.id} fallback={<span class="flex flex-wrap items-center gap-x-2">{d.name}<Show when={d.id === state.active}><Tag tone="ok">Joue</Tag></Show><Show when={d.version !== "2.0.0"}><Tag tone="warn">À mettre à jour</Tag></Show></span>}><Input autofocus aria-label="Nom de l’appareil" value={d.name} class="h-7 max-w-56" onBlur={() => setEdit(null)} onKeyDown={(e: KeyboardEvent) => { if (e.key === "Enter" || e.key === "Escape") setEdit(null) }} onValueChange={(v: string) => { set((s) => { s.devices.find((x) => x.id === d.id)!.name = v }) }} /></Show>}>
          <IconButton icon={Pencil} size="icon-sm" label={`Renommer ${d.name}`} onClick={() => setEdit(d.id)} /><Show when={d.id !== "web"}><Button size="sm" variant="outline" onClick={() => setKill(d.id)}>Retirer</Button></Show>
        </Row>)}</For></Box>
      <Section title="Ajouter un appareil"><p class="max-w-[62ch] text-muted-foreground">Installe Mélodie sur l’appareil, entre l’adresse du serveur, puis connecte-toi : il apparaît ici.</p></Section>
      <Confirm open={!!kill()} title={`Retirer « ${name()} » ?`} text="Il sera déconnecté tout de suite et la musique s’y arrêtera. Ses téléchargements restent sur l’appareil mais ne se liront plus." yes="Retirer" onClose={() => setKill(null)} onYes={() => { const id = kill()!; set((s) => { if (s.active === id) s.active = "web"; s.devices = s.devices.filter((x) => x.id !== id) }) }} />
    </Narrow>
  )
}
export const LinksPage = () => (
  <Narrow><Head title="Liens extérieurs" text="Tout est facultatif. Rien ne sort du serveur tant que c’est coupé." />
    <Section title="Sur les fiches"><Box><Setting title="Source YouTube" text="Le lien vers la vidéo d’où vient le morceau."><Toggle label="Source YouTube" checked={bool("ytLinks")} onChange={put("ytLinks")} /></Setting><Setting title="MusicBrainz" text="Le lien vers la fiche de l’album et du morceau."><Toggle label="MusicBrainz" checked={bool("mbLinks")} onChange={put("mbLinks")} /></Setting></Box></Section>
    <Section title="Envoyer tes écoutes"><Box><Setting title="ListenBrainz" text={bool("scrobble") ? "Chaque écoute terminée est envoyée." : "Coupé."}><Toggle label="ListenBrainz" checked={bool("scrobble")} onChange={put("scrobble")} /></Setting><Show when={bool("scrobble")}><Setting title="Jeton ListenBrainz" text="À copier depuis ton profil ListenBrainz."><Input aria-label="Jeton ListenBrainz" type="password" placeholder="Coller le jeton" class="w-64" /></Setting></Show><Setting title="Last.fm" text="Pas encore relié."><Button size="sm" variant="outline" onClick={() => toast("Ouvrirait Last.fm pour autoriser Mélodie")}>Relier</Button></Setting></Box></Section>
  </Narrow>
)
export const DataPage = () => {
  const [ask, setAsk] = createSignal(false)
  const [imp, setImp] = createSignal(-1)
  const run = () => { setImp(0); const t = setInterval(() => setImp((x) => { if (x >= 100) { clearInterval(t); return 100 } return x + 5 }), 120) }
  return (
    <Narrow><Head title="Mes données" text="Playlists, favoris, notes et écoutes : à toi, et récupérables à tout moment." />
      <Section title="Emporter"><Box><Row icon={Download} title="Tout exporter" text="Un fichier au format documenté, avec les playlists en M3U"><Button size="sm" variant="outline" onClick={() => toast("Export prêt dans quelques secondes")}>Exporter</Button></Row></Box></Section>
      <Section title="Reprendre d’ailleurs"><Box>
        <Row icon={Upload} title="Navidrome" text={imp() < 0 ? "Déjà repris le 12 octobre. Relancer ajoute seulement ce qui est nouveau." : imp() < 100 ? "Lecture de la copie de la base" : "37 playlists et 1 204 favoris vérifiés, 12 écoutes ajoutées, 3 morceaux non reconnus"}><Show when={imp() >= 0 && imp() < 100} fallback={<Button size="sm" variant="outline" onClick={run}>Relancer</Button>}><Progress value={imp()} aria-label="Import" class="w-28" /></Show></Row>
        <Row icon={Upload} title="Spotify" text="L’archive demandée depuis ton compte Spotify"><Button size="sm" variant="outline" onClick={() => toast("Choisirait un fichier ici")}>Choisir un fichier</Button></Row><Row icon={Upload} title="Last.fm" text="Tout l’historique d’un compte"><Button size="sm" variant="outline" onClick={() => toast("Demanderait le nom du compte")}>Commencer</Button></Row>
      </Box></Section>
      <Section title="Effacer"><Box><Setting title="Une période de l’historique" text="Les compteurs et les mixes suivront."><Pick label="Période" value="jour" onChange={() => {}} options={[{ value: "jour", label: "Aujourd’hui" }, { value: "semaine", label: "7 derniers jours" }, { value: "tout", label: "Tout l’historique" }]} /><Button variant="destructive" onClick={() => setAsk(true)}><Icon of={Trash2} />Effacer</Button></Setting></Box></Section>
      <Confirm open={ask()} title="Effacer les écoutes d’aujourd’hui ?" text="6 écoutes seront effacées du serveur et de tous tes appareils. Tu ne pourras pas revenir en arrière." yes="Effacer" onClose={() => setAsk(false)} onYes={() => set((s) => { s.history = s.history.filter((d) => d.day !== "Aujourd’hui") })} />
    </Narrow>
  )
}
