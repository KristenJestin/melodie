import { render } from "@solidjs/web"
import { createHashHistory, createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from "@tanstack/solid-router"
import type { Component } from "solid-js"
import "./app.css"
import { Shell } from "~/components/shell"
import { boot } from "~/lib/store"
import { AddMusic } from "~/pages/add"
import { AccountPage, Appliances, Backups, Dashboard, FilesPage, ImportPage, Journal, Live, Metadata, MixAdmin, ServerSettings, Services, Storage, Version } from "~/pages/admin"
import { AlbumPage, Albums, ArtistPage, Artists, Genre, Genres, Home, LibraryMobile, PersonPage, SearchPage, TrackPage, Tracks } from "~/pages/listen"
import { Favorites, HistoryPage, Mixes, MixPage, PlaylistPage, Playlists, Rules, YearReview } from "~/pages/mine"
import { NowPlaying } from "~/pages/now"
import { NotFound, Pages, Setup, SignIn } from "~/pages/out"
import { Accounts, Alerts, Extension, Folders, GenresAdmin, Jobs, Problems, SignIns } from "~/pages/server"
import { Appearance, DataPage, DevicesPage, LinksPage, PlaybackPage, Profile } from "~/pages/settings"

const root = createRootRoute({ component: () => <Outlet /> })
const shell = createRoute({ getParentRoute: () => root, id: "shell", component: Shell })
const at = (path: string, component: Component) => createRoute({ getParentRoute: () => shell as never, path, component } as never)
const out = (path: string, component: Component) => createRoute({ getParentRoute: () => root as never, path, component } as never)

const pages: [string, Component][] = [
  ["/", Home], ["/recherche", SearchPage], ["/bibliotheque", LibraryMobile], ["/albums", Albums], ["/album/$id", AlbumPage], ["/artistes", Artists], ["/artiste/$id", ArtistPage], ["/personne/$id", PersonPage],
  ["/morceaux", Tracks], ["/morceau/$id", TrackPage], ["/genres", Genres], ["/genre/$id", Genre], ["/mixes", Mixes], ["/mix/$id", MixPage], ["/favoris", Favorites], ["/playlists", Playlists], ["/playlists/regles", Rules],
  ["/playlist/$id", PlaylistPage], ["/historique", HistoryPage], ["/bilan", YearReview], ["/lecture", NowPlaying], ["/ajouter", AddMusic],
  ["/reglages", Profile], ["/reglages/apparence", Appearance], ["/reglages/lecture", PlaybackPage], ["/reglages/appareils", DevicesPage], ["/reglages/liens", LinksPage], ["/reglages/donnees", DataPage],
  ["/serveur", Dashboard], ["/serveur/direct", Live], ["/serveur/fichiers", FilesPage], ["/serveur/metadonnees", Metadata], ["/serveur/mixes", MixAdmin], ["/serveur/compte/$id", AccountPage], ["/serveur/appareils", Appliances], ["/serveur/dossiers", Folders], ["/serveur/taches", Jobs], ["/serveur/genres", GenresAdmin], ["/serveur/problemes", Problems], ["/serveur/alertes", Alerts], ["/serveur/comptes", Accounts], ["/serveur/connexions", SignIns], ["/serveur/extension", Extension], ["/serveur/services", Services], ["/serveur/reglages", ServerSettings], ["/serveur/stockage", Storage], ["/serveur/sauvegarde", Backups], ["/serveur/import", ImportPage], ["/serveur/journal", Journal], ["/serveur/version", Version],
  ["/pages", Pages], ["/$", NotFound],
]
/* A page shown inside a sandboxed frame may not touch the address: keep the history in memory there. */
const history = (() => { try { window.history.replaceState(window.history.state, "", location.href); return location.protocol === "about:" ? createMemoryHistory() : createHashHistory() } catch { return createMemoryHistory() } })()
const router = createRouter({
  routeTree: root.addChildren([(shell as { addChildren: (x: unknown) => unknown }).addChildren(pages.map(([p, c]) => at(p, c))), out("/connexion", SignIn), out("/demarrage", Setup)] as never),
  history, defaultPreload: false,
})
boot()
render(() => <RouterProvider router={router as never} />, document.getElementById("root")!)
