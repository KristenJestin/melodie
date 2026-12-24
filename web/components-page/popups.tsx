import { Copy, Download, Ellipsis, Heart, ListEnd, Pencil, Trash2 } from "lucide"
import { createSignal, For } from "solid-js"

import { Icon } from "~/components/icon"
import { Button } from "~/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle, DialogTrigger } from "~/components/ui/dialog"
import { Input } from "~/components/ui/input"
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "~/components/ui/menu"
import { toast } from "~/components/ui/toast"
import { IconButton } from "~/components/ui/tooltip"
import { words } from "~/lib/language"
import { Shown } from "./shown"

const w = words({
  fr: {
    more: "Autres actions", rename: "Renommer", queue: "Ajouter à la file", export: "Exporter", delete: "Supprimer",
    invite: "Inviter quelqu’un", inviteText: "Le lien ouvre la création de compte. Il marche une fois, pendant 7 jours.", name: "Nom", copy: "Copier le lien", cancel: "Annuler",
    remove: "Supprimer la playlist", removeTitle: "Supprimer « Matins lents » ?", removeText: "Elle reste 30 jours dans les playlists supprimées.",
    like: "Ajouter aux favoris", unlike: "Retirer des favoris",
    plain: "Lien copié", success: "Playlist enregistrée", info: "Analyse à 3 h", infoText: "Elle prend quelques minutes, la musique continue.", warning: "Le disque est presque plein", error: "La playlist n’a pas pu être enregistrée", retry: "Réessayer", loading: "Export en cours",
  },
  en: {
    more: "More actions", rename: "Rename", queue: "Add to the queue", export: "Export", delete: "Delete",
    invite: "Invite someone", inviteText: "The link opens the creation of an account. It works once, for 7 days.", name: "Name", copy: "Copy the link", cancel: "Cancel",
    remove: "Delete the playlist", removeTitle: "Delete “Slow mornings”?", removeText: "It stays 30 days in the deleted playlists.",
    like: "Add to the favorites", unlike: "Remove from the favorites",
    plain: "Link copied", success: "Playlist saved", info: "Scan at 3 am", infoText: "It takes a few minutes, the music goes on.", warning: "The disk is almost full", error: "The playlist could not be saved", retry: "Try again", loading: "Exporting",
  },
})

export const Menus = () => (
  <Shown name="Menu">
    <Menu>
      <MenuTrigger aria-label={w.more} render={(part) => <Button {...part} size="icon" />}><Icon of={Ellipsis} /></MenuTrigger>
      <MenuContent>
        <MenuItem><Icon of={Pencil} />{w.rename}</MenuItem>
        <MenuItem><Icon of={ListEnd} />{w.queue}</MenuItem>
        <MenuItem disabled><Icon of={Download} />{w.export}</MenuItem>
        <MenuSeparator />
        <MenuItem variant="destructive"><Icon of={Trash2} />{w.delete}</MenuItem>
      </MenuContent>
    </Menu>
  </Shown>
)

export const Dialogs = () => (
  <Shown name="Dialog">
    <div class="flex gap-12">
      <Dialog>
        <DialogTrigger render={(part) => <Button {...part} />}>{w.invite}</DialogTrigger>
        <DialogContent>
          <DialogTitle>{w.invite}</DialogTitle>
          <DialogDescription>{w.inviteText}</DialogDescription>
          <Input label={w.name} placeholder="Camille" />
          <div class="flex flex-wrap justify-end gap-8">
            <DialogClose render={(part) => <Button {...part} variant="ghost" />}>{w.cancel}</DialogClose>
            <DialogClose render={(part) => <Button {...part} variant="primary" />}><Icon of={Copy} />{w.copy}</DialogClose>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog>
        <DialogTrigger render={(part) => <Button {...part} variant="destructive" />}>{w.remove}</DialogTrigger>
        <DialogContent>
          <DialogTitle>{w.removeTitle}</DialogTitle>
          <DialogDescription>{w.removeText}</DialogDescription>
          <DialogFooter>
            <DialogClose render={(part) => <Button {...part} />}>{w.cancel}</DialogClose>
            <DialogClose render={(part) => <Button {...part} variant="destructive" />}>{w.delete}</DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  </Shown>
)

export const Tooltips = () => {
  const [liked, setLiked] = createSignal(false)
  return (
    <Shown name="Tooltip">
      <div class="flex gap-24">
        <IconButton icon={Heart} fill={liked()} label={liked() ? w.unlike : w.like} aria-pressed={liked() ? "true" : "false"} class={liked() ? "text-primary-line" : "text-muted-foreground"} onClick={() => void setLiked((on) => !on)} />
        <For each={["bottom", "left", "right"] as const}>{(side) => <IconButton icon={Ellipsis} label={w.more} side={side} />}</For>
      </div>
    </Shown>
  )
}

const toasts = {
  plain: () => toast(w.plain),
  success: () => toast.success(w.success),
  info: () => toast.info(w.info, { description: w.infoText }),
  warning: () => toast.warning(w.warning),
  error: () => toast.error(w.error, { action: { label: w.retry, onAction: () => {} } }),
  loading: () => toast.loading(w.loading),
}
// For the tests: a toast with any text.
addEventListener("show-toast", (event) => void toast((event as CustomEvent<string>).detail))

export const Toasts = () => (
  <Shown name="Toast">
    <div class="flex flex-wrap gap-12">
      <For each={Object.keys(toasts) as (keyof typeof toasts)[]}>{(type) => <Button data-toast={type} onClick={() => void toasts[type]()}>{w[type]}</Button>}</For>
    </div>
  </Shown>
)
